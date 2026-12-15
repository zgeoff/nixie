# Build an assistant with the nixie packages

Build a running assistant from the `@heynixie` package tarballs, starting from an empty folder. You
write your own feature with one read and one write, assemble it with a policy and a store, run a
program against it, approve a held write, read the activity record, and hand the assistant to a
model through one `execute` tool.

Each file you create in this guide runs as written against the tarballs packed from the prototype.
The shorter snippets are excerpts that use `app` and `caller` from `src/main.ts`.

## Before you start

You need:

- Bun 1.4 or later. The tarballs ship TypeScript source, so Bun runs them directly.
- The folder of `@heynixie` tarballs, such as `heynixie-core-0.0.0.tgz`.
- Network access to npm for public packages such as `zod`, `acorn` and `@zgeoff/std`.

## Make the project

1. Make an empty folder outside any other JavaScript project, and copy the tarballs into a
   `tarballs` folder inside it.

2. Add `package.json`. List each `@heynixie` package you import as a `file:` dependency. Add `zod`
   too, because your feature imports it.

   <!-- file: package.json -->

   ```json
   {
     "name": "pantry-assistant",
     "private": true,
     "type": "module",
     "dependencies": {
       "@heynixie/core": "file:./tarballs/heynixie-core-0.0.0.tgz",
       "@heynixie/evaluator": "file:./tarballs/heynixie-evaluator-0.0.0.tgz",
       "@heynixie/fixtures": "file:./tarballs/heynixie-fixtures-0.0.0.tgz",
       "@heynixie/harness-script": "file:./tarballs/heynixie-harness-script-0.0.0.tgz",
       "zod": "4.6.7"
     },
     "overrides": {
       "@heynixie/core": "file:./tarballs/heynixie-core-0.0.0.tgz"
     },
     "devDependencies": {
       "typescript": "7.0.2"
     }
   }
   ```

   Pin each `@heynixie` package that another tarball depends on in `overrides`. Each tarball asks
   for its `@heynixie` dependencies by version, such as `@heynixie/core@0.0.0`, and without an
   override Bun looks for them on npm. Here the other three `@heynixie` packages depend on
   `@heynixie/core`.

3. Add `tsconfig.json`. The tarballs import their own files with `.ts` extensions, so TypeScript
   needs `allowImportingTsExtensions` and bundler resolution.

   <!-- file: tsconfig.json -->

   ```json
   {
     "compilerOptions": {
       "target": "ESNext",
       "module": "Preserve",
       "moduleResolution": "bundler",
       "allowImportingTsExtensions": true,
       "noEmit": true,
       "strict": true,
       "skipLibCheck": true,
       "types": []
     },
     "include": ["src"]
   }
   ```

4. Install.

   ```sh
   bun install
   ```

   Expect no errors, and a last line such as `6 packages installed`.

Import only the package names, such as `@heynixie/core`. A path inside a package, such as
`@heynixie/core/src/assemble.ts`, fails to resolve because each package exports only its entry
point.

## Write a feature

A feature is a named group of operations. Give each operation a short help line, an example input,
an input schema, an output schema and a handler. The host checks every input and result against the
schemas, and the typed client takes its types from them.

This feature keeps pantry items on shelves. `list` reads and `restock` writes.

<!-- file: src/pantry.ts -->

```ts
import { feature, operation, type Space } from '@heynixie/core';
import { z } from 'zod';

export const item = z.object({
  id: z.string(),
  name: z.string(),
  shelf: z.string(),
  count: z.number(),
});

export function pantry(space: Space) {
  return feature('pantry', 'Check and restock pantry shelves', {
    list: operation({
      help: 'List the items on one shelf',
      example: { shelf: 'top' },
      input: z.object({ shelf: z.string() }),
      output: z.array(item),
      run: async ({ shelf }) => (await space.list(item)).filter((entry) => entry.shelf === shelf),
    }),
    restock: operation({
      help: 'Add an item to a shelf',
      example: { name: 'oats', shelf: 'top', count: 2 },
      input: z.object({ name: z.string(), shelf: z.string(), count: z.number().int().positive() }),
      output: item,
      run: (input, ctx) => space.putOnce(ctx.attempt, { id: ctx.attempt, ...input }),
    }),
  });
}
```

Keep these rules in mind:

- Start each feature and operation name with a lowercase letter, and use only letters and digits
  after it. `describe` is reserved.
- Take storage as a `Space` argument, so the distribution can choose the space for each feature and
  a test can pass its own.
- Use `ctx.attempt` as the key for a write. It stays the same when a held step is approved later, so
  `putOnce` writes the item once.
- Declare another feature your feature needs with
  `feature(name, summary, ops, { requires: ['other'] })`. `assemble` throws when that feature is
  missing.

## Assemble and run it

`host` owns everything the assistant opens. Open each resource with `life.take`, and the host closes
it in reverse order when you call `stop`. `assemble` joins the features under one policy. Pass
`admit: life.run` so that `stop` waits for each run and approval, and refuses new ones once it
starts. `app.forActor` gives a caller limited to what that actor may do.

`@heynixie/fixtures` supplies an in-memory store, a fake clock and a fixed policy. Replace them with
your own `Store`, `Clock` and `Policy` when you need to.

<!-- file: src/main.ts -->

```ts
import { assemble, host } from '@heynixie/core';
import { fixedPolicy, openMemoryStore } from '@heynixie/fixtures';
import { item, pantry } from './pantry.ts';

const server = host(async (life) => {
  const store = await life.take(() => openMemoryStore());
  const shelves = store.space('pantry');
  await shelves.put({ id: 'rice', name: 'rice', shelf: 'top', count: 1 });

  const policy = fixedPolicy({ 'pantry.list': 'allow', 'pantry.restock': 'ask' });
  const app = assemble({ policy, features: [pantry(shelves)], admit: life.run });
  const caller = app.forActor({ id: 'cook', role: 'member' });

  return { app, caller, shelves };
});

const { app, caller, shelves } = await server.ready;

const run = await caller.run(async (api) => {
  const top = await api.pantry.list({ shelf: 'top' });
  if (top.length === 0) return 'nothing on the shelf';
  return api.pantry.restock({ name: 'oats', shelf: 'top', count: 2 });
});
console.log(
  'run:',
  run.kind,
  run.steps.map((step) => `${step.operation} ${step.outcome}`),
);

if (run.kind === 'held') {
  const answer = await app.owner.answer(run.pending.id, 'approve');
  console.log('answer:', answer.kind);
}

for (const entry of app.owner.activity()) {
  console.log('activity:', entry.actor, entry.operation, entry.outcome, entry.reason);
}

const items = await shelves.list(item);
console.log(
  'top shelf:',
  items.map((entry) => `${entry.count} ${entry.name}`),
);

const report = await server.stop();
console.log('stopped cleanly:', report.ok);
```

Run it.

```sh
bun src/main.ts
```

Expect this output:

```text
run: held [ "pantry.list done", "pantry.restock held" ]
answer: settled
activity: cook pantry.list done fixed rule for pantry.list: allow
activity: cook pantry.restock held fixed rule for pantry.restock: ask
activity: cook pantry.restock done owner approved
top shelf: [ "1 rice", "2 oats" ]
stopped cleanly: true
```

With `ask` set for `pantry.restock`, the run stops at that step and hands back `pending`. The
owner's approval runs the held operation once, under the same step ID. Approval never resumes the
program: anything the callback would have done after the held step doesn't happen.

`fixedPolicy` denies every operation it has no rule for. Write your own policy as a function of
`{ actor, operation, input }` that returns `'allow'`, `'ask'` or `'deny'`. Keep it free of side
effects, because the host runs it again on the held input when the owner answers.

## Read the results

`caller.run` returns a `Run`, which has one of three kinds:

| Kind      | Holds              | Means                                                          |
| --------- | ------------------ | -------------------------------------------------------------- |
| `done`    | `steps`, `result`  | Every step ran, and `result` is what the callback returned     |
| `held`    | `steps`, `pending` | The policy asked for the owner, and `pending` is the held step |
| `stopped` | `steps`, `reason`  | A step failed or was denied, or a limit was hit                |

Each operation call and each `api.describe` call makes one step, with an outcome of `done`, `held`,
`denied` or `failed` and a reason. The run stops at the first step that is held, denied or failed,
and every later call in the program throws `RunHaltedError`.

`app.owner` has three methods:

- `activity(filter?)` lists every attempt, newest last, with the actor, time, outcome, reason and
  full result or error. Filter by `runId` or `actor`.
- `pending()` lists the held steps.
- `answer(stepId, 'approve' | 'deny')` settles a held step. A second answer returns
  `already-settled` with the first receipt. An answer during a stop returns `refused`, and the step
  stays held.

## Rely on the checks

TypeScript catches a wrong input before you run. This call fails `bun x tsc` because `shelf` is
missing:

```ts
await caller.run((api) => api.pantry.list({}));
```

The host checks the same input again at run time. A call that slips past TypeScript gets a `failed`
step with the reason `invalid input: …` and a stopped run. A name the caller can't see, such as an
operation no feature declares, fails with `unavailable operation`.

Limit a caller to some operations with a list of `feature.operation` paths:

```ts
const reader = app.forActor({ id: 'guest', role: 'guest' }, ['pantry.list']);
```

The list applies to the caller's index, `describe` and every call alike.

## Hand the assistant to a model

A model gets one tool, `execute`, which takes the text of a JavaScript async function body with
`api` in scope. `caller.execute` is that tool. It runs the program through the same steps, policy
and activity record as `caller.run`.

To run model programs, pass the evaluator from `@heynixie/evaluator` to `assemble`. The evaluator
parses the program and runs it against `api` without giving it the host process, the network or the
filesystem. It refuses syntax outside a small set before running anything: `const` and `let`, `if`,
`return`, awaited `api` calls, literals, property and index reads, comparisons and arithmetic. Loops
and function definitions are refused. The host stops a program at the limits in `defaultLimits`: 10
seconds, 20 steps, 8,192 bytes of code and 16,384 bytes of result. Pass `limits` to `assemble` to
change them.

A harness connects a model to `execute`. `@heynixie/harness-script` replays programs you write, in
place of a model, so you can test the assistant without one. This example plays one turn of two
programs: the first reads the pantry's signatures, and the second reads the shelf and writes only
when the shelf has items.

<!-- file: src/agent.ts -->

```ts
import { assemble, formatIndex, host } from '@heynixie/core';
import { evaluate } from '@heynixie/evaluator';
import { fixedPolicy, openMemoryStore } from '@heynixie/fixtures';
import { makeScriptedListen } from '@heynixie/harness-script';
import { item, pantry } from './pantry.ts';

const listen = makeScriptedListen([
  [
    'return await api.describe("pantry")',
    `const top = await api.pantry.list({ shelf: "top" })
     if (top.length === 0) return "nothing on the shelf"
     return await api.pantry.restock({ name: "oats", shelf: "top", count: 2 })`,
  ],
]);

const server = host(async (life) => {
  const store = await life.take(() => openMemoryStore());
  const shelves = store.space('pantry');
  await shelves.put({ id: 'rice', name: 'rice', shelf: 'top', count: 1 });

  const policy = fixedPolicy({ 'pantry.list': 'allow', 'pantry.restock': 'allow' });
  const app = assemble({ policy, features: [pantry(shelves)], evaluate, admit: life.run });
  const caller = app.forActor({ id: 'assistant', role: 'member' });
  const session = await life.take((signal) => listen(caller.execute, signal));

  return { app, caller, session, shelves };
});

const { app, caller, session, shelves } = await server.ready;
console.log(formatIndex(caller.execute.index));

const turn = await session.ask('Put two bags of oats on the top shelf if it has anything on it.');
console.log('model:', turn.model, 'tools:', turn.tools);
for (const call of turn.calls) {
  console.log(
    'call:',
    call.run.kind,
    call.run.steps.map((step) => `${step.operation} ${step.outcome}`),
  );
}

const items = await shelves.list(item);
console.log(
  'top shelf:',
  items.map((entry) => `${entry.count} ${entry.name}`),
);
console.log(
  'activity:',
  app.owner.activity().map((entry) => `${entry.operation} ${entry.outcome}`),
);

const refused = await caller.execute({ code: 'for (;;) {}' });
console.log('refused:', refused.kind);

const report = await server.stop();
console.log('stopped cleanly:', report.ok);
```

Run it.

```sh
bun src/agent.ts
```

Expect this output:

```text
Run a JavaScript async function body. `api` is in scope; each call returns a promise.
Call `await api.describe("<feature>")` for signatures and examples, then
`await api.<feature>.<operation>(input)`. Return the value you want back.
Installed features:
- pantry: Check and restock pantry shelves (list, restock)
model: scripted tools: [ "execute" ]
call: done [ "describe done" ]
call: done [ "pantry.list done", "pantry.restock done" ]
top shelf: [ "1 rice", "2 oats" ]
activity: [ "describe done", "pantry.list done", "pantry.restock done" ]
refused: stopped
stopped cleanly: true
```

The first five lines are `formatIndex(caller.execute.index)`, the description a harness gives the
`execute` tool. A model sees only that index at first, and calls `api.describe` for signatures. A
caller made with an operation list sees only those operations in its index and in `describe`.

Check the store after a turn, as the example does with `shelves.list(item)`. A model's reply can
claim a write that never happened, and the store and the activity record can't.

To run a real model, use `makeClaudeListen` from `@heynixie/harness-sdk` in place of
`makeScriptedListen`. It starts Claude Haiku 5.5 through the Claude Agent SDK, signed in with a
Claude plan, with `execute` as its only tool. Its turn record adds an `outcome`, a `reason` and the
SDK's report of the model and the tools it saw.

```ts
import { makeClaudeListen } from '@heynixie/harness-sdk';

export function claudeListen(planToken: string, path: string) {
  return makeClaudeListen({
    workDir: '<empty_folder_for_the_session>',
    oauthToken: planToken,
    path,
  });
}
```

Pass the Claude plan token at run time, and the `PATH` the Claude Code process should use. Keep the
token out of your code and your logs, and send the model only data you're willing to share.

## Shut down

Call `server.stop()` once you're done. It stops new work and waits for startup, for each admitted
run and approval, and for work started with `life.run`. Then it closes everything opened with
`life.take` in reverse order. It returns a report with `ok`, any `startupError` and every
`cleanupErrors` entry. Calling `stop` again returns the same report.

Once a stop starts, `caller.run` and `caller.execute` return a stopped run with the reason
`not admitted: host is stopping`. Without `admit: life.run`, a stop doesn't wait for runs or
approvals before it closes the store.

If startup throws, the host runs the same shutdown, and `server.ready` rejects with the startup
error.

## Build your own

1. Replace the pantry with your feature, and give it its own space with
   `store.space('<feature_name>')`.
2. Write a policy that allows your reads and asks before your writes.
3. Replace the fixtures with your own store and clock when you need data that outlives the process.

Every public type, such as `Policy`, `Store`, `Space`, `Run` and `ActivityEntry`, is exported from
`@heynixie/core`. Your editor shows each one on hover. The installed package keeps them all in
`node_modules/@heynixie/core/src/types.ts`, which you can read but not import.
