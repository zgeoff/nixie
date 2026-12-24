# Models

## What you get

You connect a model provider once, then pick which model answers in the conversation and which does
the work in tasks. You do it all on one page, with no address to type and no file to edit. A choice
counts from the next turn.

When a sign-in ends or a key is refused, the page and the conversation both say so, and you can fix
it from a phone. Work that was waiting for the model then goes on.

## The feature in code

The server half (`modules/models`) is built, and so is most of the page.

```ts
// Your page, at /models
// Connecting takes a tap, or a recent one.
await act('models.connect', { provider: 'openrouter', key, lastDay: '2027-09-01' });
await act('models.connect', { provider: 'chatgpt-plan' }); // starts a sign-in with a code
await act('models.read-sign-in', { provider: 'chatgpt-plan' }); // → { address, code, endsAtMs }

await act('models.choose', {
  conversation: { provider: 'claude-plan', model: 'fern-4', effort: 'high', cacheFor: 'hour' },
  task: null, // the same as the conversation
  small: { provider: 'openrouter', model: 'garden/moss-mini', effort: 'low', upstream },
  taskModels: {
    careful: { choice, about: 'Slow and thorough. For a plan or a review.', asksFirst: true },
  },
  contextWindows: { conversation: 300_000, task: 150_000 }, // NEW, in models. In tokens
});

// NEW, in models: a model that the provider's list doesn't have yet, or has wrong
await act('models.set-model', {
  provider: 'openrouter',
  id: 'garden/thistle-2',
  model: { contextWindow: 256_000, efforts: ['low', 'high'], prices: { input: 1.5, output: 6 } },
});

await act('models.read', {});
// → { providers: [{ id: 'claude-plan', name, state: 'ended', connect: 'paste', signIn: null,
//       account, fingerprint, lastDay, asks, pricesFrom,
//       models: [{ id, name, contextWindow, efforts, prices, canPinUpstream }] }, …],
//     conversation: { choice, waiting: 'Your Claude plan ended its sign-in.' },
//     task: { choice: null, waiting: null }, small: null, taskModels: {}, issues: [],
//     contextWindows: { conversation: 300_000, task: null }, // NEW
//     copies: { isOn: true, untilMs } } // NEW. null when the distribution offers none

await act('models.disconnect', { provider: 'openrouter' });
await act('models.keep-copies', { forHours: 24 });
```

```ts
// The distribution. Each provider is an adapter, and the feature names none.
const models = createModels({
  providers: [
    createClaudePlan(),
    createChatgptPlan(),
    createAnthropicKey(),
    createOpenaiKey(),
    createOpenRouter({
      adjust: { 'garden/moss-mini': { pictures: { count: 4, bytes: 8 * MiB } } },
    }),
    createDeploymentProvider({ profile, contextWindow, within, readKey }), // a model at home
    // id and name are NEW, in the adapter, so that you can have more than one
    createDeploymentProvider({ id: 'attic', name: 'Attic server', profile: other, contextWindow }),
  ],
  first: { choice, readKey }, // optional: a key and a model that the deployment gives
  copies: createRequestCopies({ storage, days: 7, bytes: 2 * GiB, scrubText }), // optional
});
```

```ts
// What others take from it, wired in the distribution
models.readModel; // the agent: the model a request goes to, or why it waits
models.listTaskModels; // tasks, and the assistant's list: the names, what for, and which ask first
models.readWaiting; // notifications: one notice when a provider needs you
models.findPrice; // spending
models.noteRequestEnded; // the agent: a request that the provider refused for its key
models.check; // health: a key file that is missing or empty
```

```ts
// NEW, in models. The assistant's one operation here, found by a search
await act('models.list-for-tasks', {});
// → { models: [{ name: 'careful', about: 'Slow and thorough. …', asksFirst: true }] }

surfaces: [createToolSurface({ startsLoaded: [] })];
```

The assistant and a task that may start tasks may call `models.list-for-tasks`. Only you, in the
app, may call the others. `models.connect` widens what nixie can reach, so the rules ask for a tap,
and a recent one counts. Nothing here puts up a card.

## What changes from v1, and why

- **You choose models on a page.** v1 reads them from its config, so each change needs an edit and a
  restart.
- **Each provider brings its own list of models, windows and prices.** v1 has you type each model's
  address, window and prices, which are the same for everyone. You can still type in a model that is
  too new for the list.
- **You sign in to a ChatGPT plan with a button and a code.** v1 needs a command on the host.
- **A task waits when the model's sign-in has ended, and goes on after you fix it.** v1 fails it
  after three tries, though nothing is wrong with the task.
- **One cheap model does every small request.** v1 has one for the activity line alone. It stays off
  until you pick it.
- **You set the window for the conversation and for tasks apart from the model.** In v1 the window
  is part of a model's entry, so a smaller one for tasks takes a second entry for the same model.
- **The warning before a key's last day comes 14 days ahead.** v1 gives three, which is short when
  you are away. The distribution can set another number, as v1's config can.
- **A model has no second name.** In v1 you name an entry for each model, and pick by that name.
  Here you pick the model itself, and only a task model has a name of yours.
- **A model with no price may do a task that has no dollar limit.** v1 refuses to start with one on
  the task list. A model at home costs nothing for a request, so there is no price to give.

Everything else stays as in v1. These are easy to overlook:

- You can give each named task model a description that the assistant reads, and mark one to ask you
  first.
- The assistant can list the task models before it starts a task.
- A model can be used on the day it comes out, before nixie's list has it.
- You can have several models at home.
- You can pin a model to one provider behind OpenRouter, for its price or its speed.
- You can set how long the provider keeps the prompt cache.
- The page shows a key's fingerprint and never the key.
- The deployment can give a key in a file. nixie takes it again when the file changes, and never
  puts it in place of one you pasted.
- Each model has a limit on the pictures in one request, and the distribution can lower it for tasks
  alone.
- A turn stops after 3 requests in a row with no answer, and a task's turn after 100 requests.
- Copies of model requests are off until you turn them on.

### What shouldn't come along

- **The model gateway.** nixie holds the plan sign-ins and renews them itself, so there is no second
  program to install, back up and sign in to.

The caps on all spending and all turns belong to [spending](./spending.md).

## The detail a builder needs

### Operations

| Operation             | Input                                                                            | Output                                       | Refuses                                               |
| --------------------- | -------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| `models.read`         | none                                                                             | as above                                     |                                                       |
| `models.connect`      | `provider`, `key?`, `lastDay?`                                                   | `null`                                       | `no-provider`, `takes-no-key`, `needs-key`            |
| `models.read-sign-in` | `provider`                                                                       | `address`, `code` and `endsAtMs`, or `null`  |                                                       |
| `models.disconnect`   | `provider`                                                                       | whether it was connected                     |                                                       |
| `models.choose`       | any of `conversation`, `task`, `small`, `taskModels`, and `contextWindows` (NEW) | `null`                                       | `no-provider`, `no-model`, `no-effort`, `no-upstream` |
| `models.keep-copies`  | `forHours`: hours, cut to 24, `'always'`, or `null` to stop                      | `isOn`, `untilMs`                            | `not-offered`                                         |
| `models.read-copies`  | `threadID`, `untilMs?`                                                           | up to 200 of `requestID`, `atMs` and `bytes` |                                                       |
| `models.read-copy`    | `requestID`                                                                      | `bytes`, and a route serves the copy         | `no-copy`, `damaged`                                  |

In `models.choose`, what you leave out stays as it is, and `null` for a name in `taskModels` removes
it. A name is a lowercase word, such as `careful` or `deep-work`. You may choose a model whose
provider isn't connected yet, and the role then waits for it.

Two more are NEW, in models:

| Operation               | Input                                 | Output                               | Refuses                             |
| ----------------------- | ------------------------------------- | ------------------------------------ | ----------------------------------- |
| `models.set-model`      | `provider`, `id`, `model` (or `null`) | `null`                               | `no-provider`, `no-model`, `in-use` |
| `models.list-for-tasks` | none                                  | `name`, `about`, `asksFirst` of each |                                     |

### A model that isn't on the list (NEW)

```ts
model: {
  contextWindow: number;
  efforts: Effort[];
  prices?: { input; output; cachedInput?; cacheWrite?; cacheWrite1h? }; // dollars a million tokens
  pictures?: { count; bytes } | null; // null for a model that sees none
  canLoadTools?: boolean; // false for one that can't load a tool in mid-conversation
}
```

- The provider sets the address, the API and the key, so you type none of them.
- An entry for a listed model replaces what the list says of it. `null` goes back to the list, or
  removes a model that the list doesn't have, and is refused as `in-use` while a choice names it.
- With no price it is like a model at home: a dollar limit can't hold it.
- The entries are in the settings of `models`. The provider adapter takes them, builds the request
  for an unlisted model as it does for the model at home, and counts its cost from your prices.

### The context window (NEW, in models)

- `contextWindows` has a number or `null` for `conversation` and for `task`. `null` is the model's
  whole window, and is what you start with. A named task model uses the one for `task`.
- The lowest number is 50,000, so that the instructions and tools leave room for the work.
- `readModel` returns the smaller of your number and the model's window as `contextWindow`. The
  agent already plans its summaries by that value, so nothing in the agent changes.
- The number is kept with the choices in the `models` settings. A turn that has begun reads it again
  at its next request.

### The page

These parts are built: the providers with the broken ones first, the key form, the sign-in with a
code, disconnecting, the prices with their date, and the model and effort of the three roles. These
are NEW:

- **Task models.** Add, change and remove each one, with its name, its model and effort, what it is
  for, and "Ask me before a task uses it". Removing one says that a task already on it waits.
- **Another model.** Under each provider, "Add a model" takes the ID, the window, the efforts and
  the prices, with the pictures and tools folded away. The same form changes a listed one.
- **More settings, folded away under each choice.** The prompt cache is kept for minutes or for an
  hour. "Only from" pins the one provider behind OpenRouter, and shows only where `canPinUpstream`
  is set. Both go when you change the model, because they belong to it.
- **The window** for the conversation and for tasks, beside the choice. It shows the model's own
  window as the most you can set.
- **Copies of requests.** A switch for a day, for always or off, with when it ends. It says that a
  copy holds everything the model was sent. It shows only when `copies` isn't `null`. You open the
  copies themselves from the conversation, so this page lists none.
- **A key's last day**, as a warning from 14 days ahead, in the words that the notice uses.

A model with no price already says that a dollar limit can't hold it. The page says before you move
the conversation to another provider that a summary of it goes to that company.

### What nixie keeps

- Keys, plan sign-ins and the code are secrets. The events hold in clear which provider it is, its
  state, the fingerprint and the last day.
- The tables are `models_providers`, `models_sign_ins` and `models_copies`. The choices are in the
  settings of `models`. The page needs no new table. The settings schema gains `contextWindows`, and
  reads as `null` where it is missing.
- Each copy has a key of its own in its event, so forgetting the event makes the copy unreadable.
  Copies go after 7 days, or sooner when they pass 2 GiB.

### When something fails or arrives in the middle

- **The provider refuses the key during a task.** The task waits, and no try is counted. You get one
  notice, which comes with the notifications feature. nixie tries a refused key again after an hour,
  and a new key goes on at once.
- **nixie restarts while a sign-in with a code waits.** It goes on asking the provider, and the page
  shows the same code. Pressing "Connect" twice also shows the same code.
- **You remove a task model, or a provider drops the model, while a task is on it.** The task waits,
  and says which name or model is gone.
- **You change the model during a turn.** The turn ends on the model it began with, unless that one
  can no longer answer. Then it goes on with the new one.
- **You disconnect a provider that nixie can't tell.** The page says to end the key there too.
- **A new window is smaller than the transcript.** The next turn opens with a summary, as it does at
  any full window.

## How it's built

The server half, the five providers, the model at home, the sign-ins, the copies and the page's main
parts are built. These steps are left:

1. Add `copies` to what `models.read` returns, and the switch to the page.
2. Add `contextWindows` to `models.choose`, `models.read` and `readModel`, and to the page.
3. Add the form for task models.
4. Add the cache time and the pinned provider to each choice.
5. Show the coming last day as a warning, and let `createModels` take `warnDays`, which is 14 when
   left out.
6. Add `models.set-model`, with what the provider adapter needs for it, and the form.
7. Let `createDeploymentProvider` take an `id` and a `name`, with `home` when left out.
8. Add `models.list-for-tasks`, and grant it to the assistant and to tasks that start tasks.

`listTaskModels`, `readWaiting`, the small role and `findPrice` are built and wait for tasks,
notifications, activity and spending to use them.

Tests:

- Port what these v1 tests prove, where `modules/models/src` doesn't already:
  `modules/models/src/model/models-config-schema.test.ts`,
  `apps/server/src/admin/build-model-keys-port.test.ts`,
  `apps/server/src/connection/pick-model-credential-expiry.test.ts`,
  `apps/server/src/conversation/build-model-list-tool.test.ts`, for the descriptions and the entries
  that ask, and `apps/model-gateway/src/login/run-chatgpt-login.test.ts`.
- Add tests that a model you typed in answers and is priced, that one in use isn't removed, and that
  the assistant's list has a model that asks first.
- Add tests that a window above the model's gives the model's own, that a named task model takes the
  one for tasks, and that stored choices from before the setting still open.
- Add page tests to `apps/web/src/features/models/models-page.test.tsx` for each new part.

Extend the `feature-models` journey of `bun verify`: add a task model that asks first, set a window,
and turn copies on and off. A sign-in with a code needs a real account, so no journey covers it.

The core pages own the rest: [model providers](../core/model-providers.md),
[signing in with a code](../core/model-code-sign-in.md), [the agent](../core/agent.md) and
[request copies](../../architecture/request-copies.md).
