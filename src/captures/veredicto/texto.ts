// PLA-I125-3: how two texts are compared: by their words. A leaf.
/** The words alone: no accents, capitals or punctuation, so «Tú contra la crítica:» and «TU CONTRA LA CRITICA» match. */
export const flat = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}$%/]+/gu, " ")
    .trim();

/** The page's own line where it says some words, as the page writes them; the whole line when they do not end on a word. */
export function asShown(texts: string[], wanted: string): string | null {
  const w = flat(wanted);
  const line = texts.find((t) => ` ${flat(t)} `.includes(` ${w} `));
  if (!line || !w) return null;
  const words = line.split(/\s+/);
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j <= words.length; j++) if (flat(words.slice(i, j).join(" ")) === w && flat(words[i]!)) return words.slice(i, j).join(" ");
  return line;
}

/** A sentence found this long in two parts is the same thing said twice; a shorter one may be two parts' own words. */
export const LONG = { chars: 25, words: 4 };
/** PLA-I125-7: what a reviewer is told «repeated» needs, in the tool and in the brief; kit/roles/qa.md says the same (a
 *  test holds them together). */
export const REPEATED_NEEDS = `a whole line of one of the two parts, copied, at least ${LONG.words} words and ${LONG.chars} characters`;

/** PLA-I125-7: a sentence with words read from a page, for text an agent reads. Whoever wrote the page wrote them, so they
 *  go between marks no page can close, on one line; the text around them says what the marks mean. */
export const fromPage = (s: string): string => `⟦${s.replace(/[⟦⟧]/g, "").replace(/\s+/g, " ").trim()}⟧`;
