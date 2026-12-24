// PLA-I125-3: how two texts are compared: by their words. A leaf.
/** The words alone: no accents, capitals or punctuation, so «Tú contra la crítica:» and «TU CONTRA LA CRITICA» match. */
export const flat = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}$%/]+/gu, " ")
    .trim();
