// PLA-I95: what a run receives. Pure checks (no database): the per-role tool lists and the log reader behind
// scripts/run-tools.ts.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ROLE_TOOLS, RUNNER_ROLES } from "../src/runner/limits.js";
import { roleOfLog, toolsByRole, toolsInLog } from "../src/runner/run-tools.js";
import { claudeArgs } from "../src/runner/runner.js";

const base = { prompt: "p", settingsPath: "s", mcpConfigPath: "m", systemPromptPath: null, maxTurns: 5, resume: null };

test("PLA-I95-3: every role has a built-in tool list, passed as --tools; none offers the never-called ones", () => {
  for (const role of RUNNER_ROLES) {
    const list = ROLE_TOOLS[role];
    for (const t of ["Bash", "Read", "ToolSearch", "Skill"]) assert.ok(list.includes(t), `${role}: ${t}`);
    for (const t of ["Workflow", "CronCreate", "NotebookEdit", "PushNotification", "RemoteTrigger", "ScheduleWakeup"]) assert.ok(!list.includes(t), `${role}: ${t}`);
    const args = claudeArgs({ ...base, tools: list });
    assert.equal(args[args.indexOf("--tools") + 1], list.join(","), role);
  }
  assert.ok(ROLE_TOOLS.research.includes("WebFetch") && ROLE_TOOLS.artist.includes("WebSearch"));
  assert.ok(!claudeArgs(base).includes("--tools"), "no list: the CLI's default set");
});

test("PLA-I95-3: the log reader names a log's role, counts real tools only, and lists what a role called that its list lacks", () => {
  assert.equal(roleOfLog("2026-12-11T05-53-45-216Z-taller-filmia-903d751a.jsonl"), "taller");
  assert.equal(roleOfLog("2026-12-11T05-53-45-216Z-po-zigzag-903d751a.jsonl"), "product-owner");
  assert.equal(roleOfLog("2026-12-11T05-53-45-216Z-morning-brief-ideas-903d751a.jsonl"), null);
  const line = (o: unknown) => JSON.stringify(o);
  const call = (name: string) => line({ type: "assistant", message: { content: [{ type: "tool_use", name, input: {} }] } });
  const log = [line({ type: "system", subtype: "init", tools: ["Task", "Bash", "Read", "mcp__plania__start"] }), call("Bash"), call("Bash"), call("Task"), call("WebFetch"), call("bash_placeholder"), call("StructuredOutput"), call("mcp__plania__start"), call("Workflow")].join("\n");
  const { offered, called } = toolsInLog(log);
  assert.deepEqual([...offered], ["Agent", "Bash", "Read"]);
  assert.equal(called.get("Bash"), 2);
  const dir = mkdtempSync(path.join(tmpdir(), "plania-i95-"));
  try {
    writeFileSync(path.join(dir, "2026-12-11T05-53-45-216Z-po-zigzag-0000abcd.jsonl"), log);
    const old = path.join(dir, "2026-10-01T05-53-45-216Z-po-zigzag-0000abce.jsonl");
    writeFileSync(old, call("CronCreate"));
    utimesSync(old, new Date("2026-10-01"), new Date("2026-10-01"));
    const [po] = toolsByRole(dir, new Date("2026-11-01"));
    assert.equal(po!.runs, 1);
    assert.deepEqual(po!.called, { Bash: 2, Agent: 1, WebFetch: 1, Workflow: 1 });
    // The product owner's list has no Agent, WebFetch or Workflow: each is named.
    assert.deepEqual(po!.missing, ["Agent", "WebFetch", "Workflow"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
