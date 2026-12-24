# Models page

You connect a model provider once, then pick which model answers in the conversation and which does
the work in tasks. You type no address and edit no file. When a sign-in ends, the page and the
conversation both say so, and you can fix it from a phone.

## Behaviours

| What v1 does                                                                                      | v2      | Reason for a change                                                                           |
| ------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------- |
| Runs on a Claude plan, a ChatGPT plan, Anthropic, OpenAI, OpenRouter or a model at home           | kept    |                                                                                               |
| Has different models for the conversation and for tasks                                           | kept    |                                                                                               |
| Lets a task run on a model of its own, from a list where each has a description and may ask first | kept    | One that asks first is on the list too, and starting a task on it asks you                    |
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
| Runs on a key that the deployment gives                                                           | kept    | nixie takes it once, and again when its file changes. It never replaces one you pasted        |
| Sets effort, cache time, image limits and a pinned upstream provider for each model               | kept    |                                                                                               |
| Uses a cheaper model of its own for the activity line                                             | kept    | One choice for every small request, off until you pick it                                     |
| Stops a turn after 3 requests in a row with no answer, and a task turn after 100 requests         | kept    |                                                                                               |
| Limits turns for each day and month                                                               | dropped | Overall use is capped outside nixie                                                           |

## In code

```ts
// The distribution. Each provider is an adapter, and the feature names none.
const models = createModels({
  providers: [
    createClaudePlan(),
    createChatgptPlan(),
    createAnthropicKey(),
    createOpenaiKey(),
    createOpenRouter(),
    createDeploymentProvider({ profile, contextWindow, within: '192.168.1.20/32', readKey }), // at home
  ],
  first: { choice: { provider: 'anthropic-key', model: 'fern-4', effort: 'high' }, readKey }, // optional
});
const copies = createRequestCopies({ storage, days: 7, bytes: 2 * GiB }); // optional
```

```ts
// Your page
await act('models.read', {});
// → { providers: [{ id: 'claude-plan', name, state: 'ended', signIn: null, fingerprint, lastDay, asks, models }],
//     conversation: { choice, waiting: 'Your Claude plan ended its sign-in.' },
//     task: { choice: null, waiting: null }, small: null, taskModels: {} }

await act('models.connect', { provider: 'openrouter', key, lastDay: '2027-09-01' }); // a tap, or a recent one
await act('models.connect', { provider: 'chatgpt-plan' });
await act('models.read-sign-in', { provider: 'chatgpt-plan' }); // → { address, code, endsAtMs }
await act('models.choose', {
  conversation: { provider: 'claude-plan', model: 'fern-4', effort: 'high', cacheFor: 'hour' },
  small: { provider: 'openrouter', model: 'garden/moss-mini', effort: 'low' },
  taskModels: { careful: { choice, about: 'Slow and thorough.', asksFirst: true } },
});
await act('models.disconnect', { provider: 'openrouter' });
await act('models.keep-copies', { forHours: 24 }); // only when the distribution offers copies
```

- Each provider shows its state, what to paste or press, and its models with their prices for a
  million tokens. The page dates the price list.
- A provider that ended is at the top, with the button that fixes it. The same words stand in the
  conversation and in the notice.
- Before the page saves a key for a place on plain http, it says: "Anyone on your network can read
  this key."
- The distribution adds `models.check` to its health checks. It names a key file that is missing or
  empty.
- A Claude plan takes a token that you paste. The page says which command prints it.
- The page says before you switch the conversation to another provider that it starts a new
  transcript with a summary, and that the summary goes to that company.
- A task model that has no price says that a dollar limit can't hold it.
- After you disconnect a provider that nixie can't tell, the page says to end the key there.

**Your plan ends in the night, during a task.** The request ends as `auth`. The task waits, no try
is counted, and one notice comes. nixie restarts, reads the model again and waits again. In the
morning you press "Connect" and get a code. nixie restarts once more before you type it, and still
takes the sign-in. You press "Connect" twice, and see the same code. The task goes on in the same
transcript. If you had forgotten the task's request meanwhile, there would be nothing to go on with,
and the sign-in would stay.

## Core designs it uses

- [Model providers](../core/model-providers.md): the providers, the choices, the waits and prices.
  This feature adds the page.
- [Signing in with a code](../core/model-code-sign-in.md): the address and the code of a plan.
- [Request copies](../../architecture/request-copies.md): what you can keep, and for how long.
- [Agent](../core/agent.md): the turn that waits, and its limits on tries.
- [Outside access](../core/outside-access.md): plain http, for the model at home alone.
- [Rules](../core/rules.md): the tap that a new connection takes.
