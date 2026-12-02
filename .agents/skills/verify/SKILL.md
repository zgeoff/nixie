---
name: verify
description:
  "Uses nixie the way its user would with `bun verify`, on a local test build or a pull request's
  preview, and records the verdict that a feature works. Load it before you check a change in the
  running app, put the verdicts in a PR, or check prod after a release."
metadata:
  wringer-template: 'sha256:412d4d5d3314'
  wringer-command: bun verify
---

# Verify nixie

Use `bun verify` to start the app, use each feature your change touches the way a user would, and
record a verdict that it works. Put the report in the PR with `bun verify publish`, and hand back
the PR link and each feature you could not verify. Leave `bun verify gate` to CI: it reads the
report from the PR description, and fails a PR that changes a feature with no verdict there.

## Key rules

- [Check a change](#check-a-change): for each changed feature, run its journey, check the end state,
  then `done`.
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
- [Publish the report](references/publish.md): at step 9 of Check a change.
- [Preview setup](references/preview-setup.md) and [the prod check](references/prod-check.md):
  before you attach to `preview` or `prod`.

Read a feature's file before you run its journey.

<!-- wringer:features -->

| Feature            | Summary                                   | File                                                                                 |
| ------------------ | ----------------------------------------- | ------------------------------------------------------------------------------------ |
| sign-in-enrol      | Enrol a browser                           | [references/feature-sign-in-enrol.md](references/feature-sign-in-enrol.md)           |
| chat-turn          | Send a message and see the reply          | [references/feature-chat-turn.md](references/feature-chat-turn.md)                   |
| memory-approval    | Approve a proposed memory                 | [references/feature-memory-approval.md](references/feature-memory-approval.md)       |
| policy-proposal    | Approve a call an ask rule held           | [references/feature-policy-proposal.md](references/feature-policy-proposal.md)       |
| rule-condition     | Approve a conditional rule                | [references/feature-rule-condition.md](references/feature-rule-condition.md)         |
| task-control       | Pause and resume a task                   | [references/feature-task-control.md](references/feature-task-control.md)             |
| coding-session     | Start a coding session from chat          | [references/feature-coding-session.md](references/feature-coding-session.md)         |
| coding-supervision | Supervise a coding session                | [references/feature-coding-supervision.md](references/feature-coding-supervision.md) |
| call-hand-off      | Hand a question off in a call             | [references/feature-call-hand-off.md](references/feature-call-hand-off.md)           |
| call-screen        | Start a call and hang up                  | [references/feature-call-screen.md](references/feature-call-screen.md)               |
| call-device-show   | Show an answer on the call's device       | [references/feature-call-device-show.md](references/feature-call-device-show.md)     |
| rule-conflicts     | Resolve a rule conflict                   | [references/feature-rule-conflicts.md](references/feature-rule-conflicts.md)         |
| drawing            | Draw and edit a picture                   | [references/feature-drawing.md](references/feature-drawing.md)                       |
| images-page        | Browse and forget images                  | [references/feature-images-page.md](references/feature-images-page.md)               |
| places-page        | Manage places                             | [references/feature-places-page.md](references/feature-places-page.md)               |
| notebook-pages     | Browse, retire and forget notes           | [references/feature-notebook-pages.md](references/feature-notebook-pages.md)         |
| google-connections | Connect a Google account and forget it    | [references/feature-google-connections.md](references/feature-google-connections.md) |
| google-off         | Turn Google off                           | [references/feature-google-off.md](references/feature-google-off.md)                 |
| admin-page         | Read health, meet the passkey             | [references/feature-admin-page.md](references/feature-admin-page.md)                 |
| notices-page       | Turn notices on                           | [references/feature-notices-page.md](references/feature-notices-page.md)             |
| mcp-servers        | Connect an MCP server, and call its tool  | [references/feature-mcp-servers.md](references/feature-mcp-servers.md)               |
| computer-shell     | Write and read back a shell file          | [references/feature-computer-shell.md](references/feature-computer-shell.md)         |
| computer-browser   | Open a page in the assistant's browser    | [references/feature-computer-browser.md](references/feature-computer-browser.md)     |
| computer-screen    | Click a point of the assistant's desktop  | [references/feature-computer-screen.md](references/feature-computer-screen.md)       |
| computer-watch     | Watch the assistant's desktop             | [references/feature-computer-watch.md](references/feature-computer-watch.md)         |
| computer-off       | Turn the computer off                     | [references/feature-computer-off.md](references/feature-computer-off.md)             |
| trusted-places     | Trust a site once                         | [references/feature-trusted-places.md](references/feature-trusted-places.md)         |
| place-trust-card   | Trust a place from a card                 | [references/feature-place-trust-card.md](references/feature-place-trust-card.md)     |
| job-skills         | Give a job its skills                     | [references/feature-job-skills.md](references/feature-job-skills.md)                 |
| calls-off          | Turn calls off                            | [references/feature-calls-off.md](references/feature-calls-off.md)                   |
| devices-off        | Turn devices off                          | [references/feature-devices-off.md](references/feature-devices-off.md)               |
| mcp-off            | Turn MCP off                              | [references/feature-mcp-off.md](references/feature-mcp-off.md)                       |
| coding-off         | Turn coding off                           | [references/feature-coding-off.md](references/feature-coding-off.md)                 |
| mail-off           | Turn mail off                             | [references/feature-mail-off.md](references/feature-mail-off.md)                     |
| search-images-off  | Turn search and images off                | [references/feature-search-images-off.md](references/feature-search-images-off.md)   |
| spend-off          | Turn spending off                         | [references/feature-spend-off.md](references/feature-spend-off.md)                   |
| spend-routes       | Read each route's counts                  | [references/feature-spend-routes.md](references/feature-spend-routes.md)             |
| device-in-browser  | Open the browser's own device full screen | [references/feature-device-in-browser.md](references/feature-device-in-browser.md)   |
| device-view        | Open the browser's own device             | [references/feature-device-view.md](references/feature-device-view.md)               |
| live-updates       | Pause from the host, see it               | [references/feature-live-updates.md](references/feature-live-updates.md)             |
| device-screen      | Enrol a device and see a picture on it    | [references/feature-device-screen.md](references/feature-device-screen.md)           |
| mail-wake          | Mail wakes the chat                       | [references/feature-mail-wake.md](references/feature-mail-wake.md)                   |
| phone-text         | A text wakes the chat                     | [references/feature-phone-text.md](references/feature-phone-text.md)                 |
| gmail-tools        | Read a mail, approve a reply              | [references/feature-gmail-tools.md](references/feature-gmail-tools.md)               |
| gmail-wake         | A matching Gmail mail wakes the chat      | [references/feature-gmail-wake.md](references/feature-gmail-wake.md)                 |
| calendar-tools     | Read the calendar, approve an invite      | [references/feature-calendar-tools.md](references/feature-calendar-tools.md)         |
| drive-tools        | Search and create files                   | [references/feature-drive-tools.md](references/feature-drive-tools.md)               |
| conversation-reset | Reset the conversation from the host      | [references/feature-conversation-reset.md](references/feature-conversation-reset.md) |
| device-layout      | Lay out a screen in regions               | [references/feature-device-layout.md](references/feature-device-layout.md)           |

<!-- /wringer:features -->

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
4. Run the journey from the feature's file in [References](#references). Its first line,
   `use --feature`, records each later command under that feature, and leaves the target as it is.
   Expect: each command exits 0. When one fails, do what its row in
   [Exit codes](references/exit-codes.md) says.
5. Compare the app with the feature's end state:
   - When it matches, and no command failed with `read-only`, go on to step 6.
   - When your change broke the feature, fix the app's code. Then run `bun verify up --restart`,
     `bun verify doctor` and the journey again.
   - When your change means to change the end state, fix the feature's file, and run
     `bun verify lint`. Then run the journey again.
   - In any other case, such as a `read-only` failure or a bug your change did not cause, skip
     `done` for this feature. List it in your reply with the end state you expected and the `data`
     you got.
6. Record the verdict:
   - Finish each edit to a file the feature owns first, so the verdict covers your final code. An
     edit after `done` makes the verdict `stale`. The gate still passes a stale verdict, and the
     report marks it verified at an earlier state. A commit alone leaves the verdict as it was.
   - Once the end state matches in step 5, run `bun verify done`. Expect: `ok: true`. `done` records
     a verdict for the feature that `use --feature` set.
   - `done` checks only that a journey command succeeded after `doctor`, and never reads the end
     state. Until a journey command succeeds, `done` fails with `check-failed`.
7. Repeat steps 4 to 6 for each feature with `changed: true`, and for each feature your task names,
   in the order of the table in [References](#references). When the [Targets](#targets) section says
   to run a feature's journey last, run it after every other journey.
8. Run `bun verify report --human` to read the report. Expect: each changed feature you did not skip
   in step 5 shows as verified, or as verified at an earlier state. Repeat steps 4 to 6 for each
   feature with no verdict.
9. Push the branch, and open a PR for it when none is open. Without an open PR, `publish` fails and
   writes nothing. Publish with [the publish steps](references/publish.md), even when you skipped a
   feature. To write to a PR other than the branch's own, add `--pr <number>`. Expect: `ok: true`,
   and `data.action` of `created`, `replaced` or `unchanged`. It writes the report into the PR's
   description, the only report the gate reads. After a later edit or rebase, run `publish` again,
   so the report marks each stale verdict. You do not need to run the journey again.
10. End the run: `bun verify down` after `up`, or `bun verify detach` after `attach`.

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
