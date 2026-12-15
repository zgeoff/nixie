# Agent Guidelines

This repo is nixie, a self-hosted personal assistant platform that works for one person. This branch
holds a prototype that rebuilds it from typed features and one `execute` tool.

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
| `project-testing`      | the same, beside `testing` — nixie's lanes, harnesses and MSW server               |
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

This branch holds a prototype: a Bun workspace of small packages that a distribution assembles.
Every package takes the name `@heynixie/<folder>`, except a distribution, which takes
`@heynixie/distribution-<folder>`. Each package exports `.` from `src/index.ts` and ships only `src`
in its tarball.

```text
packages/core/        features, operations, assembly, dispatch, receipts and the resource host
packages/fixtures/    in-memory store, fake clock and fixed policies
packages/evaluator/   runs a model's program against the typed client within limits
packages/harness-*/   one harness each: the Agent SDK, or a scripted model
packages/<feature>/   one feature each, such as notebook or reminders
distributions/<name>/ one assembled assistant each, with the links between its features
```

## Packages

Dependencies:

- Declare every external version once, in the root `workspaces.catalog`. In a package, write
  `"catalog:"` for an external dependency and `"workspace:*"` for an internal one.
- Declare only tooling in the root `package.json`.
- Pin exact versions, with no `^` or `~` ranges, in hand-written edits too.

Boundaries:

- `turbo boundaries` checks each dependency against the tags in the root `turbo.json`.
- Core depends on no workspace package, and never names a feature. `chex name-leaks` fails a feature
  name in `packages/core/src`.
- A feature package and a plug (fixtures, the evaluator, a harness) depend on core alone.
- A distribution may depend on any package. Put code that knows two features there.
- Import another package only through its name, never by a path into its folder.
- The `zgeoff/import-zones` lint rule lets only `packages/harness-sdk` import the Agent SDK.
- When `turbo boundaries` or an import-zones error refuses an import, move the code to the package
  that owns it. Loosen a tag or a zone only when the user agrees.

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
- Rerun the test files you're working on by naming them: `bun run test <file>` for a unit test and
  `bun run test:heavy <file>` for a `.heavy.test.ts` file. `git add` a new test file first. The
  pre-push hook runs the unit tests related to the files you push.
- Leave folders, lanes, the whole suite and `bun run check` to CI, which runs them on every push.
  Outside CI, rig refuses a wide test run and says why.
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
