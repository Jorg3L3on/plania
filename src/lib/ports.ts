// PLA-I125-6: ports Plania has just handed out. Between «this port is free» and the app listening on it there is a gap
// of seconds, and two copies starting together were given the same one: the second died at start. A port given is held
// here until its app answers (letGo) or the time is up, and whoever looks for one passes over it.
const HOLD_MS = 90_000;
const held = new Map<number, number>();

export const portHeld = (port: number, now = Date.now()): boolean => {
  const until = held.get(port);
  if (until === undefined) return false;
  if (until > now) return true;
  held.delete(port);
  return false;
};
export const holdPort = (port: number, now = Date.now()): void => void held.set(port, now + HOLD_MS);
/** Its app is listening, or never will. */
export const letGoPort = (port: number | null | undefined): void => {
  if (port) held.delete(port);
};

let turn: Promise<unknown> = Promise.resolve();
/** Looks for a port one at a time, and holds the one it finds before the next one looks. */
export function givePort<T extends number | null>(find: () => Promise<T>): Promise<T> {
  const mine = turn.then(async () => {
    const port = await find();
    if (port) holdPort(port);
    return port;
  });
  turn = mine.catch(() => null);
  return mine;
}
