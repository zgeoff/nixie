<div align="center">
  <h1>nixie</h1>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>
</div>

**nixie** is a prototype assistant platform. Each feature package declares typed operations, a
distribution assembles the features it wants, and a model reaches them through one tool, `execute`,
that runs a short program against the typed client. The host checks every operation against the
distribution's policy and records a receipt for it.

## Packages

| Package                    | Folder                    | Use it to                                                                  |
| -------------------------- | ------------------------- | -------------------------------------------------------------------------- |
| `@heynixie/core`           | `packages/core`           | declare features and operations, assemble an app, host its resources       |
| `@heynixie/fixtures`       | `packages/fixtures`       | use an in-memory store, a fake clock and fixed policies in a trial         |
| `@heynixie/evaluator`      | `packages/evaluator`      | run a model's program against the typed client within limits               |
| `@heynixie/harness-sdk`    | `packages/harness-sdk`    | give a Claude Agent SDK session the one `execute` tool                     |
| `@heynixie/harness-script` | `packages/harness-script` | drive `execute` from a scripted model                                      |
| feature packages           | `packages/<feature>`      | add notebook, reminders, voice, mail, ledger, vault, browser or purchasing |
| distributions              | `distributions/<name>`    | run the personal, headless, commerce or ledger assistant                   |

## Quick start

Install the Bun version in `.bun-version`, then run `bun install --frozen-lockfile`.

A distribution builds its app like this:

```ts
import { assemble, feature, operation } from '@heynixie/core';
import { fixedPolicy } from '@heynixie/fixtures';
import { z } from 'zod';

const pond = feature('pond', 'Count the ducks', {
  count: operation({
    help: 'Count the ducks on the pond',
    example: {},
    input: z.object({}),
    output: z.number(),
    run: () => 3,
  }),
});

const app = assemble({ policy: fixedPolicy({ 'pond.count': 'allow' }), features: [pond] });
const run = await app
  .forActor({ id: 'me', role: 'owner' })
  .run(async (api) => await api.pond.count({}));
```

`run` is a receipt list and a result: `{ kind: 'done', steps: [...], result: 3 }`.

To build an assistant of your own from the package tarballs, with a host, owner approval and a model
harness, follow [Build an assistant with the nixie packages](docs/getting-started.md).

## Checks

CI runs `bun run` with `deadcode`, `format:check`, `lint:full`, `typecheck`, `boundaries` and
`test`. `turbo boundaries` keeps each feature package to `@heynixie/core` alone, so features meet
only in a distribution.
