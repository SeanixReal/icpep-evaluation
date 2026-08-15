"use client";

import Image from "next/image";
import { useCallback, useSyncExternalStore } from "react";
import { Icon } from "./icons";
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

export function Avatar({ name }: { name: string }) {
  return <span className="avatar" aria-hidden="true">{name.trim().slice(0, 1).toUpperCase() || "?"}</span>;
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
              <Icon name="group" size={15} />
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
          <div className="rail-user">
            <Avatar name={displayName || email} />
            <div>
              <strong>{displayName || "Member"}</strong>
              <span>{email}</span>
            </div>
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
 * Phone navigation. The sidebar still holds everything, but the four places
 * people actually move between are one thumb-reach away instead of behind a
 * menu button at the top of the screen.
 *
 * Scoring is disabled rather than hidden when no group is open: a tab that
 * appears and disappears as you navigate is harder to aim at than one that
 * stays put.
 */
export function BottomNav({
  view,
  canAdmin,
  hasActiveGroup,
  onGroups,
  onScoring,
  onAdmin,
  onMore,
}: {
  view: "dashboard" | "group" | "admin";
  canAdmin: boolean;
  hasActiveGroup: boolean;
  onGroups: () => void;
  onScoring: () => void;
  onAdmin: () => void;
  onMore: () => void;
}) {
  const tabs = [
    { id: "dashboard", label: "Groups", icon: "home" as const, action: onGroups, disabled: false },
    { id: "group", label: "Scoring", icon: "score" as const, action: onScoring, disabled: !hasActiveGroup },
    ...(canAdmin ? [{ id: "admin", label: "Admin", icon: "settings" as const, action: onAdmin, disabled: false }] : []),
    { id: "more", label: "More", icon: "dots" as const, action: onMore, disabled: false },
  ];

  return (
    <nav className="bottom-nav" aria-label="Sections">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          className="bottom-nav-item"
          type="button"
          disabled={tab.disabled}
          aria-current={tab.id === view ? "page" : undefined}
          onClick={tab.action}
        >
          <Icon name={tab.icon} size={20} />
          <span>{tab.label}</span>
          <span className="bottom-nav-dot" aria-hidden="true" />
        </button>
      ))}
    </nav>
  );
}

export function TopBar({ onMenu }: { onMenu: () => void }) {
  return (
    <div className="topbar">
      <span className="topbar-brand">
        <Image src="/brand/icpeplogo.jpg" alt="" width={28} height={28} />
        ICpEP
      </span>
      <button className="btn btn--ghost btn--sm" type="button" onClick={onMenu}>
        <Icon name="menu" size={18} />
        Menu
      </button>
    </div>
  );
}
