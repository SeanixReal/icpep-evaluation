# Accessibility and Inclusion Checklist

## Access and onboarding

- [ ] The page has one clearly labelled **Continue with Google** action; no
  hidden Email/Password/register/password controls remain.
- [ ] Google logo is the official standard-color asset and has empty alt text;
  the exact button label is present as text.
- [ ] Post-Google onboarding has visible labels for full name and group code,
  linked help/error copy, a blank name field requiring first and last name
  parts, 44px controls, and no email editing field.
- [ ] Invite-link onboarding announces “Invite link ready,” moves focus to the
  next required field or join action, and offers a keyboard-reachable manual
  code fallback without exposing the code in the page URL query.
- [ ] Group-code help says it joins a shared roster and is not a credential.

## Roster and campaign states

- [ ] Live roster has a heading, member count, display name, position label, and
  non-color status. Empty roster explains what will appear and who can help.
- [ ] Draft/scheduled states explain “the roster freezes when the campaign
  opens.” Frozen/open states identify the snapshot as locked.
- [ ] Paused/closed/error states name the problem and recovery action.
- [ ] No roster email, UID, or identifying join appears in URLs, logs, results,
  or screenshots.

## Workbook and inline score scroller

- [ ] Horizontal rail has reachable buttons, active member, position, and changed
  state; Previous/Next is available without a swipe.
- [ ] Criteria are semantic table rows; score column is fixed and readable at
  200% zoom without page-level horizontal scrolling.
- [ ] Every score visibly starts at 10; changed cells remain marked even if set
  back to 10.
- [ ] Every criterion has an inline horizontal snap scroller named by the
  criterion, exposes spinbutton 1–10/value text, and supports touch, arrows,
  Home, and End while showing only nearby numbers around the centered score.
- [ ] Score-scroller touch gestures do not bubble into person-to-person swipe navigation;
  vertical page scrolling remains available outside the horizontal control.

## Visual and responsive

- [ ] Archivo is loaded explicitly; hierarchy comes from weight/size, not a
  condensed/system display face.
- [ ] Neutral surfaces retain ≥4.5:1 body contrast and visible focus in both
  authored themes.
- [ ] Mobile safe areas, touch targets, text reflow, orientation, and keyboard
  navigation work at 320px, 390px, desktop, and 200% zoom.
- [ ] Reduced-motion users receive immediate rail/scroller changes and no forced
  animation.

## Privacy and test evidence

- [ ] Local fixtures never appear as production data or environment-status copy.
- [ ] Final review states default-10 initialization and requires acknowledgement.
- [ ] Results suppress `k<5` and never expose raw ballots or identity joins.
- [ ] Small-group copy distinguishes five submitted ballots from five roster
  targets and explains that suppressed results do not block submission.
- [ ] Run rendered HTML, lint, build, keyboard smoke, mobile/desktop overflow,
  and one manual Impeccable detector pass before release.
