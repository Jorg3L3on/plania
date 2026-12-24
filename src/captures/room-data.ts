// PLA-I125-7: what a room's data started from, and whether somebody has used the app on it since. A room keeps both in
// one field (capture_rooms.data): the fingerprint, and a mark once the live app has run there, because from then on its
// rows are whatever the owner left in them and Plania's own test does not read them as the version's.
const MARK = "+used";
export const usedData = (data: string | null): string => `${startedFrom(data) ?? ""}${MARK}`;
export const isUsed = (data: string | null | undefined): boolean => !!data?.endsWith(MARK);
export const startedFrom = (data: string | null | undefined): string | null => data?.replace(MARK, "") || null;
