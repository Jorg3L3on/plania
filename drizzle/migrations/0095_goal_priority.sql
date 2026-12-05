-- ADR 0022 (docs/adr/0022-goal-priority.md): goal priority and project goals under several company goals.
-- Additive and idempotent: a second run changes nothing. goals.parent_id stays; the code keeps it equal to the first
-- company goal in goal_parents so an older build still reads a sound tree. A later migration drops it.
ALTER TABLE "goals" ADD COLUMN IF NOT EXISTS "priority" text DEFAULT 'normal' NOT NULL;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "goals" ADD CONSTRAINT "goals_priority_check" CHECK ("priority" in ('urgent', 'important', 'normal'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "goal_parents" (
  "goal_id" uuid NOT NULL REFERENCES "goals"("id") ON DELETE cascade,
  "parent_id" uuid NOT NULL REFERENCES "goals"("id") ON DELETE cascade,
  "position" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "goal_parents_pk" PRIMARY KEY ("goal_id", "parent_id"),
  CONSTRAINT "goal_parents_not_self" CHECK ("goal_id" <> "parent_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "goal_parents_parent_idx" ON "goal_parents" ("parent_id");
--> statement-breakpoint
-- Only a company goal is a parent. A project goal under a goal of its own project (data from before PLA-I46-4) keeps
-- its parent_id and gets no row here: it reads as a project goal with no company goal.
INSERT INTO "goal_parents" ("goal_id", "parent_id", "position")
SELECT g."id", g."parent_id", g."position"
FROM "goals" g
JOIN "goals" p ON p."id" = g."parent_id"
WHERE g."parent_id" IS NOT NULL AND p."project_id" IS NULL
ON CONFLICT DO NOTHING;
