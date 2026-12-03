---
name: verify
description:
  "Uses nixie the way its user would with `bun verify`, on a local test build or a pull request's
  preview, and records the verdict that a feature works. Load it before you check a change in the
  running app, put the verdicts in a PR, or check prod after a release."
metadata:
  wringer-template: 'sha256:d1beab5ea9f4'
  wringer-command: bun verify
---

# Verify nixie

Use `bun verify` to start the app, use each feature your change touches the way a user would, and
record a verdict that it works. Put the report in the PR with `bun verify publish`, and hand back
the PR link and each feature you could not verify. Leave `bun verify gate` to CI: it reads the
report from the PR description, and fails a PR that changes a feature with no verdict there.

## Key rules

- [Check a change](#check-a-change): for each changed feature, run `journey run`, judge its result
  and the end state in one turn, then `done`.
- [Read the envelope](#read-the-envelope): branch on the exit code and `error.code`, never on the
  message, which can change in any release.
- [Targets](#targets): check a change on a launch target, a target whose app `bun verify up` starts
  from your worktree.
- [Commands](#commands): read `--help` before you guess a flag.
- [Edit the skill and the registry](#edit-the-skill-and-the-registry): map each new file in the
  registry, read the reference before you edit the skill, and run `lint`.

## References

- [Exit codes](references/exit-codes.md): when a command fails, what to do for its exit code and
  `error.code`.
- [Edit the skill](references/edit-the-skill.md): before you edit this skill or a feature file.
- [Features](references/features.md): to find a feature's file. Read that file before you run its
  journey.

## Check a change

1. Run `bun verify report`. In `data.report.features`, a feature shows `changed: true` when a file
   that its `entries` import, or that matches its `extra` or `paths`, in the
   [registry](#edit-the-skill-and-the-registry) differs from the default branch, committed or not.
2. Pick the target your task names. When it names none, take the first launch target in the
   [Targets](#targets) table. Run the commands in its row. `up` or `attach` starts a run, which
   lasts until `down` or `detach`. Expect from `up` or `attach`: `ok: true`, and the app's endpoints
   in `data.endpoints`.
3. Run `bun verify doctor`. Expect: `data.passed: true`. When a check fails, fix its cause, and run
   `doctor` again.
4. Run `bun verify journey run <feature>` for a feature in [Features](references/features.md). It
   runs the `bash` blocks of the feature's `## Journey` as one bash script, and stops at the first
   command that fails. Expect: `ok: true`. On an `error.code` other than `check-failed`, do what its
   row in [Exit codes](references/exit-codes.md) says.
5. Judge the result's `data` in one turn, then act on it:
   - Open the `evidence` of each `data.judge` item, and decide whether its `text` holds. Compare
     `data.final` and the app with `data.endState`.
   - After a `check-failed`, read `data.stop`: the command that stopped the journey (`line`,
     `shell`), what it returned (`error`, `data`), and its step's prose (`expect`).
   - When the journey passed, each judge item holds and the end state matches, go on to step 6.
   - When your change broke the feature, fix the app's code. Then run `bun verify up --restart`,
     `bun verify doctor` and `journey run` again.
   - When your change means to change the journey or the end state, fix the feature's file, run
     `bun verify lint`, and run `journey run` again.
   - In any other case, such as a `read-only` failure or a bug your change did not cause, skip
     `done` for this feature. List it in your reply with the end state you expected and the `data`
     you got.
6. Record the verdict:
   - Finish each edit to a file the feature owns first, so the verdict covers your final code. An
     edit after `done` makes the verdict `stale`. The gate still passes a stale verdict, and the
     report marks it verified at an earlier state. A commit alone leaves the verdict as it was.
   - Once the end state matches in step 5, run `bun verify done`. Expect: `ok: true`. `done` records
     a verdict for the feature that `use --feature` set.
   - `done` fails with `check-failed` until a journey command succeeds after `doctor`, and when the
     feature's last `journey run` in this run failed.
7. Repeat steps 4 to 6 for each feature with `changed: true`, and for each feature your task names,
   in the order that [Features](references/features.md) lists them. When the [Targets](#targets)
   section says to run a feature's journey last, run it after every other journey.
8. Run `bun verify report --human` to read the report. Expect: each changed feature you did not skip
   in step 5 shows as verified, or as verified at an earlier state. Repeat steps 4 to 6 for each
   feature with no verdict.
9. End the run: `bun verify down` after `up`, or `bun verify detach` after `attach`. `down` stops
   the app before you push, so it does not hold memory while the push's git hook runs. `publish`
   uploads files and writes the report, and does not need the app.
10. Push the branch, and open a PR for it when none is open. Without an open PR, `publish` fails and
    writes nothing. Run `bun verify publish`, even when you skipped a feature. To write to a PR
    other than the branch's own, add `--pr <number>`. Expect: `ok: true`, and `data.action` of
    `created`, `replaced` or `unchanged`. It writes the report into the PR's description, the only
    report the gate reads. After a later edit or rebase, run `publish` again, so the report marks
    each stale verdict. You do not need to run the journey again.

## Read the envelope

Each command prints one JSON envelope as its last line, or text with `--human`. A streaming command,
such as `doctor`, prints JSON event lines before the envelope.

Add `--brief` to print one short line and no event lines. Use it when you only need to know whether
the command passed. The line holds:

- `<command> ok=<true|false>`;
- `error.code` and `error.message` on failure, or `data` on success, each cut at 200 characters;
- `truncatedPath`, when the data was too large;
- `evidence=<count>`.

`--brief` leaves out `error.hint`. Run the command again without `--brief` to read the hint.

Read these fields:

- `ok`, then `data` on success, or `error.code`, `error.message` and `error.hint` on failure;
- `evidence`: the files the command kept, under `.wringer/`;
- `truncatedPath`: the file that holds `data` when it was too large to print.

When a command fails, find its exit code and `error.code` in [Exit codes](references/exit-codes.md),
and do what that row says.

## Targets

Start a launch target's app with `bun verify up`, and stop it with `bun verify down`. Connect to an
attach target, a target whose app runs apart from `bun verify`, with `bun verify attach`.
`bun verify detach` leaves it running. Your edits never reach an attach target's app, so check a
change on a launch target.

Run `bun verify use --target <target>` to point every later command at a target. `use` saves the
choice in this worktree's `.wringer/`, for every shell and session. `--target` on one command points
that command alone. A command with neither runs on the registry's first target, so run `use` first.

<!-- repo: targets -->

Push your edits to get them onto `preview`. They never reach `prod`.

| Target    | Start with                                                  | Access     | Notes                                                               |
| --------- | ----------------------------------------------------------- | ---------- | ------------------------------------------------------------------- |
| `local`   | `bun verify use --target local`, then `bun verify up`       | read-write | Test build, scripted model.                                         |
| `preview` | `bun verify use --target preview`, then `bun verify attach` | read-write | The PR's preview, real model; [setup](references/preview-setup.md). |
| `prod`    | `bun verify use --target prod`, then `bun verify attach`    | read-only  | [The prod check](references/prod-check.md).                         |

<!-- /repo -->

## Commands

Run `bun verify --help` for the list, with each command marked `[read]` or `[write]`. A read-only
target refuses each `[write]` command except `publish`, which writes no app data. `up` and `down`
are `[read]`, but start and stop the app. Run `bun verify <command> --help` for a command's flags.
The top-level list shows only the name of a group, such as `action`: run `bun verify <group> --help`
for its commands.

- Write a negative number with `=`, as in `--offset=-5`.
- Pass an object as JSON text, as in `--filter '{"shelf":"top"}'`.

<!-- repo: commands -->

- `browser type` and `browser click` take `--role` with `--name`, or `--ref`.
- Run `bun verify sign-in` to sign the browser in through the enrol form as the device
  `hallway tablet`, or pass `--device` to name another. A signed-in browser keeps its session. Add
  `--reset` to start from a browser with no cookies, storage or tabs.

<!-- /repo -->

## Edit the skill and the registry

<!-- repo: registry -->

Declare the registry in
[`create-verify-registry.ts`](../../../verify/src/verify/create-verify-registry.ts) and each
feature's paths in [`build-feature-files.ts`](../../../verify/src/verify/build-feature-files.ts).
Put code that every turn runs in its core paths.

<!-- /repo -->

In the registry, map each file your change adds. A file that a feature's entry imports needs no
edit. Add any other file to a feature's `extra`, to `.shared()` or to `.ignore()`. The gate fails on
a changed file that no feature owns and no glob matches. Add a file that the running app never
reads, such as a test, to `.ignore()`. `bun verify features` lists each feature's entries and how
many files they reach, and `bun verify features --feature <name>` lists those files.

When a change to a feature breaks its journey, fix the journey in the same PR. Before you edit this
skill or a feature file, read [Edit the skill](references/edit-the-skill.md). After you change this
skill, a feature file or the registry, run `bun verify lint`, and fix each failure it reports.

**Reply:** the PR link that `bun verify publish` returned in `data.pr.url`, and each feature you
could not verify, with the command that failed and its `error.code`, or the end state you expected
and the `data` you got.
