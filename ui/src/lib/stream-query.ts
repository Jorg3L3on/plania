import { api } from "@/lib/api";
import { keepRead } from "@/lib/last-read";
import type { StreamSummary } from "@/lib/types";

// PLA-74: every project with its open ideas and tickets, slim (GET /api/projects?for=stream). The shell and Proyectos
// share this one query, so they share its function too: whichever asks, the last read is kept for the next load.
export const STREAM_QUERY = ["projects", "stream"] as const;
export const readStream = (): Promise<StreamSummary[]> =>
  api.projectsStream().then((data) => {
    keepRead("stream", data);
    return data;
  });
