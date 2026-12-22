// PLA-385: whether a page's own code does nothing but send people to another address (a retired /x/[id]/edit). Such a
// screen has nothing to photograph and usually no link leads to it, so the photo pass never learned where it leads and
// kept asking for test data. Strict on purpose: a page that may draw something, answer not found or return early is not
// one, and neither is a file oxc cannot read.
import { parseSync } from "oxc-parser";
import { langOf, walk } from "./scan.js";

type Node = { type: string; [k: string]: unknown };
const isNode = (x: unknown): x is Node => !!x && typeof x === "object" && typeof (x as Node).type === "string";
const nameOf = (x: unknown): string | null => (isNode(x) && x.type === "Identifier" ? (x.name as string) : null);
const isFn = (x: unknown): x is Node => isNode(x) && ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"].includes(x.type);

/** The function the file exports by default: written in place, or a top-level one named there. */
function defaultFn(body: Node[]): Node | null {
  const exp = body.find((s) => s.type === "ExportDefaultDeclaration");
  if (!exp) return null;
  if (isFn(exp.declaration)) return exp.declaration;
  const name = nameOf(exp.declaration);
  if (!name) return null;
  for (const st of body) {
    if (st.type === "FunctionDeclaration" && nameOf(st.id) === name) return st;
    if (st.type === "VariableDeclaration") for (const d of st.declarations as Node[]) if (nameOf(d.id) === name && isFn(d.init)) return d.init;
  }
  return null;
}

export function onlyRedirects(file: string, text: string): boolean {
  let body: Node[];
  try {
    const r = parseSync(file, text, { lang: langOf(file), sourceType: "module" });
    if (r.errors.length) return false;
    body = (r.program as unknown as Node).body as Node[];
  } catch {
    return false;
  }
  // Next's own redirect, by the name the file gives it.
  const redirects = new Set<string>();
  for (const st of body) {
    if (st.type !== "ImportDeclaration" || (st.source as Node).value !== "next/navigation") continue;
    for (const sp of st.specifiers as Node[]) {
      const from = nameOf(sp.imported);
      if (from === "redirect" || from === "permanentRedirect") redirects.add(nameOf(sp.local)!);
    }
  }
  const fn = defaultFn(body);
  if (!redirects.size || !fn) return false;
  const block = fn.body as Node;
  const sends = (x: unknown): boolean => isNode(x) && x.type === "CallExpression" && redirects.has(nameOf(x.callee) ?? "");
  if (block.type !== "BlockStatement") return sends(block);
  // The redirect is a statement of the page itself, not inside an if, and nothing in the file gets out another way.
  const always = (block.body as Node[]).some((s) => (s.type === "ExpressionStatement" && sends(s.expression)) || (s.type === "ReturnStatement" && sends(s.argument)));
  let other = false;
  walk({ type: "Program", body }, (n) => {
    if (n.type.startsWith("JSX")) other = true;
    if (n.type === "ReturnStatement" && !sends(n.argument)) other = true;
    if (n.type === "CallExpression" && ["notFound", "forbidden", "unauthorized"].includes(nameOf(n.callee) ?? "")) other = true;
  });
  return always && !other;
}
