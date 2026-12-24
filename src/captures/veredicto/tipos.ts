// PLA-I125-3: the words of the verdict. What was asked (one list per initiative, the same every round), what each asked
// thing turned out to be on the page, and what is wrong with it.
import type { Escalera } from "../escalera.js";
import type { FotoCambio } from "../proof.js";
import type { FailureReason } from "../reasons.js";
import type { Box, PageRead } from "./pagina.js";
import type { Vuelta } from "./vuelta.js";

/** One thing the owner asked for. key never changes once stored, so every round tests the same list. */
export type Asked = {
  key: string;
  /** The ticket that delivers it. */
  step: string;
  /** What it is called, as the plan calls it. */
  name: string;
  /** The plan's own sentence about it. */
  words: string;
  /** The name is one the page shows («…» in the plan, or named in its steps to try it): not finding it means missing.
   *  Otherwise the name is only the step's title, and it is found by its selector. */
  visible: boolean;
  /** The part the step's own sample points at, when it is this thing's and nobody else's. */
  selector: string | null;
  /** Texts the plan says the page shows. */
  promises: string[];
  /** The Done when items of the step that say no more than that this is there. */
  checks: number[];
};

/** there: Plania located it on a page it opened. half, missing: the page shows what is wrong. unsure: nothing on any page
 *  says one or the other, so it counts neither as right nor as wrong and closes no Done when item (PLA-I125-7). */
export const STATES = ["there", "half", "missing", "unsure"] as const;
export type State = (typeof STATES)[number];
/** Why a thing could not be checked. not_named: the plan gives neither a name the page shows nor one part to look at.
 *  no_page: the plan names no page of its step to open. not_opened: its page did not open and nothing names the
 *  change as why, which does not say that it is not (PLA-398). The screen says it (ui/src/lib/resultado.ts). */
export type Unsure = { reason: "not_named" | "no_page" | "not_opened"; /** Whose turn it is: only a person can look for it. */ owner: "you" };
export const FINDING_KINDS = ["missing", "unopened", "disagree", "repeated", "leftover", "covered", "overlap"] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

/** Something wrong, as the page showed it. Its sentence is written from the page, never by the reviewer. */
export type Finding = {
  kind: FindingKind;
  asked: string;
  sentence: string;
  /** What makes it the same finding on another size or in another proposal. */
  id: string;
  viewports: string[];
  still: string | null;
  part: Box | null;
  /** page: the mechanical checks saw it. reviewer: the reviewer proposed it and the page confirmed it. */
  by: "page" | "reviewer";
};

/** One page as it was photographed and read. */
export type Reading = { step: string; view: string; path: string; viewport: string; still: string | null; page: PageRead };

export type Shot = { still: string; part: Box | null };

export type Item = Pick<Asked, "key" | "step" | "name" | "words" | "checks"> & {
  state: State;
  /** One plain sentence of what is wrong; null when it is there. */
  sentence: string | null;
  findings: Finding[];
  /** Only with state unsure. */
  unsure?: Unsure;
  proof: Shot | null;
  /** PLA-I125-4: the same thing on each size it was photographed at, for the view of all the photos. A verdict stored
   *  before has none. */
  shots?: Shot[];
};

/** A page that could not be opened: whose failure it is comes with it (src/captures/reasons.ts). */
export type Unopened = { step: string; view: string; viewport: string; owner: string; reason?: FailureReason; error: string; still: string | null };
/** What one round read, kept beside the photos so a proposal is checked against exactly what was seen. */
export type Round = { commit: string; room: string; asked: Asked[]; readings: Reading[]; unopened: Unopened[] };

/** What a reviewer may propose: the kinds a page can confirm. The page decides (proponer.ts). Not missing: the page has
 *  already said by itself what it does not show, so a proposal of it could never add anything (PLA-I125-7). */
export const PROPOSAL_KINDS = ["disagree", "repeated", "leftover", "covered", "overlap"] as const;
export type Proposal = { asked: string; kind: (typeof PROPOSAL_KINDS)[number]; other?: string; text?: string; label?: string; viewport?: string };

/** pending: its run has not ended. ran: it reported. no_report: it ended without one. none: the project has no reviewer. */
export type ReviewerState = "pending" | "ran" | "no_report" | "none";

/** What close.verdict carries. */
export type Verdict = {
  commit: string;
  room: string | null;
  items: Item[];
  /** Proposals the page did not confirm: counted, never shown. */
  dropped: number;
  reviewer: ReviewerState;
  /** The photos of this round. */
  stills: string[];
  /** Why nothing could be tested; the items are empty then. */
  error: string | null;
  /** PLA-I125-6: the same, from the closed list: whose turn it is comes with it. */
  reason?: FailureReason;
};

/** What the final review's card reads (finalResult, src/captures/proof.ts). */
export type ResultFinding = { kind: FindingKind; sentence: string; viewports: string[]; photo: FotoCambio | null };
export type ResultItem = { key: string; step: string; name: string; words: string; state: State; sentence: string | null; unsure: Unsure | null; photo: FotoCambio | null; /** One per size, the computer's first. */ photos: FotoCambio[]; findings: ResultFinding[] };
export type Result = {
  key: string;
  /** ready: the verdict of the version being looked at. failed: that version could not be tested (error says why).
   *  waiting: nobody has tested it yet; count is all zeros and items is empty. */
  state: "ready" | "failed" | "waiting";
  /** The version being looked at: the head of the initiative's branch. */
  commit: string | null;
  /** When it was tested; null while waiting. */
  at: string | null;
  /** The room it was tested in, and the version that room holds (always commit). open: the owner can still enter it. */
  room: { id: string; commit: string; open: boolean } | null;
  count: { total: number; there: number; half: number; missing: number; unsure: number };
  items: ResultItem[];
  reviewer: ReviewerState | null;
  dropped: number;
  error: string | null;
  /** PLA-I125-6: which proof this is, and why there is none better. */
  proof: Escalera;
  /** PLA-I125-6: what changed since the owner last answered; null on a first review. */
  round: Vuelta | null;
};
