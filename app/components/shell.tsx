"use client";

import Image from "next/image";
import { useCallback, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Icon } from "./icons";
import { InlineRename } from "./evaluate";
import { useModalDialog } from "./use-modal-dialog";
import type { GroupMembershipWithId } from "../../lib/types";

const THEME_KEY = "icpep-theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";
type Theme = "light" | "dark";

const themeListeners = new Set<() => void>();

function readTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    // Storage can be blocked; fall through to the system preference.
  }
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

function subscribeTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", listener);
  return () => {
    themeListeners.delete(listener);
    media.removeEventListener("change", listener);
  };
}

/**
 * The theme lives outside React: the document element carries it, storage
 * remembers it, and the system preference is the default until someone picks.
 */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "light" as Theme);

  const toggle = useCallback(() => {
    const next: Theme = readTheme() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      // A blocked storage write only costs the preference on the next visit.
    }
    for (const listener of themeListeners) listener();
  }, []);

  return [theme, toggle];
}

/**
 * First and last initial. One letter cannot tell two Seans apart, and a
 * chapter roster is exactly where that happens.
 */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const POINTER_QUERY = "(min-width: 901px) and (pointer: fine)";

function subscribePointer(listener: () => void): () => void {
  const media = window.matchMedia(POINTER_QUERY);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

/**
 * True for a wide screen driven by a mouse.
 *
 * A swipe track is a touch idiom. With a pointer it is a horizontal scroll
 * region you have to drag or nudge, which is slower and less precise than
 * simply typing the number you already have in mind.
 */
export function useFinePointer(): boolean {
  return useSyncExternalStore(
    subscribePointer,
    () => window.matchMedia(POINTER_QUERY).matches,
    () => false,
  );
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/**
 * True when this device has been asked for less motion.
 *
 * A plain function rather than a hook, because the only thing that consults it
 * is an imperative scroll: reading the query at the moment of the scroll is
 * always current and costs nothing, where subscribing would re-render a sheet
 * to change nothing it renders.
 *
 * It exists at all because the stylesheet cannot reach this. `scrollBy` takes
 * its behaviour as a JavaScript option, so no amount of `!important` in a
 * prefers-reduced-motion block will stop the strip gliding — which made the
 * largest movement on the screen the one thing that ignored the preference.
 */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export function Avatar({ name }: { name: string }) {
  return <span className="avatar" aria-hidden="true">{initials(name)}</span>;
}

export function Sidebar({
  open,
  onClose,
  displayName,
  email,
  groups,
  activeGroupId,
  view,
  canAdmin,
  onSelectGroup,
  onDashboard,
  onAdmin,
  onJoin,
  onSignOut,
  onRenameProfile,
  profileBusy,
}: {
  open: boolean;
  onClose: () => void;
  displayName: string;
  email: string;
  groups: readonly GroupMembershipWithId[];
  activeGroupId: string | null;
  view: "dashboard" | "group" | "admin";
  canAdmin: boolean;
  onSelectGroup: (groupId: string) => void;
  onDashboard: () => void;
  onAdmin: () => void;
  onJoin: () => void;
  onSignOut: () => void;
  onRenameProfile: (name: string) => void;
  profileBusy: boolean;
}) {
  const [theme, toggleTheme] = useTheme();
  return (
    <>
      {open ? <div className="rail-scrim" role="presentation" onClick={onClose} /> : null}
      <nav className="rail" data-open={open ? "true" : "false"} aria-label="Groups">
        <div className="rail-brand">
          {/* Supplied club artwork is a local static identity asset. */}
          <Image src="/brand/icpeplogo.jpg" alt="" className="rail-logo" width={32} height={32} priority />
          <span>
            <strong>ICpEP</strong>
            <span>Member evaluation</span>
          </span>
        </div>

        <button className="btn btn--primary btn--block" type="button" onClick={onJoin}>
          <Icon name="plus" size={16} />
          Join a group
        </button>

        <p className="rail-section">Your groups</p>
        <div className="rail-scroll">
          <button
            className="rail-item"
            type="button"
            aria-current={view === "dashboard" ? "page" : undefined}
            onClick={onDashboard}
          >
            <Icon name="group" size={16} />
            <span className="rail-item-label">All groups</span>
            <span className="rail-item-note">{groups.length}</span>
          </button>
          {groups.map((group) => (
            <button
              key={group.groupId}
              className="rail-item"
              type="button"
              aria-current={view === "group" && group.groupId === activeGroupId ? "page" : undefined}
              onClick={() => onSelectGroup(group.groupId)}
            >
              <span className="rail-tile" aria-hidden="true">{initials(group.groupName)}</span>
              <span className="rail-item-label">{group.groupName}</span>
            </button>
          ))}
          {groups.length === 0 ? <p className="rail-empty">No groups yet.</p> : null}
        </div>

        <div className="rail-foot">
          {canAdmin ? (
            <button
              className="rail-item"
              type="button"
              aria-current={view === "admin" ? "page" : undefined}
              onClick={onAdmin}
            >
              <Icon name="settings" size={16} />
              <span className="rail-item-label">Admin console</span>
            </button>
          ) : null}
          <button className="rail-item" type="button" onClick={toggleTheme}>
            <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
            <span className="rail-item-label">{theme === "dark" ? "Light mode" : "Dark mode"}</span>
          </button>
          {/* Renaming yourself belongs beside your name, not on the groups
              page next to "Join a group": one is who you are, the other is
              what you are looking at. */}
          <div className="rail-user">
            <Avatar name={displayName || email} />
            <div>
              <strong>{displayName || "Member"}</strong>
              <span>{email}</span>
            </div>
          </div>
          <div className="rail-user-actions">
            <InlineRename label="Full name" noun="your name" value={displayName} busy={profileBusy} onRename={onRenameProfile} />
          </div>
          <button className="rail-item" type="button" onClick={onSignOut}>
            <Icon name="arrow-right" size={16} />
            <span className="rail-item-label">Sign out</span>
          </button>
        </div>
      </nav>
    </>
  );
}

/**
 * Phone navigation. The sidebar still holds everything, but the places people
 * move between are one thumb-reach away instead of behind a menu button at
 * the top of the screen.
 *
 * Scoring is not a tab: it is where you land by opening a group, so a tab for
 * it was either a duplicate of Groups or a dead target with nothing open.
 */
export function BottomNav({
  view,
  canAdmin,
  onGroups,
  onAdmin,
  onMore,
}: {
  view: "dashboard" | "group" | "admin";
  canAdmin: boolean;
  onGroups: () => void;
  onAdmin: () => void;
  onMore: () => void;
}) {
  const tabs = [
    // An open group is still "Groups": the tab stays lit while scoring so the
    // bar never reads as though you have left the section you are in.
    { id: "dashboard", label: "Groups", icon: "home" as const, action: onGroups,
      active: view === "dashboard" || view === "group" },
    ...(canAdmin ? [{ id: "admin", label: "Admin", icon: "settings" as const, action: onAdmin,
      active: view === "admin" }] : []),
    { id: "menu", label: "Menu", icon: "menu" as const, action: onMore, active: false },
  ];

  return (
    <nav className="bottom-nav" aria-label="Sections">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          className="bottom-nav-item"
          type="button"
          aria-current={tab.active ? "page" : undefined}
          onClick={tab.action}
        >
          <Icon name={tab.icon} size={22} />
          <span>{tab.label}</span>
          <span className="bottom-nav-dot" aria-hidden="true" />
        </button>
      ))}
    </nav>
  );
}

/**
 * Brand, the theme control, and who you are signed in as.
 *
 * Still no second entrance to the drawer up here: that is one thumb-reach away
 * in the bottom bar, and a control at the far top corner would be the same
 * door twice and the harder one to reach. What is here is the pair that was
 * not reachable any other way -- the theme was two taps deep behind the menu,
 * and on a phone nothing said which account you were signed in as without
 * opening that menu to find out.
 *
 * The avatar is deliberately not a button, for the same reason the menu
 * control is not up here.
 */
/**
 * Your name, on its own, in a dialog.
 *
 * It is the one account detail that is anybody else's business: it is printed
 * on every roster and every score sheet, and a wrong one is what the whole
 * claim-a-placeholder flow exists to repair. Sign-out stays in the menu -- it
 * is rare, and it is one thumb-reach away down there.
 */
function RenameProfileDialog({
  displayName,
  busy,
  onRename,
  onClose,
}: {
  displayName: string;
  busy: boolean;
  onRename: (name: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(displayName);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useModalDialog<HTMLDivElement>({ onClose, busy, initialFocus: inputRef });
  const normalized = draft.trim().replace(/\s+/g, " ");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (normalized.length < 2 || normalized === displayName) return onClose();
    onRename(normalized);
    onClose();
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose();
    }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog" role="dialog" aria-modal="true" aria-labelledby="rename-profile-title">
        <div className="dialog-head">
          <div>
            <h2 id="rename-profile-title">Your name</h2>
            <p>This is how you appear on your group&apos;s roster and score sheets.</p>
          </div>
        </div>
        <form onSubmit={submit}>
          <div className="dialog-body">
            <label className="field">
              <span>Full name</span>
              <input
                ref={inputRef}
                className="input"
                value={draft}
                required
                minLength={3}
                maxLength={80}
                disabled={busy}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
          </div>
          <div className="dialog-foot">
            <button className="btn" type="button" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="btn btn--primary" type="submit" disabled={busy || normalized.length < 2}>
              {busy ? "Saving…" : "Save name"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function TopBar({
  displayName,
  email,
  onRenameProfile,
  profileBusy,
}: {
  displayName: string;
  email: string;
  onRenameProfile: (name: string) => void;
  profileBusy: boolean;
}) {
  const [theme, toggleTheme] = useTheme();
  const [renaming, setRenaming] = useState(false);
  const who = displayName || email;
  return (
    // The dialog is a sibling of the bar, not a child of it. The bar carries a
    // backdrop-filter, and a filtered ancestor becomes the containing block for
    // position:fixed descendants -- so nested inside, the dialog's full-screen
    // backdrop was confined to the 65px header and the form hung off the top.
    <>
    <div className="topbar">
      <span className="topbar-brand">
        <Image src="/brand/icpeplogo.jpg" alt="" width={28} height={28} />
        ICpEP
      </span>
      <span className="topbar-actions">
        <button
          className="topbar-btn"
          type="button"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} size={18} />
        </button>
        <button
          className="topbar-user"
          type="button"
          onClick={() => setRenaming(true)}
          aria-label={`Signed in as ${who}. Change your name.`}
        >
          <Avatar name={who} />
        </button>
      </span>
    </div>
    {renaming ? (
      <RenameProfileDialog
        displayName={displayName}
        busy={profileBusy}
        onRename={onRenameProfile}
        onClose={() => setRenaming(false)}
      />
    ) : null}
    </>
  );
}
