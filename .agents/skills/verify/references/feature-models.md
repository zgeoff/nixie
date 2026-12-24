# models

The user connects model providers, and picks the model that the conversation, tasks and small
requests run on. The page is `/models`.

## Sub-features

- providers: each provider with how it stands, its models and their prices. One whose sign-in ended,
  whose key was refused or ends within 14 days, or that is at its cap, is at the top.
- connect with a key: "Connect" opens a form that takes a key and the last day it works. The row
  then shows the key's fingerprint, and never the key. "Save the key" takes a passkey.
- connect with a code: "Connect" on the ChatGPT plan shows an address and a code to type there. A
  stand-in signs the plan in on `local`, and ends the sign-in again.
- disconnect: removes the key after a confirmation, and says to end the key at the provider too.
- choose: a model and an effort for the conversation, tasks and small requests. The page says who
  gets the summary before the conversation moves to another provider. "More settings" holds the time
  the prompt cache is kept, and the one provider that a model behind OpenRouter runs at.
- window: the most tokens in one request, for the conversation and for tasks.
- a model of your own: "Models and prices" under a provider opens its list, where "Add a model"
  takes one that the list lacks. "Change" on a listed one changes what the list says of it.
- task models: a name that a task can ask for, with what it is for and whether it asks first.
- copies of requests: a switch for a day, for always or off.
- a provider at its cap: "No credit left" or "Your plan is used up" at the provider. Can't be
  driven: the scripted model never answers that a plan is used up.

## How a user reaches it

- Open "Models" in the main navigation.

## How to drive it

After the first snapshot, press "Connect" by its ref, on a provider that takes a key. Type a made-up
key, because nixie sends it nowhere until a turn runs on that provider. "Save the key" takes a
passkey, so add one first, as the [sign-in map](feature-sign-in.md) says:

```wringer
bun verify browser goto /models
bun verify browser snapshot --until-text Providers
bun verify browser type --label Key --value a-made-up-key
bun verify browser click --role button --name 'Save the key'
bun verify browser snapshot --until-text 'Replace the key'
bun verify db query "select provider, is_connected, fingerprint, last_day from models_providers"
```

Read that the row of the provider you chose is connected, with the fingerprint that the page shows.
Then press its "Disconnect", and "Disconnect it", so no turn runs on the made-up key.

Type a last day within 14 days of nixie's clock, and read the warning at the provider.

To choose a model, press `ArrowUp` or `ArrowDown` on the "Model" field of the conversation, by its
ref, then press "Use it". `End` picks the last one, which is on "Your own model server". Read the
wait on the same form when its provider isn't connected.

To add a model, open "Models and prices" under "Your own model server" by its ref, and press "Add a
model". Type any ID, because the scripted model answers to each one. Choose the model for the
conversation with `End`, queue a reply with `action script-reply`, send a message, and read which
model and window the request had:

```wringer
bun verify db query "select clear from events_log where kind = 'agent.request-started' order by seq desc limit 1"
```

To end a sign-in, add a passkey first, because a sign-in with a code takes one too. Press "Connect"
on the ChatGPT plan, approve the code, and wait for the page to show the plan as connected:

```wringer
bun verify action plan-sign-in --state approved
bun verify browser snapshot --until-text 'Sign in again'
```

Choose one of the plan's models for the conversation. Then end the sign-in, and send a message. Read
what the conversation says it waits for, and how the plan stands on the page:

```wringer
bun verify action plan-sign-in --state ended
```

Move the conversation back to "Your own model server", and the waiting turn goes on.

## Gotchas

- The scripted model answers on "Your own model server", and on OpenRouter with a made-up key. To
  get an answer, move the conversation back to one of them. A key for any other provider goes to the
  real provider, which refuses it.
- The stand-in for the ChatGPT plan runs no model, so a message on it gets no answer while the
  sign-in stands.
- The snapshot is long, because it lists every model of every provider. Read it from its evidence
  file.
