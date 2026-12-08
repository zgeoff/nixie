# spend

The spending gateway counts the cost of each model reply on its route and on the route's provider,
in US dollars, with a day limit and a month limit per provider and an optional pair per route. A
route or a provider at its day limit refuses requests, while a route on another provider keeps
working. The spending page lists each provider with its routes, each count and limit, and an
approximate amount in the display currency beside each figure.

## Sub-features

- page: `/spend` shows the heading "Model spending", "Counts and limits are in US dollars. The AUD
  figures are approximate.", an article per provider, such as "provider test", and a nested article
  per route. Each count reads like "Today: $2.00 (about A$3.04) of $1.50 (about A$2.28)", and a
  route with no limit of its own says "no limit of its own".
- limit: a provider at its day limit adds "(limit reached)" to its count. The gateway refuses each
  request on its routes with the error `limit_reached`, which names the counter, the route and the
  provider.
- stop-banner: the region "model spending is stopped" names the provider and its limit, with the
  button "Raise the day limit of provider <name>".
- raise: "Raise the day limit of provider <name>", then "Confirm raise of provider <name>", raises
  the limit by half, and the route serves again.
- reset: "Reset today for provider <name>" and "Reset this month for provider <name>", each with a
  confirm button, set that count to zero. Each route has the same pair.
- task-meter: a task's run counts its own spend, read at each step's end.

## How a user reaches it

- Open "Spending" in the main navigation.
- Set the limits in the deployment config's `spendStop` section.

## How to drive it

Start the run with `NIXIE_VERIFY_SPEND=1`. It puts the scripted model behind a gateway with the
provider `test`, whose route `scripted` carries the conversation, and the provider `reserve`, whose
route `second` has a day limit of $1.50 on the provider. A rate source in memory gives 1.52
Australian dollars to the US dollar. Each `probe-route` spends $2.00 on the route, so the second one
is refused:

```wringer
bun verify action probe-route --route second
bun verify action probe-route --route second
bun verify browser goto /spend
```

Raise the limit, probe again, and reset the count:

```wringer
bun verify browser click --role button --name 'Raise the day limit of provider reserve'
bun verify browser click --role button --name 'Confirm raise of provider reserve'
bun verify action probe-route --route second
bun verify browser click --role button --name 'Reset today for provider reserve'
bun verify browser click --role button --name 'Confirm reset today for provider reserve'
bun verify browser snapshot --until-text 'Today: $0.00 (about A$0.00) of $2.25'
```

For a turn's cost, queue a reply with `--output-tokens 125000` and send a message as the `chat` map
says. The count of `scripted` and `test` grows on the page. For a task's meter, read
`select kind, payload from records where kind = 'task.meter_read'` after a task runs.

## Gotchas

- `probe-route` sends its request outside any turn, so its spend reaches the provider and the route,
  and never `spend_ledger`.
- The counts start at zero only on a new run.
