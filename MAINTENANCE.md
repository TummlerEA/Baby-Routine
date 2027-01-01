# Maintenance log

Newest first. Written by the monthly check (see CLAUDE.md → Monthly maintenance)
and by hand after an audit.

## 2027-01-01 — v147 (monthly check)

Checked: full suite (71 runs, the walk-through included), open `checks-failed`
issues (none), docs against the changes since 26 December (only the checks
workflow and maintenance notes; nothing in the app changed).

Fixed: nothing needed fixing.

Noticed: GitHub had not yet started the monthly scheduled run of the checks
workflow by the time of this check (scheduled runs can be late); the runs on
every push to main have all passed.

Waiting for the owner: nothing.

## 2026-12-26 — v147 (audit by hand)

Checked: full suite (69 runs), a new walk-through of the whole app
(`tests/test_audit.js`), README and Info against the app.

Fixed:
- The helper's "Show me" lit a hidden Feed button when the baby is breastfed or
  mixed (Feed is split into L | R): it now lights the L | R buttons. The same for
  the one-tap woke/nappy/feed, hidden while the baby is awake: it lights the row
  of buttons instead. Anything else hidden falls back to what can be seen.
- The same button lit twice in a row went dark early (the first timer put it out).
- Three helper answers could not be found by their own names (woke/nappy/feed in
  one tap, feed intervals, the name's style).
- `test_guesses` failed now and then (a reloaded `file://` page lost its
  storage): served over http, like the clock test, through a shared `h.serve()`.
- README: handover is behind ⋯, the top row as it is now, goals on their own
  screen with Tonight's plan and the files the diary chat writes, carer shifts
  from the diary. Info: what is behind ⋯.

Waiting for the owner: nothing.
