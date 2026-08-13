---
version: 1
slug: "app-page-tsx"
primary_target: "app/page.tsx"
related_targets: ["app/globals.css"]
---

# Voter and admin application surface

- **Scope / mode:** `app/page.tsx`, Operate, mobile-first.
- **Audience / job:** ICpEP group members score every frozen roster person
  quickly; administrators confirm the group roster, freeze it on open, and view
  aggregates.
- **Primary task:** move through a horizontally paged member workbook, review
  ten default-10 criteria in a table, adjust scores with a 1–10 wheel, save,
  and submit one confidential ballot.
- **Content:** exact supplied ten-criterion rubric; post-Google full-name and
  group-code onboarding; roster preview and frozen campaign roster. Production
  UI contains no fixture, environment, database, or developer-status labels.
- **Chosen composition:** Here-reference utility shell adapted to ICpEP: Inter,
  white/85 elevated surfaces, navy hero, compact uppercase metadata, and 16–24px
  radii. North star: `.impeccable/mocks/glass-workbook-compact.png` plus the
  Here reference `src/index.css`, `Header.tsx`, and `Home.tsx`.
- **Memorable moment:** tapping a score raises an inline glass wheel without
  losing the table or member context; swiping advances the workbook sheet.
- **Component grammar:** 12–16px glass surfaces, one-pixel white/steel seams,
  soft offset depth, dense 15–16px table text, 44px score cells, fixed score
  column, horizontal member rail, solid fallback under reduced transparency.
- **Implementation inventory:** logo = supplied raster; Google mark = official
  standard-color local asset; app/table/member rail/roster = semantic HTML/CSS;
  wheel = accessible select plus +/- controls; member slide = CSS scroll snap
  and buttons; icons = consistent inline geometry; background = CSS color/light
  fields; no campaign header imagery.
- **Unresolved:** production group member names and campaign data.
