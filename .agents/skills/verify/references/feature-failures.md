# failures

The page `/failures` lists the background work that keeps failing, until it works again.

## Sub-features

- list: what keeps failing, since when and why.
- notice: every page says so once a failure has lasted 10 minutes. Can't be driven: the page counts
  on the browser's own clock, which no command moves.

## How a user reaches it

- Press "See what fails" in the notice, or open `/failures`. The main navigation has no link to it.

## How to drive it

Stop the sandbox host from answering nixie, read the page, then let the host answer again:

```wringer
bun verify browser goto /failures
bun verify action sandbox-host --state off
bun verify browser snapshot --until-text 'sandboxes.host'
bun verify action sandbox-host --state on
bun verify browser snapshot --until-text 'Nothing keeps failing.'
```

## Gotchas

- Turn the host back on before you check another feature. It stays off when nixie restarts.
- Each call moves nixie's clock a minute.
