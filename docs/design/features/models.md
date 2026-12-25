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
    careful: { choice, about: 'Slow and thorough. For a plan or a review.' },
  },
  contextWindows: { conversation: 300_000, task: 150_000 }, // NEW, in models. In tokens
});

// NEW, in models: a model that the provider's list doesn't have yet
await act('models.set-model', {
  provider: 'openrouter',
  id: 'garden/thistle-2',
  model: { contextWindow: 256_000, efforts: ['low', 'high'], prices: { input: 1.5, output: 6 } },
});

await act('models.read', {});
// → { providers: [{ id: 'claude-plan', name, state: 'ended', connect: 'paste', signIn: null,
//       account, fingerprint, lastDay, asks, pricesFrom,
//       models: [{ id, name, contextWindow, efforts, prices, canPinUpstream,
//         pictures, canLoadTools, isYours }] }, …], // NEW, the last three
//     conversation: { choice, waiting: 'Your Claude plan ended its sign-in.' },
//     task: { choice: null, waiting: null }, small: null, taskModels: {}, issues: [],
//     contextWindows: { conversation: 300_000, task: null }, // NEW
//     copies: { isOn: true, untilMs } } // NEW. null when the distribution offers none

await act('models.disconnect', { provider: 'openrouter' });
await act('models.keep-copies', { forHours: 24 });
await act('models.keep-copies', { forHours: null, drop: true }); // stops, and deletes every copy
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
- **A model has no second name.** In v1 you name an entry for each model, and pick by that name.
  Here you pick the model itself, and only a task model has a name of yours.
- **A refused key is tried again after an hour.** v1 waits for you. A provider's own fault can look
  like a bad key, and the core already works that way.
- **A model with no price may do a task that has no dollar limit.** v1 refuses it. The core already
  works that way.
- **You turn copies of requests on and off on the page.** v1 has commands on the host for it, and v2
  has none of those.
- **The distribution can allow fewer pictures for tasks alone.** You asked for that. In v1 the limit
  belongs to a model.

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
- Each model has a limit on the pictures in one request.
- The conversation keeps trying when its model doesn't answer, and waits longer each time.
- The assistant hears that a key ends within three days, and tells you once, unprompted. No page or
  notification says it.
- At a provider's cap the conversation shows the failure with **Retry**.
- The small model writes the line that says what a long turn is doing. It is off until you pick it.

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
    // The models at home, one for each entry of home_models. id and name are NEW, in the adapter
    ...settings.homeModels.map((home) => createDeploymentProvider(home)),
  ],
  first: { choice, readKey }, // optional: a key and a model that the deployment gives
  copies: createRequestCopies({ storage, ...settings.copies, scrubText }), // left out without its setting
  warnDays: settings.keyWarnDays,
});
```

```ts
// What others take from it, wired in the distribution
models.buildAgentModel(needs); // the agent, below: the model a request goes to, or why it waits
models.listTaskModels; // tasks, and the assistant's list: the names and what for
models.findPrice; // spending
models.noteRequestEnded; // the agent: a request the provider refused for its key
makeModelsContext(); // NEW: the agent's context: a line for the assistant when a key ends soon
models.check; // health: a key file that is missing or empty. NEW: how each connected plan stands, in words
```

```ts
// NEW, in models. The assistant's one operation here, found by a search
await act('models.list-for-tasks', {});
// → { models: [{ name: 'careful', about: 'Slow and thorough. …' }] }

agent.create({ startsLoaded: [], surfaces: [createToolSurface()] });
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

### The settings file

These say how the agent works, and each has v1's value when you leave it out. Every name is NEW.
[Deployment](deployment.md#images-and-settings) says how the file works.

```yaml
compaction_threshold: 0.8 # the share of the window at which a turn opens with a summary
compaction_heads_up: 0.7 # the share at which the assistant hears that one is near. Below the threshold
# Left out beside a threshold of 0.7 or less, it is 7/8 of the threshold, as in v1
compaction_summary_tokens: 2000 # about how long the summary is
compaction_recent_tokens: 20000 # recent talk that stays word for word
model_calls_per_turn: 100 # a task's turn stops after this many requests
unanswered_requests: 3 # a task's turn stops after this many in a row with no answer
key_warn_days: 3 # how long before a key's last day the assistant hears of it
request_copies: always # or off. Left out, nixie keeps none, and the page has no switch
request_copies_days: 7 # 3, 7 or 30
request_copies_bytes: 2147483648
request_copies_dir: /data/request-copies # both recipes set it, outside the files and the backups
home_models: # your own servers. Left out, there is none
  - id: attic
    name: Attic server
    api: anthropic-messages
    base_url: http://attic.example:11434/v1
    model: moss-7b
    context_window: 128000
    within: 192.0.2.20/32 # for a private address. With a key over http, one address alone
    key_path: /run/secrets/attic-key # left out for a server that takes no key
    sees_pictures: false
```

- With `request_copies: always`, nixie copies each request of the conversation and of tasks from its
  first start. With `off`, it waits for the switch on the page. Once you use the switch, it counts
  over the file.
- With no `request_copies_dir`, nixie keeps no copies, whatever `request_copies` says.
- `home_models` lists each model at home, as v1's config does. The `NIXIE_MODEL_` settings still
  describe the first model, and may name one of these.
- The app passes the first six to the agent, through its new option `loop`, which stands in for the
  agent's fixed settings. It passes the rest to `createModels`.

### Operations

| Operation             | Input                                                                                                 | Output                                       | Refuses                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| `models.read`         | none                                                                                                  | as above                                     |                                                       |
| `models.connect`      | `provider`, `key?`, `lastDay?`                                                                        | `null`                                       | `no-provider`, `takes-no-key`, `needs-key`            |
| `models.read-sign-in` | `provider`                                                                                            | `address`, `code` and `endsAtMs`, or `null`  |                                                       |
| `models.disconnect`   | `provider`                                                                                            | whether it was connected                     |                                                       |
| `models.choose`       | any of `conversation`, `task`, `small`, `taskModels`, and `contextWindows` (NEW)                      | `null`                                       | `no-provider`, `no-model`, `no-effort`, `no-upstream` |
| `models.keep-copies`  | `forHours`: hours, cut to 24, `'always'`, or `null` to stop. `drop?`: with `null`, deletes every copy | `isOn`, `untilMs`                            | `not-offered`                                         |
| `models.read-copies`  | `threadID`, `untilMs?`                                                                                | up to 200 of `requestID`, `atMs` and `bytes` |                                                       |
| `models.read-copy`    | `requestID`                                                                                           | `bytes`, and a route serves the copy         | `no-copy`, `damaged`                                  |

In `models.choose`, what you leave out stays as it is, and `null` for a name in `taskModels` removes
it. A name is a lowercase word, such as `careful` or `deep-work`. You may choose a model whose
provider isn't connected yet, and the role then waits for it.

Two more are NEW, in models:

| Operation               | Input                                 | Output                     | Refuses                              |
| ----------------------- | ------------------------------------- | -------------------------- | ------------------------------------ |
| `models.set-model`      | `provider`, `id`, `model` (or `null`) | `null`                     | `no-provider`, `is-listed`, `in-use` |
| `models.list-for-tasks` | none                                  | `name` and `about` of each |                                      |

### A model that isn't on the list (NEW)

```ts
model: {
  contextWindow: number;
  efforts: Effort[];
  prices?: Rates & { longPrompt?: Rates & { overTokens: number } };
  pictures?: { count; bytes } | null; // null for a model that sees none
  canLoadTools?: boolean; // true when left out: it can load a tool in mid-conversation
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
listOffered(provider, added); // → OfferedModel[]. An entry of yours takes canPinUpstream from the provider (NEW there)
```

- The provider sets the address, the API and the key, so you type none of them.
- `null` removes a model that you typed in, and is refused as `in-use` while a choice names it. An
  ID that the list has is refused as `is-listed`. The distribution's `adjust` corrects a listed
  model.
- With no price, it can answer, and can do a task that has no dollar limit. Past `overTokens`, the
  whole request takes the rate for long prompts.
- `isYours` says that you typed the entry. The page then offers "Remove it".
- The entries are in the settings of `models`. `models.read`, `models.choose`, `readModel`,
  `hasPrices` and `listTaskModels` read `listOffered` in place of `provider.models`.
- `buildProfile` sets `unlisted` with your window for a model that the shipped list lacks, which
  today it does for the model at home. A listed model keeps what the adapter knows of it.
- `findPrice` counts from the entry's prices when it has any. The one in `models` reads the entry
  through the read port it already takes.

### A key that ends soon (NEW, in models)

- `models.context` gives one line from `key_warn_days` ahead for the model that the conversation
  uses, with the day and the page that fixes it. Otherwise it gives nothing. It says to tell you
  once, unprompted. Only the conversation gets it, as in v1.

### The context window (NEW, in models)

- `contextWindows` has a number or `null` for `conversation` and for `task`. `null` is the model's
  whole window, and is what you start with. A named task model uses the one for `task`.
- `readModel` returns the smaller of your number and the model's window as `contextWindow`. The
  agent already plans its summaries by that value, so nothing in the agent changes.
- The number is kept with the choices in the `models` settings. A turn that has begun reads it again
  at its next request.

### The page

These parts are built: the providers with the broken ones first, the key form, the sign-in with a
code, disconnecting, the prices with their date, and the model and effort of the three roles. These
are NEW:

- **Task models.** Add, change and remove each one, with its name, its model and effort, and what it
  is for. Removing one says that a task already on it waits.
- **Another model.** Under each provider, "Add a model" takes the ID, the window, the efforts and
  the prices, with the pictures and tools folded away.
- **More settings, folded away under each choice.** The prompt cache is kept for minutes or for an
  hour. "Only from" pins the one provider behind OpenRouter, and shows only where `canPinUpstream`
  is set. Both go when you change the model, because they belong to it.
- **The window** for the conversation and for tasks, beside the choice. It shows the model's own
  window as the most you can set.
- **Copies of requests.** A switch for a day, for always or off, with when it ends. Turning copies
  off leaves the ones there are. Another button deletes them all, also while copies are off, and
  turns copies off when they are on. The page asks before it deletes them, because you can't get
  them back. It says that a copy holds everything the model was sent. It shows only when `copies`
  isn't `null`. You open the copies themselves from the conversation, so this page lists none.

### What nixie keeps

- Keys, plan sign-ins and the code are secrets. The events hold in clear which provider it is, its
  state, the fingerprint and the last day.
- The tables are `models_providers`, `models_sign_ins` and `models_copies`. The choices are in the
  settings of `models`. The page needs no new table. The settings schema gains `contextWindows` and
  the models you typed in. `keepCopies` gains `'off'`, which a stop stores. `null` then means that
  you never touched the switch, so `request_copies: always` counts.
- Each copy has a key of its own in its event, so forgetting the event makes the copy unreadable.
  Copies go after the days or the bytes in the settings file, or when you delete them.

### When something fails or arrives in the middle

- **The provider refuses the key during a task.** The task waits, and no try is counted. The page
  and the conversation say so. nixie tries the refused key again after an hour, and a new key goes
  on at once.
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
- Each entry of v1's list becomes a task model with its description. One where v1's `ask` was set
  stays behind, because it keeps every task off the model, and the report names it. So does a
  profile that nothing in v1 named.
- A model that the shipped list lacks comes across first, as one that you typed in, with v1's
  window, prices, pictures and effort. A listed one takes the list's facts. When v1's profiles for
  one model don't share one price, no price comes across, and the report says so. A profile with no
  price counts too, such as one pinned to a provider behind OpenRouter. Give the price when you type
  the model in, because a dollar limit can't hold a model without one.
- A role whose window in v1 is smaller than the model's sets `contextWindows`.

## How it's built

The server half, the five providers, the model at home, the sign-ins, the copies and the page's main
parts are built. These steps are left:

1. Add `copies` to what `models.read` returns, and the switch to the page.
2. Add `contextWindows` to `models.choose`, `models.read` and `readModel`, and to the page.
3. Add the form for task models.
4. Add the cache time and the pinned provider to each choice.
5. Read the settings, and pass the first six to the agent through `loop`, which is NEW in the agent.
   Let `createModels` take `warnDays`. Store `'off'` when copying is stopped.
6. Add `models.set-model`, `listOffered`, `added` in the provider adapter, and the form.
7. Let `createDeploymentProvider` take an `id` and a `name`, with `home` when left out, and make one
   for each entry of `home_models`.
8. Add `models.list-for-tasks`, and grant it to the assistant.
9. Add `models.context`.
10. Give `buildAgentModel` its three options: `readTaskModel`, `askRoles` and `onRequestPriced`.
11. Take out `asksFirst`, because nothing uses it.
12. Take out the read of `readWaiting`, because nothing uses it. Keep its `wakesOn`, by which
    `buildAgentModel` tells a waiting turn of a new key at once.
13. Have `models.check` say how each connected plan stands, for the [health](health.md#the-page)
    page.

`listTaskModels`, the small role and `findPrice` are built and wait for tasks, activity and spending
to use them.

Tests:

- Port what these v1 tests prove, where `modules/models/src` doesn't already:
  `modules/models/src/model/models-config-schema.test.ts`,
  `apps/server/src/admin/build-model-keys-port.test.ts`,
  `apps/server/src/connection/pick-model-credential-expiry.test.ts`,
  `apps/server/src/conversation/build-model-list-tool.test.ts`, for the descriptions, and
  `apps/model-gateway/src/login/run-chatgpt-login.test.ts`.
- Add tests that a model you typed in answers and is priced, and that one in use isn't removed.
- Add tests that a long prompt on a typed-in model costs its long rate, that a missing cache rate
  counts as input, and that each setting reaches the agent or the copies.
- Port `apps/server/src/connection/build-connection-status.heavy.test.ts` for the line about a key.
- Add tests that an ask with a role in `askRoles` uses that model and any other the small one, that
  a task runs on the model it asked for, and that a throw in `onRequestPriced` loses no refused key.
- Add tests that a window above the model's gives the model's own, and that a named task model takes
  the one for tasks.
- Add page tests to `apps/web/src/features/models/models-page.test.tsx` for each new part.

Extend the `feature-models` journey of `bun verify`: add a task model, set a window, and turn copies
on and off. A sign-in with a code needs a real account, so no journey covers it.

The core pages own the rest: [model providers](../core/model-providers.md),
[signing in with a code](../core/model-code-sign-in.md), [the agent](../core/agent.md) and
[request copies](../../architecture/request-copies.md).
