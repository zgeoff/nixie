# Agent Guidelines

This repo is nixie, a self-hosted personal assistant platform that works for one person.
`docs/architecture/` describes what is built, and `docs/design/` holds the designs for what is not.

## Vision

Aim every design, build and review decision at these goals:

- nixie gets work done in the background, and the user never manages nixie or thinks about how.
- The user can look inside the system and change it whenever they want, and nixie shows the user
  nothing they did not ask for.
- The assistant can tell the user what nixie did and why, and the client shows the user the same
  with no model in between.
- The user sets a limit once, such as a spending cap or a list of people nixie may email, and nixie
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

nixie is one Bun workspace, which the [code layout](docs/architecture/code-layout.md) describes.
Every package takes the name `@heynixie/<folder>`, and every package is private except the 2 that
each release publishes to npm: the Pulumi component in `deploy/pulumi-k8s/` and the API contract in
`libs/contract/`. A package that others import is consumed as source through an `exports` map that
lists a few named subpaths, one per area, such as `@heynixie/tools/registry`. Each subpath points at
a small entry file that re-exports only that area, and a package that is one area keeps `.`,
pointing at `src/index.ts`. A package that offers several areas has no `.`, so each import names the
area it uses.

```text
apps/              deployables
  server/          composition root: wires each adapter into the module that owns its interface
modules/           domain modules, one per design area
adapters/          one outside system each, named <interface>-<system> (sandbox-imp)
guests/            programs that run inside a sandbox; reach nixie only through libs/wire
libs/              shared code that belongs to no domain
verify/            the verify CLI, which checks a change in a running nixie
research/<name>/   spikes: a Bun package each, indexed in research/README.md; CI typechecks
                   those in the workspace and runs none, and product code never imports them
deploy/            Compose recipe and reference Kubernetes manifests (outside the workspace)
  pulumi-k8s/      the Pulumi component for Kubernetes, the one workspace package here
preview/           throwaway test build of one pull request
docs/
  architecture/    what is built
  decisions/       numbered decision records
  design/          designs for work not yet built; only the user opens one
  guides/          steps a user does
  runbooks/        operator and contributor procedures
  reference/       generated reference
```

Put a test that spans packages beside the source file that wires those packages. The server wires
most of them, so most such tests sit in `apps/server/src/`.

## Packages

These rules cover every workspace package except the spikes in `research/`. A spike pins the exact
versions it ran against, and imports product files by path.

Dependencies:

- Declare every external version once, in the root `workspaces.catalog`. In a package, write
  `"catalog:"` for an external dependency and `"workspace:*"` for an internal one.
- Declare only tooling in the root `package.json`.
- Pin exact versions, with no `^` or `~` ranges, in hand-written edits too. `bun add` saves exact
  versions.
- The Pulumi component is the one exception. It declares the Pulumi SDKs as peer dependencies with a
  `>=x <y` range, because the deployment's own program supplies them.

Boundaries:

- `turbo boundaries` checks each dependency against the tags in the root `turbo.json`.
- A lib depends only on libs.
- A module never imports an adapter and never forms a cycle with another module. A module tagged
  `core` depends only on core modules and libs, never on a module tagged `feature`.
- A lib tagged `server-only`, such as `libs/db`, is closed to guests and clients.
- An adapter depends only on the module that owns its interface. The tags allow any module, so check
  this rule yourself in review.
- When `turbo boundaries` or an import-zones error refuses an import, move the code to the package
  that owns it. Loosen a tag or a zone only when the user agrees, because each one records a choice
  about architecture.

The `zgeoff/import-zones` lint rule refuses each of these imports outside the packages named for it:

- The Agent SDK: `guests/conversation`.
- imp's client: `adapters/sandbox-imp`.
- atc's client: `adapters/coding-atc`.
- oRPC 1.x's server, installed as `@orpc/server-v1`: the test helpers of `adapters/coding-atc`,
  whose fake atc gateway serves atc's 1.x contract.
- `bun:sqlite`: `libs/db`. Keep the Kysely dialect in `libs/db` yourself, because the rule has no
  zone for it.
- ONNX Runtime and its tokenizer: `adapters/encoder-onnx`.
- The CEL library: `modules/policy`.
- `web-push`: `adapters/push-webpush`.
- The provider package `@earendil-works/pi-ai`: `guests/loop`.

## Working here

- **Choices that need the user.** The user decides architecture, framework, library and technology
  choices, naming, and anything about how nixie feels to use. Bring each such choice to the user
  with its options, a recommendation and the trade-off. Write a decision record only for what the
  user agreed. Run spikes, close questions that evidence or an existing decision settles, and set
  configurable defaults for tuning values without asking.
- **Repo-sync PRs.** A sync PR that repo-sync opens merges without asking, once CI is green.
- **Agent SDK bump PRs.** Never merge a PR that changes the `@anthropic-ai/claude-agent-sdk` version
  until 2 runs of the `test:model-api` lane have passed. One is the `sdk-contract` check of the PR's
  latest push, whose job ran the lane on GitHub's merge of the PR into its base. The other is a
  by-hand run of the whole lane at the PR's head commit in an [imp](docs/glossary.md), whose output
  an agent posts as a comment, following the
  [SDK contract suite runbook](docs/runbooks/sdk-contract-suite.md). The job in
  `.github/workflows/sdk-contract.yml` runs the lane through OpenRouter on such a PR, and the 5
  tests in the 3 files that need an imp broker skip there. On a fork's PR, which gets no secret, the
  job passes with a warning and runs nothing, so only the by-hand run counts. The check is optional:
  never add it to the required checks. Renovate labels such a PR `agent-sdk` and never merges it.
- **Plans.** Put a plan for work about to be built in its Linear issue or its PR, never in `docs/`.
  Keep planned work, open choices and later stages in the nixie project in Linear.

## Database

- Every package outside `libs/db` takes its database handle from the writer that `startWriter` in
  `modules/log` returns, and runs each write transaction through `withWriteTransaction`.
- Every ID that keys the key store is random, from `crypto.randomUUID()`, and never a row number or
  any other sequence. [The database](docs/architecture/core/database.md#key-store-ids) gives the
  reason.
- Add each migration as a new numbered file in `libs/db/src/migrations/`, and import and list it in
  `index.ts` there. Give it the next free number, move it to the next free number when another PR
  takes that number first, and never change a released migration.
- Every new record the model can see exposes a short ID from `createShortID` in `libs/db`, and the
  model reads and passes that ID, never the record's UUID.
  [Short IDs](docs/architecture/core/database.md#short-ids) gives the reason.
- One exception: the link IDs of the web fetch and search tools, such as `L12`, come from a count
  per conversation session, as
  [link IDs](docs/architecture/connectors/outbound-requests.md#link-ids) explains.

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
  when a runbook's command sets `RIG_ALLOW_WIDE_RUN=1`, such as the SDK contract suite's.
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
