# Evidence lanes

An evidence lane is a way to get acceptance evidence for a build without sending a turn to a
production deployment. Use a lane from the first table to check a change. Use a read path from the
second table only when you have a grant from you for it, and only to read a production deployment.

## Lanes

Each row gives the lane, the command that runs it, the kind of credential it needs, and what its
result does and does not prove. Outside CI, rig refuses a lane command that names no test file, so
add the files you mean to check, or set `RIG_ALLOW_WIDE_RUN=1` when you mean to run the whole lane.

| Lane                          | Command                                                                                                                                                  | Credential                       | What it proves                                                                                                         | What it cannot prove                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Static checks                 | `bun run lint`, `typecheck`, `boundaries`, `deadcode`, `format:check` and `check:docs`                                                                   | none                             | The code compiles, the packages keep their boundaries, and the docs pass their checks                                  | Any behaviour. A check of a doc's text belongs here                             |
| Unit                          | `bun run test`, in `pr.yml`                                                                                                                              | none                             | Each module's behaviour in process, with stand-ins for outside systems                                                 | That the modules work as one program                                            |
| Heavy unit                    | `bun run test:heavy`, in `main.yml`                                                                                                                      | none                             | The unit tests that start a server, spawn a process, run Docker or drive a browser, in the `.heavy.test.ts` files      | That the modules work as one program                                            |
| `test:related`                | `bun run test:related`, as [the project-testing skill](../../.agents/skills/project-testing/SKILL.md) says                                               | none                             | The unit tests that relate to the files you changed                                                                    | A change that reaches a file the relation misses                                |
| Spawned nixie, scripted model | `bun run test:e2e`, for the suites that call `startE2ENixie`, with its `isCheckerScripted` option for a checker that answers from its own scripted model | none                             | nixie as a child process with the real event log, runners and tools, a scripted model and the provider double          | The behaviour of a real model, and any deployment's data and configuration      |
| e2e crash tests               | `bun run test:e2e`, for the `recover-*` suites in `apps/server/e2e/`                                                                                     | none                             | A crash at a named fault point loses nothing and repeats nothing                                                       | A crash at a point no suite arms, and a host that loses power                   |
| `test:browser`                | `bun run test:browser`                                                                                                                                   | none                             | The web client in a real browser                                                                                       | The client against a real nixie                                                 |
| `test:e2e-browser`            | `bun run test:e2e-browser`                                                                                                                               | none                             | A user journey in a real browser against a test build of nixie                                                         | A journey on a deployment                                                       |
| `test:bundle`                 | `bun run test:bundle`                                                                                                                                    | none                             | The release bundle starts and serves requests                                                                          | A deployment's configuration                                                    |
| `test:agent-sdk`              | `bun run test:agent-sdk`                                                                                                                                 | none                             | The Agent SDK behaviour that nixie relies on, in process                                                               | The SDK's behaviour against the model's API                                     |
| `test:restic`                 | `bun run test:restic`                                                                                                                                    | none, and a restic binary        | The backup job's shipping and retention against real restic repositories                                               | A deployment's repositories and credentials                                     |
| `test:imp`                    | `bun run test:imp`, as [the imp isolation tests](imp-isolation-tests.md) say                                                                             | imp access                       | A conversation imp reaches the model host through the broker                                                           | Anything on a deployment's own host                                             |
| `test:model-api`              | `NIXIE_SDK_CONTRACT=1 NIXIE_SDK_CONTRACT_BROKER=1 bun run test:model-api` in an imp, with the steps in [the SDK contract suite](sdk-contract-suite.md)   | a model API key through a broker | The model's API keeps the Agent SDK behaviour that nixie relies on                                                     | nixie's own behaviour                                                           |
| `test:gpt-live`               | `bun run test:chromium`, then `NIXIE_GPT_LIVE=1 bun run test:gpt-live` with `OPENAI_API_KEY` set                                                         | an OpenAI API key                | A real GPT-Live session takes each part of an answer, and its transcript holds a marker of each sentence in order      | nixie's own behaviour                                                           |
| Memory checker eval           | `bun modules/memory/evals/memory-checker/run-memory-checker-eval.ts <set>`, with the steps in [the checker eval](memory-checker-eval.md)                 | a local model login              | How the production checker prompt scores on a labelled set                                                             | The checker's behaviour on your own memories                                    |
| `eval`                        | `bun run eval`, which runs every eval, or the one you name, such as `memory-checker`                                                                     | a local model login              | Every eval script, one after another: the same as the Memory checker eval row, the checker on its default `corpus` set | The checker's score on its other sets, which `bun run eval` does not rewrite    |
| Committed eval reports        | `bun run test modules/memory/evals/memory-checker/memory-checker.test.ts`                                                                                | none                             | The committed eval reports came from the current prompts and tools, skipped no case and meet their rules               | A score that is better than the report's, because the tests do not call a model |
| Preview                       | The steps of [the preview](preview.md) and [the preview API check](preview-api-check.md)                                                                 | none, and a model broker         | A turn on a throwaway nixie of one pull request, read back from its event log                                          | Anything about production. A preview holds invented data only                   |
| Read-only read of production  | One read path from [the read paths](#read-paths)                                                                                                         | a grant from you                 | The state of a production deployment at the time of the read                                                           | Behaviour, because a read sends no turn                                         |

## Read paths

A read path reads a production deployment and sends it no turn. Most host commands run inside
nixie's container and ask the running server over its control socket, as
[the host commands](../architecture/channels/api.md#host-commands) describe. `nixie health` asks the
server's health endpoint, and `nixie sandbox-manifest` reads a file. The side effect column comes
from reading each command's handler down to the host procedure and the module function it calls. The
word "none" means the trace reached the database query and found no write. The words "none known"
mean the trace stopped before it reached the bottom.

| Read path                           | Command                                             | What it reads                                                             | Side effect                                                                                                                                                      |
| ----------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Readiness                           | `nixie health`                                      | The readiness report: each part's state, with its reason                  | None in the database or the event log. The server logs a line when a part changes state                                                                          |
| Liveness                            | `nixie health --live`                               | The liveness report                                                       | None in the database or the event log, beyond a `SELECT 1` and the same log line                                                                                 |
| Sandbox images                      | `nixie sandbox-manifest`                            | Each image key with its image reference and the name nixie gives it       | None. The handler reads the manifest file in the image, checks it and prints JSON                                                                                |
| Device sessions                     | `nixie sessions`                                    | The live device sessions                                                  | None                                                                                                                                                             |
| Memory proposals                    | `nixie memory-pending`                              | The pending memory proposals, with their texts                            | None                                                                                                                                                             |
| Memory item                         | `nixie memory-show <item_id>`                       | One memory item with every version                                        | None                                                                                                                                                             |
| Memory subjects                     | `nixie memory-subjects`                             | The count of memory items and proposals of each subject                   | None                                                                                                                                                             |
| Memory subjects on a copy           | `nixie memory-subjects --dry-run --database <path>` | The counts of a database copy before and after the build's migrations     | None on the copy's source. The command migrates a temporary copy and removes it. The path is a copy from `nixie backup --to`, never a file in the data directory |
| Skill proposals                     | `nixie skill-pending`                               | The pending skill proposals and the skills in force                       | None                                                                                                                                                             |
| Skills nixie wrote                  | `nixie skill-written`                               | The skills nixie wrote that are in force, with their conflicts            | None                                                                                                                                                             |
| Prompt proposals                    | `nixie prompt-pending`                              | The pending prompt proposals                                              | None                                                                                                                                                             |
| Rules in force                      | `nixie rules list`                                  | The rules in force                                                        | None                                                                                                                                                             |
| Rule conflicts                      | `nixie rules conflicts`                             | The rules whose repo version and nixie's version differ                   | None                                                                                                                                                             |
| Rule proposals                      | `nixie proposals list`                              | The pending rule change proposals                                         | None                                                                                                                                                             |
| Copy of the databases               | `nixie backup --to <directory>`                     | A copy of `nixie.db` and `keys.db`, the one way to copy the databases out | Writes the copies into a new directory. It never writes to the databases and never waits on the writer                                                           |
| `memory/writerStatus`               | API read of a device session                        | A fixed answer, deprecated and kept for clients of earlier releases       | None. The handler returns a constant and reads no table                                                                                                          |
| `memory/listMoments`                | API read of a device session                        | The page of moments that the call asks for                                | None known. A query refreshes the in-process search index and encodes the query text, which the trace did not follow past the encoder                            |
| `memory/readMoment`                 | API read of a device session                        | One moment with its links, note and reflections                           | None                                                                                                                                                             |
| `memory/readMomentSpan`             | API read of a device session                        | One page of the records that a moment spans                               | None                                                                                                                                                             |
| `memory/previewMomentDestroy`       | API read of a device session                        | What destroying a moment would remove, with no change                     | None                                                                                                                                                             |
| Other API reads of a device session | `<group>/<procedure>`, listed below                 | The records, tasks, memory or backup notice that the procedure returns    | None known                                                                                                                                                       |

The API read procedures of a device session are `conversation/read`, `conversation/readImage`,
`conversation/previewForget`, `tasks/list`, `tasks/read`, `tasks/readActions`,
`memory/readVersions`, `memory/writerStatus`, `memory/listItems`, `memory/findItems`,
`memory/readPinnedCore`, `memory/readItem`, `memory/listNotices`, `memory/previewForget`,
`memory/previewForgetRetired`, `memory/readForgetStatus`, `memory/listMoments`, `memory/readMoment`,
`memory/readMomentSpan`, `memory/previewMomentDestroy`, `backups/readNotice`, `approvals/listItems`,
`approvals/readProposals`, `rules/readRule`, `rules/listMandates`, `nixie/read`, `recovery/read`,
`passkeys/list`, `sessions/list`, `records/follow` and `log/follow`. The API marks
`memory/writerStatus` and `log/follow` as deprecated, and serves them for clients of earlier
releases.

An API read needs a device session, and getting one has side effects:

- `nixie enrol-code` issues an enrolment code, which writes a record in a write transaction.
- Enrolling a device with the code writes a session.
- Each call of a device session updates that session's last-seen time when the last update is older
  than the update interval, which writes one row.

## Rules

1. A lane never sends a turn to a production deployment.
2. Only "Read-only read of production" reads a production deployment, and only with a grant from you
   for the read path it uses. The agent reports which read path it used.
3. An agent never runs the memory export, and nobody reads a production deployment's database files
   in place. A read takes a copy from `nixie backup --to`.
4. A lane that skips its tests has not passed.
5. A pull request that adds a harness, such as an eval, adds its lane to this doc.
6. When a design describes a lane in its own words, it means the lane with the nearest name. A check
   of a doc's text is "Static checks". "e2e" is "e2e crash tests" when the check kills nixie at a
   fault point, and "Spawned nixie, scripted model" otherwise.
7. You make a config edit on a production deployment, for a deploy, and it never counts as
   acceptance evidence.
8. A step that only one deployment needs belongs in that deployment's own notes, outside this repo.
