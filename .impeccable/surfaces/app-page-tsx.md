---
version: 1
slug: "app-page-tsx"
primary_target: "app/page.tsx"
related_targets: ["app/globals.css"]
---

# Voter and admin application surface

- **Scope / mode:** `app/page.tsx`, Operate, mobile-first.
- **Audience / job:** ICpEP committee voters score the President and ExeCom
  targets quickly; administrators configure the campaign and view aggregates.
- **Primary task:** move through a horizontally paged member workbook, review
  ten default-10 criteria in a table, adjust scores with a 1–10 wheel, save,
  and submit one confidential ballot.
- **Content:** exact supplied ten-criterion rubric; demo people and counts must
  remain labeled until replaced by Firebase data.
- **Chosen composition:** compact glass workbook approved from the user's pinned
  specification. North star: `.impeccable/mocks/glass-workbook-compact.png`.
- **Memorable moment:** tapping a score raises an inline glass wheel without
  losing the table or member context; swiping advances the workbook sheet.
- **Component grammar:** 12–16px glass surfaces, one-pixel white/steel seams,
  soft offset depth, dense 15–16px table text, 44px score cells, fixed score
  column, horizontal member rail, solid fallback under reduced transparency.
- **Implementation inventory:** logo = supplied raster; app/table/member rail =
  semantic HTML/CSS; wheel = accessible listbox/select plus +/- controls;
  member slide = CSS scroll snap and buttons; icons = consistent Lucide-style
  inline geometry; background = CSS color/light fields; no generated imagery.
- **Unresolved:** real committee/member names and production campaign data.
