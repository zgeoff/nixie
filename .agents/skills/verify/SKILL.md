---
name: verify
description:
  "Uses nixie the way its user would with `bun verify`, on a local test build or a pull request's
  preview, and records the verdict that says what you checked. Load it before you check a change in
  the running app, drive a feature, put the verdicts in a PR, or check prod after a release."
metadata:
  wringer-template: 'sha256:51d01a922b41'
  wringer-command: bun verify
---

# Verify nixie

Use `bun verify` to start the app, drive what your change touches the way a user would, and record a
verdict of what you checked. Publish the report to the PR, and hand back its link and each feature
you could not check.

## Key rules

- [Check a change](#check-a-change): drive what your change touches, `done`, then publish.
- [What counts as proof](#what-counts-as-proof): the user's path, with trigger and end state.
- [Drive this app](#drive-this-app): this repo's conventions and baseline.
- [Write a map](#write-a-map): four sections, and one line for each sub-feature.
- [Keep the map true](#keep-the-map-true): fix a wrong map in the same PR, assert no exact output,
  and follow the item you created.
- [Targets](#targets): a launch target, unless your task names another.
- [Commands](#commands): `--help` before you guess a flag.

## References

- [Features](references/features.md): to find the feature your change touches, by area.
- [When it goes wrong](references/when-it-goes-wrong.md): when a command fails, a feature misbehaves
  or `done` warns, and what to write in a verdict.
- [Exit codes](references/exit-codes.md): what to do for a failed command's `error.code`.
- [The envelope](references/envelope.md): to read a command's output, or print it in one line.
- [Edit the skill](references/edit-the-skill.md): before you edit this skill, a map or the registry.

## Check a change

A feature file is a map, with no steps to run in order. Decide what your change needs checked, and
drive that. When anything goes wrong, read [When it goes wrong](references/when-it-goes-wrong.md).

1. In [Features](references/features.md), find each feature your change touches or your task names,
   and read its map.
2. Start the target your task names, or the first launch target in [Targets](#targets). Run
   `bun verify doctor`. Expect: `data.passed: true`.
3. Take one feature at a time. Run `bun verify use --feature <feature>`, then drive each path your
   change can affect with the map's "How to drive it", and open each file in `evidence`.
4. Before the next feature, run `bun verify done --checked '<what you did, and what you then saw>'`.
   Expect: `ok: true`, and no `warnings`.
5. Run `bun verify report --human`. Expect: a tick for each feature. Stop the run with `down` or
   `detach`, so the app frees its memory before the push's git hook. Push, open the PR, and run
   `bun verify publish`. Expect: `ok: true`. Publish again after each later commit.

## What counts as proof

Keep these rules in every check. A verdict is your claim that you kept them.

- Drive the path a user takes. Use a query command only to read the state of what you drove, before
  and after it.
- Run `use --feature` before you drive a feature, so its commands count towards its verdict.
- Run `doctor` before you drive: a check of a stale app proves nothing.
- Cover each way in, and the success, cancel, error, empty and reload paths the change can affect.
- Check an effect beyond the page, such as a stored row, a log line or a response.
- Show the trigger and the end state together, in `--checked` and its evidence.
- Count a stub or a fake only where the real outside system would stand, never in place of the app's
  own code, storage or path under test.
- When a path can't be reached, name it in `done` with what blocks it, and drive the closest path
  that can.

## Drive this app

These hold for every feature, so keep them here and out of each map.

<!-- repo: conventions -->

- Find a page element by its role and accessible name, and wait for what a user would see next with
  `browser snapshot --until-text`, never for a fixed time.
- Run `bun verify sign-in` before you open a page, to sign the browser in as `hallway tablet`.
  `--reset` first clears its cookies, storage and tabs. Skip it only to drive the enrol form, as the
  [sign-in map](references/feature-sign-in.md) says.
- On `local`, a scripted model answers every turn from one queue. Queue each reply, such as with
  `action script-reply`, before the message or the approval that starts its turn: a turn with no
  queued reply waits for one. When a leftover reply answers the wrong turn, run `up --restart`.
- A run keeps what each check since `up` left: rows, queued replies, waiting cards, open tabs, and
  the fakes' writes, mails and texts. Find the item your check made, and read it before and after.
  Run `up --restart` when a map asks for a fresh run.
- On `local`, a card on the approvals page lapses in less than a minute, so answer it soon after its
  turn.
- A browser that `bun verify` drives can't give a passkey. Where a map names an action that writes
  what a passkey answer writes, use it, and name the step in `--not-reached` of `done`.
- The test build's clock starts in 1970, and only `action advance-clock` moves it. A poll, such as
  Gmail's or the phone's, runs only when the clock moves. Pages show times in Sydney time.
- A command that reads what only the test build serves, such as `proposals`, a fake's list or a
  `deliver-*` action, runs on `local` only. On `preview`, judge the page alone, and wait for the
  real model's reply instead of queuing one.
- Click an entry or a card's summary by its ref: `browser click --text` misses text that sits in
  several elements.

<!-- /repo -->

## Write a map

Write each map in this shape, and keep it about this short:

```markdown
# <feature>

<What the feature does for a user, in a sentence or two.>

## Sub-features

- <name>: <what exists, as a user sees it>
- <name>: <what exists>. Can't be driven: <what blocks it>.

## How a user reaches it

- <each way in, such as a page and the button to press>

## How to drive it

<The commands that drive it, in a `wringer` block, and what each one is for.>

## Gotchas

- <what misleads an agent that drives this feature>
```

## Keep the map true

- When a map disagrees with the app, or your change adds or changes behaviour, fix the map in the
  same pull request.
- Keep a map at the level of behaviour, and short enough to drive without reading the source. Split
  a file when one of its sections needs its own preconditions.
- When a feature needs another feature's setup, such as connecting an account, link that feature's
  map instead of copying its steps.
- Name what exists and what a user sees. Never assert an exact output, such as an exit code, a
  payload or a message's full text. Never use a command flag that fails on a mismatch, such as
  `--count`. Nothing checks a value in a map, so a map that asserts one is a test nobody runs. Put
  that check in the repo's tests.
- To show a write happened, find the item your check created, and show its state before and after
  the trigger. Never compare a count with a baseline, because another check's write changes the
  count too.
- Mark each path the repo's commands can't drive with what blocks it, so the next agent names that
  path in `--not-reached` and drives the closest one.

## Targets

`up` starts a launch target's app from your worktree, and `down` stops it. `attach` connects to an
app that runs elsewhere and never holds your edits, and `detach` leaves it running. `use --target`
picks the target for later commands.

<!-- repo: targets -->

Push a fix to reach `preview`, and run `attach --restart` where a step says `up --restart`. A push
never reaches `prod`.

| Target    | Start with                                                  | Access     | Notes                                                               |
| --------- | ----------------------------------------------------------- | ---------- | ------------------------------------------------------------------- |
| `local`   | `bun verify use --target local`, then `bun verify up`       | read-write | Test build, scripted model.                                         |
| `preview` | `bun verify use --target preview`, then `bun verify attach` | read-write | The PR's preview, real model; [setup](references/preview-setup.md). |
| `prod`    | `bun verify use --target prod`, then `bun verify attach`    | read-only  | [The prod check](references/prod-check.md).                         |

On `local`, run `up --restart` with each start variable a map names, such as `NIXIE_VERIFY_MAIL=1`.
Several combine on one `up`. A `NIXIE_VERIFY_NO_` variable turns a feature off until the next
`up --restart`.

<!-- /repo -->

## Commands

Run `bun verify --help` for the commands, each marked `[read]` or `[write]`, and
`bun verify <command> --help` for a command's flags. A read-only target refuses each `[write]`
command but `publish`.

<!-- repo: commands -->

- On `local`, `NIXIE_VERIFY_*` start variables add the fakes a map needs, such as
  `NIXIE_VERIFY_MAIL=1 bun verify up --restart`. Several combine on one `up`.
- Before `bun verify publish`, read [Publish the report](references/publish.md).

<!-- /repo -->

<!-- repo: registry -->

The registry, [`create-verify-registry.ts`](../../../verify/src/verify/create-verify-registry.ts),
declares the targets, actions, commands and doctor checks, and
[`verify-features.ts`](../../../verify/src/verify/verify-features.ts) beside it holds each feature's
name, summary and area. The `checks` job of CI runs `bun verify lint` on each PR.

<!-- /repo -->

**Reply:** the PR link that `bun verify publish` returned in `data.pr.url`, and each feature you
could not check, with the command that failed and its `error.code`, or what its map says and what
you saw.
