# Baby Tracker — rules for anyone (human or agent) changing this repository

A mobile web app for a newborn's feeds, nappies and sleep. Live at
https://tummlerea.github.io/Baby-Routine/ (GitHub Pages, from `main`).

## The app

- Plain HTML, CSS and JavaScript: `index.html`, `app.js`, `style.css`, `sw.js`,
  `version.json`. No framework, no build step, no npm for the app itself.
- Data lives in `localStorage`. It must also work opened as `file://`.
- Dark, high-contrast UI with large touch targets. UK English in the app.
- `app.js` is about 19,000 lines. Do not read it whole: find things with grep
  (function names, element ids, the text on a button) and read only around them.

## Privacy and security (never relax these)

- Nothing leaves the browser except three explicitly opt-in routes: private-repo
  sync (GitHub Contents API), share links (data in the URL fragment), and "Ask an
  AI". Voice recognition is a documented fourth opt-in route.
- The GitHub sync token lives only on the user's devices and is excluded from
  every export, report, share link and AI prompt. Never ask for, print or handle
  a token.
- Share links carry the baby's real data and must never be sent to a public group.
- Never name the private sync repository, and never put personal details (names,
  emails, the baby's data) in this public repository, commits or PRs.

## Every change that ships

1. Bump the version in all four places, by one: the two `?v=N` in `index.html`,
   `version.json` (`{ "version": N }`), `var fallback = "N"` in `app.js`,
   `var VERSION = "N"` in `sw.js`.
2. Keep the docs true: the Info screen (in `index.html`), the helper's answers
   (`HELPER_TOPICS` in `app.js`) and `README.md` must describe where things are
   and how they work now.
3. Tests: `node tests/run.js` runs every check in UTC and Pacific/Auckland (about
   12 minutes; run it in the background and do not edit files while it runs).
   `node tests/run.js <name>` runs only matching files. Merge only when the last
   lines say `all N runs passed` and the exit code is 0. A new feature gets a
   test; a fixed bug gets a check that would have caught it.
4. Git: work on a `claude/...` branch, open a PR to `main` with `gh api` REST
   (`gh pr` and GraphQL are refused here), squash-merge with
   `gh api -X PUT repos/TummlerEA/Baby-Routine/pulls/N/merge -f merge_method=squash -f sha=<head sha>`.
   Commit messages and file names in English. If `gh` is missing, stop and say so.

## Monthly maintenance (on the 1st of each month, after the GitHub Actions run)

Goal: find what has come loose and fix it, cheaply. The owner only wants to
hear what was fixed and what needs their decision.

1. `git fetch origin main` and start a branch from it.
2. Run the free checks first and read only their failures:
   - `node tests/run.js audit` — walks the whole app: every helper "Show me"
     in every way of feeding, every screen and its ← button, ids in script vs page.
   - `node tests/run.js` — the full suite, in the background.
   - Open issues labelled `checks-failed` (opened by the GitHub Actions workflow):
     `gh api 'repos/TummlerEA/Baby-Routine/issues?labels=checks-failed&state=open'`.
   A test that fails once and passes on two re-runs is flaky: fix the test
   (reloads go over `h.serve()`, not `file://`), not the app.
3. Docs drift, only for what changed since the last entry in `MAINTENANCE.md`:
   `git log --since=<that date> --oneline origin/main`, and for each change check
   that Info, the helper's answers and README still say where the thing is.
   Do not re-read unchanged parts.
4. Fix what is small and clear (a broken button, a wrong place in the docs, a
   flaky test), at most five fixes in one run, each with a check that would have
   caught it. One version bump for the run. Full suite green → PR → merge.
5. Anything that is a judgement call — a change of behaviour, a feature that
   looks unfinished, a risk to the user's data, anything touching sync or
   privacy — is not fixed: list it for the owner instead.
6. Add an entry at the top of `MAINTENANCE.md` (date, version, what was checked,
   what was fixed, what is waiting for the owner) in the same PR, or in its own
   PR if nothing else changed. Close the `checks-failed` issues it fixed.
7. Report in Russian, short: what was fixed (with the version), what needs the
   owner's decision. If everything is clean, one line.
