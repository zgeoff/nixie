# models

Connect providers on `/model-providers`. Choose models on `/models`.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- providers: each provider with how it stands, its models and their prices. One whose sign-in ended
  or whose key was refused is at the top.
- connect with a key: "Connect" opens a form that takes a key and the last day it works. The row
  then shows the key's fingerprint and its last day, and never the key. "Save the key" takes a
  passkey.
- connect with a code: "Connect" on the ChatGPT plan shows an address and a code to type there. A
  stand-in signs the plan in on `local`, and ends the sign-in again. The assistant can read and tell
  the user the short-lived pairing code. The code can appear in the log.
- disconnect: removes the key after a confirmation, and says to end the key at the provider too.
- a key that ends soon: the assistant hears of it when a transcript opens, from three days ahead,
  for the key that the conversation runs on. The page gives no warning.
- choose: pick a model and effort for "Conversation" and "Working updates". Choose a short or long
  prompt cache where the provider supports it. A model that can use a specific upstream provider has
  a field for it.
- named models: in "Agent and thread models", name a choice for [agents](feature-agents.md) and
  [threads](feature-chat.md). Check which agents prefer it. Use "Actions for" the model to remove
  it, or cancel the removal.
- window: the most tokens in one request.
- a model of your own: "Models and prices" under a provider opens its list, where "Add a model"
  takes one that the list lacks. Only a model that the user typed in has "Remove it", and nixie
  refuses to remove one that a choice names.
- copies of requests: choose "Keep for 24 hours" or "Always keep". "Stop" leaves the existing copies
  alone. Open "Request copy actions" to stop and delete the copies or to remove them after you stop.
  Confirm with "Delete them" or cancel with "Keep".

## How a user reaches it

- Open "Model providers" in Tinker to connect a provider or edit its prices.
- Open "Models" in Friends to choose which models to use.

## How to drive it

After the first snapshot, press "Connect" by its ref, on a provider that takes a key. Type a made-up
key, because nixie sends it nowhere until a turn runs on that provider. "Save the key" takes a
passkey, so add one first, as the [sign-in map](feature-sign-in.md) says:

```wringer
bun verify browser goto /model-providers
bun verify browser snapshot --until-text 'Model providers'
bun verify browser type --label Key --value a-made-up-key
bun verify browser click --role button --name 'Save the key'
bun verify browser snapshot --until-text 'Replace the key'
bun verify db query "select provider, is_connected, fingerprint, last_day from models_providers"
```

Read that the row of the provider you chose is connected, with the fingerprint that the page shows.
Then press its "Disconnect", and "Disconnect it", so no turn runs on the made-up key.

To choose a model, open `/models`. Press `ArrowUp` or `ArrowDown` on the "Model" field in
"Conversation" by its ref, then press "Use it". If the provider is disconnected, read the wait
message on the same form.

To name a choice, press "Add a model for agents" and pick a model. Check the suggested name. Type a
different one, pick another model and check that your name stays. Fill in "What it is for", press
"Save model" and find the choice in an agent's "Preferred model" list.

### Add a model for scripted replies

On `local` or on `preview` in scripted mode, open `/model-providers`. Open "Models and prices" under
"Test model" by ref and press "Add a model". Enter an unused ID and a context window in tokens. To
check a displayed cost, enter 1000 for "Input" and 2000 for "Output" under "Price, in dollars for a
million tokens" so even a short scripted reply shows a cost. Press "Save it".

### Check the request and remove the model

On `/models`, choose the added model in "Conversation". Set "Most tokens in one request" below its
context window and press "Use it". Queue a reply with `action script-reply`, send a message and read
the model and token limit on the request.

```wringer
bun verify db query "select clear from events_log where kind = 'agent.request-started' order by seq desc limit 1"
```

On `/model-providers`, press "Remove it" on the added model while the conversation uses it. Read why
nixie keeps it. Switch the conversation back to the default under "Test model", then remove the
added model.

To check a thread's choice, set `model` in the `threads_create` call from the
[chat map](feature-chat.md#how-to-drive-it). Read the model used on the opening turn in the request
record.

### Checks that need `local`

Check request copies and use the OpenRouter and ChatGPT plan stand-ins on `local`. On `preview`,
OpenRouter and ChatGPT requests still reach their providers in scripted mode.

On `local`, the harness sets both `NIXIE_REQUEST_COPIES_DIR` and `NIXIE_REQUEST_COPIES=off`. The
default Compose and Pulumi deployments set only the directory, so the controls are absent. The copy
controls are also absent on `preview`.

Under "Copies of requests", press "Keep them for a day", and read when the copies stop. Send a
message, and read that nixie kept a copy of its request. Then press "Stop":

```wringer
bun verify db query "select kind, clear from events_log where kind like 'models.copy-%' order by seq desc limit 2"
```

The copy stays after "Stop". Press "Delete the copies", then "Delete them". Wait for the rows in
`models_copies` to go, then read that each copy has a dropped event and a removed one:

```wringer
bun verify db query "select request_id, state from models_copies"
bun verify browser click --role button --name 'Delete the copies'
bun verify browser click --role button --name 'Delete them'
bun verify db query "select request_id, state from models_copies" --expect-data '{"rows":[]}' --wait-ms 10000
bun verify db query "select kind, subject_id from events_log where kind in ('models.copy-dropped', 'models.copy-removed') order by seq"
```

To have a key end soon, connect OpenRouter with a made-up key and a last day within three days of
nixie's clock. Choose one of its models for the conversation, queue a reply, and send a message.
Read that the request held the line about the key:

```wringer
bun verify model received --text 'The key of OpenRouter works until'
```

To check a sign-in with a code, add a passkey and press "Connect" on the ChatGPT plan. While the
stand-in sign-in waits for its code, queue `models_read_sign_in` with the provider ID in
`action script-reply --tool-calls`. Send a message and read `model input`. Match the result's
pairing code to the one on "Model providers". Then complete the sign-in:

```wringer
bun verify action plan-sign-in --state approved
bun verify browser snapshot --until-text 'Sign in again'
```

Choose one of the plan's models for the conversation and end the sign-in.

```wringer
bun verify action plan-sign-in --state ended
```

Send a message and read why the turn waits. Check the plan's sign-in state on "Model providers".
Choose a model under "Test model" in "Conversation". The waiting turn goes on.

## Gotchas

- Choose a model under "Test model" for scripted replies on `local`. On `preview`, "Test model"
  starts in real model mode. Follow the [preview setup](preview-setup.md#check-a-feature-there) to
  switch to scripted replies.
- The stand-in for the ChatGPT plan runs no model, so a message on it gets no answer while the
  sign-in stands.
- The snapshot is long, because it lists every model of every provider. Read it from its evidence
  file.
- The events of a choice hold it sealed. Read what nixie kept from the page, after a reload.
