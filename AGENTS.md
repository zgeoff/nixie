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
- The user sets a limit once, such as a list of people nixie may email, and nixie asks the user only
  when nixie needs to go past one.
- The user's data stays on hardware the user controls, even when that makes a feature harder to set
  up.
- nixie decides each action by the user's rules, so the same action in the same context always gets
  the same answer.
- nixie ships with no persona, no tasks and no rules for any one person.

## Required reading

Load the skill for the work before starting it, because this file repeats few of the rules a task
needs.

| Skill                  | Load before                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `code-style`           | writing, reviewing, or renaming any TypeScript — the shared function-verb taxonomy |
| `project-code-style`   | the same, beside `code-style` — library-called names; operations' names and text   |
| `testing`              | designing, writing, or reviewing tests                                             |
| `project-testing`      | the same, beside `testing` — nixie's test commands and real-SQLite tests           |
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

nixie is one Bun workspace. Find its folders, what each package holds and may import, and the check
that holds each boundary in the [code layout](docs/architecture/code-layout.md). Name every package
`@heynixie/<folder>`, or `@heynixie/test-<folder>` under `testing/`, keep it private, and say what
it holds in its `description`. After you add or remove a package, change a description, or change an
edge in `.oxlintrc.json`, run `bun run package-map`, which writes the package map into the code
layout. Give every package an `exports` map whose `.` points at `src/index.ts`, and consume it as
source. Each subpath is an entry that other packages can import, so add a second one, such as
`./test-utils`, only when another package needs it. Never add a wildcard, which exports every file.

Each release publishes the API contract in `libs/contract/` and the Pulumi component in
`deploy/pulumi-k8s/` to npm. Keep `private: true` in the `package.json` of both, because the release
writes the published one itself. `deploy/` also holds the Compose recipe, which is no package.

## Packages

Dependencies:

- Declare every external version once, in the root `workspaces.catalog`. In a package, write
  `"catalog:"` for an external dependency and `"workspace:*"` for an internal one.
- Declare only tooling in the root `package.json`.
- Pin exact versions, with no `^` or `~` ranges, in hand-written edits too. `bun add` saves exact
  versions.
- Declare the Pulumi SDKs in `deploy/pulumi-k8s/` as peer dependencies with a `>=x <y` range as
  well, because the deployment's own program supplies them. Give no other package a range.

Boundaries:

- Put each package in the folder for its kind: a domain area with no I/O in `modules/`, code that
  belongs to no domain in `libs/`, one outside system in `adapters/`, and what a person runs in
  `apps/`. A new package under `modules/` is a feature. Put a package that only tests import in
  `testing/`. Put a change to the verify CLI, which checks a change in a running nixie, in
  `verify/`. Put a change to the throwaway test build of one pull request in `preview/`, which holds
  no package.
- Keep each feature free of every other feature and of every adapter, so a distribution can leave
  any feature out. Declare each port a feature needs in that feature, and wire it in the
  distribution.
- Never import `@heynixie/store-sqlite` in a core or feature package, even in a test, because lint
  refuses it there. Load the `project-testing` skill for how to test on a real store.
- When `bun run boundaries` or a `zgeoff/import-zones` lint error refuses an import, a `nixie/*`
  lint rule refuses state in a lib or another package's name in a string, or
  `bun run check:name-leaks` finds a feature's name in a core or `testing/` package, move the code
  to the package that owns it. For a name in a string, you can also have its owner pass the name in.
  When a PR loosens a zone or an edge, or adds a package to the core, give the reason in its body,
  and let review judge it.
- When you add or change an edge in `.oxlintrc.json` or a `nixie/*` rule in
  `scripts/oxlint/nixie-plugin.js`, add a test of what it refuses, as the `project-testing` skill
  says.
- When you change the API contract, run `bun run contract:snapshot`, and review the snapshot's diff
  for a break.
- After you add, rename or remove a public name of the kernel, or a member of one of its public
  types, run `bun run public-names` and commit the list.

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

- In `modules/` and `libs/`, take every ID from the ID source and every time from the clock that the
  distribution passes in, such as a transaction's `newID`, `newSubject` and `nowMs`. Wait with the
  clock's `sleep`, never `setTimeout`. A test then controls both, with the manual clock and the
  repeatable IDs of the kernel's test host.
- Keep every ID that names a record, an actor, a key or an event random and never a row number or
  any other sequence. Call `crypto.randomUUID()` only in `apps/` or an adapter. In
  `apps/nixie/src/`, call it only where the `nixie/choose-in-start` lint rule allows.
- Name a package's tables `<owner>_*`, and declare its Kysely migrations in its owner's list. Add a
  migration only at the end of the list. Never change a released migration: the store records each
  migration's checksum and refuses to open on a change, and `breaking-change.yml` fails a pull
  request that edits one without a `!` in its title.
- When you change the shape of a stored event, add an event migration at the end of its owner's
  `eventMigrations` list, and test it on an old event written as JSON. Never make a reader accept
  two shapes, and never change a released event migration.
- After you add a migration, run `bun run schema:revisions` and commit the changed
  `apps/nixie/src/schema/revisions.txt`. Its test fails until the file lists every migration the
  distribution applies.

## Public repo

The repo is public, and everything pushed to it stays public: commits, PRs, issues and review
replies. Keep your own environment out of it, so your setup never leaks through your work.

- Leave out home directory paths, host names, private network names, cloud details, and the names of
  the tools and agents you work with. Keep a deployment's details in a private deployment repo.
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
  skill.
- After you change sandbox code, run the isolation tests by naming their files, or on your branch as
  [their runbook](docs/runbooks/imp-isolation-tests.md) says, because no pull request runs them.
- Leave folders, lanes and the whole suite to CI. CI runs the unit tests on every pull request, the
  e2e, docker and browser lanes after each merge, and the imp lane every day. Outside CI, rig and
  the test preload refuse a wide test run and say why. Never set `RIG_ALLOW_WIDE_RUN=1` to get past
  the refusal.
- lefthook runs the light checks before a commit, and the pre-push hook is the local check before a
  push. Apart from `bun run typecheck`, leave each check of the whole repo to CI, because the host
  may have little memory.
- `bun run lint` runs oxlint on its syntax rules. `bun run lint:full` adds the type-aware pass and
  its type check. Both call oxlint. oxlint finds `tsrs-lint`, a binary the `tsrs` package ships, and
  runs it in tsgolint's place, because stock tsgolint runs out of memory under 2 GiB. The script
  sets `TSRS_FAST=1`, tsrs's fast mode. `lint:full` is CI-only: never run it locally.
- Run `bun run typecheck` over the whole repo whenever you want a check. The pre-push hook runs it
  too, when you push a file that the typecheck reads. The script runs `tsrs --fast` twice: over
  `tsconfig.json`, then over `tsconfig.web.json` for `apps/web` and `libs/design-system`, which are
  browser code. Within each pass, a global that one package declares reaches every package in that
  pass. `lint:full` checks each file under the nearest `tsconfig.json`, so it catches a use of
  another package's global.
- A bare `bun run lint` refuses outside CI. CI runs it on the whole repo, and the pre-push hook
  lints the files you push. To check your work earlier, lint named files with
  `bun run lint <file>...`.
