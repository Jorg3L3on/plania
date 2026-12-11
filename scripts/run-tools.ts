// PLA-I95-3: pnpm run-tools [days] — the built-in tools each role called in the run logs of the last days (default
// 30), and any its --tools list (ROLE_TOOLS) lacks. Exit 1 when a role called a tool its list does not offer.
import { defaultRunLogDir } from "../src/lib/run-dirs.js";
import { toolsByRole } from "../src/runner/run-tools.js";

const days = Number(process.argv[2] ?? 30);
const rows = toolsByRole(defaultRunLogDir(process.env), new Date(Date.now() - days * 86_400_000));
for (const r of rows) console.log(`${r.role} (${r.runs} runs): ${Object.entries(r.called).map(([t, n]) => `${t} ${n}`).join(", ") || "none"}${r.missing.length ? `  MISSING: ${r.missing.join(", ")}` : ""}`);
const missing = rows.filter((r) => r.missing.length);
console.log(missing.length ? `\n${missing.length} role(s) called a tool their list lacks.` : `\nNo role called a built-in tool its list lacks (${days} days).`);
process.exit(missing.length ? 1 : 0);
