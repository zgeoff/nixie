# Spike: pi-durable against nixie's durable core

This study read the source of `@earendil-works/pi-durable`, a durable agent harness, beside nixie's
own durable core, and the docs of 3 general durable execution engines. It ran no code. Read it
before you choose between 2 designs for one harness: the library in a guest with its own database
file, or one thin loop with the event log as the only transcript
([GEO-2966](https://linear.app/zgeoff/issue/GEO-2966)).

## Question

What does the library do at each point where a process can die, and what does nixie do there today?
How much of the library's reliability is rules that nixie could adopt, and how much is many small
handled cases? What would go and what would stay in nixie's core under each design, and what would
the thin loop need that nixie does not have?

## Answer

- The library keeps a tool call whose result committed when a turn is interrupted, and nixie runs
  the whole step again. The library commits an intent before each tool and a result after it. It
  runs a tool interrupted after its intent again only when the stored intent and the current
  declaration both say `safe`, and a tool interrupted before its intent starts from its validation.
  nixie gives each tool request a random ID, so a direct tool that the model calls again runs again.
- By count, the library's reliability is mostly handled cases: a reader tagged 111 of its 127 fixes
  as one case each, and the [fixes catalogue](fixes.md) lists them. By what a design can copy, it is
  14 rules, which this study lists.
- This study also sorted the 127 for one deployment, by its own judgment and under stated
  assumptions: 45 would not apply, 50 are faults of the library's own machinery, and 32 are cases to
  consider under either design.
- The library has no lease and no check that refuses a stale writer, and never deletes an entry.
  nixie's lease does not cover a separate file: a guest that outlives its lease can still write it.
  With the library's own file, nixie has to exclude a stale writer at the store or prove the old
  guest stopped, the 2 files cannot commit together, and erasure needs a way into records the
  library never deletes.
- The thin loop needs 5 things nixie lacks: records of what the model wrote and read, a builder that
  gives equal bytes for equal input and keeps the earlier bytes as a prefix, a key that identifies a
  repeated tool call, commits inside a step for the call list and each tool's intent and outcome,
  and a host that settles every call of an open tool round before the loop continues. The loop
  package never runs a tool call from a stored list, and the library itself does not use the loop
  package.
- nixie has no limit on a step that kills its process, whichever design wins. An interrupted step
  adds neither an error nor a retry delay, and its task meets the base conditions of a claim again.
  By default, the library ends a task that 5 restarts in a row found running with no durable
  progress. It ends a model request sooner, when its retries run out, because below the restart
  limit it charges each restart during a request as a failed attempt.

This study picks neither design. The [pi-durable spike](https://linear.app/zgeoff/issue/GEO-2967)
and the [thin-loop spike](https://linear.app/zgeoff/issue/GEO-2968) measure what decides it, on the
kill scenarios in
[what the spikes have to measure](results.md#9-what-the-2-follow-up-spikes-now-have-to-measure).

## Results

Find the versions, each claim checked in source, the library beside nixie mechanism by mechanism,
the handled-case counts, both designs, the 3 engines and the standing findings in the
[results](results.md).

## Untested

This study ran nothing, and nobody reproduced the crash loop in nixie or opened 2 writers on the
library's store. See the [untested list](results.md#untested) for the rest.
