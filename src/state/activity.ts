// PLA-I83-5: event types that are not activity. The loop in shadow writes loop.diff rows into the events log for the
// owner's sessions to read with list_events; they are not something that happened in a project. The screen's feeds,
// activity bars, "last activity" times, get_resume's recent list and readiness's quiet check leave them out, so turning
// shadow on changes nothing the owner sees and no project looks busy because of it (pinned default: no screen words).
import { sql, type SQL } from "drizzle-orm";

export const LOOP_DIFF_EVENT = "loop.diff";
export const NOT_ACTIVITY = [LOOP_DIFF_EVENT] as const;

// SQL condition on an events type column: the row is activity.
export const isActivity = (typeCol: SQL | unknown): SQL => sql`${typeCol} not in (${sql.join(NOT_ACTIVITY.map((t) => sql`${t}`), sql`, `)})`;
