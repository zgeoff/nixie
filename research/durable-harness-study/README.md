# Spike: pi-durable against nixie's durable core

This study reads `@earendil-works/pi-durable`, a durable agent harness, beside nixie's own durable
core and 3 general durable execution engines. It ran no code. Read it before you choose between 2
designs for one harness: the library in a guest with its own database file, or one thin loop with
the event log as the only transcript ([GEO-2966](https://linear.app/zgeoff/issue/GEO-2966)).

## Question

What does the library do at each point where a process can die, and what does nixie do there today?
How much of the library's reliability is rules that nixie could adopt, and how much is many small
handled cases? What would go and what would stay in nixie's core under each design, and what would
the thin loop need that nixie does not have?

## Answer

- The library keeps a finished tool call when a turn is cut, and nixie runs the whole step again.
  The library commits an intent before each tool and a result after it, and runs a cut tool again
  only when its stored intent and its current declaration both say `safe`. nixie gives each tool
  request a random ID, so a direct tool that the model calls again runs again.
- The library's reliability is mostly handled cases by count, and 14 rules, listed by this study, by
  what a design can copy. Of its 127 fixes, a reader tagged 111 as one case each. 45 would never
  touch nixie's deployment, 50 are faults of the library's own machinery, and 32 are cases any such
  harness meets, which the thin loop would meet for itself.
- The library has no lease and no check that refuses a stale writer, and never deletes an entry.
  With its own file, nixie's lease alone keeps 2 owners off that file, the 2 files cannot commit
  together, and erasure needs a way into records the library never deletes.
- The thin loop needs 3 things nixie lacks: records of what the model wrote and read, a byte-stable
  builder and a key that recognises a repeated tool call. Today the log cannot rebuild a model
  input, and each block ID in the history builder is random. The library itself does not use the
  loop package.
- nixie has no limit on a step that kills its process, whichever design wins. The step is claimed
  again at once, with no count. The library ends such work after 5 cuts in a row.

This study picks neither design. The 2 follow-up spikes measure what decides it, on the kill
scenarios in
[what the spikes have to measure](results.md#9-what-the-2-follow-up-spikes-now-have-to-measure).

## Results

Find the versions, each claim checked in source, the library beside nixie mechanism by mechanism,
the handled-case counts, both designs, the 3 engines and the standing findings in the
[results](results.md).

## Untested

This study ran nothing, and nobody reproduced the crash loop in nixie or opened 2 writers on the
library's store. See the [untested list](results.md#untested) for the rest.
