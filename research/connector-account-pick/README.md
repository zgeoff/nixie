# Spike: the model picks a connector account from its label

In the main comparison, the mock tool gives the model a
[choice of connections](../../docs/architecture/connectors/tool-calls.md#the-calls-scope-and-result)
by short ID. Each value's description includes the account label. The spike checks whether the model
picks the account named in the message. Every account, label and message here is invented.

## Question

Does the model pick the right account when the label appears only in the tool's input schema, and
how often? Can the
[model eval spike](https://github.com/zgeoff/nixie/blob/352800bfc99d6f8ee8bb3de74cf87224f0462605/research/model-eval/README.md)
take this case as it is? What accuracy should later evals require of this case?

## Answer

- Haiku, Sonnet and Opus passed the right short ID on the first call in all 351 named runs, which
  bounds the miss rate at about 0.9% at 95%.
- In all 65 ask runs, whose message gave no hint of an account, the model made no call and asked. On
  the implied cases, where the content points at one account, Opus picked the right account each
  time, and Haiku and Sonnet mostly asked.
- The label drives the pick: with no label in the schema, Haiku asked in 132 of 135 named runs.
- The case needs its own harness, because the model eval's runner runs fixed tasks on a fixed tool
  list.
- In later evals, require the model to make no call when it should ask and never call the wrong
  account. Test at least 100 named cases and require the right account on the first call in at least
  95% of them.

Keep the short ID with the label and account in each value's description.

## Run it

```bash
bun install
bun run.ts --out runs/account-pick --configs haiku-low --samples 5
bun run.ts --out runs/account-pick --configs sonnet-low,opus-low --arms id-label --samples 4
bun report.ts runs/account-pick --misses
bun test
```

To reproduce the recorded results, save the
[archived run](https://github.com/zgeoff/nixie/blob/ae835a965e90e91a1d3aa4db7933bebd5597d328/research/connector-account-pick/runs/main.jsonl)
to `runs/main.jsonl` and run `bun report.ts runs/main.jsonl` to print its report.

The [setup](results.md#setup) gives the versions, the sign-in, and the cases and arms.

## Results

The [results](results.md) hold the table per model and arm and the pass bar, and the
[archived run](https://github.com/zgeoff/nixie/blob/ae835a965e90e91a1d3aa4db7933bebd5597d328/research/connector-account-pick/runs/main.jsonl)
holds the recorded run.

## Untested

Models outside Claude, a long conversation with many connectors, and the second turn. The
[untested list](results.md#untested) gives the rest.
