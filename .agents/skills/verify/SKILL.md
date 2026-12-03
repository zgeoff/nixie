---
name: verify
description:
  "Uses nixie the way its user would with `bun verify`, on a local test build or a pull request's
  preview, and records the verdict that a feature works. Load it before you check a change in the
  running app, put the verdicts in a PR, or check prod after a release."
metadata:
  wringer-template: 'sha256:75f69700f77f'
  wringer-command: bun verify
---

# Verify nixie

Use `bun verify` to start the app, use each feature your change touches the way a user would, and
record a verdict that it works. Put the report in the PR with `bun verify publish`, and hand back
the PR link and each feature you could not verify. Leave `bun verify gate` to CI, which fails a PR
that changes a feature with no verdict in its description.

## Key rules

- [Check a change](#check-a-change): for each changed feature, run `journey run`, judge its result
  and the end state in one turn, then `done`.
- [Read the envelope](#read-the-envelope): branch on the exit code and `error.code`, never on the
  message.
- [Targets](#targets): check a change on a launch target.
- [Commands](#commands): read `--help` before you guess a flag.
- [Edit the skill and the registry](#edit-the-skill-and-the-registry): map each new file, and run
  `lint`.

## References

- [Exit codes](references/exit-codes.md): when a command fails, what to do for its exit code and
  `error.code`.
- [Edit the skill](references/edit-the-skill.md): before you edit this skill or a feature file.
- [Command output](references/command-output.md): the envelope's fields, `use`, and how to map a new
  file.
- [Publish the report](references/publish.md): at step 10 of Check a change.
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
2. Pick the target your task names, or the first launch target in the [Targets](#targets) table. Run
   the commands in its row. Expect from `up` or `attach`: `ok: true`, and the app's endpoints in
   `data.endpoints`. The run lasts until `down` or `detach`.
3. Run `bun verify doctor`. Expect: `data.passed: true`. When a check fails, fix its cause, and run
   `doctor` again.
4. Run `bun verify journey run <feature>` for a feature in [References](#references). It runs the
   `bash` blocks of the feature's `## Journey` as one bash script, and stops at the first command
   that fails. Expect: `ok: true`. On an `error.code` other than `check-failed`, do what its row in
   [Exit codes](references/exit-codes.md) says.
5. Judge the result's `data` in one turn, then act on it:
   - Open the `evidence` of each `data.judge` item, and decide whether its `text` holds. Compare
     `data.final` and the app with `data.endState`.
   - After a `check-failed`, read `data.stop`: the failed command (`line`, `shell`), its result
     (`error`, `data`), and its step's prose (`expect`).
   - When the journey passed, each judge item holds and the end state matches, go on to step 6.
   - When your change broke the feature, fix the app's code. Then run `bun verify up --restart`,
     `bun verify doctor` and `journey run` again.
   - When your change means to change the journey or the end state, fix the feature's file, run
     `bun verify lint`, and run `journey run` again.
   - Otherwise, such as a `read-only` failure or a bug your change did not cause, skip `done`. List
     the feature in your reply with the end state you expected and the `data` you got.
6. Record the verdict:
   - Finish each edit to a file the feature owns first. An edit after `done` makes the verdict
     `stale`, which the gate still passes and the report marks as verified at an earlier state.
   - Once the end state matches in step 5, run `bun verify done`. Expect: `ok: true`.
   - `done` fails with `check-failed` until a journey command succeeds after `doctor`, and when the
     feature's last `journey run` in this run failed.
7. Repeat steps 4 to 6 for each feature with `changed: true`, and for each feature your task names,
   in the order of the table in [References](#references). When the [Targets](#targets) section says
   to run a feature's journey last, do so.
8. Run `bun verify report --human`. Expect: each changed feature you did not skip in step 5 shows as
   verified, or as verified at an earlier state. Repeat steps 4 to 6 for each feature with none.
9. End the run: `bun verify down` after `up`, or `bun verify detach` after `attach`. `down` stops
   the app before you push, so it does not hold memory during the push's git hook. `publish` does
   not need the app.
10. Push the branch, and open a PR for it when none is open: `publish` fails without one. Publish
    with [the publish steps](references/publish.md), even when you skipped a feature.

## Read the envelope

Each command prints one JSON envelope as its last line. Read `ok`, then `data` on success, or
`error.code` and `error.hint` on failure. [Command output](references/command-output.md) lists the
other fields and `--brief`. When a command fails, follow its row in
[Exit codes](references/exit-codes.md).

## Targets

Push your edits to get them onto `preview`. They never reach `prod`. `use --target <target>` points
every later command at a target; [Command output](references/command-output.md) says how.

<!-- repo: targets -->

| Target    | Start with                                                  | Access     | Notes                                                               |
| --------- | ----------------------------------------------------------- | ---------- | ------------------------------------------------------------------- |
| `local`   | `bun verify use --target local`, then `bun verify up`       | read-write | Test build, scripted model.                                         |
| `preview` | `bun verify use --target preview`, then `bun verify attach` | read-write | The PR's preview, real model; [setup](references/preview-setup.md). |
| `prod`    | `bun verify use --target prod`, then `bun verify attach`    | read-only  | [The prod check](references/prod-check.md).                         |

<!-- /repo -->

## Commands

Run `bun verify --help` for the list, with each command marked `[read]` or `[write]`. A read-only
target refuses each `[write]` command except `publish`.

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

Map each new file in the registry, as [Command output](references/command-output.md) says. Before
you edit this skill or a feature file, read [Edit the skill](references/edit-the-skill.md). Run
`bun verify lint` after each change to the skill, a feature file or the registry.

**Reply:** the PR link that `bun verify publish` returned in `data.pr.url`, and each feature you
could not verify, with the command that failed and its `error.code`, or the end state you expected
and the `data` you got.
