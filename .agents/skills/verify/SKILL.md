---
name: verify
description:
  "Uses nixie the way its user would with `bun verify`, on a pull request's preview or a local test
  build with a scripted model, and records a verdict of what you checked. Load it before you check a
  change in the running app, drive a feature, put the verdicts in a PR, or check the user's nixie
  after a release."
metadata:
  wringer-template: 'sha256:e167803bf7f2'
  wringer-command: bun verify
---

# Verify nixie

Use `bun verify` to start the app, drive what your change touches the way a user would, and record a
verdict of what you checked. Publish the report to the PR, and hand back its link and each feature
you could not check.

## Key rules

- [Check a change](#check-a-change): drive what your change touches, `done`, then publish.
- [What counts as proof](#what-counts-as-proof): the user's path, with trigger and end state.
- [Drive this app](#drive-this-app): this repo's targets, conventions and baseline.

## References

- [Features](references/features.md): to find the feature your change touches, by area.
- [Edit the skill](references/edit-the-skill.md): before you write or fix a map, or edit this skill
  or the registry.
- [When it goes wrong](references/when-it-goes-wrong.md): when a command fails, a feature misbehaves
  or `done` warns, and what to write in a verdict.
- [Exit codes](references/exit-codes.md): what to do for a failed command's `error.code`.
- [The envelope](references/envelope.md): to read a command's output, or print it in one line.

## Check a change

A feature file is a map, with no steps to run in order. Decide what your change needs checked, and
drive that. Run `bun verify --help` for the commands, and `bun verify <command> --help` for a
command's flags, before you guess one. When anything goes wrong, read
[When it goes wrong](references/when-it-goes-wrong.md).

1. In [Features](references/features.md), find each feature your change touches or your task names,
   and read its map.
2. Start the target your task names, or the first launch target in
   [Drive this app](#drive-this-app). `up` starts a launch target's app from your worktree. `attach`
   connects to an app that runs elsewhere, which never holds your edits. Run `bun verify doctor`.
   Expect: `data.passed: true`.
3. Take one feature at a time. When it needs a fresh start, run `up --restart` and `doctor` first,
   because a restart drops the feature's earlier commands from the report. Run
   `bun verify use --feature <feature>`, then drive each path your change can affect with the map's
   "How to drive it", and open each file in `evidence`.
4. Before the next feature, run
   `bun verify done --checked '<what you did, and what you then saw, in 1,000 characters or fewer>'`.
   Expect: `ok: true`, and no `warnings`.
5. Run `bun verify report --human`. Expect: a tick for each feature. Stop the run with `down`, or
   with `detach` for an attached app, so the run's processes free their memory before the push's git
   hook. Push, open the PR, and run `bun verify publish`. Expect: `ok: true`. Publish again after
   each later commit.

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

These hold for every feature, so keep them here and out of each map. The help marks each command
`[read]` or `[write]`, and a read-only target refuses each `[write]` command but `publish`.

<!-- repo: conventions -->

- Check a change on `local`, the read-write test build with a scripted model. Run
  `bun verify use --target local`, then `bun verify up`.
- When your task names `preview`, check the pull request's preview, which is read-write. Push and
  open the pull request before you check it, then attach with the steps in
  [the preview setup](references/preview-setup.md). To check a later fix, push it, because a preview
  holds only what you pushed. Then run `attach --restart` in place of `up --restart`.
- On `preview`, run `action reset-data --model scripted`, then `sign-in`, wherever this skill or a
  map has `up --restart` for a fresh start. Do it before you queue the first reply too, because a
  preview starts with the real model.
- `prod` is the nixie somebody uses, and it is read-only. Run `bun verify use --target prod`, then
  `bun verify attach`, as [the prod check](references/prod-check.md) says.
- Run `NIXIE_VERIFY_CODE=1 bun verify up --restart` for a map that names that start variable, such
  as the [code map](references/feature-code.md). nixie then runs the model's code in Docker
  containers. Set `NIXIE_VERIFY_DRAW=1` in the same way for a map that names it, such as the
  [screens map](references/feature-screens.md). nixie then draws previews and unpacks npm packages
  in Docker. Set both when you need both. You need Docker only for these maps and the
  [computer map](references/feature-computer.md).
- Leave 1 GB of disk for the first start with `NIXIE_VERIFY_DRAW=1`, which downloads a browser to
  build the image that draws. On a slow link it takes over 10 minutes. After an edit, the next start
  installs the image's npm packages again.
- Find a page element by its role and accessible name, or by its text where a map says so. Wait for
  what a user would see next with `browser snapshot --until-text`. Wait for a fixed time only to
  show that nothing happens, such as a paused task that doesn't start.
- Run `bun verify sign-in` before you open a page, to sign the browser in as `hallway tablet`, or as
  `Preview browser` on `preview`. Add `--reset` to clear the browser's cookies, storage and tabs
  first. Skip it only to drive the enrol form, as the [sign-in map](references/feature-sign-in.md)
  says.
- A scripted model answers every turn from one queue. Queue each reply with `action script-reply`
  before the message or the event that starts its turn. An approval's answer and a reminder that
  comes due each start a conversation turn. Queue a reply to a task report only when `report` is
  `wake`. If a parent task started the reporting task, queue the reply for the parent. The default
  is `wake` without a trigger and `next-turn` with any trigger. With `none`, the report stays on the
  task.
- A turn with no queued reply fails, because the scripted model refuses its request, and the failed
  turn waits until you press "Retry" or send a message. Read why in the `scripted-model.refused`
  record of `conversation turn`. When a leftover reply answers the wrong turn, run `up --restart`.
- The test build keeps what each check since `up` left: rows, queued replies, waiting cards and open
  tabs. Find the item your check made, and read it before and after. Run `up --restart` before a
  check whose map needs a fresh start, then `doctor` again. The report keeps verdicts from earlier
  runs too, so record your own for each feature you check.
- The test build's clock runs at real speed. Move it forward with `action advance-clock`, by at most
  1,440 minutes a call. Only `up --restart` or `action reset-data` sets it back.
- Commands and pages name most records by a short ID, such as `nte_4k2p` for a note. Pass that ID to
  a flag that takes one. The tables hold long IDs.
- To check that a forget erased an item, read the item's events in the log before and after it, by
  the item's short ID:
  `db query "select kind, erased, payload is null as is_empty from events_log join events_short_ids using (subject_type, subject_id) where short_id = '<short ID>'"`.
  An erased event keeps its row and loses its payload, which held the text.
- Have the assistant read a note. Forget the note, then check that the transcript still contains
  what the assistant read. A later model request can repeat those words.
- Forget a reminder after it fires. Check that its delivered message stays and the schedule stops.
- Open a file in two tabs. Forget it in one. Check that the other drops the preview and name,
  including when it reconnects. Check the original file separately from messages that mention it.
- Click an entry or one of several buttons with the same name by its ref, from the last
  `browser snapshot`: `browser click --ref <ref>`.

- Before `bun verify publish`, read [Publish the report](references/publish.md).
- Declare the targets, actions, commands and doctor checks in the registry,
  [`create-verify-registry.ts`](../../../verify/src/verify/create-verify-registry.ts), and each
  feature's name, summary and area in
  [`verify-features.ts`](../../../verify/src/verify/verify-features.ts) beside it. Keep every call
  to nixie's API in [`app-client.ts`](../../../verify/src/verify/harness/app-client.ts), so a change
  of the API changes one file. Run `bun verify lint` after you change any of them.

<!-- /repo -->

**Reply:** the PR link that `bun verify publish` returned in `data.pr.url`, and each feature you
could not check, with the command that failed and its `error.code`, or what its map says and what
you saw.
