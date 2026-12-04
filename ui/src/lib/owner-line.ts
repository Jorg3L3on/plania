// PLA-I86-7 (fork PLA-I3-17/18): a title or sentence as the owner reads it on the new screen: ticket keys and branch
// names taken out, spaces mended. Shared by Producto's map and the rest of the new screen. Pure, no "@/" imports.

const KEY = /\(?\b[A-Z][A-Z0-9]{1,9}-(?:IDEA|I)?\d+(?:-\d+)*\b\)?/g;
// A branch-looking token: a slash between lowercase parts, with a digit, hyphen or a known prefix.
const BRANCH = /(?:^|\s)\(?((?:jl|feat|feature|fix|hotfix|chore|plania|borrador|release|bugfix)\/[\w./-]+|[a-z0-9._-]*[-\d][a-z0-9._-]*\/[a-z0-9._/-]+)\)?(?=\s|$|[.,;:])/g;

/** A title or sentence as the owner reads it: ticket keys and branch names taken out, spaces mended. */
export function ownerLine(s: string | null | undefined): string {
  return (s ?? "")
    .replace(KEY, "")
    .replace(BRANCH, " ")
    .replace(/\s+([.,;:·])/g, "$1")
    .replace(/^[\s:·—–-]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
