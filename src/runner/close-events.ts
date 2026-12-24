// PLA-398: the names of the close's events, apart from what reads them: the version (src/captures/version.ts) needs the
// names, and what the close is due on (./close-ready.ts) needs the version.
export const CLOSE_EV = {
  started: "close.started",
  passed: "close.passed",
  failed: "close.failed",
  // PLA-I99-4: the checks and photos passed; the close waits for its one QA run (close.qa_queued names it).
  checked: "close.checked",
  qaQueued: "close.qa_queued",
  // On the step the close sent back.
  returned: "close.returned",
  // The machine's own retry, kept out of the history.
  retry: "close.retry",
  // The machine failed every try: recorded on the initiative, no card.
  error: "close.error",
} as const;
// The events that end one close: a delivery after the last of them asks for a new one.
export const ENDED = [CLOSE_EV.passed, CLOSE_EV.failed, CLOSE_EV.error] as const;
