# Spike results: pi-durable in a guest, with its store on the host

This spike runs `@earendil-works/pi-durable`, a durable agent harness, the way nixie would have to
run it: the model loop in a guest process, and the harness's store in the host's database, reached
over a socket. Each answer in the [README](README.md) has its evidence below. Each fact ends with
its source: [measured] for a fact this spike ran and saw, and [read] for a fact read in the
library's README or type files, or in this repo.

## Setup

| Component  | Version                                                          |
| ---------- | ---------------------------------------------------------------- |
| pi-durable | 1.8.0, published 2026-12-03                                      |
| pi-ai      | 1.8.0                                                            |
| chord      | 1.8.0, the library that defines the SQLite facade                |
| pi-schema  | 1.8.0                                                            |
| Bun        | 1.4.3                                                            |
| Model      | pi-ai's scripted test provider, `fauxProvider`; no model is paid |

The spike stays out of the root workspace and installs on its own, because its pins are younger than
the root install's minimum release age.

A later design can lift each layer of the spike from its files:

- [`open-bun-sqlite-database.ts`](open-bun-sqlite-database.ts) and
  [`open-writer-database.ts`](open-writer-database.ts) implement the database facade that the
  library's SQLite storage takes: one over `bun:sqlite`, one over nixie's writer and
  `withWriteTransaction`.
- [`serve-storage.ts`](serve-storage.ts) and [`create-remote-storage.ts`](create-remote-storage.ts)
  carry the library's `Storage` interface over a Unix socket. The guest sends a method name and its
  arguments, and never SQL. A frame is a length and a structured-clone body.
- [`run-host.ts`](run-host.ts) and [`run-guest.ts`](run-guest.ts) are the 2 processes, and
  [`run.ts`](run.ts) starts them, kills one mid-turn and starts it again.

The guest's turn is one input, one model call that asks for the `note` tool, the tool call, and a
second model call that answers. The scripted model streams the answer at 40 tokens a second, so the
answer takes about 2 seconds.

## 1. The harness runs on Bun in a guest, with its store on the host

- The library's storage conformance suite has 32 cases. All 32 pass on `bun:sqlite` in process, all
  32 pass through the socket, and all 32 pass on nixie's writer. [measured]
- A whole turn with a tool call ends `done` with the harness in one Bun process and the database in
  another. [measured]
- The package's `engines` field sets Node.js 22.19 or later. Its README includes Bun among the
  runtimes for the portable SQLite storage, and nothing in the turn above failed on Bun. [read]
  [measured]
- The storage interface is promise-based, and its `commit` takes ordered batches and confirms each
  stored batch through a callback. The socket client replays those confirmations after the host's
  reply. [read] [measured]
- The suite's own assertion adapter hangs under `bun test` on nixie's writer. It awaits a rejection
  with `expect(promise).rejects`, and that wait never returns for a promise that settles from the
  writer's worker thread. [`writer-conformance.test.ts`](writer-conformance.test.ts) passes the
  suite its own adapter, which awaits the promise itself. The library and the writer are not at
  fault: the same calls return in a plain script and in a test that awaits them directly. [measured]

## 2. A turn finishes once when either side is killed

`run.ts` sends `SIGKILL` to one process 400 ms after the guest reaches the kill point, then starts
the dead processes again. The restarted guest opens the harness, calls `resume()` and submits the
same input with the same `requestId`.

Over 6 runs of `run.ts`, each scenario gave the same row every time. [measured]

| Scenario                           | Guest starts | Tool runs | Model calls | Answers stored | Entries | Host event rows |
| ---------------------------------- | ------------ | --------- | ----------- | -------------- | ------- | --------------- |
| no kill                            | 1            | 1         | 2           | 1              | 5       | 5               |
| guest killed in a tool             | 2            | 1         | 2           | 1              | 5       | 5               |
| guest killed in a replay-safe tool | 2            | 2         | 2           | 1              | 5       | 5               |
| guest killed in a model answer     | 2            | 1         | 3           | 1              | 5       | 5               |
| host killed in a tool              | 2            | 1         | 2           | 1              | 5       | 5               |
| host killed in a replay-safe tool  | 2            | 2         | 2           | 1              | 5       | 5               |
| host killed in a model answer      | 2            | 1         | 3           | 1              | 5       | 5               |

- Every scenario ends with the input settled `done` and one answer in the store. [measured]
- A tool that is cut off never runs twice unless it declares `replay: "safe"`. Without it, the model
  gets an error result for the call and answers from that. With it, the tool runs again. [measured]
- A model call that is cut off is sent again, as a failed attempt under the library's retry setting.
  [measured]
- When the host dies, the guest's next storage call rejects, the harness reports `storage_failed`
  and closes itself, and the guest exits. A stale guest therefore stops without a lease to tell it.
  [measured]
- The kill lands 400 ms into the answer. The library stores a streamed answer at most once a second
  by default, so no partial answer was in the store, and how a stored partial answer reads after a
  restart is untested. [read]

## 3. The host writes its own row in the library's transaction

- The library's SQLite storage keeps plain tables with JSON columns, and takes a prefix for their
  names, so they sit in `nixie.db` as `pi_conversations`, `pi_entries`, `pi_tasks`, `pi_submissions`
  and `pi_documents`. [measured]
- An entry's `record` column is readable JSON: its kind, such as `pi.user`, `pi.assistant` or
  `pi.tool-result`, and the model message with its content, stop reason and usage. [measured]
- `open-writer-database.ts` runs each of the library's transactions through `withWriteTransaction`,
  so each takes the writer's epoch check. A hook in the same Kysely transaction inserted a row of
  the host's own. When the hook threw, the library's rows and the host's row both rolled back, and
  `commit` rejected. [measured]
- In every scenario of `run.ts`, the host copied each new entry into its own `events` table inside
  the storing transaction. The 2 counts matched after every kill. [measured]
- The hook gets the same `Transaction` type that `writeRecordsInTransaction` takes, so a real log
  record can be written there. This spike wrote a row to a table of its own, and no log record.
  [read]

## 4. The harness behaviours the wire needs

[`probe-capabilities.ts`](probe-capabilities.ts) runs each behaviour against the scripted model and
an in-memory store.

| The wire needs                      | pi-durable                                                                                                                                 | Source     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| resume at an entry, with a fork     | `conversation.fork(entryID)` makes a conversation that holds the entries up to that one, and its next request held only those              | [measured] |
| a message injected mid-turn         | `submit` with `whenBusy: "steer"` during a tool call placed the message after the tool result, and the same turn's next request held it    | [measured] |
| an interrupt that cuts a model call | `conversation.abort()` returned in 56 ms during a streamed answer; the input settled `unanswered` with reason `aborted`, partial text kept | [measured] |
| usage for each model call           | each stored assistant message holds input, output, cache read and cache write tokens, and a cost                                           | [measured] |
| reasoning                           | a thinking block is stored in the assistant message; what a live provider returns as a summary is untested                                 | [measured] |
| compaction off                      | `settings.compaction.enabled: false`, or the same per conversation; a `beforeCompact` hook can supply its own summary                      | [read]     |
| an overflow signal                  | a model error that says the prompt is too long settled the input `unanswered` with reason `model_error` and the provider's text as detail  | [measured] |
| no built-in tools                   | a registry holds only the extensions the host installs; the coding tools are an extension nobody has to install                            | [read]     |
| a custom system prompt              | an extension's `section` supplies each part of the prompt                                                                                  | [read]     |
| a turn limit                        | a conversation's `maxTurns`; a turn that reaches it fails with reason `turn_limit`                                                         | [read]     |
| tools over MCP with a wait per call | the library has no MCP client of its own; `@earendil-works/pi-mcp` is a separate package this spike did not run                            | [read]     |
| a tool search for deferred tools    | the package exports `./tool-search`, which this spike did not run                                                                          | [read]     |

The overflow signal is the weakest row. The library has no reason of its own for an overflow, so a
guest would read the provider's error text. With compaction on, the same error did not start a
compaction in this probe, where the conversation held one message.

## 5. Logins behind a placeholder credential

[`probe-request-bytes.ts`](probe-request-bytes.ts) points each pi-ai provider at a local server that
answers 500, with the key `nixie-broker-placeholder`.

- A model's `baseUrl` and a request's `apiKey` are plain values, so a guest can point any provider
  at a route of the model gateway and hold only the placeholder. [measured]
- The Anthropic provider sent `x-api-key` with the placeholder to `/v1/messages`. The body's
  `system` held only the caller's prompt, so the request rewriter that strips the bundled CLI's own
  system text has nothing to strip. [measured]
- The Anthropic request also carried a `fallbacks` field and the `server-side-fallback-2026-07-01`
  beta header. The model gateway refuses a request that could bill another model, so a design must
  check that field against the gateway's rule. [measured]
- The OpenAI provider sent `Authorization: Bearer` with the placeholder to `/responses`. [measured]
- The `openai-codex` provider, which signs in with a ChatGPT plan, refused an explicit key with
  `Provider is not configured`. It takes its credential from an OAuth store. [measured]
- No request in this spike reached a model API, an imp's broker or the model gateway. [measured]

## Verdict

pi-durable can run a model loop in one process with its store in `nixie.db` in another. The facts
that could have ended the design all hold: the store works over a socket, a kill of either side
leaves one finished turn, and the host's rows share the library's transaction. No guest here ran
inside an imp, so the same run over a sandbox's reverse forward is the next check.

A design still has to settle these:

- Parked waits would live in the library's `pi_tasks` table. The library's README calls it
  experimental and says "The API changes without notice between releases." Its SQLite storage
  carries its own migrations, and this spike upgraded nothing, so a design must say how a wait
  survives a release.
- The host must start a guest to deliver a signal or to resume a turn, because the harness object
  lives in the guest.
- The socket protocol here trusts the guest with every conversation in the store. A design must
  limit a guest to its own conversations.
- The policy check stays at the host's tool endpoint. The library's `beforeTool` hook would run in
  the guest, where nixie cannot trust it.

## Untested

- A guest inside an imp, with the store reached over the sandbox's reverse forward. Both processes
  here ran on one machine over a Unix socket.
- A live model: prompt caching, reasoning summaries, a real overflow error and real usage.
- An Anthropic key behind an imp's broker, and a ChatGPT plan login through the model gateway.
- Tools over MCP through `pi-mcp`, the per-call wait, and the tool search.
- A stored partial answer after a kill later than 1 second into a model answer.
- A kill during a commit, and a kill of both processes at once.
- Compaction: a threshold compaction, an overflow compaction on a long conversation, and a
  `beforeCompact` hook that supplies nixie's own summary.
- Parked tools, sleeps and signals, child conversations, and the library's restart limit.
- Load: many conversations on one store, and the round trips of streamed partial output, which the
  library sends to its store at most about once a second by default.
- An upgrade of the library over a store that holds unfinished work.
- A log record written through `writeRecordsInTransaction` in the shared transaction.
