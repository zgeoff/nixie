# failures

The user opens `/failures` to see which background work keeps failing, and which addresses the
user's rules keep background work from. Each entry stays until it clears.

## Sub-features

- list: what keeps failing, since when and why.
- refused-places: each address that the user's rules keep background work from.
- notice: the user sees a notice on every page once work that nixie keeps trying has failed for 10
  minutes. Can't be driven: the page counts on the browser's own clock, which no command moves.

## How a user reaches it

The main navigation has no direct link to `/failures`.

- Open "Activity" in the main navigation, and press "What keeps failing".
- Press "See what fails" in the notice that nixie shows on every page while background work keeps
  failing.
- Open `/failures` by its address.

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
bun verify browser type --role textbox --name 'Places, one a line, such as address sam@shop.example, or nowhere' --value nowhere
bun verify browser click --role button --name Save
```

Queue a reply, and send a message as the [chat map](feature-chat.md) says. Then wait for "Refused
places" on `/failures`. To clear it, empty "Places" and save the rule again.

## Gotchas

- Turn the host back on before you check another feature. It stays off when nixie restarts.
- Each `sandbox-host` command moves nixie's clock a minute.
