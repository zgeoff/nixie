# Command output

How to read a command's output, which targets `use` picks, what the flags do, and how to map a new
file.

## Contents

- [Read the envelope](#read-the-envelope)
- [Targets](#targets)
- [Commands](#commands)
- [Edit the skill and the registry](#edit-the-skill-and-the-registry)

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

When a command fails, find its exit code and `error.code` in [Exit codes](exit-codes.md), and do
what that row says.

## Targets

Start a launch target's app with `bun verify up`, and stop it with `bun verify down`. Connect to an
attach target, a target whose app runs apart from `bun verify`, with `bun verify attach`.
`bun verify detach` leaves it running. Push your edits to get them onto `preview`. They never reach
`prod`.

Run `bun verify use --target <target>` to point every later command at a target. `use` saves the
choice in this worktree's `.wringer/`, for every shell and session. `--target` on one command points
that command alone. A command with neither runs on the registry's first target, so run `use` first.

## Commands

Run `bun verify --help` for the list, with each command marked `[read]` or `[write]`. A read-only
target refuses each `[write]` command except `publish`, which writes no app data. `up` and `down`
are `[read]`, but start and stop the app. Run `bun verify <command> --help` for a command's flags.
The top-level list shows only the name of a group, such as `action`: run `bun verify <group> --help`
for its commands.

## Edit the skill and the registry

In the registry, map each file your change adds. A file that a feature's entry imports needs no
edit. Add any other file to a feature's `extra`, to `.shared()` or to `.ignore()`. The gate fails on
a changed file that no feature owns and no glob matches. Add a file that the running app never
reads, such as a test, to `.ignore()`. `bun verify features` lists each feature's entries and how
many files they reach, and `bun verify features --feature <name>` lists those files.

When a change to a feature breaks its journey, fix the journey in the same PR. Before you edit this
skill or a feature file, read [Edit the skill](edit-the-skill.md). After you change this skill, a
feature file or the registry, run `bun verify lint`, and fix each failure it reports.
