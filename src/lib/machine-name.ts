// Host names differ by spelling: the job reads os.hostname() ("laptop-de-ana.local"), an agent
// token may say "laptop-de-ana" or "LAPTOP-DE-ANA". Equal ignoring case and a ".local" suffix.
const normMachine = (m: string) => m.trim().toLowerCase().replace(/\.local$/, "").replace(/\s+/g, "-");
export const sameMachine = (a: string, b: string) => normMachine(a) === normMachine(b);
