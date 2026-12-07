# Spike: pi-durable in a guest, with its store on the host

This spike runs `@earendil-works/pi-durable`, a durable agent harness, with its model loop in a
guest process and its store in the host's database, reached over a socket. Read its answers to
decide whether one harness could replace the 2 that nixie runs, and still keep every model loop in a
sandbox ([GEO-2965](https://linear.app/zgeoff/issue/GEO-2965)).

## Question

Does the harness run on Bun in a guest, with its store on the host? Does a turn finish exactly once
when the guest or the host is killed mid-turn? Can the host write its own row in the same
transaction as each of the library's commits? Does the library cover what nixie's wire needs from a
harness? Do a model key and a ChatGPT plan login work behind a placeholder credential?

## Answer

- Yes, it runs. The library's 32 storage conformance cases pass on `bun:sqlite`, through a socket,
  and on nixie's writer, and a whole turn with a tool call ends `done` across 2 processes.
- Yes, a turn finishes once. In 6 scenarios that kill the guest or the host in a tool call or in a
  model answer, with the store in `nixie.db` behind nixie's writer, every turn ended with one
  finished answer. A tool that was cut off ran again only when it declared `replay: "safe"`. A model
  answer that was cut off left an aborted entry before the finished one.
- Yes, the host shares the transaction. The library's tables sit in `nixie.db` under a prefix, each
  commit runs through `withWriteTransaction`, and a row of the host's own landed or rolled back with
  the library's rows.
- The library covers most of what the wire needs. A fork at an entry, a message injected mid-turn
  and an interrupt that cut a model answer in 56 ms all worked, and a stored answer holds its usage.
  The library has no limit on model calls, and it reports a context overflow only as a model error
  with the provider's text.
- The logins work only in part. The Anthropic and the OpenAI provider take a base URL and a
  placeholder key as plain values. The model gateway refuses the `fallbacks` field that the
  Anthropic catalog model sends, and a model defined with no fallback models sends none. The ChatGPT
  plan provider sent nothing for an explicit key.

See the [verdict](results.md#verdict) for what a design still has to settle.

## Run it

Run `bun install` at the repo root first, because 2 of the commands import nixie's writer by path.
Then run from this directory. No command calls a model.

```bash
bun install
bun test ./storage-conformance.test.ts
bun test --define NIXIE_TEST_BUILD=false ./writer-conformance.test.ts
bun run.ts
bun probe-capabilities.ts
bun probe-request-bytes.ts
```

Expect 64 passing tests, which are the 32 cases on each of 2 stores. Then expect 33, which are the
32 cases and the shared-transaction test. Then expect a table of 7 scenarios, 6 with a kill and 1
without, that each store 1 answer, and the output of each probe.

## Results

Find the versions, the kill table, the capability table and the source of each fact in the
[results](results.md).

## Untested

This spike did not test a guest inside an imp, a live model, either login against a real model API,
tools over MCP, compaction, parked waits or an upgrade of the library. See the
[untested list](results.md#untested) for the rest.
