// PLA-I125-7: an address that names a card (?decision=<id>) ends on it. The card is brought into view when it is there,
// and again each time something around it changes size: a review is a short line until what it holds has been read, so
// the first look alone left the owner on another card. It is kept in its place, with no clock, until the owner moves
// the page: any wheel, touch, press or key, or a scroll nobody here made (a screen reader, a find in the page, a drag of
// the bar send none of those), and from then on nothing moves it.
import { useEffect, type RefObject } from "react";

const HIS = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/** Brings el into view and keeps it there until the owner takes over. Returns what lets go of it. */
export function llegar(el: HTMLElement, block: ScrollLogicalPosition): () => void {
  // What can move it: anything beside it, or beside what holds it, that grows, shrinks or appears.
  const around = () => {
    for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) for (const s of n.parentElement?.children ?? []) sizes.observe(s);
  };
  // Each box that scrolls it: where this left it, and the sizes it had then. Something that grows moves the page by
  // itself (the browser keeps what is being read in place); that comes with another size, and the observer follows it.
  let left: { box: Element; top: number; size: string }[] = [];
  const sizeOf = (b: Element) => `${b.scrollHeight}/${b.clientHeight}/${el.offsetHeight}`;
  const bring = () => {
    el.scrollIntoView({ block });
    left = [];
    for (let b = el.parentElement; b; b = b.parentElement) if (b.scrollHeight > b.clientHeight) left.push({ box: b, top: b.scrollTop, size: sizeOf(b) });
  };
  const scrolled = () => {
    if (left.some((x) => Math.abs(x.box.scrollTop - x.top) > 2) && left.every((x) => sizeOf(x.box) === x.size)) leave();
  };
  const sizes = new ResizeObserver(bring);
  const parts = new MutationObserver(around);
  for (let n = el.parentElement; n; n = n.parentElement) parts.observe(n, { childList: true });
  const leave = () => {
    sizes.disconnect();
    parts.disconnect();
    for (const e of HIS) window.removeEventListener(e, leave, true);
    window.removeEventListener("scroll", scrolled, true);
  };
  for (const e of HIS) window.addEventListener(e, leave, { capture: true, passive: true });
  window.addEventListener("scroll", scrolled, { capture: true, passive: true });
  bring();
  around();
  return leave;
}

/** selector: the card, inside box; null while it is not on the page. first: done once, when it is reached (the focus). */
export function useLlegar(box: RefObject<HTMLElement | null>, selector: string | null, block: ScrollLogicalPosition, first: (el: HTMLElement) => void): void {
  useEffect(() => {
    const el = selector ? box.current?.querySelector<HTMLElement>(selector) : null;
    if (!el) return;
    first(el);
    return llegar(el, block);
  }, [selector, block]);
}
