# models

The user connects model providers, and picks the model that the conversation, tasks and small
requests run on. The page is `/models`.

## Sub-features

- providers: each provider with how it stands, its models and their prices. One whose sign-in ended
  or whose key was refused is at the top.
- connect with a key: "Connect" opens a form that takes a key and the last day it works. The row
  then shows the key's fingerprint and its last day, and never the key. "Save the key" takes a
  passkey.
- connect with a code: "Connect" on the ChatGPT plan shows an address and a code to type there. A
  stand-in signs the plan in on `local`, and ends the sign-in again.
- disconnect: removes the key after a confirmation, and says to end the key at the provider too.
- a key that ends soon: the assistant hears of it when a transcript opens, from three days ahead,
  for the key that the conversation runs on. The page gives no warning.
- choose: a model and an effort for the conversation, tasks and small requests. "More settings"
  holds the time the prompt cache is kept, and the one provider that a model behind OpenRouter runs
  at.
- window: the most tokens in one request, for the conversation and for tasks.
- a model of your own: "Models and prices" under a provider opens its list, where "Add a model"
  takes one that the list lacks. Only a model that the user typed in has "Remove it", and nixie
  refuses to remove one that a choice names.
- task models: a name for tasks, with its model and what it is for. The user can add, change and
  remove one. To use it, set `model` to that name in the input of `tasks_create` in `--tool-calls`,
  as in the [tasks map](feature-tasks.md).
- copies of requests: a switch for a day, for always or off. "Stop" leaves the copies there are.
  "Stop and delete the copies" removes them all after a confirmation, and while copies are off the
  button is "Delete the copies".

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

To choose a model, press `ArrowUp` or `ArrowDown` on the "Model" field of the conversation, by its
ref, then press "Use it". `End` picks the last one, which is on "Your own model server". Read the
wait on the same form when its provider isn't connected.

To add a model, open "Models and prices" under "Your own model server" by its ref, and press "Add a
model". Type any ID, because the scripted model answers to each one. Choose the model for the
conversation with `End`, and type a number in "Most tokens in one request" beside it before "Use
it". Queue a reply with `action script-reply`, send a message, and read which model and window the
request had:

```wringer
bun verify db query "select clear from events_log where kind = 'agent.request-started' order by seq desc limit 1"
```

Press "Remove it" on that model while the conversation is on it, and read why nixie keeps it. Choose
another model, and remove it then.

To add a task model, press "Add a model for tasks", and fill in the name, the model and what it is
for. "Change" and "Remove" are on its row.

### Checks that need `local`

Use `local` for request copies, OpenRouter and ChatGPT plan sign-in. On `preview`, the copy controls
are absent. A reset with `--model scripted` changes how "Your own model server" answers, but
requests for OpenRouter and ChatGPT still go to the real providers.

On `local`, the harness sets both `NIXIE_REQUEST_COPIES_DIR` and `NIXIE_REQUEST_COPIES=off`. The
default Compose and Pulumi deployments set only the directory, so the controls are absent.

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

- For a queued answer on either target, choose "Your own model server" in scripted mode. With a
  made-up OpenRouter key, the scripted model answers for OpenRouter only on `local`.
- The stand-in for the ChatGPT plan runs no model, so a message on it gets no answer while the
  sign-in stands.
- The snapshot is long, because it lists every model of every provider. Read it from its evidence
  file.
- The events of a choice hold it sealed. Read what nixie kept from the page, after a reload.
