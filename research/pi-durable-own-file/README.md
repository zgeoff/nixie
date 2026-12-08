# Spike: pi-durable with a file of its own, copied into the event log

In this spike, `@earendil-works/pi-durable` runs in a guest process, with the library's store in a
SQLite file of its own on the host. The host copies each entry into nixie's event log as a record.
The [thin-loop spike](../thin-loop-on-the-log/README.md) runs the same kill points on the other
design. Compare the 2 designs in the [study](https://github.com/zgeoff/nixie/pull/1864), and find
this spike's open questions in [GEO-2967](https://linear.app/zgeoff/issue/GEO-2967).

## Question

When the guest or the host is killed at each of 11 points in a turn, what repeats, what does it
cost, and does the event log end up whole? What does a second file cost in erasure, restore, upgrade
and ownership? Where do nixie's policy decision, an interrupting message and compaction sit? Does a
new guest process read the prompt cache, and does a ChatGPT plan login work through the library?

## Answer

- A turn survived a kill at 10 of the 11 points, and the log ended with 0 entries missing or copied
  twice at every point. A kill in a model stream repeated 1 request, and up to 22 of 61 paid output
  tokens were recorded nowhere. 4 kills in a row at one point failed the turn, because each kill
  uses one of the 4 attempts of the default retry setting.
- A tool that declares `replay: 'safe'` ran twice after a kill. At the 11 kill points an unsafe tool
  never ran twice, and the model read an error for one that had finished. Of the 97 nixie tool files
  a scan could sort, 40 would be unsafe, and the 24 queued ones are safe only when
  [the action queue](../../docs/architecture/core/actions.md) matches the rerun to the earlier
  action.
- The library does not stop a stale guest: one that outlived its takeover wrote a second answer and
  ran the note tool again. A host that answers only the newest connection stopped it.
- The second file needs care. Erasing a log record left the text in the library's file until a hand
  edit and a `VACUUM`. A library file restored from an earlier moment than the log ran every tool of
  a turn again and left 8 entries that differ from the log. An upgrade from 1.7.0 with work in
  flight resumed.
- Policy belongs in the host's handling of a tool call, because the `beforeTool` hook ran twice for
  one execution and once for two. `root.abort()` and a new input stand in for an interrupting
  message. nixie can compact through a hook, with 0 model calls from the library.
- A new guest process read the whole prompt prefix from the cache on its first request, on Claude
  and on the ChatGPT plan. The plan login worked behind a stand-in token after 4 changes between the
  provider's request and the model gateway.

Find every table in the [results](results.md), and each question with its evidence in
[answers for the design](results.md#answers-for-the-design).

## Run it

Run `bun install` at the repo root first, because the host imports nixie's writer by path. Then run
from this directory. None of these 5 commands calls a model.

```bash
bun install
bun run.ts
ANTHROPIC_API_KEY=scripted-placeholder bun --define NIXIE_TEST_BUILD=false probe-pair.ts stale erase backup upgrade
bun probe-library.ts owners crash interrupt compaction
bun map-replay.ts
```

Expect one JSON row for each kill point and side, then each probe's output and the tool counts. The
2 live commands send 11 and 9 real requests. Pass each credential in the environment of the one
command. The second needs a model gateway on port 18789 with a plan route named `codex-plan`.

```bash
ANTHROPIC_OAUTH_TOKEN=<token> bun run-live.ts claude turn kill turn-threads-off
ROUTE_KEY=<route_key> bun run-live.ts plan sign-in-direct sign-in-compressed sign-in turn kill
```

## Untested

This spike did not test a guest inside an imp: the guest and the host were 2 processes joined by a
socket. It did not test a downgrade of the library, the plan provider's web socket transport or a
host that refuses a stale guest's tool calls. See the [untested list](results.md#untested) for the
rest.
