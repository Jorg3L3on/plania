// PLA-I125-5: the types of the live app and of a pin, for the pure logic (sala.ts, marcas-revision.ts) and the API client.
export type Marca = {
  vista: string;
  width: "desktop" | "phone";
  x: number;
  y: number;
  note: string;
  // PLA-I125-5: the step whose photo it is on; or, on the live app, everything known of the element.
  step?: string;
  route?: string;
  selector?: string;
  text?: string;
  box?: { x: number; y: number; w: number; h: number };
  viewport?: { w: number; h: number };
  account?: string;
  commit?: string;
  still?: string;
};

// PLA-I125-5: GET /api/projects/:slug/sala/:key (src/captures/sala-viva.ts leerSala). asked: what the owner asked for,
// each with where in the app it is (src/captures/pedidos-sala.ts).
export type SalaRead = {
  key: string;
  title: string;
  phase: "starting" | "running" | "failed" | "stopped";
  doing: "room" | "app" | "session" | null;
  reason: "camera_not_ready" | "camera_crashed" | "setup_failed" | "data_failed" | "page_error" | "page_not_found" | "login_required" | "wrong_address" | "change_broke_page" | null;
  owner: "camera" | "setup" | "data" | "change" | null;
  stopped: "left" | "idle" | "limit" | "closed" | "needed" | "other" | "ended" | null;
  commit: string | null;
  newer: boolean;
  local_url: string | null;
  tailnet_url: string | null;
  signed_in: boolean;
  user: string | null;
  asked: {
    id: string;
    title: string;
    sentence: string | null;
    places: { view: string; label: string; path: string; part: string | null; by_id: boolean; follow: string | null; steps: boolean }[];
    state: "ok" | "half" | "missing" | null;
  }[];
};
