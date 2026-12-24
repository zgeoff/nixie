# models

The user connects model providers, and picks the model that the conversation, tasks and small
requests run on. The page is `/models`.

## Sub-features

- providers: each provider with how it stands, its models and their prices. One whose sign-in ended,
  or that refused its key, is at the top.
- connect with a key: "Connect" opens a form that takes a key and the last day it works. The row
  then shows the key's fingerprint, and never the key. "Save the key" takes a passkey.
- connect with a code: "Connect" on the ChatGPT plan shows an address and a code to type there.
  Can't be driven: the test build has no stand-in for the provider's login site.
- disconnect: removes the key after a confirmation, and says to end the key at the provider too.
- choose: a model and an effort for the conversation, tasks and small requests. The page says who
  gets the summary before the conversation moves to another provider.

## How a user reaches it

- Open "Models" in the main navigation.

## How to drive it

After the first snapshot, press "Connect" by its ref, on a provider that takes a key. Type a made-up
key, because nixie sends it nowhere until a turn runs on that provider. The dialog "Add a passkey"
opens only while nixie holds no passkey, as the [sign-in map](feature-sign-in.md) says, so leave out
its two lines when nixie holds one:

```wringer
bun verify browser goto /models
bun verify browser snapshot --until-text Providers
bun verify browser type --label Key --value a-made-up-key
bun verify browser click --role button --name 'Save the key'
bun verify browser snapshot --until-text 'dialog "Add a passkey"'
bun verify browser click --role button --name 'Add a passkey'
bun verify browser snapshot --until-text 'Replace the key'
bun verify db query "select provider, is_connected, fingerprint, last_day from models_providers"
```

The row of the provider you chose is connected, with the fingerprint that the page shows. Then press
its "Disconnect", and "Disconnect it", so no turn runs on the made-up key.

To choose a model, press `ArrowUp` or `ArrowDown` on the "Model" field of the conversation, by its
ref, then press "Use it". Read the wait on the same form when its provider isn't connected.

## Gotchas

- The scripted model is the provider "Your own model server". Send no message while another provider
  is chosen, because the test build reaches none of them. Move the conversation back before you send
  a message.
- The snapshot is long, because it lists every model of every provider. Read it from its evidence
  file.
