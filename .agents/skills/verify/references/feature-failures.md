# failures

The user opens `/failures` to see which background work keeps failing, and which addresses the
user's rules keep background work from. Each entry stays until it clears.

## Sub-features

- list: what keeps failing, since when and why.
- refused-places: each address that the user's rules keep background work from.
- notice: the user sees a notice on every page once work that nixie keeps trying has failed for 10
  minutes. Can't be driven: the page counts on the browser's own clock, which no command moves.

## How a user reaches it

- Press "See what fails" in the notice, or open `/failures`. The main navigation has no link to it.

## How to drive it

Make nixie's check of its sandbox host fail, read the page, then let the check pass again:

```wringer
bun verify browser goto /failures
bun verify action sandbox-host --state off
bun verify browser snapshot --until-text 'sandboxes.host'
bun verify action sandbox-host --state on
bun verify browser snapshot --until-no-text 'sandboxes.host'
```

To see a refused place, add a passkey as the [sign-in map](feature-sign-in.md) says. Save a rule
that allows reads only when they reach no outside address, so that nixie holds back the model's
requests:

```wringer
bun verify browser goto /rules
bun verify browser click --role link --name 'allow-reads'
bun verify browser type --role textbox --name Draft --value '{ "name": "allow-reads", "ruling": "allow", "impact": { "changesData": false, "destinations": "none" }, "note": "Reading inside nixie never asks." }'
bun verify browser click --role button --name Save
```

Queue a reply, and send a message as the [chat map](feature-chat.md) says. Then wait for "Refused
places" on `/failures`. To clear it, save the rule again without `"destinations"`.

## Gotchas

- Turn the host back on before you check another feature. It stays off when nixie restarts.
- Each `sandbox-host` command moves nixie's clock a minute.
