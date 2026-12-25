// PLA-I125-2: the camera behind one interface. The pipeline (src/captures/run.ts), a builder's look and the Mapa ask
// for a Browser and drive its one page; what is behind it (Playwright, src/captures/camara/playwright.ts) is nobody
// else's business. Tests pass a fake one.
import type { FailureReason } from "../reasons.js";

export type Viewport = { width: number; height: number; mobile: boolean; scale: number };
export type Nav = { status: number | null; url: string };
export type SavedCookie = { name: string; value: string; domain: string; path: string; expires?: number; httpOnly?: boolean; secure?: boolean; sameSite?: string };

/** What was shot, kept with the still: where the browser ended, what the server answered, what broke on the way.
 *  Addresses are kept without their query string, which may carry a token. */
export type Proof = {
  url: string;
  http_status: number | null;
  console_errors: string[];
  failed_requests: { url: string; status: number | null; error: string | null }[];
  /** PLA-I125-6: how the photo came out: how tall the page was when it did not fit, its fixed bars, how long each part
   *  took. Absent until there is a photo. */
  full_height?: number;
  bars?: number;
  timings?: { open?: number; ready?: number; photo?: number };
};

/** Something a page is still waiting for: what kind, and which one (an address, a tag), for whoever looks into it. */
export type Waiting = { kind: "page" | "network" | "fonts" | "image" | "busy" | "transition" | "moving"; detail?: string };

/** A photo that did not come out, with its reason. waiting: what a page that never got ready was still missing. */
export class CameraFailure extends Error {
  constructor(
    readonly reason: FailureReason,
    message: string,
    readonly waiting: Waiting[] = [],
  ) {
    super(message);
  }
}

export interface BrowserPage {
  setViewport(v: Viewport): Promise<void>;
  // PLA-I82-2: timeoutMs waits longer than the usual 30 s (a retake on a slow copy).
  goto(url: string, timeoutMs?: number): Promise<Nav>;
  evaluate<T>(expression: string): Promise<T>;
  /** The photo, taken only once the page is ready (src/captures/camara/lista.ts); a page that never gets there throws
   *  CameraFailure "camera_not_ready" and there is no picture. downTo: how far down a whole page must reach, in CSS
   *  pixels, when what matters is below where a photo usually ends (PLA-I125-6). */
  screenshot(fullPage: boolean, timeoutMs?: number, downTo?: number): Promise<Buffer>;
  /** Waits until the page has nothing left to load, so it can be read, followed or acted on; the same rule as the photo
   *  without its two frames. Optional for fakes. */
  settle?(timeoutMs?: number): Promise<void>;
  /** What this page has been since the last goto. Optional for fakes. */
  proof?(): Proof;
  // PLA-I52-5: the session the page holds (El Probador's live copy signs the owner in with it). Optional for fakes.
  cookies?(): Promise<{ name: string; value: string }[]>;
  // PLA-346: the signed-in state of the page's site (its cookies, whole), to give to another browser of the same copy;
  // restore puts one back before the first page opens. watch notes the status of every answer the page gets until the
  // returned function is called without keep (a sign-in the app answers 429 is said so). Optional for fakes.
  session?(): Promise<SavedCookie[]>;
  restore?(cookies: SavedCookie[]): Promise<void>;
  watch?(): (keep?: boolean) => number[];
  /** PLA-398: what the same address says to a visitor with no session, in a window of its own: nothing this page holds is
   *  touched. Null when it did not open. Optional for fakes. */
  signedOut?<T>(url: string, expression: string, timeoutMs?: number): Promise<T | null>;
  /** Another window of this browser at size v, signed in as this one is, to photograph two sizes at once. The caller
   *  closes it. Optional for fakes. */
  beside?(v: Viewport): Promise<Browser>;
}
export interface Browser {
  page: BrowserPage;
  close(): Promise<void>;
}
export type LaunchBrowser = () => Promise<Browser>;

export const NAV_TIMEOUT_MS = 30_000;
/** How long a page may take to get ready once it has opened. */
export const READY_TIMEOUT_MS = 30_000;
