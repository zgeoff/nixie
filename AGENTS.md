# Agent Guidelines

This repo is nixie, a self-hosted personal assistant platform that works for one person.
`docs/architecture/` describes what is built, and `docs/decisions/` records the choices the user
agreed.

## Vision

Aim every design, build and review decision at these goals:

- nixie gets work done in the background, and the user never manages nixie or thinks about how.
- The user can look inside the system and change it whenever they want, and nixie shows the user
  nothing they did not ask for.
- The assistant can tell the user what nixie did and why, and the client shows the user the same
  with no model in between.
- The user sets a limit once, such as a task's budget or a list of people nixie may email, and nixie
  asks the user only when nixie needs to go past one.
- The user's data stays on hardware the user controls, even when that makes a feature harder to set
  up.
- nixie decides each action by the user's rules, so the same action in the same context always gets
  the same answer.
- nixie ships with no persona, no tasks and no rules for any one person.

## Required reading

The rules a task needs are not repeated here. Load the skill for the work before starting it.

| Skill                  | Load before                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `code-style`           | writing, reviewing, or renaming any TypeScript — the shared function-verb taxonomy |
| `project-code-style`   | the same, beside `code-style` — library-called names and tool descriptions         |
| `testing`              | designing, writing, or reviewing tests                                             |
| `project-testing`      | the same, beside `testing` — nixie's lanes and testbeds                            |
| `docs-writing`         | writing or editing any committed prose: `docs/`, READMEs, this file, skills        |
| `project-docs-writing` | the same, beside `docs-writing` — nixie's own prose rules                          |
| `ci-design`            | adding or changing a workflow, a job or a step                                     |
| `project-ci-design`    | the same, beside `ci-design` — nixie's test budget and required checks             |
| `skill-writing`        | writing or editing a skill                                                         |
| `cold-read`            | checking a skill you wrote or changed, before its PR                               |
| `deslop`               | editing the prose of a skill you wrote or changed, before its PR                   |

When you write or edit a skill:

1. Load the `skill-writing`, `cold-read` and `deslop` skills from your agent's own install. This
   repo keeps no copy of them.
2. Do every step in the "Check it" section of the `skill-writing` skill, then tick the Deslop and
   Cold read lines in the `## Checks` section of the PR template, each with the commit you checked.

## Repo structure

nixie is one Bun workspace, which the [code layout](docs/architecture/code-layout.md) describes.
Every package takes the name `@heynixie/<folder>`, is private, and is consumed as source through an
`exports` map whose `.` points at `src/index.ts`. Add a second named subpath, such as
`./test-utils`, only when another package needs it, and never a wildcard.

```text
packages/        core, adapters, features and pure libraries, one package each
distributions/   programs that wire plain packages together; the standard one is nixie
migration/       the offline import from v1; deleting this folder leaves a working build
testbeds/        tests that run a package on a real SQLite store; nothing depends on them
scripts/         repo tooling, such as the boundary checks
docs/
  architecture/  what is built
  decisions/     numbered decision records
```

## Packages

Dependencies:

- Declare every external version once, in the root `workspaces.catalog`. In a package, write
  `"catalog:"` for an external dependency and `"workspace:*"` for an internal one.
- Declare only tooling in the root `package.json`.
- Pin exact versions, with no `^` or `~` ranges, in hand-written edits too. `bun add` saves exact
  versions.

Boundaries:

- Give each package one tag in its `turbo.json`. `bun run boundaries` runs `turbo boundaries`, which
  checks every dependency, dev dependency and indirect dependency against the tag rules in the root
  `turbo.json`. It also fails a package with no tag, a tag its folder doesn't allow, a name that
  doesn't match its folder, or a wildcard export.
- `lib` depends only on libs. `core` and `adapter` depend only on core and libs. `feature` depends
  only on core and libs: never on another feature and never on an adapter, so a distribution can
  leave any feature out. A feature declares each port it needs, and the distribution wires it.
- `distribution` depends on core, libs, adapters and features. `migration` may depend on anything
  but a testbed. `testbed` depends on core, libs, adapters and features. No tag allows `migration`
  outside `migration/`, and no tag allows `testbed`.
- A test that needs a real SQLite store lives in `testbeds/<name>/`, beside a small module that
  wires the package to the store. turbo counts dev dependencies, so a core or feature package can't
  list the store even for its tests.
- `chex name-leaks` keeps each feature's folder name out of the `src/` of every core package.
- When `turbo boundaries` or an import-zones error refuses an import, move the code to the package
  that owns it. Loosen a tag or a zone only when the user agrees, because each one records a choice
  about architecture. `turbo.heavy.test.ts` proves that each rule refuses a real violation.

The `zgeoff/import-zones` lint rule refuses each of these imports outside the files named for it:

- `bun:sqlite`: `packages/store-sqlite`, and the two files of the offline v1 reader that the lint
  config names.
- `node:crypto`, and calls to `crypto.subtle`: `packages/events`, and the two v1 cipher files that
  the lint config names. `crypto.randomUUID()` is allowed everywhere.
- `@heynixie/store-sqlite`: `distributions/`, `migration/` and `testbeds/`.

## Working here

- **Choices that need the user.** The user decides architecture, framework, library and technology
  choices, naming, and anything about how nixie feels to use. Bring each such choice to the user
  with its options, a recommendation and the trade-off. Write a decision record only for what the
  user agreed. Run spikes, close questions that evidence or an existing decision settles, and set
  configurable defaults for tuning values without asking.
- **Repo-sync PRs.** A sync PR that repo-sync opens merges without asking, once CI is green.
- **Plans.** Put a plan for work about to be built in its Linear issue or its PR, never in `docs/`.
  Keep planned work, open choices and later stages in the nixie project in Linear.

## Database

- Every ID that names a record, an actor, a key or an event is random, from `crypto.randomUUID()`,
  and never a row number or any other sequence.
- Each package that owns tables names them `<owner>_*` and ships its own migration steps. Never
  change a released step: the store records each step's checksum and refuses to open on a change.

## Public repo

The repo is public, and everything pushed to it stays public: commits, PRs, issues and review
replies. Keep your own environment out of it, so your setup never leaks through your work.

- Leave out home directory paths, host names, private network names, cloud details, and the names of
  the tools and agents you work with. A private deployment repo holds a deployment's details.
- Explain each choice by what nixie needs, so the reason stays true when other products change.

gitleaks scans each commit and each PR for secrets and tailnet host names, and the pre-push hook
refuses a branch that adds your home directory or host name.

## Secrets

Secrets live in the `nixie` 1Password vault. Read a secret with
`op read 'op://nixie/<item>/<field>'` straight into the command that uses it. Never print a token or
a secret value, and never write one to a file in the repo.

## Toolchain

- Bun is pinned in `.bun-version`. `bun run format` fixes formatting.
- Rerun the test files you're working on by naming them, with the commands in the `project-testing`
  skill. The pre-push hook runs the unit tests related to the files you push, so don't run
  `bun run test:related` by hand first.
- Leave folders, lanes, the whole suite and `bun run check` to CI, which runs them on every push.
  Outside CI, rig and the test preload refuse a wide test run and say why. Run a whole lane only
  when a runbook's command sets `RIG_ALLOW_WIDE_RUN=1`.
- lefthook runs the light checks before a commit, and the pre-push hook is the local check before a
  push. Leave the heavier checks to CI, because the host may have little memory.
- `bun run lint` runs oxlint on its syntax rules. `bun run lint:full` adds the type-aware pass and
  its type check. Both call oxlint. oxlint finds `tsrs-lint`, a binary the `tsrs` package ships, and
  runs it in tsgolint's place, because stock tsgolint runs out of memory under 2 GiB. The script
  sets `TSRS_FAST=1`, tsrs's fast mode. `lint:full` is CI-only: never run it locally.
- A bare `bun run lint` and `bun run typecheck` refuse outside CI. CI runs them on the whole repo,
  and the pre-push hook lints the files you push and typechecks the packages they change. To check
  your work earlier, lint named files with `bun run lint <file>...`, or typecheck one package by
  running `bun run typecheck` in its folder.
