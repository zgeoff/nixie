# models

The user connects an account on `/model-providers`, allows each use separately and chooses models on
`/models`. Work on `local` for the provider stand-ins.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- accounts: under "Accounts", read each account's name, provider, sign-in method, status,
  permissions, selected models and prices. A failed refresh leaves a warning.
- connect: "Connect" adds a separate account even at the same provider. The user can grant uses and
  pick models in the form. No use starts ticked. After a failure the user can retry the unfinished
  step.
- replace: "Replace the key" or "Sign in again" keeps the account and its permissions if the
  replacement succeeds.
- stop: "Stop" beside a use ends only that permission. "Disconnect" retires the account after a
  confirmation.
- choose: under "Default models", pick a model, its account and its effort for "Conversation" and
  "Working updates". Choose a short or long prompt cache. A model that can use a specific upstream
  provider has a field for it.
- named models: in "Agent and thread models", name a choice for [agents](feature-agents.md) and
  [threads](feature-chat.md). Check which agents prefer it. Use "Actions for" the model to remove
  it, or cancel the removal.
- window: the most tokens in one conversation request.
- a model of your own: under "Models and prices", add a missing text model for all accounts at the
  provider. Removing one that's still in use fails.
- copies of requests: choose "Keep for 24 hours" or "Always keep". "Stop" leaves the existing copies
  alone. Open "Request copy actions" to stop and delete the copies or to remove them after you stop.
  Confirm with "Delete them" or cancel with "Keep".

## How a user reaches it

- Open "Model providers" in Tinker or "Models" in Friends.
- Open "Accounts" in [Drawing settings](feature-images.md), [Recordings](feature-recordings.md) or
  [Call settings](feature-calls.md) to work with the same accounts for those uses.

## How to drive it

### Connect an account

Add a [passkey](feature-sign-in.md). Open `/model-providers` and press "Connect" by its ref under
"Google Gemini". Use a made-up key on `local`. Try a short key to see the error.

```wringer
bun verify browser type --label 'Account name' --value 'Easel'
bun verify browser type --label Key --value pear-plum-mint
bun verify browser check --role checkbox --name 'Allow pictures'
bun verify browser click --role button --name 'Save the key'
bun verify browser snapshot --until-text 'Stop pictures'
```

Read the ID, revision and permissions after each change. Find the same ID after a reload.

```wringer
bun verify db query "select c.connection_id,c.provider,c.revision,c.retired,g.purpose from models_connections c left join models_grants g using(connection_id) order by c.created_seq,g.purpose"
```

Connect a second account with the same key and allow only recordings. Choose the same listener on
each account in turn. Check which account needs permission. Ask the assistant to enable it with
`models_allow` in `action script-reply --tool-calls`. Use the account's `connectionID` and the
purpose `recordings`. Read the upload disclosure and destination on the
[approval card](feature-approvals.md).

While the card waits, cancel a replacement on the first account. Queue a reply for the turn that
closing the card starts. Replace the key and confirm "This is the same account". Check the old card
with `bun verify proposals --tool models.allow` and check the other account's permissions.

### Choose an account and model

On `/models`, press `ArrowDown` on "Model" in "Conversation" by its ref. Choose "Account" by ref and
press "Use it" in the same form. With permission off, read how to allow that use. For the "Test
model", skip the account. To check activity lines, choose a small model, allow activity lines and
send a tool request with `--hold-seconds 14 --working-line 'Reading the notes'` on
`action script-reply`. Try again with "Working updates" off.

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

Under "Copies of requests", press "Keep for 24 hours", and read when the copies stop. Send a
message, and read that nixie kept a copy of its request. Then press "Stop":

```wringer
bun verify db query "select kind, clear from events_log where kind like 'models.copy-%' order by seq desc limit 2"
```

The copy stays after "Stop". Open "Request copy actions", press "Delete the copies", then "Delete
them". Wait for the rows in `models_copies` to go, then read that each copy has a dropped event and
a removed one:

```wringer
bun verify db query "select request_id, state from models_copies"
bun verify browser click --role button --name 'Request copy actions'
bun verify browser click --role menuitem --name 'Delete the copies'
bun verify browser click --role button --name 'Delete them'
bun verify db query "select request_id, state from models_copies" --expect-data '{"rows":[]}' --wait-ms 10000
bun verify db query "select kind, subject_id from events_log where kind in ('models.copy-dropped', 'models.copy-removed') order by seq"
```

To check the expiry warning, connect OpenRouter as Orchard. Use a made-up key and a last day within
three days of nixie's clock. Allow conversation and choose the account and a model. Queue a reply,
then send a message. Read the line about Orchard with
`bun verify model received --text 'Orchard (OpenRouter)'`.

### Sign in with a code on local

Press "Connect" on the ChatGPT plan. Name the account, tick "Allow conversation" and press "Get a
code". Keep this page open. While sign-in waits, queue `models_read_sign_in` with the account's
`connectionID` in `action script-reply --tool-calls`. Send a message with `action post-message`.
Match the pairing code in `model input` to the one on the page. A pairing code can appear in the
log.

```wringer
bun verify action plan-sign-in --state approved
bun verify browser snapshot --until-text 'Stop conversation'
```

Choose that account and a plan model for conversation. End sign-in with
`bun verify action plan-sign-in --state ended`. Queue a reply and send a message. Read why the turn
waits. Choose "Test model" for conversation. If the turn tried the plan, press "Interrupt" and send
a fresh message to use the queued reply.

## Gotchas

- Only `local` stands in for OpenRouter and the ChatGPT plan. In scripted mode on `preview`, choose
  "Test model" and keep requests away from real providers.
- End the sign-in before sending a message on the ChatGPT plan because the stand-in runs no model.
- Leaving setup during sign-in drops the remaining steps. Check the account before allowing
  anything. When a sign-in can't prove it's the same account, replacement leaves the old one alone.
- Reload the page to check the saved choice because nixie seals the choice in the event log.
- Read a long snapshot in its evidence file to find the button beside a particular account.
