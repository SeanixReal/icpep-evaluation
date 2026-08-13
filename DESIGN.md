# ICpEP Evaluation App Design System

<!-- impeccable:design-schema 1 -->

## Authority

The supplied standalone chapter logo is the visual authority:

- `public/brand/icpeplogo.jpg`

Do not redraw, recolor, distort, or invent a replacement mark. The supplied
campaign header was provided only as a color reference and must not appear in
the application. The interface uses its dark navy, graphite, electric blue,
silver, and white cues without reproducing its composition or effects.

## Direction

**Glass score sheet.** The interface translates the club's existing spreadsheet
ritual into a phone-first, horizontally paged member workbook. Every member has
one familiar two-column criteria/score table, every score begins at 10, tapping
a score opens a 1–10 wheel, and a horizontal member rail makes the whole ballot
visible. It avoids a survey wizard and preserves the scanability of a sheet.

Committee voters primarily use phones in bright classrooms and meeting rooms.
The product is mobile-first. Working content sits on a light, low-glare surface;
the brand occupies a compact deep-navy frame rather than forcing repeated score
entry onto a dark canvas.

## Color Roles

- **Midnight / frame:** `#06152F`
- **Deep navy / raised frame:** `#0B2347`
- **Signal blue / primary action:** `#0969E8`
- **Cyan / live or saved state:** `#16A8E4`
- **Cloud / working surface:** `#F5F8FC`
- **White / primary surface:** `#FFFFFF`
- **Graphite / body text:** `#172133`
- **Steel / secondary text and seams:** `#607089`
- **Success:** `#12805C`
- **Warning:** `#B66408`
- **Danger:** `#C33B48`

Color never carries status alone. Every status includes text and, where useful,
a consistent icon.

## Typography

- Display and section titles use a condensed industrial sans with strong,
  compact silhouettes that echo the supplied campaign header without imitating
  its chrome lettering.
- Body and controls use a highly legible humanist sans.
- Figures use tabular numerals. Monospace is reserved for actual class codes,
  timestamps, and identifiers—not decoration.
- Headings are sentence case or compact uppercase only where the official
  control-panel language calls for a short status label.

## Material and Component Grammar

- The user-requested glassmorphism is functional material: a translucent score
  sheet floats above the navy/blue brand field, the sticky member rail and
  picker use a slightly denser glass, and backdrop blur clarifies layer changes.
  It is not repeated as nested decorative cards.
- Glass surfaces use white at 72–84% opacity, one-pixel white/steel seams, a
  soft diffuse shadow (never a hard block offset), and `backdrop-filter`. A solid cloud/white fallback keeps
  all content legible when transparency or blur is unavailable or reduced.
- Primary controls are solid signal blue with a clear focus ring. Secondary
  controls are quiet surface buttons; destructive controls are isolated and
  require deliberate confirmation.
- Corners use a restrained 12–14px radius. Pills are limited to short status
  badges and segmented role controls.
- Each table row ends in a large numeric score control. Activating it opens a
  bottom-anchored 1–10 wheel/picker with the current value centered, explicit
  Done/Cancel actions, endpoint labels, keyboard arrows, and screen-reader
  value text. Native select and plus/minus controls are the accessibility
  fallback; free-form number typing is not the primary interaction.
- A new draft explicitly initializes every target/criterion value to 10. The
  member rail and final review distinguish untouched defaults from changed
  values so a voter can audit the ballot before submission.
- Motion is the horizontal member-sheet slide and wheel settling. Reduced-motion
  users receive an immediate page/value change without parallax or blur motion.

## Layout and Responsive Behavior

- Public entry starts with a compact logo and authentication form on phones;
  supporting explanation follows the form. Wide screens may place the same
  regions side by side without changing their order or content.
- A horizontally scrollable member rail shows President and every ExeCom target
  at once, with the active member and changed-score count visible. Swiping the
  sheet or choosing a rail item moves to that member.
- Each member page shows all ten criteria in a compact table with `Criteria` and
  `Score` columns. The criteria column wraps; the score column remains fixed.
- Progress is saved after score changes and one confidential ballot is submitted
  per campaign after a complete spreadsheet-like review.
- Admin views prioritize the voting-window control, committee eligibility,
  evaluation targets, rubric criteria, and privacy-safe aggregates.
- The member rail may scroll horizontally, but the criteria table itself never
  creates horizontal page scrolling. On desktop, the same member sheets sit in
  a centered workbook-width surface with more context—not a separate UI.

## Content and Imagery

Use the official standalone logo at navigation and identity moments. Do not use
the campaign header anywhere in the product. The app does not invent real
member names, production response counts, testimonials, or institutional
claims. Demo people and results are labeled.

## Accessibility Floor

Target WCAG 2.2 AA for the core flow: visible keyboard focus, semantic labels
and groups, text-linked errors, 44px touch targets, 200% zoom support, reduced
motion, and contrast of at least 4.5:1 for body text.

The shared focus treatment uses a dark-blue 3px outline plus a light separation
ring so it keeps at least 3:1 visual contrast on both white score sheets and
navy glass surfaces.

The score dialog traps focus until Set/Cancel/Escape, describes the active
criterion to assistive technology, and restores focus to the originating cell.
Placeholder, divider, neighboring-wheel, and secondary control text use the
same 4.5:1 floor; mobile navigation/select/quiet controls remain at least 44px.
