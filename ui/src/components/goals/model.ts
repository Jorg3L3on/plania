// Screen shape of a goal. Same fields list_goals returns. Progress is Done tickets over every linked ticket.

export type GoalStatus = "active" | "done" | "dropped";

// ADR 0022: the owner's level, and the level the order uses (raised by an active company goal, named in priority_from).
export type GoalPriority = "urgent" | "important" | "normal";

export type GoalInitiative = { key: string; title: string; status: string };

export type Goal = {
  id: string;
  title: string;
  why: string;
  status: GoalStatus;
  priority: GoalPriority;
  effective_priority: GoalPriority;
  priority_from: { id: string; title: string } | null;
  target_on: string | null;
  position: number;
  project: string | null;
  parent_id: string | null;
  parent_ids: string[];
  progress: { done: number; total: number };
  initiatives: GoalInitiative[];
  children: Goal[];
};

export type GoalWrite = {
  project?: string | null;
  parent_id?: string | null;
  parent_ids?: string[];
  title?: string;
  why?: string;
  status?: string;
  priority?: GoalPriority;
  target_on?: string | null;
};
