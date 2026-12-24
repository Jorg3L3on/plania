// PLA-I125-7: an address that names a card (?decision=<id>) ends on it. The card is brought into view when it is there,
// and again each time something around it changes size: a review is a short line until what it holds has been read, so
// the first look alone left the owner on another card. It is kept in its place, with no clock, until the owner moves
// the page: any wheel, touch, press or key, and from then on nothing moves it.
import { useEffect, type RefObject } from "react";

const HIS = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/** Brings el into view and keeps it there until the owner takes over. Returns what lets go of it. */
export function llegar(el: HTMLElement, block: ScrollLogicalPosition): () => void {
  // What can move it: anything beside it, or beside what holds it, that grows, shrinks or appears.
  const around = () => {
    for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) for (const s of n.parentElement?.children ?? []) sizes.observe(s);
  };
  const sizes = new ResizeObserver(() => el.scrollIntoView({ block }));
  const parts = new MutationObserver(around);
  for (let n = el.parentElement; n; n = n.parentElement) parts.observe(n, { childList: true });
  const leave = () => {
    sizes.disconnect();
    parts.disconnect();
    for (const e of HIS) window.removeEventListener(e, leave, true);
  };
  for (const e of HIS) window.addEventListener(e, leave, { capture: true, passive: true });
  el.scrollIntoView({ block });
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
