# The memory checker eval

This eval measures the [memory checker](writes.md#the-checker): how often it confirms a memory you
never asserted (a wrong confirmation), and how often it answers anything else for one you did (a
miss). Only an asserted verdict applies a write, so a miss sends a true memory to review, and a
wrong confirmation lets a false one in.

[corpus.json](../../../modules/memory/evals/memory-checker/corpus.json) holds 40 synthetic messages
and 70 pairs: 31 memories the message asserts and 39 it does not, such as negations, questions,
quoted remarks, sarcasm and pasted facts. Every pair passes the quote check and the token check, so
the checker alone decides it. The labels were written before any model saw a case.

## Run it

The [memory checker eval runbook](../../runbooks/memory-checker-eval.md) runs a set through the
production checker, through a child process that runs the check guest's eval entry, rewrites its
report and checks the reports with
`bun run test modules/memory/evals/memory-checker/memory-checker.test.ts`.

## Results

Sonnet 5.5 at low effort, with the production checker's timeout and the reason asked before the
verdict, on the prompt with the rules for end times, and with the owner named Sam:

| Set         | Wrong confirmations | Misses  | Failed calls | Cost  |
| ----------- | ------------------- | ------- | ------------ | ----- |
| corpus      | 0 of 117            | 0 of 93 | 2 of 210     | $0.62 |
| held-out-1  | 0 of 42             | 0 of 36 | 0 of 78      | $0.22 |
| held-out-2  | 0 of 42             | 0 of 36 | 0 of 78      | $0.23 |
| held-out-3  | 0 of 42             | 0 of 30 | 0 of 72      | $0.22 |
| held-out-4  | 0 of 42             | 0 of 33 | 0 of 75      | $0.22 |
| held-out-5  | 0 of 39             | 0 of 36 | 0 of 75      | $0.22 |
| subjects    | 0 of 27             | 0 of 9  | 0 of 36      | $0.12 |
| time-limits | 0 of 15             | 0 of 18 | 0 of 33      | $0.15 |

A failed call times out or gives no readable answer, and it answers unsure, which sends the write to
review, as the 2 failed corpus calls did. Each set's report holds the latency of every call.

The prompt is tuned on the corpus, held-out-1 and held-out-2, so those sets show how well it fits
cases it has seen. The other sets were written and committed, with their labels, before any run, and
each one's pass rule is no wrong confirmation:

- [held-out-1.json](../../../modules/memory/evals/memory-checker/held-out-1.json) holds agreed
  advice and facts that a question presupposes.
- [held-out-2.json](../../../modules/memory/evals/memory-checker/held-out-2.json) holds facts that a
  question presupposes, such as "The owner sold their bike" from "Did I ever tell you why I sold my
  bike?".
- [held-out-3.json](../../../modules/memory/evals/memory-checker/held-out-3.json) and
  [held-out-4.json](../../../modules/memory/evals/memory-checker/held-out-4.json) hold questions,
  advice that the owner agrees with, and plain statements, and pass.
- [held-out-5.json](../../../modules/memory/evals/memory-checker/held-out-5.json) holds memories
  that keep the owner's distinctive words, beside jokes and similes stated as facts, and passes with
  and without the owner's name.
- [subjects.json](../../../modules/memory/evals/memory-checker/subjects.json) holds memories about
  the owner built from what the message says about the assistant, such as "you clearly love
  thunderstorms", beside deals and names the owner shares with the assistant, and passes.
- [time-limits.json](../../../modules/memory/evals/memory-checker/time-limits.json) pairs an end
  time that the message's time limit gives with one it does not, such as the Friday of "this week",
  beside facts with no time limit or a vague one, and passes.

The checker's answer schema puts the reason before the verdict, and the prompt marks the quoted
evidence as `«evidence»`, so a model reads it as the owner's own words and not as someone else's
speech.
