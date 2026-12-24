# models

The user connects model providers, and picks the model that the conversation, tasks and small
requests run on. The page is `/models`.

## Sub-features

- providers: each provider with how it stands, its models and their prices. One whose sign-in ended,
  or that refused its key, is at the top.
- connect with a key: "Connect" opens a form that takes a key and the last day it works. The row
  then shows the key's fingerprint, and never the key. Can't be driven to the end: "Save the key"
  waits for a passkey, and the test build's browser has none.
- connect with a code: "Connect" on the ChatGPT plan shows an address and a code to type there.
  Can't be driven: the press waits for a passkey, as "Save the key" does, and the test build has no
  stand-in for the provider's login site.
- disconnect: removes the key after a confirmation, and says to end the key at the provider too.
- choose: a model and an effort for the conversation, tasks and small requests. The page says who
  gets the summary before the conversation moves to another provider.

## How a user reaches it

- Open "Models" in the main navigation.

## How to drive it

After the first snapshot, press "Connect" by its ref, on a provider that takes a key. Type a made-up
key, because nixie sends it nowhere until a turn runs on that provider:

```wringer
bun verify browser goto /models
bun verify browser snapshot --until-text Providers
bun verify browser type --label Key --value a-made-up-key
bun verify browser click --role button --name 'Save the key'
bun verify browser snapshot --until-text 'waits for your passkey'
bun verify db query "select provider, is_connected, fingerprint, last_day from models_providers"
```

The rows stay as they were, because no passkey allowed the key.

To choose a model, press `ArrowUp` or `ArrowDown` on the "Model" field of the conversation, by its
ref, then press "Use it". Read the wait on the same form when its provider isn't connected.

## Gotchas

- The scripted model is the provider "Your own model server". A turn on any other provider waits,
  because the test build can't connect one. Move the conversation back before you send a message.
- The snapshot is long, because it lists every model of every provider. Read it from its evidence
  file.
