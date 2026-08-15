# ICpEP Evaluation App Design System

<!-- impeccable:design-schema 1 -->

## Direction

**Thesis.** A quiet, dense workspace for a job people do once a semester and
want to finish: join a group, score the people in it, submit. The interface is
a tool, not a presentation. It refuses the marketing shell the old build wore —
navy hero, glass panels, three top-level tabs — because none of it helped
anyone score a roster faster.

**World.** Neutral greys carrying the whole surface, one blue accent doing the
work of action and current-state, and nothing else colored except status. Flat
surfaces separated by hairlines and spacing rather than shadows and blur.
Tables are the primary content. Light and dark are equals, both authored, with
a control in the sidebar and the system preference as the default.

**Structure.** A persistent left rail lists the groups the member belongs to;
the main column is one group at a time, or the dashboard when none is chosen.
Admin is not a peer of the member's work — it is a link, shown only to accounts
that hold the claim.

## Identity

The supplied standalone logo [`public/brand/icpeplogo.jpg`](public/brand/icpeplogo.jpg)
is the identity authority and is never recolored, cropped, or replaced.
The official Google mark at [`public/brand/google-g-logo.png`](public/brand/google-g-logo.png)
is used only on the Google sign-in control. Do not render the supplied campaign
header image.

## Type

One family: **Archivo** (variable, loaded through `next/font`), with a system
stack as the fallback. Weight and size carry hierarchy; there is no display
face, no second family, and no uppercase eyebrow over every section.

- Numerals are tabular everywhere a score, count, or code appears.
- Headings sit at 600–700 with tracking tightened as size grows.
- Small labels are 0.75rem at weight 600, sentence case, never tracked-out caps
  except in table headers and the status chip.

Do not use Inter, Arial Narrow, Roboto Condensed, or a serif as the UI voice.

## Color

Both themes are authored from the same token names. `:root` holds light,
`prefers-color-scheme: dark` holds dark, and `[data-theme]` on the root element
lets the sidebar control override either.

```text
Light                          Dark
--bg        #f7f8fa            #0f1115
--surface   #ffffff            #171a21
--raised    #f2f4f7            #1e222b
--line      #e2e6ec            #2a2f3a
--text      #12151c            #e9ecf2
--muted     #5c6675            #99a2b2
--accent    #1f5fd8            #6f9bf5
--ok        #14795a            #45c39a
--warn      #9a5b06            #e0a24a
--stop      #b3303f            #f0808d
```

Accent is reserved for the primary action, the current item, and a changed
score. Status color always ships with a word beside it, never alone.

## Surfaces and spacing

- Radius: 8px on controls, 12px on panels. Nothing rounder.
- Elevation: a 1px `--line` border by default. Shadow only on things that
  genuinely float — the score sheet, the sidebar on mobile — and always with a
  vertical offset and soft blur.
- Spacing scale: 4 / 8 / 12 / 16 / 24 / 32 / 48. More space above a heading
  than below it.
- Tables are flush to their panel edges; rows are 44px minimum.

## Layout

- Sidebar 264px, fixed on desktop, off-canvas below 900px behind a labelled
  toggle.
- Main column max 1080px.
- Every interactive target is at least 44px on its short axis.

## Motion

One authored moment: the score sheet slides between members. Everything else
is a 120ms color or border change. Honor `prefers-reduced-motion`.

## Copy

Short, plain, and specific. Say the thing and stop.

- Buttons name the action: *Join group*, *Submit ballot*, *Open evaluation*.
- Errors name the problem and the fix: *That code doesn't match a group. Check
  it with your facilitator.*
- Empty states say what is missing and the one next step.
- No exclamation marks, no emoji, no "seamlessly", no sentence that restates
  the previous sentence.
- Never surface deployment, environment, fixture, or database labels.

## Accessibility floor

WCAG 2.2 AA intent in both themes: text contrast ≥4.5:1, large text ≥3:1,
semantic landmarks and headings, visible keyboard focus, labels linked to
inputs, keyboard-operable rail, table, and score picker, status conveyed by
text as well as color, reduced-motion and reduced-transparency behavior, and no
identifying data in URLs, logs, or result views.
