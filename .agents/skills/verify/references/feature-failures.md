# failures

The page `/failures` lists the background work that keeps failing, until it works again.

## Sub-features

- list: what keeps failing, since when and why.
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

## Gotchas

- Turn the host back on before you check another feature. It stays off when nixie restarts.
- Each `sandbox-host` command moves nixie's clock a minute.
