---
version: 1
slug: "app-page-tsx"
primary_target: "app/page.tsx"
related_targets: ["app/globals.css","app/components/evaluate.tsx"]
---

# Member and leader application surface

- **Scope / mode:** `app/page.tsx` and `app/components/*`, Operate, mobile-first.
- **Audience / job:** ICpEP members score the people in each group they belong
  to; group leaders run their own group's evaluation; admins cover every group
  and the club-wide roster.
- **Primary task:** open a group, work through the roster person by person on a
  five-row 1–5 sheet that fits one phone screen, submit one confidential ballot
  behind a single checkbox.
- **Content:** the five supplied criteria; shareable client-fragment invite links
  with manual group-code fallback; public groups joinable without a code; roster
  including unclaimed placeholder names; frozen campaign targets; club-wide
  officers. No fixture, environment, or developer labels ship.
- **Chosen direction:** the category standard played straight, at Linear/Vercel
  craft level. Persistent sidebar of the member's groups, one group in the main
  column, admin as a claim-gated sidebar entry rather than a tab. Signed-out
  visitors see only the Google door plus a small "Are you an admin?"
  disclosure. Neutral two-theme token set, one typeface (Archivo), hairline
  borders instead of glass, tables as the primary content.
- **Memorable moment:** the sheet slides between people while the person rail
  keeps the whole group in view; a leader opens their own evaluation from
  inside the group they are scoring.
- **Onboarding moment:** the leader's primary share action copies an invite
  link; after Google authentication the join dialog confirms the link is ready
  and asks only for any still-required name.
- **Component grammar:** 12px panels, 8px controls, 44px primary targets, 1px
  `--line` seams, shadow only on the mobile rail and dialogs, tabular numerals
  everywhere a score or count appears.
- **Copy rule:** say the thing and stop. No sentence that restates the control
  beside it; errors name the problem and the fix.
- **Unresolved:** production group names and campaign data; whether leadership
  should be transferable between members.
