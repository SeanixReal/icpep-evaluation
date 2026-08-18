"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * What every dialog in this app owes a keyboard.
 *
 * Each of the five dialogs used to hand-roll its own subset of this and no two
 * agreed: one focused its first field, one focused its close button, one did
 * nothing at all, and none of them stopped Tab walking out into the page
 * underneath — a page the screen reader had already been told to ignore via
 * aria-modal. Somebody claiming their name could tab straight into the roster
 * behind the scrim and never find their way back.
 *
 * So it lives in one place: focus moves in on open, cycles inside while open,
 * and goes back where it came from on close. Escape closes unless the dialog is
 * mid-write, because cancelling a request whose result you cannot see is worse
 * than waiting for it.
 */

const TABBABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex=\"-1\"])",
].join(",");

/** Rendered, enabled, and in the tab order — recomputed per keystroke, since
 *  buttons disable themselves mid-save and the trap has to follow. */
function tabbableWithin(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(TABBABLE)]
    .filter((element) => element.getClientRects().length > 0);
}

/**
 * Every open dialog, oldest first.
 *
 * They do stack: confirming a roster happens on top of the group being
 * managed. Both traps listen on the document, so without a stack the one
 * underneath sees focus land somewhere it does not contain and drags it back
 * out of the dialog the person is actually answering. Only the last one in
 * handles keys; the rest wait their turn.
 */
const openStack: HTMLElement[] = [];

function lockBackgroundScroll(): () => void {
  const body = document.body;
  if (openStack.length === 1) {
    const gutter = window.innerWidth - document.documentElement.clientWidth;
    body.dataset.scrollLockOverflow = body.style.overflow;
    body.dataset.scrollLockPadding = body.style.paddingRight;
    body.style.overflow = "hidden";
    // Desktop scrollbars take width with them when they go; without this the
    // whole page jumps left as the dialog opens.
    if (gutter > 0) body.style.paddingRight = `${gutter}px`;
  }
  return () => {
    if (openStack.length > 0) return;
    body.style.overflow = body.dataset.scrollLockOverflow ?? "";
    body.style.paddingRight = body.dataset.scrollLockPadding ?? "";
    delete body.dataset.scrollLockOverflow;
    delete body.dataset.scrollLockPadding;
  };
}

export function useModalDialog<T extends HTMLElement>({
  onClose,
  busy = false,
  initialFocus,
}: {
  /** Escape, and any other way out the dialog offers. */
  onClose: () => void;
  /** A write is in flight; the dialog refuses to close but still traps focus. */
  busy?: boolean;
  /** Where focus should land. Defaults to the first tabbable thing inside. */
  initialFocus?: RefObject<HTMLElement | null>;
}): RefObject<T | null> {
  const dialogRef = useRef<T | null>(null);
  // Read through refs so a caller passing a fresh closure every render does not
  // tear the trap down and rebuild it mid-interaction.
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  const initialFocusRef = useRef(initialFocus);

  // Declared before the trap below so it has already run when that mounts.
  useEffect(() => {
    onCloseRef.current = onClose;
    busyRef.current = busy;
    initialFocusRef.current = initialFocus;
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    openStack.push(dialog);
    const releaseScroll = lockBackgroundScroll();

    const focusFirst = () => {
      const explicit = initialFocusRef.current?.current;
      if (explicit) return explicit.focus();
      const [first] = tabbableWithin(dialog);
      // A dialog with nothing tabbable still has to hold focus, or the next Tab
      // starts from the document root and lands behind the scrim.
      if (first) first.focus();
      else dialog.focus();
    };
    // One frame late: the dialog has to be laid out before getClientRects can
    // tell a rendered control from a hidden one.
    const frame = requestAnimationFrame(focusFirst);

    const onKeyDown = (event: KeyboardEvent) => {
      // Anything but the topmost dialog is behind another one and must keep
      // its hands off both Escape and Tab until that one closes.
      if (openStack[openStack.length - 1] !== dialog) return;
      if (event.key === "Escape") {
        if (busyRef.current) return;
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const items = tabbableWithin(dialog);
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;

      // Clicking the backdrop drops focus to <body>; pull it back rather than
      // letting the next Tab resume behind the dialog.
      if (!dialog.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown, true);
      const index = openStack.lastIndexOf(dialog);
      if (index !== -1) openStack.splice(index, 1);
      releaseScroll();
      // Back to the control that opened this, so the keyboard resumes where it
      // left off instead of at the top of the page.
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
    // Open once, trap once. Every input this depends on is read through a ref
    // so a re-render cannot tear down the trap and bounce focus mid-typing.
  }, []);

  return dialogRef;
}
