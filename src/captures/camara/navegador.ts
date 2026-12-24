// PLA-I125-2: which browser the camera opens. PLANIA_CHROME_PATH when it is set, else the Chromium this version of
// Playwright was made for (`pnpm camera:install`), else a Chrome or Chromium already on the machine. Nothing paid.
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { findOnPath } from "../../lib/claude-bin.js";

/** The browser a photo is taken with, or null when this machine has none. */
export function cameraBrowser(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync, own: () => string = () => chromium.executablePath()): string | null {
  const asked = env.PLANIA_CHROME_PATH;
  if (asked && exists(asked)) return asked;
  const pinned = own();
  return pinned && exists(pinned) ? pinned : findChrome(env, exists);
}

// Where Chrome lives: PLANIA_CHROME_PATH, the installed Google Chrome or Chromium, else Playwright's
// downloaded chromium if one is on the machine. Null when there is none.
// PLA-I2-4: on Linux too: the usual names on PATH (google-chrome, chromium, chromium-browser) and Playwright's
// Linux cache (~/.cache/ms-playwright/chromium-*/chrome-linux/chrome).
// P1: on Windows, Google Chrome under %ProgramFiles%, %ProgramFiles(x86)% and %LOCALAPPDATA% (a per-user install).
export function findChrome(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync): string | null {
  const candidates = [
    env.PLANIA_CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    ...windowsChrome(env),
  ].filter((p): p is string => Boolean(p));
  for (const p of candidates) if (exists(p)) return p;
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"]) {
    const p = findOnPath(name, env, exists);
    if (p) return p;
  }
  const home = env.HOME || homedir();
  // PLA-I2-19: PLAYWRIGHT_BROWSERS_PATH and $XDG_CACHE_HOME too; newer Playwright unpacks chrome-linux64.
  const xdgCache = env.XDG_CACHE_HOME?.trim() && path.isAbsolute(env.XDG_CACHE_HOME.trim()) ? env.XDG_CACHE_HOME.trim() : path.join(home, ".cache");
  const testing = "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
  const mac = [`chrome-mac-arm64/${testing}`, `chrome-mac-x64/${testing}`, "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium", "chrome-mac/Chromium.app/Contents/MacOS/Chromium"];
  const linux = ["chrome-linux/chrome", "chrome-linux64/chrome"];
  const caches: [string, string[]][] = [
    ...(env.PLAYWRIGHT_BROWSERS_PATH && path.isAbsolute(env.PLAYWRIGHT_BROWSERS_PATH) ? [[env.PLAYWRIGHT_BROWSERS_PATH, [...linux, ...mac]] as [string, string[]]] : []),
    [path.join(home, "Library/Caches/ms-playwright"), mac],
    [path.join(xdgCache, "ms-playwright"), linux],
  ];
  for (const [pw, subs] of caches) {
    if (!exists(pw)) continue;
    let dirs: string[] = [];
    try {
      dirs = readdirSync(pw).filter((d) => d.startsWith("chromium-")).sort().reverse();
    } catch {
      continue;
    }
    for (const d of dirs) for (const sub of subs) if (exists(path.join(pw, d, sub))) return path.join(pw, d, sub);
  }
  return null;
}

// The variables are only set on Windows, so elsewhere this is empty.
function windowsChrome(env: NodeJS.ProcessEnv): string[] {
  return [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]
    .map((dir) => dir?.trim())
    .filter((dir): dir is string => Boolean(dir))
    .map((dir) => path.win32.join(dir, "Google", "Chrome", "Application", "chrome.exe"));
}
