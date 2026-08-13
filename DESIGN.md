# ICpEP Evaluation App Design System

<!-- impeccable:design-schema 1 -->

## Authority and reference

The supplied standalone logo [`public/brand/icpeplogo.jpg`](public/brand/icpeplogo.jpg)
is the identity authority. The local Here reference repository at
`C:\Users\Seani\Desktop\Github\Here` informed the visual implementation:
`src/index.css` establishes Inter, soft white elevated surfaces, premium shadows,
16–24px radii, compact uppercase labels, and responsive safe-area shell rules;
`src/components/layout/Header.tsx` and `src/pages/Home.tsx` establish the
floating utility shell and hero/section hierarchy. We adapt those tokens to
ICpEP navy/electric blue and preserve the spreadsheet/glass score-sheet brief.

Do not render the supplied campaign header image. Do not use Arial Narrow,
Roboto Condensed, serif, or a system font as the display voice.

## Direction: group workbook

The first viewport is a calm, premium utility shell: a compact logo bar, a dark
navy campaign hero, and white/85 workbook surfaces. A member enters through
Google, joins a group code, sees the people currently in that group, and then
works through a frozen roster. The horizontal rail keeps every person visible;
the sheet remains a familiar two-column criteria/score table.

## Tokens

```text
--midnight #06152F       --navy #0B2347
--signal #0969E8         --cyan #16A8E4
--cloud #F5F8FC          --white #FFFFFF
--ink #172133            --steel #607089
--success #12805C        --warning #B66408
```

Inter is loaded explicitly with `next/font/google` and assigned to
`--font-ui`; weight, size, and tracking create hierarchy. Uppercase labels are
short status metadata only. Body measure stays readable and score figures use
tabular numerals.

## Material and composition

- Hero: midnight/electric-blue gradient, 20–24px radius, soft diffuse shadow;
  never a logo/header-image recreation.
- Surfaces: white/85 with a 1px seam, 16–24px radius, `backdrop-filter` where
  available. Opaque cloud fallback is mandatory for reduced transparency,
  unsupported blur, and high-contrast contexts.
- Controls: solid signal-blue primary action, quiet white secondary action,
  44px minimum target, dark-blue focus outline plus light separation ring.
- Roster: explicit live/frozen label, avatar initials from PII-free display
  names, position labels `member`, `President`, or `ExeCom`, and a useful empty
  state when no one has joined.
- Score sheet: rows are the ten criteria, score column is fixed, changed cells
  remain marked, and the default-10 policy is visible in context.
- Picker: bottom-anchored glass sheet with current score centered, endpoint
  labels, +/- controls, native select fallback, Set/Cancel/Escape, and focus
  restoration.

## Responsive behavior

The app is mobile-first. At narrow widths the campaign hero stacks, group roster
rows remain readable, the member rail scrolls horizontally, and the score table
does not create page-level horizontal overflow. Desktop widens the same surfaces
without changing order or interaction. Respect safe-area insets and 200% zoom.

## State and copy

The UI names the real action: **Continue with Google**, **Join group roster**,
**Copy group code**, **Open campaign**, **Pause campaign**, **Close campaign**.
Before-start states say the evaluation has not started and invite members to
review the roster. Open uses the frozen snapshot. Empty states explain what will
appear and the next recoverable action. Production surfaces never expose
deployment, environment, fixture, or database labels.

## Accessibility floor

Target WCAG 2.2 AA intent: text contrast ≥4.5:1, large text ≥3:1, semantic
landmarks and headings, visible keyboard focus, labels/help linked to inputs,
keyboard-operable rail/table/picker, status text in addition to color, reduced
motion/transparency behavior, and no identifying data in URLs, logs, or result
views.
