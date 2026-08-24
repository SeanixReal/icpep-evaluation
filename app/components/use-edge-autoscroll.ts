"use client";

import { useEffect, useRef } from "react";

/**
 * Keeps the list moving while a row is carried towards a position off screen.
 *
 * A drag handle sets `touch-action: none`, because otherwise the browser reads
 * the first downward millimetre as a scroll and cancels the drag. The cost is
 * that the list cannot scroll either while a finger is down: whatever was on
 * screen when the drag started is the whole of what can be dropped onto.
 *
 * On a desktop that is a detail. On a phone it is the feature not working. A
 * club-wide person's card is over 230px tall once the name, the position, the
 * account state and the controls have stacked, so a 375px screen holds about
 * three of them -- and a chapter has eight officers. "Drag the handle to move
 * someone" could reach a neighbour and nothing else, which is indistinguishable
 * from a handle that does nothing.
 *
 * So the drag scrolls the list itself: while the pointer rests inside a band at
 * the top or bottom edge, the list moves under it, faster the further in it
 * goes, and stops once the list has nothing left to bring into view.
 */

/** How deep the pointer has to be before the list moves, and how fast it goes. */
const BAND = 96;
const MAX_SPEED = 18;
/**
 * The chrome that floats over the list at each edge -- the sticky top bar and
 * the fixed bottom bar, measured at 65px and 70px on a phone. Scrolling begins
 * before the pointer reaches them, and the list is not carried past them, so
 * the row being aimed at never comes to rest underneath one.
 */
const TOP_INSET = 56;
const BOTTOM_INSET = 72;

/**
 * The row under a point, looked for *through* whatever is painted over it.
 *
 * `elementFromPoint` returns only the topmost element, which at the bottom of a
 * phone screen is the fixed navigation bar -- so a finger held in the very band
 * that triggers the auto-scroll reported "no row here" and the drop was lost.
 * The plural form returns the whole stack at that point, and the row is still
 * in it, underneath the bar.
 */
export function rowAtPoint(clientX: number, clientY: number, selector: string): HTMLElement | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    const row = el.closest<HTMLElement>(selector);
    if (row) return row;
  }
  return null;
}

type Scroller = HTMLElement | Window;

function scrollableAncestor(node: Element | null): Scroller {
  for (let el = node; el; el = el.parentElement) {
    const style = getComputedStyle(el);
    const scrolls = /^(auto|scroll|overlay)$/.test(style.overflowY);
    if (scrolls && el.scrollHeight > el.clientHeight) return el as HTMLElement;
  }
  return window;
}

function scrollBy(target: Scroller, delta: number) {
  if (target === window) window.scrollBy(0, delta);
  else (target as HTMLElement).scrollTop += delta;
}

/**
 * `onPoint` is the drag's own hit test: it answers "which row is under here".
 * It runs again on every scrolled frame, because the rows move under a finger
 * that is holding still -- without that, the list slides past but the drop
 * target stays whatever it was when the pointer last moved.
 */
export function useEdgeAutoScroll(onPoint: (clientX: number, clientY: number) => void) {
  const point = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef<number | null>(null);
  const scroller = useRef<Scroller>(window);
  const list = useRef<Element | null>(null);
  const handler = useRef(onPoint);
  // After every render rather than during it: the loop reads this from a
  // requestAnimationFrame callback, which is never render time.
  useEffect(() => { handler.current = onPoint; });

  const stop = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    point.current = null;
    list.current = null;
  };

  // A drag that ends because the component unmounted still has to let go of
  // the frame loop, or it keeps scrolling a list that is no longer there.
  useEffect(() => stop, []);

  /** A point outside the window has nothing under it at all. */
  const probeY = (y: number) => Math.min(Math.max(y, 0), window.innerHeight - 1);

  const step = () => {
    frame.current = null;
    const at = point.current;
    if (!at) return;

    const top = TOP_INSET + BAND;
    const bottom = window.innerHeight - BOTTOM_INSET - BAND;
    let delta = 0;
    if (at.y < top) delta = -Math.min(1, (top - at.y) / BAND) * MAX_SPEED;
    else if (at.y > bottom) delta = Math.min(1, (at.y - bottom) / BAND) * MAX_SPEED;

    // Only as far as the list goes. Without this, holding at the bottom edge
    // keeps scrolling once the last row has arrived and carries the whole page
    // away with it, so the drop lands on whatever panel happens to be passing.
    const bounds = list.current?.getBoundingClientRect();
    if (bounds) {
      if (delta > 0 && bounds.bottom <= window.innerHeight - BOTTOM_INSET) delta = 0;
      if (delta < 0 && bounds.top >= TOP_INSET) delta = 0;
    }

    if (delta !== 0) {
      scrollBy(scroller.current, delta);
      // The rows have moved; ask the drag what is under the finger now.
      handler.current(at.x, probeY(at.y));
    }
    frame.current = requestAnimationFrame(step);
  };

  /**
   * Called on pointerdown with the handle and the list it belongs to, to learn
   * which box this drag scrolls and how far it is allowed to take it.
   */
  const begin = (from: Element | null, within: Element | null) => {
    scroller.current = scrollableAncestor(from);
    list.current = within;
  };

  /** Every pointermove: probe where the finger is, then keep the loop alive. */
  const update = (clientX: number, clientY: number) => {
    point.current = { x: clientX, y: clientY };
    handler.current(clientX, probeY(clientY));
    if (frame.current === null) frame.current = requestAnimationFrame(step);
  };

  return { begin, update, stop };
}
