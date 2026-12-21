/**
 * LightSnapshot contract: everything Plania local is allowed to send to Light.
 *
 * This is the ORIGINAL (Plania Light, phase 1). Light (the plania-live repo) keeps a COPY at
 * src/contract/light-contract.ts with the same SCHEMA_VERSION and shape: once both sides are live, a change here means
 * bumping SCHEMA_VERSION and updating that copy. Every schema is `.strict()`: one extra field
 * fails validation on both sides, so nothing outside this list can leave the Mac by accident.
 * Built by src/light/snapshot.ts; sent by src/jobs/light-sync.ts.
 */
import { z } from "zod";

// PLA-366: v2 adds next_beat_by. v3 adds key, since and about to each Te toca item.
export const SCHEMA_VERSION = 3;

const TITLE_MAX = 200;
const LINE_MAX = 200;

const isoDate = z.iso.datetime({ offset: true });
/**
 * Plania keys (src/mcp/keys.ts): FIL-57 (a ticket), FIL-I3 (an initiative), FIL-I3-2 (its step), FIL-IDEA4 (an
 * idea). Light never stores Plania's internal UUIDs.
 */
const planiaKey = z.string().regex(/^[A-Z][A-Z0-9]{1,9}-(?:IDEA\d{1,6}|I\d{1,6}(?:-\d{1,6})?|\d{1,6})$/);
const title = z.string().min(1).max(TITLE_MAX);

export const RAIL_COLUMNS = [
  "idea",
  "research",
  "design",
  "plan",
  "list",
  "build",
  "review",
] as const;

export const IDEA_STAGES = ["idea", "research", "design", "planning", "ready"] as const;

export const initiativeSchema = z
  .object({
    key: planiaKey,
    title,
    status: z.string().max(40),
    next_action: z.string().max(LINE_MAX).nullable(),
    pr: z
      .object({
        number: z.number().int().positive(),
        state: z.enum(["open", "draft", "merged", "closed"]),
        url: z.url({ hostname: /^github\.com$/ }),
      })
      .strict()
      .nullable(),
    updated_at: isoDate,
  })
  .strict();

export const ideaSchema = z
  .object({
    key: planiaKey,
    title,
    stage: z.enum(IDEA_STAGES),
    from_light: z.boolean(),
    updated_at: isoDate,
  })
  .strict();

export const runningSchema = z
  .object({
    agent: z.string().min(1).max(60),
    role: z.string().max(40),
    task_key: planiaKey,
    since: isoDate,
  })
  .strict();

export const teTocaSchema = z
  .object({
    count: z.number().int().nonnegative(),
    items: z.array(
      z
        .object({
          // step: something the owner does himself (a step or an action Plania cannot do for him).
          kind: z.enum(["question", "plan", "delivery", "step"]),
          title,
          column: z.enum(RAIL_COLUMNS),
          // v3: the ticket or step it belongs to (FIL-57), when there is one.
          key: planiaKey.nullable(),
          // v3: since when it waits on the owner.
          since: isoDate.nullable(),
          // v3: that ticket's or step's own title, when it says something the item's title does not (a step's title
          // is the instruction an agent wrote; this is what the work is called).
          about: title.nullable(),
        })
        .strict(),
    ),
  })
  .strict();

const railColumnSchema = z
  .object({
    count: z.number().int().nonnegative(),
    in_progress: z.boolean(),
  })
  .strict();

export const railSchema = z
  .object({
    columns: z
      .object(
        Object.fromEntries(RAIL_COLUMNS.map((c) => [c, railColumnSchema])) as Record<
          (typeof RAIL_COLUMNS)[number],
          typeof railColumnSchema
        >,
      )
      .strict(),
    next_key: planiaKey.nullable(),
    paused: z.boolean(),
  })
  .strict();

export const projectDataSchema = z
  .object({
    initiatives: z.array(initiativeSchema),
    ideas: z.array(ideaSchema),
    running: z.array(runningSchema),
    te_toca: teTocaSchema,
    rail: railSchema,
  })
  .strict();

export const projectSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
    title,
    headline: z.string().max(LINE_MAX),
    paused: z.boolean(),
    changed_at: isoDate,
    data: projectDataSchema,
  })
  .strict();

export const activitySchema = z
  .object({
    project_slug: projectSchema.shape.slug,
    at: isoDate,
    kind: z.string().min(1).max(40),
    line: z.string().min(1).max(LINE_MAX),
  })
  .strict();

/**
 * What Plania did with ideas it picked up from Light in earlier syncs.
 * Light keeps handing an idea back until Plania acknowledges it as `received`,
 * so a lost sync response never loses an idea.
 */
export const ideaUpdateSchema = z
  .discriminatedUnion("status", [
    z.object({ id: z.uuid(), status: z.literal("received") }).strict(),
    z.object({ id: z.uuid(), status: z.literal("accepted"), plania_key: planiaKey }).strict(),
    z.object({ id: z.uuid(), status: z.literal("discarded") }).strict(),
  ]);

export const lightSnapshotSchema = z
  .object({
    schema_version: z.literal(SCHEMA_VERSION),
    plania_version: z.string().max(40),
    /** true for a heartbeat with no domain changes (every 30 s while Plania works, up to 60 min apart while idle). */
    heartbeat: z.boolean(),
    sent_at: isoDate,
    /**
     * The latest time the next send goes out, given the gap Plania chose (v2). Light warns that Plania went quiet
     * only once this has passed, plus a grace.
     */
    next_beat_by: isoDate,
    totals: z
      .object({
        in_review: z.number().int().nonnegative(),
        open: z.number().int().nonnegative(),
        done: z.number().int().nonnegative(),
      })
      .strict(),
    /** The two big lines on the home screen, already written by Plania. */
    headline: z
      .object({ primary: z.string().max(LINE_MAX), waiting: z.string().max(LINE_MAX) })
      .strict(),
    projects: z.array(projectSchema),
    activity: z.array(activitySchema).max(300),
    idea_updates: z.array(ideaUpdateSchema),
  })
  .strict();

export type LightSnapshot = z.infer<typeof lightSnapshotSchema>;
export type ProjectData = z.infer<typeof projectDataSchema>;

/** Ideas Light hands back in the /api/sync response. */
export const pendingIdeaSchema = z
  .object({
    id: z.uuid(),
    project_slug: projectSchema.shape.slug,
    text: z.string().min(1).max(2000),
    source: z.enum(["screen", "mcp"]),
    created_at: isoDate,
  })
  .strict();

export const syncResponseSchema = z
  .object({
    ok: z.literal(true),
    schema_version: z.literal(SCHEMA_VERSION),
    pending_ideas: z.array(pendingIdeaSchema),
  })
  .strict();

export type SyncResponse = z.infer<typeof syncResponseSchema>;
