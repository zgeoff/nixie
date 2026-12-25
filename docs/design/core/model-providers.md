# Model providers

- **Decision records:** [0012](../../decisions/0012-spending-stop.md),
  [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)
- **Read with:** [secrets](secrets.md), [outside access](outside-access.md) and [agent](agent.md).
  [Signing in with a code](model-code-sign-in.md) and
  [request copies](../../architecture/request-copies.md) are parts of the same feature

You connect the places that run models, then pick one model for the conversation and one for tasks.
Several can be connected at once, each with its own key or sign-in. When a provider stops taking
yours, the work that needs it waits, says why, and goes on once you have fixed it.

## Shape

```mermaid
flowchart LR
  you -->|connect| secrets
  you -->|choose| choices
  adapters[provider adapters] -->|models, prices, sites| models[models feature]
  secrets -->|a sealed key| models
  choices --> models
  models -->|a chosen model, or a wait| agent
  agent -->|"models.step"| network[a network from the kernel]
  network --> provider
  agent -->|how a request ended| models
```

## Behaviours

v2 does every row, except where a row says otherwise. The tests named are v1's, and v2 covers them
under its own titles.

| What v1 does                                                                                                        | v2      | v1 test, or the reason for a change                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runs on a Claude plan, a ChatGPT plan, Anthropic, OpenAI, OpenRouter or a model at home                             | kept    | One adapter for each. A Claude plan takes a pasted token                                                                                                                |
| Names each model, address and price in the config                                                                   | changed | Each adapter lists its models and prices, so you pick from a list                                                                                                       |
| Has a model for the conversation, and one for tasks that falls back on it                                           | kept    | `it names an unset task role when the conversation's profile, which tasks then run on, sets no prices`                                                                  |
| Has a cheaper model for the activity line, off until you pick one                                                   | kept    | The role `small`. Built in part: you can pick it, and nothing asks it yet                                                                                               |
| Lists models a task may use, each with a description                                                                | kept    | `it reads the selectable models and the task run limits that the config sets into their typed shape`. Built in part: you can list them, and no task can name one        |
| Hides a model that is marked to ask first                                                                           | changed | Built in part: the page shows the mark `asksFirst`, and nothing asks. The mark is to go, as [Not built yet](#not-built-yet) says                                        |
| Sets effort, up to `max`                                                                                            | kept    | Each model lists the efforts it takes                                                                                                                                   |
| Sets the cache time and a pinned upstream provider for each model                                                   | kept    | Both are part of a choice. `it keeps a provider pin only on Messages API key profiles`                                                                                  |
| Turns tool search off for a pinned upstream                                                                         | kept    |                                                                                                                                                                         |
| Sets picture limits and turns off tool search for a model                                                           | changed | The adapter's list knows both, and the distribution can correct a line, up to 24 MiB. `it refuses an images.bytes past 48 MiB, naming the key and the largest value`    |
| Takes a model key on a page after a tap, shows its fingerprint alone, and uses a replaced key from the next request | kept    | `#readStoredFingerprint reads a new fingerprint once the key is replaced`, `it sends a replaced key with the next request, also from a step that read its model before` |
| Renews a plan's sign-in, and shares one renewal                                                                     | kept    | The secrets service does it. `it counts a 429, a 200 with no access token and an unknown 4xx code as service errors, never as a refusal`                                |
| Fails a task after 3 tries when the sign-in has ended                                                               | changed | The task waits. You fix it once, and nothing has to start again                                                                                                         |
| Warns before a key's last day                                                                                       | kept    | You give the day with the key. `it reports nothing for a deployment that names no expiry`. Built in part: the page shows the day, and no notice warns you               |
| Refuses to start when a model for tasks has no price                                                                | changed | Only a dollar limit is refused, so a model at home can do tasks                                                                                                         |
| Prices long prompts by length, and reasoning once                                                                   | kept    | `it counts the cache reads and cache writes toward the prompt length that picks the rates`                                                                              |
| Prices cache writes by their lifetime                                                                               | kept    | `it prices the 1-hour cache writes of a mixed call at the 1-hour price and the rest at the 5-minute price`                                                              |
| Reads an address with a path, and refuses one with a user name, a query, a fragment or a `*`                        | kept    | `it refuses a base_url with %s, naming the key and never the value`. It concerns a model at home                                                                        |
| Counts turns by day and month, and stops at a limit                                                                 | dropped | See [Designer's calls](#designers-calls-and-assumptions)                                                                                                                |

## Contracts

### What the distribution lists

```ts
const models = createModels({
  providers: [
    createClaudePlan(),
    createChatgptPlan(),
    createAnthropicKey(),
    createOpenaiKey(),
    createOpenRouter({ adjust: { 'garden/fern-large': { pictures: null, canLoadTools: false } } }),
    // A model at home. within is one address, because its key goes over plain http. pictures is null for
    // a model that sees none, because a server refuses a picture that its model can't see. The standard
    // distribution passes null unless NIXIE_MODEL_SEES_PICTURES is yes
    createDeploymentProvider({
      profile,
      contextWindow,
      within: '192.168.1.20/32',
      readKey,
      pictures: null,
    }),
  ],
  first: { choice: { provider: 'anthropic-key', model: 'fern-4', effort: 'high' }, readKey },
});
```

```ts
// The models module. Each provider is an adapter, and the module names none.
interface Provider<Profile> {
  id: string; // kept with your choice, so it never changes. Also the type of its secrets use
  name: string; // 'ChatGPT plan'
  connect: PastedKey | CodeSignIn | DeploymentKey | { kind: 'none' };
  reaches: { origin: string; within?: string }; // where its model requests go
  models: readonly OfferedModel[];
  pricesFrom?: string; // the day the prices were listed, for the page. Left out for prices you typed
  buildProfile: (choice: ModelChoice) => Profile;
  findPrice: (model: string, usage: ModelUsage) => number | null; // dollars. null when no price is known
}

interface OfferedModel {
  id: string;
  name: string;
  contextWindow: number;
  efforts: readonly string[]; // the usual one first
  prices: { input: number; output: number } | null; // for each million tokens, for the page
  pictures?: { count: number; bytes: number } | null; // left out: 100 and 24 MiB. null: it sees none
  canLoadTools?: boolean; // true
  canPinUpstream?: true;
}

interface PastedKey {
  kind: 'paste';
  sites: Sites; // the secrets module's
  asks: string; // what to paste and where to find it, in words for you
}

interface DeploymentKey {
  kind: 'deployment';
  sites: Sites;
  readKey: () => Promise<string>;
  keySetting?: string; // what models.check calls the file's setting
  lastDay?: string;
}
```

### What you do

```ts
await act('models.connect', { provider: 'openrouter', key, lastDay: '2027-09-01' });
await act('models.connect', { provider: 'chatgpt-plan' });
await act('models.read-sign-in', { provider: 'chatgpt-plan' }); // → { address, code, endsAtMs } or null
await act('models.choose', {
  conversation: { provider: 'chatgpt-plan', model: 'reed-5', effort: 'high' },
  small: { provider: 'openrouter', model: 'garden/moss-mini', effort: 'low' },
  taskModels: {
    careful: { choice, about: 'Slow and thorough. For long research.', asksFirst: true },
  },
});
await act('models.choose', { task: null }); // back to the conversation's model
await act('models.disconnect', { provider: 'openrouter' });

await act('models.read', {});
// → { providers: [{ id: 'chatgpt-plan', name, state: 'connected', signIn: null, account: 'fern@example.com, plan plus',
//                   connect: 'code', isPlainHTTP: false, fingerprint: '3f9a11c2', lastDay: null, asks: null,
//                   pricesFrom: '2027-03-01', models: [...] }],
//     conversation: { choice, waiting: null },
//     task: { choice: null, waiting: null },
//     small: null,
//     taskModels: { careful: { choice, about, asksFirst, waiting: "OpenRouter isn't connected." } },
//     issues: [] } // stored choices that nixie can't read, so it ignores them
```

```ts
interface ModelChoice {
  provider: string;
  model: string;
  effort: string;
  cacheFor?: 'minutes' | 'hour'; // minutes
  upstream?: string; // only for a model with canPinUpstream. No other upstream then answers
}

type ProviderState = 'connected' | 'not-connected' | 'ended' | 'key-refused';
type SignInUnderWay = {
  state: 'waiting' | 'failed';
  endsAtMs: number | null;
  reason: string | null;
}; // signIn on a provider
```

The operations are yours alone. The key is secret input, and the code is secret output. Connecting
takes a tap, which a recent one covers.

### What the agent and tasks read

```ts
const chosen = await models.readModel(wired, { role: 'task', inTurn }); // inTurn: the choice this turn began with
// → { kind: 'ready', provider: 'openrouter', model: 'garden/fern-large', isPriced: true, choice, … }
// → { kind: 'waiting', provider: 'chatgpt-plan', reason: 'sign-in-ended', text: 'Your ChatGPT plan ended its sign-in.' }

await models.readModel(wired, { role: 'small' }); // → null while it is off
await models.readModel(wired, { taskModel: 'careful' });
await models.hasPrices(wired, { taskModel: 'careful' }); // null in its place asks about the task role
await models.listTaskModels(wired); // → [{ name: 'careful', about, asksFirst: true, isPriced: true }]
```

```ts
// The agent module declares it and ModelChoice. buildAgentModel() gives the agent its readModel, which
// returns this, with the other model settings in one value.
interface ChosenModel<Profile> {
  // …existing fields: model, contextWindow, profile
  kind: 'ready';
  provider: string; // the provider's id, kept in the opening of a transcript
  choice: ModelChoice; // the agent keeps it in clear with each request
  isPriced: boolean;
  pictures?: { count: number; bytes: number } | null;
  canLoadTools?: boolean;
  reaches: readonly Reach[]; // the provider's one place, covered by the action that connected it
  connectedSeq?: number; // the log's place of the last connect. No key refused before it holds a request back
  owner?: string; // 'models', the feature that holds the credential. The network opens in its name
  send: (network: FeatureNetwork, url: string, init: RequestInit) => Promise<Response>; // adds the sealed key
}

type WaitReason =
  | 'none-chosen'
  | 'provider-gone'
  | 'model-gone'
  | 'not-connected'
  | 'sign-in-ended'
  | 'key-refused';

// Wired to the agent's onRequestPriced, in the write that ends the request.
models.noteRequestEnded(wired, end); // end: { provider, model, usage, startedSeq, error: FailureKind | null }
await models.findPrice(wired, { provider: end.provider, model: end.model }, end.usage);

models.readWaiting; // { wakesOn, read }, for what needs you. Its read answers { items, nextAtMs }
```

### What is stored

```ts
// Each is on a subject of type models.provider, made at the first connect.
type NewModelEvents = {
  // actionID is the action that connected it, null for the deployment. origin is where the
  // deployment's key goes. sealed: account
  'models.connected': {
    provider;
    by: 'you' | 'deployment';
    actionID;
    fingerprint;
    lastDay?;
    origin?;
  };
  'models.key-refused': { provider: string; atMs: number };
  'models.disconnected': { provider: string };
  'models.key-taken': { provider: string; digest: string }; // of the deployment's key file
};
```

The choices are settings of the feature. A provider counts as connected when you haven't
disconnected it since you last connected it, and secrets still keeps its credential.

## Two cases against the contract

**A plan ends in the night.** The provider says that the grant is gone. The request ends as `auth`,
the step reads the model again, hears `sign-in-ended` and waits. The conversation says so once. In
the morning you press "Connect", open the address and type the code. The turn goes on in the same
transcript, and no try was counted.

**The same model name at two providers.** You run `fern-4` on a plan, and switch the conversation to
`fern-4` with a key. The provider differs, so the next turn opens a new transcript with a summary,
and the old one isn't sent to a company that never saw it. A turn under way keeps the plan. When
that turn has to wait and goes on with the key, the new provider gets the calls and results of that
turn, so the model knows what it already did.

## Constraints

### Providers

- Two providers never share a credential. Each has a secrets use of its own, whose sites come from
  the adapter, so a release that changes an address needs no new key.
- An address is a constant of its adapter. Only the deployment gives one, for the model at home.
- Only the model at home may use plain http. On another machine it names `within`, which is one
  address when it has a key. A private IPv4 address in the settings names itself. A name needs
  `NIXIE_MODEL_WITHIN`. On nixie's own machine its origin is in `NIXIE_LOCAL_ORIGINS`.
- The model at home connects with `readKey`, or with nothing, and is then always connected.
- The list of models and prices ships with the adapter. A test holds it equal to the provider
  library's own list, without the OpenRouter models that can't answer a live request.
- A price is null when the list says zero or less, unless the model's ID ends in `:free`. It is null
  too when the list has more than one step for long prompts.
- An adapter's error names the status and the kind of failure. It never repeats the reply.
- nixie sends a request out of the sandbox only when it names the model and the upstream that you
  chose, and has the shape of nixie's own requests, because a hostile answer could take over the
  program that reads it.

### Connecting

- A credential and its `models.connected` are saved in one commit.
- A pasted key is saved without a request, so a wrong one shows at the first use.
- `models.connect` names the model site in its contacts. For a key it sends nothing.
- Connecting again keeps the old credential working until the new one is kept, under the same ref.
- Disconnecting removes the credential. Secrets tells a provider that can be told. For any other,
  the page says to end the key there.
- A provider that this release lacks stays on the page by its ID, unused, until you disconnect it.
  Its sealed credential stays, because no adapter names its secrets use.

### The deployment's first key

- With no choice made, every role runs on `first.choice`. With none, nixie starts and waits for one.
  The deployment still gives it the sandbox host and the model image, which every model needs.
- nixie keeps the key and the digest of its file in one commit, so the next start takes it once.
- `first` and `createDeploymentProvider` take `readKey`, and `lastDay` where you know it.
  `createDeploymentProvider` takes `prices` too.
- A changed file replaces the key that came from the file, and no other. After you pasted a key or
  disconnected, nixie notes the new digest and does nothing else.
- nixie takes the key of a model at home for the one server that the settings name. When they name
  another server later, nixie doesn't send it the old key. The provider isn't connected until the
  file holds a key again.
- When the file is missing or empty, nixie starts and keeps what it has. `models.check`, a
  `HealthCheck` of weight `advice`, names the file's setting until the file is back.

### Choosing

- A turn keeps the choice it began with, which the agent hands back as `inTurn`. A new choice counts
  from the next turn. A turn that waits is the exception: a new choice lets it go on.
- A change of provider or model opens a new transcript. A turn that goes on after the change keeps
  its own calls and results in it. A change of effort, cache time or upstream opens none.
- A choice with `upstream` has `canLoadTools: false`, whatever the list says.
- `models.choose` refuses a model or an effort that the provider doesn't list, a name for a task
  model that isn't a short word, and `upstream` where the model can't be pinned.
- You may choose a provider that isn't connected. The role then waits.
- nixie never moves work to another provider by itself.
- A task that runs on a named model is to keep that name. When you remove the name, the task waits
  with `model-gone`.

### Waiting

- The wait's text names the provider and what is wrong. It is the same on the page and in the
  conversation.
- The wait ends when the provider is connected or the choice changes. The agent looks at once when
  either happens, and every minute besides. `buildAgentModel()` lists the subject types of both in
  the agent's `wakesOn`, with `secrets.secret`. The distribution adds `rules.rule` through
  `alsoWakesOn`.
- `readWaiting.wakesOn` is `['models.provider', 'models.settings', 'secrets.secret']`. The last one
  tells of a sign-in that ended.
- `readWaiting` has one item for each provider that you use and that ended, refused its key, or is
  within 14 days of its last day. `nextAtMs` is the next time a last day comes that near. Past its
  last day, a key is still tried.
- A role `small` that waits gives no answer, and nothing else waits for it.

### When a request fails

`ChosenModel.send` answers a `401` with no body when secrets says `ended` or `missing`, and a `503`
for `renewal-failed`. So each adapter reports `auth` with no knowledge of secrets.

| What came back                                | Kind                  | What follows                                                                            |
| --------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| `401`                                         | `auth`                | The turn waits and counts no try. A sign-in was renewed and tried once more before this |
| `403` whose code names the key or the account | `auth`                | the same                                                                                |
| any other `403`, `404`                        | `model_not_found`     | The conversation's turn ends with the reason. A task tries again, then stops            |
| no credit left, or the plan is used up        | `billing`, `quota`    | the same                                                                                |
| `429`, `529`, `5xx` or no answer              | the agent's own kinds | The agent tries again, after the later of its own wait and the provider's `retryAtMs`   |

- An `auth` with a key, or with a sign-in that still renews, is `key-refused`. The work waits for an
  hour, or until you connect.
- A refusal counts only when you last connected the provider before the request started, by their
  places in the log and never by the clock. `startedSeq` gives the request's place, and models keeps
  the place of each `models.connected`. After a later connect, the refusal marks nothing, and the
  step tries again at once with the current credential. So a bad new key can cost one more request
  before the turn waits.
- The agent pauses a little longer after each refusal in a row, for a feature that marks none. It
  counts only refusals from the model's provider since `connectedSeq`. A new key, or another
  provider, therefore goes out at once, however often the old key was refused.

### Money

- Each request is priced once, when it ends, from the prices of the release that runs then.
- A request that failed or was cut off is priced from the usage it reported. With none reported, the
  price is unknown, and the total says "at least". A task with a dollar limit then holds, after a
  restart too, because the provider may have charged for it.
- A request that the provider refused before it began to answer, or that never reached it, cost
  nothing and holds nothing. The refusal is a status of `4xx`, `503` or `529`, or a rate limit, an
  overload or the like as the first event of the stream. Any other error, such as a gateway's
  timeout, can come after the model began.
- The adapter marks a free request with `isFree`, and `PricedRequest` carries the mark. The program
  in the sandbox judges the stream, as it already reports the usage. nixie itself judges the status,
  and whether the request went out.
- An adapter reports the cache writes kept for an hour apart, as `cacheWriteHourTokens`. When its
  API doesn't, it fills that from the request's own cache time.
- A plan's requests are priced as if you paid by the token, so a dollar limit on a task holds there
  too.
- A dollar limit needs a price. A task with one on a model without one holds, and says: "It has a
  dollar limit, and nixie doesn't know what its model costs. It goes on once the owner chooses a
  model with a known price." When you choose such a model while the task works, its next request
  waits the same way.

### From v1 and the deployment's settings

- `NIXIE_MODEL_*` finds its provider by this table. The import from v1 uses the same one and calls
  `models.choose`:

| API and credential                        | Provider                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| Messages, key, Anthropic's address        | `anthropic-key`                                                                   |
| Messages, plan token, Anthropic's address | `claude-plan`                                                                     |
| Responses, key, OpenAI's address          | `openai-key`                                                                      |
| either, OpenRouter's address              | `openrouter`                                                                      |
| Responses, ChatGPT plan through a gateway | `chatgpt-plan`. Only the import can find it, and it asks you to choose in the app |
| any, an address of no known provider      | the model at home                                                                 |

- nixie finds the provider that lists the model for the API and the credential, so a known provider
  needs neither `NIXIE_MODEL_BASE_URL` nor `NIXIE_MODEL_CONTEXT_WINDOW`. The adapter holds both.
  With an API key, nixie finds an OpenRouter model over either API, because no other provider that
  takes a key lists its ID.
- A model at home needs both settings. nixie refuses the start when no provider lists the model and
  either is missing.
- nixie accepts the address of the provider that lists the model, in any spelling that means the
  same URL, and sends the key to the adapter's address. It refuses every address at the origin of a
  known provider that doesn't list the model for the API and the credential, even with every setting
  of a model at home beside it.
- nixie refuses any other address with no context window, so a mistyped one doesn't get the key of a
  known provider. With a context window, nixie takes the model there as a model at home.
- nixie refuses a context window, `NIXIE_MODEL_WITHIN` or `NIXIE_MODEL_SEES_PICTURES` for a known
  provider, because you may have meant your own server and left out its address.
- Each entry of v1's list of selectable models becomes a task model under its name, and so does a
  profile that nothing in v1 names. Both are marked `asksFirst`.
- A stored choice of a model that neither the provider nor you list stays, and waits with
  `model-gone`. The import types in a model that the provider doesn't list, with v1's window and
  prices, through [`models.set-model`](../features/models.md#a-model-that-isnt-on-the-list-new).
- The import brings no key. It names each provider to connect, and reports what has no place here,
  such as a model at home, which only the deployment sets.

### What arrives in the middle

| Arrives                | A request, or a thread that waits                                                         | A choice                             |
| ---------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------ |
| a forget               | The agent cuts one that quotes it. A connected key stays                                  | not a thing you forget               |
| a pause                | The next step waits for both                                                              | counts from the next turn            |
| a restore              | An old sign-in may be dead, so it waits with that text. A changed key file is taken again | as the copy had it                   |
| a crash or restart     | The turn goes on, or waits again                                                          | One commit                           |
| a silent service       | The agent's own limit ends it                                                             | reaches nothing                      |
| the same request twice | The agent sends one at a time for a thread                                                | changes nothing                      |
| a rule that now denies | says that your rules stop it                                                              | The rules judge it                   |
| a disconnected account | waits with `not-connected`                                                                | stays, so connecting again is enough |

## Contracts shared with other pieces

| Contract                                                              | Owner                 | Who uses it                                  |
| --------------------------------------------------------------------- | --------------------- | -------------------------------------------- |
| `readModel`, `ModelChoice`, the wait's text                           | models                | the agent, tasks, the page                   |
| the turn's wait, `retryAtMs`, `PricedRequest`, `cacheWriteHourTokens` | [the agent](agent.md) | models and every adapter                     |
| `openNetwork` for `models.step` and `models.ask`, and `coveredBy`     | the kernel            | the agent, with the chosen model's `reaches` |
| a credential, its renewal and `SecretRefusedError.why`                | [secrets](secrets.md) | models                                       |
| the shape of `readWaiting`                                            | models                | nothing yet                                  |

## Designer's calls and assumptions

- **No gateway, and no overall limit on model use,** by the owner's decision. The provider's own
  caps hold it. The counts of turns for a day and a month go with them, which is the designer's
  reading.
- **A task whose sign-in ended waits.** Turned down: failing, where you'd have to start each one
  again.
- **Adapters list the models.** Turned down: asking each provider for its list, which gives no
  price. You type in a model that is newer than the release, with `models.set-model`.
- **Assumes that OpenRouter's Messages API works with tools for each model.** In December 2026, 392
  of its 412 models were listed for another API. The adapter leaves out one that fails.
- **One role for all small requests.** Turned down: a role for each feature that asks.
- **A refused key is tried again after an hour.** A provider's own fault can look like a bad key.

## Accepted risks

- **A program that a hostile answer took over can change what the model reads and says,** until its
  sandbox goes. It can also raise what a request costs. It reaches only the model that you chose,
  and your rules still judge each action. You may see it in answers that make no sense.
- **A disconnected key still works at a provider that can't be told.** The page says to end it
  there.
- **A release that stops listing the first model stops the start.** The refusal says what to set,
  and the release before still starts.
- **The key of a model at home goes to a known provider when you leave out every setting of your
  server** and that provider lists the same model ID. The provider refuses the key, and you replace
  it.
- **A price can be out of date until the next release.** The page dates its list.
- **A provider that reports too little usage can take a task past its dollar limit.** You see it on
  the provider's bill.

## Builder decides

- How an adapter maps a provider's errors to the agent's kinds, and the script that writes the list
  of models.
- The table layout, and internal names.

## Not built yet

- **A model that you type in.** `models.set-model` doesn't exist, so you can't pick a model newer
  than the release. The import reports a stored choice of a model that the provider doesn't list,
  and you choose again. [Models](../features/models.md) is to add the operation.
- **A task on a model you name.** The page shows the task models that exist and can't add one, and
  no task can choose one. [Tasks](../features/tasks.md) is to let a task choose one.
- **The end of `asksFirst`.** The mark is stored and shown, and never asks you anything. It is to
  go. The import is then to leave behind an entry that v1 marked to ask and a profile that nothing
  in v1 named, and name each in its report.
- **The small role in use.** No feature asks the small model.
- **The end of the read in `readWaiting`.** Nothing calls `readWaiting.read`, and no design needs
  it, so it is to go. Its `wakesOn` stays, because `buildAgentModel` uses it to tell a waiting turn
  of a new key at once. A key's last day shows on the page. A sign-in that ended shows there and in
  the thread that waits.
- **The check of OpenRouter's models.** Nobody has recorded a tool use and its result on each one.
