---
name: ICpEP Member Evaluation
description: A quiet, dense workspace for scoring the people in your group once a semester.
colors:
  bg: "#f7f8fa"
  surface: "#ffffff"
  raised: "#f2f4f7"
  line: "#e2e6ec"
  line-strong: "#cdd4de"
  text: "#12151c"
  muted: "#5c6675"
  accent: "#1f5fd8"
  accent-hover: "#1a4fb5"
  accent-soft: "#e8f0fe"
  accent-text: "#ffffff"
  ok: "#14795a"
  ok-soft: "#e3f5ed"
  warn: "#9a5b06"
  warn-soft: "#fdf1dc"
  stop: "#b3303f"
  stop-soft: "#fdeaec"
  glass-fill: "rgba(255, 255, 255, 0.62)"
  glass-edge: "rgba(255, 255, 255, 0.7)"
  glass-sheen: "rgba(255, 255, 255, 0.9)"
  glass-glow: "rgba(31, 95, 216, 0.28)"
typography:
  display:
    fontFamily: "Archivo, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  secondary:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.45
  caption:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
  label:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.4
  micro:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "0.06em"
  nano:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.625rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.05em"
rounded:
  xs: "4px"
  sm: "8px"
  nested: "9px"
  option: "10px"
  md: "12px"
  nav-item: "13px"
  lg: "18px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "32px"
  xxxl: "48px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-text}"
    rounded: "{rounded.sm}"
    padding: "0 14px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "{colors.accent-text}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    padding: "0 14px"
    height: "44px"
  button-small:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    padding: "0 11px"
    height: "36px"
  score-option:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    rounded: "10px"
    height: "44px"
    width: "44px"
  score-option-selected:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-text}"
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
  dialog:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    width: "min(440px, 100%)"
  chip-open:
    backgroundColor: "{colors.ok-soft}"
    textColor: "{colors.ok}"
    rounded: "999px"
    padding: "3px 9px"
---

# Design System: ICpEP Member Evaluation

<!-- impeccable:design-schema 2 -->

## Overview

**Creative North Star: "The Quiet Workspace"**

A tool for a job people do once a semester and want to finish: join a group,
score the people in it, submit. The interface is a tool, not a presentation. It
refuses the marketing shell the old build wore — navy hero, glass panels, three
top-level tabs — because none of it helped anyone score a roster faster.

Neutral greys carry the whole surface, one blue accent does the work of action
and current-state, and nothing else is coloured except status. Content surfaces
are flat, separated by hairlines and spacing rather than shadows and blur. The
phone chrome is the exception and the only one: the bar the page scrolls under
is glass, because it is the single place in the product where something is
actually behind something else. Tables are the
primary content. Light and dark are equals, both authored from the same token
names, with a control in the sidebar and the system preference as the default.

Structurally: a persistent left rail lists the groups the member belongs to; the
main column is one group at a time, or the dashboard when none is chosen. Admin
is not a peer of the member's work — it is a link, shown only to accounts holding
the claim.

**Key Characteristics:**

- One typeface, one accent, hairline separation, no decorative depth
- Tables and dense rows over cards
- Both themes authored, neither an afterthought
- Scores are read as numbers, so numerals are tabular everywhere
- Nothing identifying in a URL, a log, or a results view

## Colors

A near-neutral grey field with a single blue doing all the work of action and
current-state; status colours appear only on status.

The frontmatter carries the light palette, which `:root` holds. The dark palette
is authored from the same token names under `prefers-color-scheme: dark`, and
`[data-theme]` on the root element lets the sidebar control override either. The
paired dark values live in `.impeccable/design.json` under `extensions.colorMeta`.

### Primary
- **Signal Blue** (`{colors.accent}`): the primary action, the current item in a
  list or strip, and the chosen score. Nothing else.
- **Signal Blue Wash** (`{colors.accent-soft}`): the quiet backing behind a
  current nav item or a selected row, where a full-strength fill would shout.

### Neutral
- **Page Grey** (`{colors.bg}`): the field everything sits on.
- **Card White** (`{colors.surface}`): panels, dialogs, table bodies, controls.
- **Sunk Grey** (`{colors.raised}`): a recessed step for read-only notes and hover.
- **Hairline** (`{colors.line}`): every separation in the product.
- **Hairline Strong** (`{colors.line-strong}`): the edge of an interactive control.
- **Ink** (`{colors.text}`) and **Half Ink** (`{colors.muted}`): body text and its
  supporting register; `muted` is a tinted grey, never a lightened black.

### Status
- **Running Green** (`{colors.ok}`), **Waiting Amber** (`{colors.warn}`),
  **Stopped Red** (`{colors.stop}`), each with a `-soft` companion for chip fills.

### Named Rules

**The One Blue Rule.** The accent means action, current, or chosen. If a thing is
none of those, it is grey. A screen with blue in four places has three too many.

**The Word Beside It Rule.** Status colour never travels alone. Every chip,
badge, and state carries the word as well as the hue, because the person reading
it may not see the hue.

## Typography

**Display, Body and Label Font:** Archivo (variable, loaded through `next/font`),
with a system stack behind it.

**Character:** One family carrying everything. Weight and size make the hierarchy;
there is no display face, no second family, and no tracked-out eyebrow over every
section.

### Hierarchy
- **Display** (700, 1.5rem, -0.03em): the group name at the head of a page. One per page.
- **Headline** (600, 1.0625rem): panel titles and dialog titles.
- **Title** (600, 0.9375rem): row headings inside a panel, criterion labels.
- **Body** (400, 15px, 1.5): prose and table cells; measure capped at 62ch.
- **Secondary** (500, 0.875rem): buttons, table cells, roster names.
- **Caption** (500, 0.8125rem): the workhorse. Supporting text, small buttons,
  notices, meta rows — more of this interface is set at 13px than at any other size.
- **Label** (600, 0.75rem): helper text under a field, chips, counts.
- **Micro** (700, 0.6875rem, 0.06em, uppercase): rail section headings, the
  subtitle under a person's name in the strip.
- **Nano** (700, 0.625rem, 0.05em, uppercase): the mobile bottom bar only.

Eight steps is more than a type ramp usually wants, but it is what this
interface is actually set in, and documenting five would have described a
product that does not exist.

### Named Rules

**The Tabular Numeral Rule.** Every score, count, code, and date sets
`font-variant-numeric: tabular-nums`. Numbers in this product are compared down a
column, and proportional digits make that column lie.

**The Sentence Case Rule.** Labels are sentence case. Uppercase is reserved for
table headers, the status chip, and the mobile nav — three places, all of them
structural.

**The Shrinking Heading Rule.** Headings step down on a phone and nothing else
does: the page title goes 1.5rem to 1.1875rem, the score sheet's heading 1.125rem
to 1rem. A group header was eating 167px of standing context above the first
score. Body, caption and label sizes hold at every width — shrinking those would
buy a few pixels and cost legibility on the screen that needs it most.

## Layout

A two-column shell: a 264px rail and a main column capped at 1080px. Below 900px
the rail goes off-canvas behind a labelled toggle and a floating bottom bar takes
over primary navigation.

- Spacing scale: 4 / 8 / 12 / 16 / 24 / 32 / 48. More space above a heading than below it.
- Tables run flush to their panel edges; rows are 44px minimum.
- Explain confidentiality beside the final submit action: responses are not linked to names, and averages stay hidden until three people submit.
- Participation exports belong to the event-level administrator results controls, not to each group roster.
- An event participation export contains only rosters frozen by opening that
  event. Selecting an event creates a draft but does not make its members owe a response.
- Event participation language follows the event window: untouched eligible
  voters are “Not started” while the event can accept an answer and “Didn't
  answer” once it cannot. “Can still answer?” is derived from the same effective
  event state, never merely from whether the person remains in the group.
- Desktop admin dialogs are centered within the content workspace. Their scrim does not visually dim the persistent sidebar, but the sidebar remains shielded while focus is inside the modal; tablet and mobile dialogs still own the full viewport.
- Club-wide ordering moves optimistically as the grip is dropped, then reconciles with the server. A failed save restores authoritative order and reports the error instead of leaving a drag that appeared to do nothing.
- Group roster ordering follows the same pointer and optimistic model. The
  current order remains locked while an event is open or paused; after it closes,
  leaders can arrange the live roster for the next event without rewriting the
  completed event's frozen targets.
- The page reserves `104px + env(safe-area-inset-bottom)` at the foot so the
  floating bar never covers the last panel, and takes side padding as
  `max(16px, env(safe-area-inset-*))` so a notch cannot clip content.
- Dialogs cap at `100dvh - 40px` and scroll their own body, so the actions that
  answer them are always reachable.

### Named Rules

**The Pointer, Not The Breakpoint Rule.** Touch sizing keys off
`@media (pointer: coarse)`, never off width. A touchscreen laptop needs a
thumb-sized target at 1400px and a mouse stays precise at 360px. Under a coarse
pointer every control clears 44px; under a fine pointer the denser 36px sizing
stands.

**The One Screen Rule.** All five criteria for a person fit a phone screen
without scrolling. Anything that would push the fifth criterion below the fold —
a taller row, a wider option, a second line of label — is wrong by definition.

## Elevation & Depth

Flat by default. Depth is a 1px `line` border and a step in background tone;
there is no ambient shadow vocabulary and no blur.

Exactly three things float, and each has a reason to: the mobile rail sliding in
over the page, the floating bottom bar, and a dialog over its scrim. All three use
the single lift shadow.

### Shadow Vocabulary
- **Lift** (`box-shadow: 0 16px 40px rgba(16, 24, 40, 0.16)`; dark:
  `rgba(0, 0, 0, 0.55)`): the only shadow in the product. Vertical offset, soft
  blur, no spread.

### Named Rules

**The Three Floaters Rule.** If a surface is not the mobile rail, the bottom bar,
or a dialog, it does not have a shadow. It has a border.

**The One Lens Rule.** Glass is for chrome the page runs underneath, which is
the phone bar and the top bar and nothing else. A panel with the page beside it
rather than behind it has nothing to refract, so blurring it buys a cost and no
effect. And anything that must stay readable over unknown content -- the current
tab -- sits on an opaque fill inside the glass, not on the glass itself.

## Shapes

Rectangular and calm. Corners are rounded just enough to read as controls rather
than as cards: 8px on buttons and inputs, 12px on panels and dialogs, 18px on the
floating bottom bar. Full pills are for things that read as one object you act
on: a status chip, and the phone bar with its tabs. Nothing rounder.

Separation is a 1px hairline, never a thick coloured edge. Panels clip their
contents so a table can run flush to the panel wall without a second border.

### Named Rules

**The Nested Corner Rule.** A shape inside another shape takes a smaller radius
than its container, by roughly the padding between them: 13px nav items inside
the 18px bar, 9px and 10px controls inside 12px panels. Matching the container's
radius makes the inner shape look loose; a square one makes it look stuck on.

## Components

### Buttons
- **Shape:** 8px radius, 44px tall, 1px `line-strong` border.
- **Primary:** `accent` fill with `accent-text`, for the one action that advances
  the task. One per view.
- **Secondary:** `surface` fill with `text`. The default.
- **Ghost:** no border or fill until hover; for destructive or tertiary actions.
- **Small:** 36px tall for in-panel controls — raised to 44px under a coarse pointer.
- **Hover / Focus:** 120ms background, border, and colour transition; focus shows a
  visible ring, never `outline: none`.

### Score picker
The signature control. Five adjacent options per criterion, 1 to 5, sized so a
criterion label and its whole scale share one row.

- **Shape:** 10px radius, adjacent with a 3–6px gap, `surface` on `line`.
- **Selected:** `accent` fill with `accent-text`.
- **Target:** the visible mark shrinks on a phone to 31×40px, but a `::after`
  overlay at `inset: -2px -1px` keeps the hit area at 44px tall — the axis a thumb
  actually misses on. Horizontally the options are adjacent, so a near miss lands
  on a neighbour rather than on nothing.
- **Keyboard:** a `radiogroup` with roving tabindex; the first option stays
  reachable when nothing is yet chosen.

### Person strip
A horizontal, scroll-snapped track of the people being scored, centred on the
current one.

- **Shape:** 130–168px fixed-width items, 8px radius, hairline border.
- **Current:** `accent` border and full-strength text; the rest sit at reduced opacity.
- **Behaviour:** centring is computed from bounding rects, not `offsetLeft`, and
  glides only when motion is welcome.

### Dialogs
- **Shape:** `min(440px, 100%)` wide, 12px radius, lift shadow over a
  `rgba(9, 12, 18, 0.55)` scrim.
- **Structure:** a fixed head, a scrolling body, and a foot pinned above a
  hairline so a long list never appears to run into the buttons.
- **Behaviour:** focus moves in on open, cycles inside while open, and returns to
  the trigger on close; Escape closes unless a write is in flight; the page behind
  locks. All five dialogs share one hook.

### Tables
- **Style:** flush to the panel wall, hairline row separation, no vertical rules,
  no zebra striping. Header row is uppercase `label`.
- **Result disclosure:** officer summary columns use fixed geometry. “View
  criteria” opens a visually nested detail panel beneath the officer row; it
  never adds, removes, or resizes columns in the parent summary.
- **Mobile:** the header is dropped and operational tables become compact rows
  whose layout follows their semantics rather than raw cell order. Club-wide
  people use three bands: name + inclusion, title + account, then reorder and
  removal actions. Numeric result tables retain their grid and scroll.
- **Reordering:** the visible handle uses Pointer Events for mouse, pen, and
  touch. Up/down buttons and the handle's arrow-key behavior remain equivalent
  controls; drag is never the only route.

### Navigation
- **Rail (desktop):** 264px, `surface`, group list with the current item on
  `accent-soft`. Admin appears only for accounts holding the claim.
- **Bottom bar (mobile):** floating, 18px radius, lift shadow, three uppercase
  items with a dot marking the current one; sits inside the safe area.

### Chips
- **Style:** full pill, `-soft` fill with the matching status colour as text, 0.75rem
  at weight 650.
- **Rule:** always carries the status word.

## Do's and Don'ts

### Do:
- **Do** author every colour in both themes from the same token name.
- **Do** set tabular numerals on anything compared down a column.
- **Do** key touch sizing off `pointer: coarse`, not off viewport width.
- **Do** give a dialog a focus trap, an Escape, and a scrolling body with pinned actions.
- **Do** keep the five criteria on one phone screen.
- **Do** name the action on the button: *Join group*, *Submit evaluation*, *Open evaluation*.
- **Do** write errors that name the problem and the recovery.

### Don't:
- **Don't** use the accent for anything that is not action, current, or chosen.
- **Don't** add a shadow to anything that is not the rail, the bottom bar, or a dialog.
- **Don't** put glass anywhere the page does not scroll underneath, and don't put
  text that has to be read on translucency — measured over a blue score button,
  the tab labels fell to 2.3:1.
- **Don't** flatten transitions globally under `prefers-reduced-motion`. Remove
  travel — the sheet slide, the rail slide, the strip glide — and keep the 120ms
  colour feedback that tells someone their tap registered.
- **Don't** use Inter, Arial Narrow, Roboto Condensed, or a serif as the UI voice.
- **Don't** recolour, crop, or replace the supplied logo, and don't render the
  supplied campaign header image.
- **Don't** show a score to anyone but an administrator.
- **Don't** put identifying data in a URL, a log, or a results view.
- **Don't** surface deployment, environment, fixture, or database labels.
