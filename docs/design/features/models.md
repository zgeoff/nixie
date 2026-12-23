# Models page

You connect a model provider once, then pick which model answers in the conversation and which does
the work in tasks. You type no address and edit no file. When a sign-in ends, the page and the
conversation both say so, and you can fix it from a phone.

## Behaviours

| What v1 does                                                                                      | v2      | Reason for a change                                                                           |
| ------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------- |
| Runs on a Claude plan, a ChatGPT plan, Anthropic, OpenAI, OpenRouter or a model at home           | kept    |                                                                                               |
| Has different models for the conversation and for tasks                                           | kept    |                                                                                               |
| Lets a task run on a model of its own, from a list where each has a description and may ask first | kept    |                                                                                               |
| Names each model, its address and its prices in the config                                        | changed | Each provider lists its own models and prices, so you pick from a list                        |
| Takes a model key on a page, and shows only its fingerprint                                       | kept    |                                                                                               |
| Signs in to a ChatGPT plan with a command on the host                                             | changed | It is a button, so nobody needs to reach the machine                                          |
| Takes a tap to set a model key                                                                    | kept    |                                                                                               |
| Makes the choice only by editing the config                                                       | changed | The page does it, and it counts from the next turn                                            |
| Refuses to start when a model that tasks may use has no price                                     | changed | A model at home has no price. nixie refuses a dollar limit on such a model, and not the model |
| Keeps a copy of each model request when that is turned on, for 7 days and 2 GiB by default        | kept    |                                                                                               |
| Holds and renews plan sign-ins in the gateway                                                     | changed | nixie renews them itself                                                                      |
| Fails a task after three tries when the model's sign-in has ended                                 | changed | The task waits, and goes on after you sign in                                                 |
| Warns before a key's last day, when the deployment names one                                      | kept    | You give the day when you paste the key                                                       |
| Sets effort, cache time, image limits and a pinned upstream provider for each model               | kept    |                                                                                               |
| Uses a cheaper model of its own for the activity line                                             | kept    |                                                                                               |
| Stops a turn after 3 requests in a row with no answer, and a task turn after 100 requests         | kept    |                                                                                               |
| Limits turns for each day and month                                                               | dropped | Overall use is capped outside nixie                                                           |

## In code

```ts
// the distribution. NEW: today models(options) takes one provider from the environment
createModels({
  providers: [
    createClaudePlan(),
    createChatgptPlan(),
    createAnthropicKey(),
    createOpenaiKey(),
    createOpenRouter(),
  ],
  fetch: web.fetch, // NEW: the network that places a sealed secret
  first: { choice: { provider: 'anthropic-key', model, effort }, readKey }, // optional
});
```

```ts
// the page
// NEW: connect, choose and disconnect
await act('models.connect', { provider: 'openrouter', key, lastDay: '2027-09-01' }); // takes a tap, and keeps no key in the log
await act('models.connect', { provider: 'chatgpt-plan' }); // the page then shows an address and a code
await act('models.choose', { conversation: { provider: 'claude-plan', model, effort: 'high' } });
await act('models.disconnect', { provider: 'openrouter' });
await act('models.read', {});
// → { providers: [{ id: 'claude-plan', state: 'ended', … }],
//     conversation: { choice, waitsFor: "Your Claude plan isn't signed in." }, task: { choice, waitsFor: null } }
```

```ts
// NEW: each provider is an adapter. The feature names none.
interface Provider<Profile> {
  readonly id: string; // kept with the choice, so it never changes
  readonly name: string;
  readonly connect: PastedKey | CodeSignIn | { readonly kind: 'none' };
  readonly models: readonly OfferedModel[]; // name, context window, efforts, prices
  readonly buildProfile: (model: string, effort: string) => Profile;
  readonly price: (model: string, usage: ModelUsage) => number | null;
}

const kit = defineFeature<ModelsTables>()({
  name: 'models',
  uses: { credentials: secrets.use({ type: 'provider' }) }, // each put names its own sites
  // …
});

// what the agent asks before a request, today with no provider or effort in the answer
readModel(wired, feature, threadID);
// → { provider, model, effort, contextWindow, isCurrent, profile, send }, or a wait with its reason
```

- A thread keeps its provider with its model. The same model name at another provider starts a new
  transcript.
- When a provider goes away, each thread on it waits with the reason, and goes on after you sign in
  again. The choice stays, and nixie never moves to another provider by itself.
- A worker talks to a provider that signs in by code. No part of that exchange is in an action, a
  result, a log or the assistant's words.
- nixie takes the deployment's own key once, and again only when its file changes. It never replaces
  a key that you pasted.
- A model whose listed price is zero because the provider picks the real one counts as having no
  price, so a dollar limit refuses it.
- A model at home is a provider whose address the deployment gives. Its requests may use plain
  `http` and a private address, and those of no other provider may.

## Needs from the core

- **Agent:** a chosen model that names its provider, kept in the stored opening of a transcript.
- **Agent:** a wait, with a reason for you, when the model can't be reached, which it has.
- **Agent:** a hook that gets each request as it was sent, to keep the copies.
- **Secrets and network:** one fetch that places a sealed secret, for features and for the agent's
  requests.
- **Secrets:** a site that allows `http` and a private address, only for a provider the deployment
  itself configured. Model requests may go there today, and must still when their keys are sealed.
- **Kernel:** a secret input that is never stored, which it has. Such an operation can't wait on a
  card, so the page calls it directly.
