# Model providers

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)
- **Read with:** [secrets](secrets.md), [outside access](outside-access.md) and [agent](agent.md)

You connect the places that run models, then pick one model for the conversation and one for tasks.
Several can be connected at once, each with its own key or sign-in. When a provider stops taking
yours, the work that needs it waits, says why, and goes on once you have fixed it. Today nixie knows
one provider, which the deployment's settings fix.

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

| What v1 does                                                                                                        | v2          | v1 test to carry across, or the reason for a change                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Runs on a Claude plan, a ChatGPT plan, Anthropic, OpenAI, OpenRouter or a model at home                             | kept        | One adapter for each                                                                                                                                                                                   |
| Names each model, address and price in the config                                                                   | changed     | Each adapter lists its models and prices, so you pick from a list                                                                                                                                      |
| Has a model for the conversation, and one for tasks that falls back on it                                           | kept, built | `it names an unset task role when the conversation's profile, which tasks then run on, sets no prices`                                                                                                 |
| Has a cheaper model for the activity line, off until you pick one                                                   | kept        | The role `small`                                                                                                                                                                                       |
| Lists models a task may use, each with a description and whether to ask first                                       | kept        | `it reads the selectable models and the task run limits that the config sets into their typed shape`                                                                                                   |
| Sets effort, up to `max`                                                                                            | kept        | v2 refuses `max` today                                                                                                                                                                                 |
| Sets the cache time and a pinned upstream provider for each model                                                   | kept        | Both are part of a choice. `it keeps a provider pin only on Messages API key profiles`                                                                                                                 |
| Sets picture limits and turns off tool search for a model                                                           | changed     | The adapter's list knows both, and the distribution can correct a line. `it refuses an images.bytes past 48 MiB, naming the key and the largest value`                                                 |
| Takes a model key on a page after a tap, shows its fingerprint alone, and uses a replaced key from the next request | kept        | `#readStoredFingerprint reads a new fingerprint once the key is replaced`, `it grants a replaced key under a new name, so a later step runs on the new value`                                          |
| Signs in to a ChatGPT plan with a code, from a command on the host                                                  | changed     | A button. `it polls every interval the code request names until the code is approved`, `it says device code login is off on a 404 for the code request, and writes no file`                            |
| Prints no token or code while it signs in                                                                           | kept        | `it prints no token, code or verifier`. The code shows on your page only                                                                                                                               |
| Renews a plan's sign-in, and shares one renewal                                                                     | kept, built | The secrets service does it. `it counts a 429, a 200 with no access token and an unknown 4xx code as service errors, never as a refusal`                                                               |
| Fails a task after 3 tries when the sign-in has ended                                                               | changed     | The task waits. You fix it once, and nothing has to start again                                                                                                                                        |
| Warns before a key's last day                                                                                       | kept        | You give the day with the key. `it reports nothing for a deployment that names no expiry`                                                                                                              |
| Refuses to start when a model for tasks has no price                                                                | changed     | Only a dollar limit is refused, so a model at home can do tasks                                                                                                                                        |
| Prices cache writes by their lifetime, long prompts by length, and reasoning once                                   | kept, built | `it prices the 1-hour cache writes of a mixed call at the 1-hour price and the rest at the 5-minute price`, `it counts the cache reads and cache writes toward the prompt length that picks the rates` |
| Reads an address with a path, and refuses one with a user name, a query, a fragment or a `*`                        | kept        | `it refuses a base_url with %s, naming the key and never the value`. It concerns a model at home                                                                                                       |
| Keeps a copy of each request, for 7 days and 2 GiB, when set up. You turn it on for good, off, or on for a time     | kept        | `it sets on until the end of a for`, `it holds off across a restart until an on record`. A copy goes with whatever it quotes, where v1 removed a thread's copies                                       |
| Counts turns by day and month, and stops at a limit                                                                 | dropped     | See [Designer's calls](#designers-calls-and-assumptions)                                                                                                                                               |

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
    createDeploymentProvider({ profile, contextWindow, within: '192.168.1.0/24' }), // a model at home
  ],
  first: { choice: { provider: 'anthropic-key', model: 'fern-4', effort: 'high' }, readKey },
});
```

```ts
// The models module. Each provider is an adapter, and the module names none.
interface Provider<Profile> {
  id: string; // kept with your choice, so it never changes
  name: string; // 'ChatGPT plan'
  connect: PastedKey | CodeSignIn | { kind: 'none' };
  reaches: { origin: string; within?: string }; // where its model requests go
  models: readonly OfferedModel[];
  buildProfile: (choice: Choice) => Profile;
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
  sites: Binding;
  asks: string; // what to paste and where to find it, in words for you
}

interface CodeSignIn {
  kind: 'code';
  sites: Binding;
  renewal: SignIn; // the secrets module's
  signInOrigin: string; // the one place start and check reach
  start: (
    network: FeatureNetwork,
    signal: AbortSignal,
  ) => Promise<StartedSignIn | { kind: 'off'; reason: string }>;
  check: (
    handle: string,
    network: FeatureNetwork,
    signal: AbortSignal,
  ) => Promise<
    | { kind: 'waiting' }
    | { kind: 'accepted'; token: string; account: string } // 'fern@example.com, plan plus'
    | { kind: 'refused'; reason: string }
  >;
}

interface StartedSignIn {
  kind: 'started';
  address: string;
  code: string;
  handle: string; // whoever holds it can finish the sign-in, so it is kept sealed and never shown
  everyMs: number;
  lastsMs: number;
}
```

### What you do

```ts
await act('models.connect', { provider: 'openrouter', key, lastDay: '2027-09-01' });
await act('models.connect', { provider: 'chatgpt-plan' }); // the page then shows the address and the code
await act('models.choose', {
  conversation: { provider: 'claude-plan', model: 'fern-4', effort: 'high', cacheFor: 'hour' },
  small: {
    provider: 'openrouter',
    model: 'garden/moss-mini',
    effort: 'low',
    upstream: 'greenhouse',
  },
  taskModels: {
    careful: { choice, about: 'Slow and thorough. For long research.', asksFirst: true },
  },
});
await act('models.choose', { task: null }); // back to the conversation's model
await act('models.disconnect', { provider: 'openrouter' });

await act('models.read', {});
// → { providers: [{ id: 'chatgpt-plan', name, state: 'signing-in', address, code, endsAtMs, account: null, fingerprint: null,
//                   lastDay: null, asks, models: [...] }],
//     conversation: { choice, waiting: null },
//     task: { choice: null, waiting: null },
//     small: null,
//     taskModels: { careful: { choice, about, asksFirst, waiting: "OpenRouter isn't connected." } } }
```

```ts
interface Choice {
  provider: string;
  model: string;
  effort: string;
  cacheFor?: 'minutes' | 'hour'; // minutes
  upstream?: string; // only for a model with canPinUpstream. No other upstream then answers
}

type ProviderState =
  | 'connected'
  | 'not-connected'
  | 'signing-in'
  | 'ended'
  | 'key-refused'
  | 'failed';
```

The key is secret input and the code is secret output, so the kernel keeps a digest of each. The
operations are yours alone. Connecting takes a tap, which a recent one covers.

### What the agent and tasks read

```ts
const chosen = await models.readModel(wired, { role: 'task' });
// → { kind: 'ready', provider: 'claude-plan', model: 'fern-4', isPriced: true, … }
// → { kind: 'waiting', provider: 'claude-plan', reason: 'sign-in-ended', text: 'Your Claude plan ended its sign-in.' }

await models.readModel(wired, { role: 'small' }); // → null while it is off
await models.readModel(wired, { taskModel: 'careful' });
await models.hasPrices(wired, { taskModel: 'careful' }); // null in its place asks about the task role
await models.listTaskModels(wired); // → [{ name: 'careful', about, asksFirst: true, isPriced: true }]
```

```ts
// The models module. The distribution builds the agent's readModel(wired, feature, threadID) from it.
interface ChosenModel<Profile> {
  // …existing fields: model, contextWindow, isCurrent, profile
  provider: string; // kept in the opening of a transcript
  effort: string;
  isPriced: boolean;
  pictures?: { count: number; bytes: number } | null;
  canLoadTools?: boolean;
  reaches: readonly Reach[]; // the provider's one place. The rules judge it, and no action covers it
  send: (network: FeatureNetwork, url: string, init: RequestInit) => Promise<Response>; // adds the sealed key
}

type WaitReason =
  | 'none-chosen'
  | 'provider-gone'
  | 'model-gone'
  | 'not-connected'
  | 'sign-in-ended'
  | 'key-refused';

// The agent, for each request.
const opened = await context.openNetwork({
  feature,
  work: 'models.step',
  reaches: chosen.reaches,
  signal,
});
const reply = await chosen.send(opened.network, url, init);

// The agent's wait gains a kind, beside the one for a sandbox host that isn't ready.
type ModelWait =
  | { kind: 'sandbox-host' }
  | { kind: 'model'; provider: string | null; text: string };

// Reads of the models feature. The first is wired to the agent's hook, so a refused key stops being tried.
models.noteRequestEnded(wired, end); // end.error === 'auth'
models.findPrice(source, usage); // source: { provider, model }
models.readWaiting; // a WaitingSource, for what needs you
```

### Copies of requests

```ts
// The distribution, and only when you turn copies on. The hook is the agent's onRequestSent.
const copies = createRequestCopies({ files, days: 7, bytes: 2 * GiB });
await act('models.keep-copies', { forHours: 24 }); // 'always' or null to stop
await act('models.read-copies', { threadID }); // yours alone → [{ requestID, atMs, fileID }]
```

### What is stored

```ts
type NewModelEvents = {
  'models.connect-asked': { provider: string };
  'models.connect-started': { provider: string; expiresAtMs: number }; // sealed: address, code, handle
  'models.connected': { provider: string; by: 'you' | 'deployment'; lastDay?: string }; // sealed: account
  'models.connect-failed': { provider: string }; // sealed: the reason
  'models.key-refused': { provider: string; atMs: number };
  'models.disconnected': { provider: string };
  'models.key-taken': { provider: string; digest: string }; // of the deployment's key file
};
```

The choices are settings of the feature. A provider counts as connected while secrets keeps a
credential for it, so nothing else has to remember it.

## Two cases against the contract

**A plan ends in the middle of a task.** The provider refuses a token, secrets renews it, and the
provider says that the grant is gone. The request ends as interrupted. The next step reads the
model, hears `sign-in-ended` and waits. The conversation runs on another provider and goes on. The
notifier reads the wait and tells you once. You press "Connect" on your phone, open the address and
type the code. The worker keeps the new sign-in, and the task takes its next step in the same
transcript. No try was counted against it.

**The same model name at two providers.** You run `fern-4` on a plan, and switch the conversation to
`fern-4` with a key. The provider differs, so the next turn opens a new transcript with a summary,
and the old one is not sent to a company that never saw it as its own. The task that is running
keeps the plan until its next turn.

## Constraints

### Providers

- Two providers never share a credential, and each credential is bound to its provider's address.
- An address is a constant of its adapter. Only the deployment gives one, and only for a model at
  home.
- Only a provider with `within` may use plain http or a private address.
- The list of models and prices ships with the adapter. A test holds it equal to the provider
  library's own list.
- A price is null when the list says zero or less, unless the model's ID ends in `:free`. It is null
  too when the list has more than one step for long prompts.
- An adapter's error names the status and the kind of failure. It never repeats the reply.

### Connecting

- A pasted key is saved without a request, so a wrong one shows at the first use.
- Connecting again replaces the credential under the same ref. Requests that carry the old one are
  cut off, and the next step uses the new one.
- `models.connect` for a code is a send. Its contact is the provider's `signInOrigin`. The address
  and the code reach the page through `models.read`, and the result of `models.connect` holds
  neither.
- Pressing connect twice shows the same code while it lasts.
- A worker asks the provider whether you typed the code, every `everyMs`, also during a pause. Its
  reach is covered by the action that asked.
- A code lasts as long as the provider says, and 15 minutes at most. Then the sign-in fails, and the
  page says that the code ran out.
- The token goes from the worker's answer straight to secrets, in one commit with
  `models.connected`.
- With no account in the answer, nothing is kept.
- A last day warns you from 14 days before it. After that day nixie still tries the key.
- Disconnecting removes the credential. Secrets tells a provider that can be told. For one that
  can't, the page says to end the key there.

### The deployment's first key

- With no choice made, every role runs on `first.choice`. With none, nixie starts and waits for one.
- nixie takes the key from its file once, and again only when the file changes.
- It never replaces a key that you pasted, and never brings back one that you disconnected.

### Choosing

- A choice counts from the next turn. A turn under way keeps its model.
- A change of provider or model opens a new transcript at the next turn. A change of effort, cache
  time or upstream opens none.
- `models.choose` refuses a model or an effort that the provider doesn't list, a name for a task
  model that isn't a short word, and `upstream` where the model can't be pinned.
- You may choose a provider that isn't connected. The role then waits.
- nixie never moves work to another provider by itself.
- A task keeps the name of its model. When you remove that name, the task waits with `model-gone`,
  and you pick another.
- A model with `asksFirst` makes the start of that task ask, through an effect the tasks feature
  names.

### Waiting

- A thread whose model waits keeps its turn open, counts no try, and shows the text.
- The text names the provider and what is wrong. It is the same on the page, in the conversation and
  in a notice.
- The wait ends when the provider is connected, or the choice changes. The agent looks again at once
  when either happens, and every minute besides.
- A provider that you use and that ended, refused its key or nears its last day counts as something
  that needs you, once for each time it happens.
- A role `small` that waits gives no answer, and nothing else waits for it.

### When a request fails

| What came back                         | Pasted key                                                                                  | Sign-in                                                   | Counts as a try |
| -------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------- | --------------- |
| `401`, or a `403` about the key        | `key-refused`: the thread waits. It is tried again after an hour, or when you connect       | Secrets renews once and tries again, then `sign-in-ended` | no              |
| no credit left, or the plan is used up | The agent ends the turn in the conversation with the reason. A task tries again, then stops | the same                                                  | yes             |
| the model isn't there                  | the same                                                                                    | the same                                                  | yes             |
| `429`, `529`, `5xx` or no answer       | The agent tries again, later each time, and never sooner than the provider says             | the same                                                  | yes             |
| the request itself is wrong            | The agent ends the turn                                                                     | the same                                                  | yes             |
| the prompt is too long                 | The agent makes a summary and goes on                                                       | the same                                                  | no              |
| cut off, because you disconnected      | The request is interrupted, and the thread waits with `not-connected`                       | the same                                                  | no              |
| your rules refuse the place            | The thread waits, and says that your rules stop it                                          | the same                                                  | no              |

The agent owns the tries and their times. This table is what each adapter must report to it.

### Money

- Each request is priced once, when it ends, from the prices of the release that runs then. A later
  release changes no past price.
- A request that failed or was cut off is priced from the usage it reported. With none reported, the
  price is unknown, and the total says "at least".
- A plan's requests are priced as if you paid by the token, so a dollar limit on a task holds there
  too.
- A dollar limit needs a price. A task with one on a model without one holds, and says: "It has a
  dollar limit, and nixie doesn't know what its model costs. Choose a model with a known price to
  let it go on."

### Copies of requests

- A distribution without `createRequestCopies` keeps none. With it, copies stay off until you turn
  them on, and the setting outlasts a restart.
- A copy holds the body and no header, and is scrubbed.
- A copy names everything its body quotes, so a forget of any of it removes the copy.
- The oldest go first past 7 days or 2 GiB. A backup leaves them out.
- A copy that fails to save is logged, and the request still goes.

### Importing

- The import turns each imported role and selectable model into a choice, and keeps `max`.
- It brings no key. It names each provider to connect.
- It reports a model, an address or an option that has no place here, and drops none in silence.

### What arrives in the middle

| Arrives                | A code sign-in                                         | A model request                                            | A thread that waits for its provider                   | A choice                                                |
| ---------------------- | ------------------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------- |
| a forget               | of the action that asked: the sign-in stops            | The agent cuts one that quotes it, and prices what it used | goes on waiting, with less to say                      | not a thing you forget                                  |
| a pause                | goes on, because you are doing it                      | The request ends, and the next step waits                  | waits for both                                         | counts from the next turn                               |
| a stop of the work     | nothing to stop                                        | cut off, and priced from what it reported                  | the work ends                                          | nothing to stop                                         |
| a restore              | has run out                                            | counts as interrupted                                      | An old sign-in may be dead, so it waits with that text | as the copy had it                                      |
| a year's expiry        | nothing to expire                                      | nothing to expire                                          | nothing to expire                                      | nothing to expire                                       |
| a crash or restart     | goes on with the kept handle                           | interrupted, and the turn goes on                          | waits again                                            | One commit                                              |
| a silent service       | A look ends after 10 seconds, and the next one follows | The agent's own limit ends it, and it is tried again       | nothing to see                                         | reaches nothing                                         |
| the same request twice | shows the same code                                    | The agent sends one at a time for a thread                 | the same wait                                          | The same choice changes nothing                         |
| an older store         | has none                                               | An opening with no provider counts as the same one         | None                                                   | A stored role from an older release reads as its choice |
| a rule that now denies | The worker's look is refused, and the page says so     | The next request is refused                                | says that your rules stop it                           | The rules judge it as any action of yours               |
| a disconnected account | Disconnecting ends a sign-in under way                 | cut off as interrupted                                     | says `not-connected`                                   | stays, so connecting again is enough                    |

## Contracts shared with other pieces

| Contract                                         | Owner                           | Who uses it                                                                          |
| ------------------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------ |
| `ChosenModel`, `readModel`, the wait's text      | models                          | the agent, tasks, the conversation, the page                                         |
| `provider` in a transcript's opening             | the agent                       | opens a new transcript when it changes                                               |
| `ModelRequest`, `ModelProvider`, `FailureKind`   | the agent                       | every adapter: pictures, tools on demand, `maxTokens`, and a failure's kind          |
| `openNetwork` for `models.step` and `models.ask` | the kernel. The agent opens one | for each request, with the chosen model's `reaches`                                  |
| an allow for those two                           | the distribution's rules        | The standard rule for reads covers them. A stricter distribution allows them by name |
| `onRequestEnded`, `onRequestSent`                | the agent                       | models' `noteRequestEnded`, prices, request copies                                   |
| `hasPrices`, `listTaskModels`, `findPrice`       | models                          | tasks and spending                                                                   |
| a credential, its renewal and its scrub          | [secrets](secrets.md)           | models                                                                               |
| `WaitingSource`                                  | the web server's list           | whatever tells you                                                                   |
| the settings of a model at home                  | the distribution                | `createDeploymentProvider`                                                           |

## What other pieces asked for

| Need                                           | Answer                                                                                          |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| The provider's name on a chosen model          | Provided as asked                                                                               |
| A task's own model, a reason to wait, or null  | Provided as `readModel`, by role or by the name of a task model. It replaces `readProfileModel` |
| Whether a model has prices, for one task       | Provided as asked, with a name in place of a profile                                            |
| A role for small requests, off until chosen    | Provided as `small`. The working line and any other ask share it                                |
| Picture limits and tools on demand for a model | Provided on `ChosenModel`, from the adapter's list                                              |
| How `send` leaves under a pass                 | It takes the network that the agent opened for that request                                     |
| Effort, cache time and a pinned upstream       | Provided on `Choice`                                                                            |
| A last day for a key, with a warning           | Provided on `models.connect`                                                                    |
| Copies of requests                             | Provided as `createRequestCopies`, off in the standard distribution                             |
| A gateway                                      | Refused. nixie holds and renews each sign-in itself                                             |

## Decisions

- **No gateway.** nixie holds and renews every sign-in itself.
- **No overall limit on model use.** The provider's own caps hold it.
  [0012](../../decisions/0012-spending-stop.md)
- **A task whose sign-in ended waits.** It doesn't fail.

## Designer's calls and assumptions

- **The counts of turns for a day and a month go too.** They follow from the decision on overall
  limits. Turned down: keeping them as a second cap.
- **Adapters list the models.** Turned down: asking each provider for its list, which gives no price
  and changes with no test.
- **One role for all small requests.** Turned down: a role for each feature that asks, which you
  would have to fill in one by one.
- **A refused key is tried again after an hour.** A provider's own fault can look like a bad key.
- **The code sign-in belongs to each adapter.** Its steps are one provider's own, so the secrets
  service has no shared part to hold. The adapter sees the token once, and hands it over.
- **A provider change opens a new transcript.** Turned down: replaying the old one, because
  reasoning and tool forms differ between providers.
- **The warning starts 14 days ahead.** The distribution can change the number.
- **Assumes two providers run side by side with their own keys.** The builder first proves it with
  two local servers, and that no event, error or log holds a pasted key.
- **Assumes a ChatGPT plan works with no account header,** which the adapter otherwise adds. The
  builder makes one real sign-in with the owner, before the release.
- **Assumes each provider's reply can stream while it is scrubbed.** [Secrets](secrets.md) holds
  that test. One provider names no content type, so a reply held whole would show nothing until its
  end.

## Accepted risks

- **A wrong key shows only at the first message.** The thread waits and says so.
- **A disconnected key still works at a provider that can't be told.** The page says to end it
  there.
- **A sign-in is lost when nixie stops between the answer and the commit.** The page says that it
  failed, and you press connect again.
- **A new transcript lacks the calls before it.** The summary holds what mattered, and the assistant
  can read the messages.
- **A price can be out of date until the next release.** The page dates its list.

## When it is done

The conversation is the first real use. The piece is done when the conversation runs on one provider
and a task on another at the same time, and the task waits for an ended sign-in and goes on.

## Builder decides

- How an adapter maps a provider's errors to the agent's kinds.
- The script that writes the list of models, and where the list lives.
- The table layout, the names of internal functions, files and tests.
- The wording of a failed sign-in, as long as it says what to do next.

## Out of scope

- How a request's text is built, how often it is tried and when a transcript is summarised.
  [The agent](agent.md) owns those.
- Which tasks may name which model. Tasks and the rules own that.
- Models that make pictures or speech. Their features hold their own keys.
