# Models

## What you get

You connect a model provider once, then pick which model answers in the conversation and which does
the work in tasks. You do it all on one page, with no address to type and no file to edit. A choice
counts from the next turn.

When a sign-in ends or a key is refused, the page and the conversation both say so, and you can fix
it there. A ChatGPT plan or an API key takes only a phone. A Claude plan takes a token that a
command prints, so it needs a computer once. Work that was waiting for the model then goes on.

## The whole feature in code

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
//       warning: 'The key of OpenRouter works until 2027-09-01.', // NEW. From warnDays ahead, or null
//       cap: null, // NEW. 'billing' or 'quota' while the provider is at its cap
//       models: [{ id, name, contextWindow, efforts, prices, canPinUpstream,
//         pictures, canLoadTools, isYours, isListed }] }, …], // NEW, all four
//     conversation: { choice, waiting: 'Your Claude plan ended its sign-in.' },
//     task: { choice: null, waiting: null }, small: null, taskModels: {}, issues: [],
//     contextWindows: { conversation: 300_000, task: null }, // NEW
//     copies: { isOn: true, untilMs } } // NEW. null when the distribution offers none

await act('models.disconnect', { provider: 'openrouter' });
await act('models.keep-copies', { forHours: 24 });
```

## What changes from v1, and why

- **You choose models on a page.** v1 reads them from its config, so each change needs an edit and a
  restart.
- **Each provider brings its own list of models, windows and prices.** v1 has you type each model's
  address, window and prices, which are the same for everyone. You can still type in a model that is
  too new for the list.
- **You sign in to a ChatGPT plan with a button and a code.** v1 needs a command on the host.
- **A task waits when the model's sign-in has ended, and goes on after you fix it.** v1 fails it
  after three tries, though nothing is wrong with the task.
- **You set the window for the conversation and for tasks apart from the model.** In v1 the window
  is part of a model's entry, so a smaller one for tasks takes a second entry for the same model.
- **The warning before a key's last day comes 14 days ahead.** v1 gives three, which is short when
  you are away. The distribution can set another number, as v1's config can.
- **A model has no second name.** In v1 you name an entry for each model, and pick by that name.
  Here you pick the model itself, and only a task model has a name of yours.
- **The conversation keeps trying when its model doesn't answer.** v1 stops a turn after 3 requests
  in a row with no answer. Here the conversation waits longer after each one, and stops only after 3
  that a restart or its sandbox cut. A task still stops after 3.
- **nixie alerts you when a provider has no credit left or your plan is used up.** v1's own spending
  stop did that.
- **The numbers of the agent's turns are fixed.** v1 lets you set these six. A turn opens with a
  summary at 0.8 of the window, and the assistant hears that one is near at 0.7. The summary is
  about 2,000 tokens, and 20,000 tokens of recent talk stay word for word. A task's turn stops after
  100 requests, or after 3 in a row with no answer. You can still make a summary come sooner with a
  smaller window.
- **A model with no price may do a task that has no dollar limit.** v1 refuses to start with one on
  the task list. A model at home costs nothing for a request, so there is no price to give.

Three things are additions:

- One cheap model does every small request. v1 has one for the activity line alone. It stays off
  until you pick it.
- A model that asks first is on the assistant's list, and starting a task on it asks you. In v1 it
  is off the list, and no task can use it.
- The page can change what nixie's list says of a model, such as its price.

Everything else stays as in v1. These are easy to overlook:

- You can give each named task model a description that the assistant reads.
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
- The assistant hears that a key ends soon, and tells you once, unprompted.
- Copies of model requests are off until you turn them on.

### What shouldn't come along

- **The model gateway.** nixie holds the plan sign-ins and renews them itself, so there is no second
  program to install, back up and sign in to.

The caps on all spending and all turns belong to [spending](./spending.md).

## The detail a builder needs

### Wiring and who may call what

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
models.buildAgentModel(needs); // the agent, below: the model a request goes to, or why it waits
models.listTaskModels; // tasks, and the assistant's list: the names, what for, and which ask first
models.readWaiting; // notifications: one notice when a provider needs you
models.findPrice; // spending
models.noteRequestEnded; // the agent: a request the provider refused for its key, or (NEW) its cap
makeModelsContext(); // NEW: the agent's context: a line for the assistant when a key ends soon
models.check; // health: a key file that is missing or empty
```

```ts
// NEW, in models. The assistant's one operation here, found by a search
await act('models.list-for-tasks', {});
// → { models: [{ name: 'careful', about: 'Slow and thorough. …', asksFirst: true }] }

surfaces: [createToolSurface({ startsLoaded: [] })];
```

```ts
// What the app passes to it. readTaskModel, askRoles and onRequestPriced are NEW, in models
models.buildAgentModel({
  tasks: {
    feature: TASKS_FEATURE,
    needsPrice: tasked.needsPrice,
    readTaskModel: tasked.readTaskModel,
  },
  readSandboxHost,
  alsoWakesOn: ['rules.rule'],
  askRoles: { 'call-summary': 'conversation' }, // the model for an ask, by the role the ask names
  onRequestPriced: spending.recordRequest, // after models' own write. One that throws is logged
  log, // NEW, in models. The feature had none
});
```

- `readTaskModel` gives the name of the task model that a task asked for, or `null` for the usual
  one.
- An ask whose role isn't in `askRoles` goes to the small model, as every ask does today. With
  `conversation` or `task` it goes to that model. An ask never waits: with no model ready it gets no
  answer.

Only the assistant and a task that was given `tasks.create` may call `models.list-for-tasks`. Only
you, in the app, may call the others. `models.connect` widens what nixie can reach, so the rules ask
for a tap, and a recent one counts. Nothing here puts up a card. `models.context` (NEW) is for the
read that nixie makes when the conversation's transcript opens, and no model sees it as a tool.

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
  prices?: Rates & { longPrompt?: Rates & { overTokens: number } };
  pictures?: { count; bytes } | null; // null for a model that sees none
  canLoadTools?: boolean; // false for one that can't load a tool in mid-conversation
}

// Dollars for a million tokens. A cache rate left out counts as the input rate.
type Rates = { input: number; output: number; cachedInput?; cacheWrite?; cacheWrite1h? };
```

```ts
// Provider in models, and its adapters. `added` is NEW: your entry for the chosen model
interface Provider<Profile> {
  // …existing fields. `models` stays the shipped list
  readonly buildProfile: (choice: ModelChoice, added?: AddedModel) => Profile;
  readonly findPrice: (model: string, usage: ModelUsage, added?: AddedModel) => number | null;
}

// NEW, in models: the one place that joins the shipped list and your entries
listOffered(provider, added); // → OfferedModel[]. An entry takes the place of a listed model
```

- The provider sets the address, the API and the key, so you type none of them.
- An entry for a listed model replaces what the list says of it. `null` goes back to the list, or
  removes a model that the list doesn't have, and is refused as `in-use` while a choice names it.
- With no price it is like a model at home: a dollar limit can't hold it, and `findPrice` gives
  `null`, for a listed model too.
- The form fills in what the list has when you change a listed model, its rate for long prompts
  included. So `prices` in `models.read` holds every rate, and each model says what it knows of
  pictures and of tools. Past `overTokens`, the whole request takes that rate.
- `isYours` says that you typed the entry, and `isListed` that the shipped list has the model. The
  page then offers "Go back to the list" or "Remove it".
- The entries are in the settings of `models`. `models.read`, `models.choose`, `readModel`,
  `hasPrices` and `listTaskModels` read `listOffered` in place of `provider.models`.
- `buildProfile` sets `unlisted` with your window for a model that the shipped list lacks, which
  today it does for the model at home. A listed model keeps what the adapter knows of it.
- `findPrice` counts from the entry's prices when it has any. The one in `models` reads the entry
  through the read port it already takes.

### A key that ends soon, and a provider at its cap (NEW, in models)

- `models.context` gives one line from `warnDays` ahead for the model that the conversation uses,
  with the day and the page that fixes it. Otherwise it gives nothing. It says to tell you once,
  unprompted. Only the conversation gets it, as in v1.
- `noteRequestEnded` hears of each request that ends. One refused as `billing` or `quota` records
  `models.cap-reached` for the provider, with the model and which of the two it was, once. The next
  that succeeds on that model records `models.cap-ended`. A new key ends the cap too. A `rate_limit`
  counts for nothing, because it passes by itself.
- Another model's success ends no cap. A plan can be used up for one model and still answer on a
  smaller one, so each small request would end the cap and the next turn would alert you again.
- A request that something cut off, or that went out before the cap or before the last key, changes
  nothing.
- `readWaiting` gives an `urgent` item between the two, and the page says "No credit left" or "Your
  plan is used up" at that provider. Both stop once no choice of yours names that model there.
  `models_providers` gains `capped_at_ms`, `capped_model` and `capped_by`, in a migration.

### The context window (NEW, in models)

- `contextWindows` has a number or `null` for `conversation` and for `task`. `null` is the model's
  whole window, and is what you start with. A named task model uses the one for `task`.
- The lowest number is 50,000, so that the instructions and tools leave room for the work. A model
  with a window of 50,000 or less takes no number, and the page hides the field for it.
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
  settings of `models`. The page needs no new table. The settings schema gains `contextWindows` and
  the models you typed in.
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

### What comes across from v1

The importer reads v1's config file, and makes each choice as you would. It brings no key.

- The conversation's and the tasks' models come across. v1's activity model becomes the one for
  small requests, because the activity line is one of those.
- Each entry of v1's list becomes a task model with its description. It asks first where v1's `ask`
  was set, a setting that keeps every task off the model in v1. It starts freely where it wasn't. A
  profile that nothing in v1 named becomes a task model that asks first, because no task could use
  it.
- A model that the shipped list lacks comes across first, as one that you typed in, with v1's
  window, prices, pictures and effort. A listed one takes the list's facts. When v1's profiles for
  one model don't share one price, no price comes across, and the report says so. A profile with no
  price counts too, such as one pinned to a provider behind OpenRouter. Give the price on the page,
  because a dollar limit can't hold a model without one.
- A role whose window in v1 is smaller than the model's sets `contextWindows`. One below 50,000
  doesn't come across, and the report says so.

## How it's built

The server half, the five providers, the model at home, the sign-ins, the copies and the page's main
parts are built. These steps are left:

1. Add `copies` to what `models.read` returns, and the switch to the page.
2. Add `contextWindows` to `models.choose`, `models.read` and `readModel`, and to the page.
3. Add the form for task models.
4. Add the cache time and the pinned provider to each choice.
5. Show the coming last day as a warning, and let `createModels` take `warnDays`, which is 14 when
   left out.
6. Add `models.set-model`, `listOffered`, `added` in the provider adapter, and the form.
7. Let `createDeploymentProvider` take an `id` and a `name`, with `home` when left out.
8. Add `models.list-for-tasks`, and grant it to the assistant.
9. Add `models.context`, and the alert at a provider's cap.
10. Give `buildAgentModel` its three options: `readTaskModel`, `askRoles` and `onRequestPriced`.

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
- Add tests that a long prompt on a typed-in model costs its long rate, that a missing cache rate
  counts as input, that `billing` alerts once until a request succeeds, and that `rate_limit`
  doesn't.
- Port `apps/server/src/connection/build-connection-status.heavy.test.ts` for the line about a key.
- Add tests that an ask with a role in `askRoles` uses that model and any other the small one, that
  a task runs on the model it asked for, and that a throw in `onRequestPriced` loses no refused key.
- Add tests that a window above the model's gives the model's own, and that a named task model takes
  the one for tasks.
- Add page tests to `apps/web/src/features/models/models-page.test.tsx` for each new part.

Extend the `feature-models` journey of `bun verify`: add a task model that asks first, set a window,
and turn copies on and off. A sign-in with a code needs a real account, so no journey covers it.

The core pages own the rest: [model providers](../core/model-providers.md),
[signing in with a code](../core/model-code-sign-in.md), [the agent](../core/agent.md) and
[request copies](../../architecture/request-copies.md).
