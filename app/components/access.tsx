"use client";

import Image from "next/image";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Icon } from "./icons";
import { useModalDialog } from "./use-modal-dialog";

/**
 * Messenger, Instagram and similar in-app browsers can partition the storage
 * Google sign-in needs, which surfaces as "Unable to process request due to
 * missing initial state".
 *
 * This used to be announced before the attempt, on the assumption that it
 * always fails there. It does not: the block was never universal and these
 * browsers have changed, so the warning was turning people away from a
 * sign-in that would have worked. The detection is kept only to word the
 * error when an attempt actually fails -- guidance earned by a failure rather
 * than predicted before one.
 */
const IN_APP_AGENTS = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Twitter|WebView/i;

/** The user agent is an external, client-only fact, so the server sees false. */
const subscribeNothing = () => () => {};

function isInAppBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return IN_APP_AGENTS.test(navigator.userAgent);
}

/**
 * The in-app browsers that actually break sign-in.
 *
 * Messenger on Android runs a WebView with partitioned storage, which is
 * where "missing initial state" comes from. The same app on iOS is fine --
 * reported working, and consistent with iOS in-app browsers keeping the
 * storage Google needs. Warning both would tell half of them their sign-in
 * is broken while they are completing it.
 */
function blocksGoogleSignIn(): boolean {
  if (typeof navigator === "undefined") return false;
  return IN_APP_AGENTS.test(navigator.userAgent) && /Android/i.test(navigator.userAgent);
}

export function AccessView({
  onGoogle,
  busy,
  error,
}: {
  onGoogle: () => void;
  busy: boolean;
  error: string;
}) {
  const inApp = useSyncExternalStore(subscribeNothing, isInAppBrowser, () => false);
  const blocked = useSyncExternalStore(subscribeNothing, blocksGoogleSignIn, () => false);
  const [copied, setCopied] = useState(false);
  const copyLink = () => {
    // Pasting the address into a real browser is the whole escape route, and
    // an in-app browser's address bar is usually not selectable.
    void navigator.clipboard.writeText(window.location.href).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <main className="access" id="main-content">
      <div className="access-card">
        <div className="access-brand">
          {/* Supplied club artwork is a local static identity asset. */}
          <Image src="/brand/icpeplogo.jpg" alt="" width={36} height={36} priority />
          <span>
            <strong>ICpEP</strong>
            <span>Member evaluation</span>
          </span>
        </div>
        {/* Both states ship in the markup, and the pre-paint script in the
            layout decides which one is visible before anything is drawn.
            React cannot make that call in time: hydration renders with the
            server snapshot, so a browser holding a session still painted the
            door once before the client snapshot swapped it. */}
        <div className="access-door">
          <h1>Sign in to score your group.</h1>
          {error ? (
            <p className="notice notice--error" role="alert">
              {error}
              {inApp ? (
                <> Tap the ⋯ menu and choose &ldquo;Open in browser&rdquo;, then sign in there.</>
              ) : null}
            </p>
          ) : null}
          {/* Said before the attempt, not after it.
              When this fails in Messenger, it fails on Google's own handler
              page -- "missing initial state", at a firebaseapp.com address --
              and by then the person is on a screen this app does not own and
              cannot explain anything on. The warning has to arrive while they
              are still here.
              It does not block the attempt: these browsers do sometimes
              complete sign-in, and refusing to try would be its own wrong
              answer. It offers the way out instead. */}
          {blocked ? (
            <div className="notice notice--warn" role="status" style={{ marginTop: 18 }}>
              <p>
                This is an in-app browser, which usually blocks Google sign-in. Open this page in
                your own browser: tap ⋯ and choose &ldquo;Open in browser&rdquo;.
              </p>
              <button className="btn btn--sm" type="button" style={{ marginTop: 10 }} onClick={copyLink}>
                {copied ? "Link copied" : "Copy link"}
              </button>
            </div>
          ) : null}
          <button className="google-btn" type="button" onClick={onGoogle} disabled={busy}>
            <Image src="/brand/google-g-logo.png" alt="" width={18} height={18} />
            {busy ? "Opening Google…" : "Continue with Google"}
          </button>
        </div>
        <p className="access-restoring notice notice--info" role="status">Signing you back in…</p>
      </div>
    </main>
  );
}

/**
 * Shown while a remembered session is being restored.
 *
 * Sign-in used to fill this gap, because "still resolving" and "signed out"
 * rendered the same screen. A returning member was told to sign in every time
 * they reloaded, for as long as Firebase took to answer.
 */
export function RestoringView() {
  return (
    <main className="access" id="main-content">
      <div className="access-card">
        <div className="access-brand">
          {/* Supplied club artwork is a local static identity asset. */}
          <Image src="/brand/icpeplogo.jpg" alt="" width={36} height={36} priority />
          <span>
            <strong>ICpEP</strong>
            <span>Member evaluation</span>
          </span>
        </div>
        <p className="notice notice--info" role="status">Signing you back in…</p>
      </div>
    </main>
  );
}

/**
 * The first thing a new account is asked, before anything else.
 *
 * A name used to arrive as a side effect of joining a group, so anyone who
 * signed in without a code had no way to identify themselves and no way
 * forward. Naming yourself is its own step now, and a required one: every
 * roster, every score sheet and every result reads by name, so an account
 * without one cannot take part.
 */
export function NameYourselfView({
  email,
  busy,
  error,
  onSave,
  onSignOut,
}: {
  email: string;
  busy: boolean;
  error: string;
  onSave: (fullName: string) => void;
  onSignOut: () => void;
}) {
  const [fullName, setFullName] = useState("");
  const [saveAttempted, setSaveAttempted] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // An error that exists before this form has ever been submitted came from
  // loading the signed-in account. "Could not read the profile" is not the
  // same as "this account has no profile": never invite a write based on a
  // failed read. Once the person has actually tried to save a name, errors
  // belong to that attempt and the editable form stays in place.
  if (error && !saveAttempted) {
    return (
      <main className="access" id="main-content">
        <div className="access-card">
          <div className="access-brand">
            <Image src="/brand/icpeplogo.jpg" alt="" width={36} height={36} priority />
            <span>
              <strong>ICpEP</strong>
              <span>Member evaluation</span>
            </span>
          </div>
          <h1>Couldn&apos;t load your account</h1>
          <p className="notice notice--error" role="alert">
            Your account data didn&apos;t load. Check your internet connection, then reload this page.
          </p>
          <button
            className="btn btn--primary btn--block"
            type="button"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
          <div className="access-foot">
            <span>{email}</span>
            <button className="link-quiet" type="button" onClick={onSignOut}>Sign out</button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="access" id="main-content">
      <div className="access-card">
        <div className="access-brand">
          {/* Supplied club artwork is a local static identity asset. */}
          <Image src="/brand/icpeplogo.jpg" alt="" width={36} height={36} priority />
          <span>
            <strong>ICpEP</strong>
            <span>Member evaluation</span>
          </span>
        </div>
        <h1>What&apos;s your name?</h1>
        <p>This is how you appear on your group&apos;s roster and score sheets.</p>
        {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
        <form
          style={{ display: "grid", gap: 14, marginTop: 22 }}
          onSubmit={(event) => {
            event.preventDefault();
            setSaveAttempted(true);
            onSave(fullName);
          }}
        >
          <label className="field">
            <span>Your full name</span>
            <input
              ref={inputRef}
              className="input"
              required
              minLength={3}
              maxLength={120}
              autoComplete="name"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Jamie Dela Cruz"
            />
            <small>First and last name.</small>
          </label>
          <button className="btn btn--primary btn--block" type="submit" disabled={busy}>
            {busy ? "Saving…" : "Continue"}
          </button>
        </form>
        <div className="access-foot">
          <span>{email}</span>
          <button className="link-quiet" type="button" onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </main>
  );
}

/**
 * Entering a code is the job almost everyone has. Creating a group is the
 * exception behind a link, so a new member is never asked to invent one.
 */
export function JoinGroupDialog({
  needsName,
  initialJoinCode = "",
  busy,
  error,
  onClose,
  onJoin,
  onCreate,
}: {
  needsName: boolean;
  initialJoinCode?: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onJoin: (values: { fullName: string; joinCode: string }) => void;
  onCreate: (values: { fullName: string; groupName: string; visibility: "public" | "code" }) => void;
}) {
  const [mode, setMode] = useState<"join" | "create">("join");
  const [fullName, setFullName] = useState("");
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [usingInvite, setUsingInvite] = useState(Boolean(initialJoinCode));
  const [groupName, setGroupName] = useState("");
  const [publicGroup, setPublicGroup] = useState(false);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const joinCodeRef = useRef<HTMLInputElement>(null);
  const primaryActionRef = useRef<HTMLButtonElement>(null);
  const creating = mode === "create";
  const inviteReady = !creating && usingInvite;
  const dialogRef = useModalDialog<HTMLDivElement>({
    onClose,
    initialFocus: inviteReady && !needsName ? primaryActionRef : firstFieldRef,
  });

  // The hook places focus once, on open. Switching between joining and creating
  // swaps which fields are on screen, so focus follows the form that replaced it.
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current) {
      opened.current = true;
      return;
    }
    if (inviteReady && !needsName) primaryActionRef.current?.focus();
    else firstFieldRef.current?.focus();
  }, [inviteReady, mode, needsName]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creating) onCreate({ fullName, groupName, visibility: publicGroup ? "public" : "code" });
    else onJoin({ fullName, joinCode });
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog" role="dialog" aria-modal="true" aria-labelledby="join-title">
        <div className="dialog-head">
          <div>
            <h2 id="join-title">{creating ? "Create a group" : "Join a group"}</h2>
            {creating ? <p>You lead it and share the code.</p> : null}
          </div>
          <button className="btn btn--ghost btn--sm" type="button" onClick={onClose} aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="dialog-body">
            {error ? <p className="notice notice--error" role="alert">{error}</p> : null}
            {needsName ? (
              <label className="field">
                <span>Your full name</span>
                <input
                  ref={creating ? undefined : firstFieldRef}
                  className="input"
                  required
                  minLength={3}
                  maxLength={120}
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Jamie Dela Cruz"
                />
                <small>First and last name.</small>
              </label>
            ) : null}
            {creating ? (
              <>
                <label className="field">
                  <span>Group name</span>
                  <input
                    ref={firstFieldRef}
                    className="input"
                    required
                    maxLength={120}
                    value={groupName}
                    onChange={(event) => setGroupName(event.target.value)}
                    placeholder="Research and Development Committee"
                  />
                </label>
                {/* A code is a private invitation; public is a noticeboard.
                    The code still exists either way -- this only decides
                    whether people can find the group without being sent
                    one. */}
                <label className="check-inline" style={{ marginTop: 12 }}>
                  <input
                    type="checkbox"
                    checked={publicGroup}
                    onChange={(event) => setPublicGroup(event.target.checked)}
                  />
                  <span>Public group. Anyone can find and join it.</span>
                </label>
              </>
            ) : inviteReady ? (
              <div className="invite-ready" role="status">
                <span className="invite-ready-mark" aria-hidden="true"><Icon name="link" size={18} /></span>
                <span>
                  <strong>Invite link ready</strong>
                  <small>No code to type.</small>
                </span>
                <button
                  className="link-quiet"
                  type="button"
                  onClick={() => {
                    setUsingInvite(false);
                    setJoinCode("");
                    window.requestAnimationFrame(() => joinCodeRef.current?.focus());
                  }}
                >
                  Use a different code
                </button>
              </div>
            ) : (
              <label className="field">
                <span>Group code</span>
                <input
                  ref={(element) => {
                    joinCodeRef.current = element;
                    if (!needsName) firstFieldRef.current = element;
                  }}
                  className="input input--code"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  value={joinCode}
                  onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                  placeholder="ABCD-2345"
                />
              </label>
            )}
            <button
              className="link-quiet"
              type="button"
              style={{ justifySelf: "start" }}
              onClick={() => setMode(creating ? "join" : "create")}
            >
              {creating ? "Have a code? Join a group" : "No code? Create a group"}
            </button>
          </div>
          <div className="dialog-foot">
            <button className="btn" type="button" onClick={onClose}>Cancel</button>
            <button ref={primaryActionRef} className="btn btn--primary" type="submit" disabled={busy}>
              {busy ? (creating ? "Creating…" : "Joining…") : creating ? "Create group" : "Join group"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ShareInviteDialog({
  groupName,
  joinCode,
  inviteUrl,
  onClose,
}: {
  groupName: string;
  joinCode: string;
  inviteUrl: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState<"link" | "code" | "">("");
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useModalDialog<HTMLDivElement>({ onClose, initialFocus: closeRef });

  const copy = async (value: string, kind: "link" | "code") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
    } catch {
      setCopied("");
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog" role="dialog" aria-modal="true" aria-labelledby="share-invite-title">
        <div className="dialog-head">
          <div>
            <h2 id="share-invite-title">{groupName} is ready</h2>
            <p>Share the link with members. The code remains available as a fallback.</p>
          </div>
        </div>
        <div className="dialog-body">
          <label className="field">
            <span>Invite link</span>
            <input className="input" value={inviteUrl} readOnly onFocus={(event) => event.currentTarget.select()} />
          </label>
          <button className="btn btn--primary btn--block" type="button" onClick={() => void copy(inviteUrl, "link")}>
            <Icon name="link" size={16} />{copied === "link" ? "Invite link copied" : "Copy invite link"}
          </button>
          <div className="code-row">
            <code className="code">{joinCode}</code>
            <button className="btn" type="button" onClick={() => void copy(joinCode, "code")}>
              <Icon name="copy" size={14} />{copied === "code" ? "Code copied" : "Copy code"}
            </button>
          </div>
        </div>
        <div className="dialog-foot">
          <button ref={closeRef} className="btn btn--primary" type="button" onClick={onClose}>Open group</button>
        </div>
      </div>
    </div>
  );
}
