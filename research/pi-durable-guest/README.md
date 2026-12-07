# Spike: pi-durable in a guest, with its store on the host

This spike runs `@earendil-works/pi-durable`, a durable agent harness, with its model loop in a
guest process and its store in the host's database, reached over a socket. Its answers say whether
one harness could replace the 2 that nixie runs, and still keep every model loop in a sandbox
([GEO-2965](https://linear.app/zgeoff/issue/GEO-2965)).

## Question

Does the harness run on Bun in a guest, with its store on the host? Does a turn finish exactly once
when the guest or the host is killed mid-turn? Can the host write its own row in the same
transaction as each of the library's commits? Does the library cover what nixie's wire needs from a
harness? Do a model key and a ChatGPT plan login work behind a placeholder credential?

## Answer

- Yes, it runs. The library's 32 storage conformance cases pass on `bun:sqlite`, through a socket,
  and on nixie's writer, and a whole turn with a tool call ends `done` across 2 processes.
- Yes, a turn finishes once. In 7 scenarios that kill the guest or the host in a tool call or in a
  model answer, every turn ended with one stored answer. A tool that was cut off ran again only when
  it declared `replay: "safe"`.
- Yes, the host shares the transaction. The library's tables sit in `nixie.db` under a prefix, each
  commit runs through `withWriteTransaction`, and a row of the host's own landed or rolled back with
  the library's rows.
- Mostly, for the wire. A fork at an entry, a message injected mid-turn, an interrupt that cut a
  model answer in 56 ms, and usage for each model call all worked. The library reports a context
  overflow only as a model error with the provider's text.
- Partly, for the logins. A provider takes a base URL and a placeholder key as plain values. The
  Anthropic request carried a `fallbacks` field that the model gateway's rule must be checked
  against, and the ChatGPT plan provider refused an explicit key.

The [verdict](results.md#verdict) lists what a design still has to settle.

## Run it

Run from this directory. No command calls a model.

```bash
bun install
bun test ./storage-conformance.test.ts
bun test --define NIXIE_TEST_BUILD=false ./writer-conformance.test.ts
bun run.ts
bun probe-capabilities.ts
bun probe-request-bytes.ts
```

Expect 64 passing tests, then 33, then a table of 7 scenarios that each store 1 answer, then the
output of each probe.

## Results

The [results](results.md) give the versions, the kill table, the capability table and the source of
each fact.

## Untested

A guest inside an imp, a live model, both logins against a real model API, tools over MCP,
compaction, parked waits and an upgrade of the library. The [untested list](results.md#untested)
gives the rest.
