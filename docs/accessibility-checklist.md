# Accessibility Checklist

Use this checklist for registration, sign-in, the member peer evaluation, and the
admin campaign/results views. It is an MVP acceptance aid aligned to WCAG 2.2
AA intent, not a substitute for testing with disabled users or assistive tech.

## Semantics and navigation

- [ ] One meaningful page heading (`h1`) and a logical heading hierarchy.
- [ ] Landmarks (`header`, `nav`, `main`, `footer`) have useful accessible names.
- [ ] A visible-on-focus “Skip to content” link is present.
- [ ] Keyboard users can reach every control in a logical order; no keyboard
  trap exists in dialogs, drawers, date/time controls, or menus.
- [ ] Focus is moved into a modal when it opens, trapped while open, and
  restored to the triggering control when it closes.
- [ ] Focus indicators have at least 3:1 contrast against adjacent light and
  dark surfaces and are not removed by CSS.
- [ ] Dynamic campaign changes (open, paused, closed, submit success/error) are
  announced with an appropriate `role="status"`/live region without stealing
  focus.

## Forms and errors

- [ ] Every input has a persistent `<label>` or equivalent accessible name.
- [ ] Required fields are marked in text and programmatically (`required` or
  equivalent), not only with color or an asterisk.
- [ ] Full name, email, class code, and password fields expose useful input
  purpose/autocomplete hints and suitable mobile keyboards.
- [ ] Password minimum length (six) and any future policy are stated before
  submission; no invented complexity checklist is shown for MVP.
- [ ] Validation errors identify the field, explain the fix, and are associated
  with `aria-describedby`; the first error receives focus when appropriate.
- [ ] Auth failures avoid account-enumerating detail while remaining actionable.
- [ ] A failed profile write after Auth signup offers retry/repair without
  forcing a second account.

## Evaluation workflow

- [ ] Every active target member is visible in a horizontally scrollable member
  strip; the strip has a programmatic label, active/completed state, and an
  explicit non-gesture route (Next/Previous or target list).
- [ ] A member sheet/table shows the target name/role and all ten criteria as
  rows; row headers and score values are available to screen readers.
- [ ] Opening a sheet explicitly initializes each criterion to integer 10 and
  exposes that state in text; a value changed back to 10 is not silently marked
  as untouched.
- [ ] Tapping a score opens a wheel-style picker with labelled values 1 through
  10 and a visible selected value. Provide a native `<select>` or +/- stepper
  fallback with the same integer range for keyboard/screen-reader users.
- [ ] The wheel/picker supports keyboard focus, Arrow/Home/End or equivalent
  navigation, Escape/close, and a clear commit/cancel action; it is not
  gesture-only and does not trap focus.
- [ ] Picker labels include target, criterion, current score, and scale bounds
  (for example, “Leadership / initiative, score 10 of 10”).
- [ ] Required unanswered/invalid rows are identified before submit; errors are
  summarized and linked to each criterion.
- [ ] Draft-save status and completed/current/remaining member progress are
  visible in text and do not rely on animation.
- [ ] Swipe/Next navigation saves the current member before moving and returns
  focus to the next member heading/sheet.
- [ ] Final review lists all target/criterion values, explicitly states that all
  values started at 10, and requires an acknowledgement before the one
  confidential submit.
- [ ] The campaign's scheduled/open/paused/closed state is text, not color
  alone, and includes timezone context.
- [ ] A stale-tab close or failed submit explains the state change and preserves
  any safe local draft state.
- [ ] Duplicate final-submit retries are idempotent and communicate the result
  without creating a second ballot.

## Admin views and privacy

- [ ] Admin-only controls are unavailable to voters through both UI and
  direct data requests; hidden buttons are not the security boundary.
- [ ] Class-code/campaign controls have descriptive labels, confirmation for
  destructive actions, and an audit-reason field where required.
- [ ] Aggregate suppression (`k=5` default) is announced in text when a result
  is hidden; no raw rows, names, emails, or UIDs appear in the DOM/export.
- [ ] Tables have captions/headers and a mobile alternative that preserves
  relationships between labels and values.
- [ ] Charts have a textual data table or summary; color is never the sole key.

## Visual, motion, and device support

- [ ] Text can zoom to 200% and reflow without loss of content/functionality.
- [ ] Touch targets are comfortably usable on a narrow phone viewport.
- [ ] Text/background and focus contrast meet the chosen WCAG AA thresholds;
  verify dark navy/electric blue/graphite brand treatments in every state.
- [ ] If glassmorphism is used, text, controls, and focus rings remain high
  contrast against every backdrop; a reduced-transparency/opaque fallback
  preserves all table, picker, and review information.
- [ ] Information is not conveyed by color alone; errors/successes also use
  text/icons with accessible names.
- [ ] Reduced-motion preferences disable nonessential animation and do not hide
  status changes.
- [ ] Reduced-transparency preferences or platform settings disable blur and
  translucency without removing borders, grouping, or control affordances.
- [ ] Portrait/landscape and keyboard-only use have been checked.

## Verification record

Record date, build/commit, browser/OS, assistive technology, tester, and known
issues here before launch:

| Date | Build | Surface | Method | Result/issues | Owner |
| --- | --- | --- | --- | --- | --- |
| _TBD_ | _TBD_ | Registration/evaluation/admin | Keyboard + screen reader + zoom | _TBD_ | _TBD_ |

## Related documents

- [`PRODUCT.md`](../PRODUCT.md) — accessibility and inclusion commitments.
- [`docs/admin-session-runbook.md`](admin-session-runbook.md) — operational
  checks for status messages and campaign transitions.
