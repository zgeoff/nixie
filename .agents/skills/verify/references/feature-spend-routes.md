# spend-routes

Contents: [Journey](#journey), [End state](#end-state).

The spending gateway counts each model reply on its own route and on the route's provider, in US
dollars, with a day limit and a month limit per provider and an optional pair per route. A route, or
the provider of a route, at its day limit refuses requests with `limit_reached` and names the route
and the provider, while a turn on a route of another provider completes. The spending page,
`/spend`, lists each provider with its routes, and each count and limit in US dollars, with an
approximate amount in the display currency beside each figure. Each count has a Reset button, and a
provider at its day limit offers a raise.

Run this journey on `local` only, on an `up` of its own:

- On `local`, run `NIXIE_VERIFY_SPEND=1 bun verify up`. It starts a test build of nixie with a
  scripted model behind a spending gateway that has 2 providers and 2 routes, and a double of the
  rate source that gives 1.52 Australian dollars for one US dollar. The conversation runs on the
  route `scripted`, which is on the provider `test`. `scripted` has a day limit of 100 dollars and a
  month limit of 1,000 dollars, and `test` has a day limit of 10,000 dollars and a month limit of
  100,000 dollars. The route `second` has no limit of its own and is on the provider `reserve`,
  which has a day limit of 1.50 dollars and a month limit of 50 dollars.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

Before you start, run `NIXIE_VERIFY_SPEND=1 bun verify up --restart` and `bun verify doctor`.

## Journey

1. Sign the browser in, then send a request to the route `second` twice. The first reply costs 2
   dollars, which passes the day limit of 1.50 dollars of the provider `reserve`, so the second
   request fails:

   ```bash
   bun verify use --feature spend-routes
   bun verify sign-in
   bun verify action probe-route --route second --expect-data '{"status":200,"error":null}'
   bun verify action probe-route --route second --expect-data '{"status":403,"error":{"type":"limit_reached","counter":"provider_day","route":"second","provider":"reserve"}}'
   ```

2. With the route `second` at its limit, run a turn on the route `scripted`. Its reply reports
   125,000 output tokens, which the gateway prices at 0.50 dollars. The turn completes on `scripted`
   while the provider `reserve` is stopped.

   ```bash
   bun verify action script-reply --text 'The heron left the pond at dawn.' --output-tokens 125000
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Where did the heron go?'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Where did the heron go?' --reply 'The heron left the pond at dawn.'
   ```

3. Read the spending page and check each count, then raise the day limit of the provider `reserve`
   to the amount that the offer proposes, and probe the route again. Before the raise, the provider
   refuses the route. The first snapshot holds the counts of the end state, and the second holds the
   raised limit.

   ```bash
   bun verify browser goto /spend
   S=$(bun verify browser snapshot --until-text 'article "provider test"' --until-text 'article "provider reserve"' --until-text 'button "Reset today for provider reserve"' --until-text 'button "Reset this month for route second"' --get snapshot)
   T=${S#*'article "provider test"'}; T=${T%%'article "provider reserve"'*}
   R=${S#*'article "provider reserve"'}; R=${R%%'article "'*}
   [[ $T == *'Today: $0.50 (about A$0.76) of $10,000.00 (about A$15,200)'* ]]
   [[ $T == *'This month: $0.50 (about A$0.76) of $100,000.00 (about A$152,000)'* ]]
   [[ $T == *'Today: $0.50 (about A$0.76) of $100.00 (about A$152)'* ]]
   [[ $T == *'This month: $0.50 (about A$0.76) of $1,000.00 (about A$1,520)'* ]]
   [[ $R == *'Today: $2.00 (about A$3.04) of $1.50 (about A$2.28) (limit reached)'* ]]
   [[ $R == *'This month: $2.00 (about A$3.04) of $50.00 (about A$76)'* ]]
   [[ $R == *'Today: $2.00 (about A$3.04) no limit of its own'* && $R == *'This month: $2.00 (about A$3.04) no limit of its own'* ]]
   for B in 'Reset today for provider test' 'Reset this month for provider test' 'Reset today for route scripted' 'Reset this month for route scripted'; do [[ $T == *"button \"$B\""* ]]; done
   for B in 'Reset today for provider reserve' 'Reset this month for provider reserve' 'Reset today for route second' 'Reset this month for route second'; do [[ $R == *"button \"$B\""* ]]; done
   [[ $S == *'The AUD figures are approximate.'* ]]
   bun verify browser click --role button --name 'Raise the day limit of provider reserve'
   bun verify browser click --role button --name 'Confirm raise of provider reserve'
   S=$(bun verify browser snapshot --until-text 'Today: $2.00 (about A$3.04) of $2.25 (about A$3.42)' --until-no-text '(limit reached)' --get snapshot)
   R=${S#*'article "provider reserve"'}; R=${R%%'article "'*}
   [[ $R == *'Today: $2.00 (about A$3.04) of $2.25 (about A$3.42)'* ]]
   bun verify action probe-route --route second --expect-data '{"status":200,"error":null}'
   ```

4. The probe of step 3 cost 2 dollars more, which passes the raised limit. Reset the day count of
   the provider `reserve` with one confirm, and probe the route again:

   ```bash
   bun verify browser click --role button --name 'Reset today for provider reserve'
   bun verify browser click --role button --name 'Confirm reset today for provider reserve'
   S=$(bun verify browser snapshot --until-text 'Today: $0.00 (about A$0.00) of $2.25 (about A$3.42)' --get snapshot)
   R=${S#*'article "provider reserve"'}; R=${R%%'article "'*}
   [[ $R == *'Today: $0.00 (about A$0.00) of $2.25 (about A$3.42)'* ]]
   bun verify action probe-route --route second --expect-data '{"status":200,"error":null}'
   ```

5. Start a task on the route `scripted`, and read the dollars of its task run. The gateway counts
   the task's sandbox, so the task run's dollars are that count, which the task meter writes. The
   meter has a `run_start` read of 0 and a `step_end` read above 0, in that order, and the ledger's
   amount equals the `step_end` micros.

   ```bash
   bun verify action script-reply --text 'I started the tide tables.' --task '{"name":"Tide tables","brief":"Write down the tides.","reply":"Tides noted."}'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Start a task that writes down the tides.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Start a task that writes down the tides.' --reply 'I started the tide tables.'
   bun verify task --name 'Tide tables' --state waiting --record task.step_committed --wait-ms 10000
   STEP_END=$(bun verify db query "select json_extract(payload, '$.reason') as reason, json_extract(payload, '$.countMicros') as micros from records where kind = 'task.meter_read' order by sequence" --expect-data '{"rows":[{"reason":"run_start","micros":0},{"reason":"step_end"}]}' --get 'rows[1].micros')
   [[ $STEP_END -gt 0 ]]
   LEDGER=$(bun verify db query "select counter, amount from spend_ledger where counter like 'task_run:%'" --expect-data '{"rows":[{}]}' --get 'rows[0].amount')
   [[ $LEDGER == "$STEP_END" ]]
   ```

## End state

- Under the heading "Provider test", the page reads "Today: $0.50 (about A$0.76) of $10,000.00
  (about A$15,200)" and "This month: $0.50 (about A$0.76) of $100,000.00 (about A$152,000)". Under
  it, the heading "scripted" reads "Today: $0.50 (about A$0.76) of $100.00 (about A$152)" and "This
  month: $0.50 (about A$0.76) of $1,000.00 (about A$1,520)". Fail the journey when a count reads
  $0.00, because the reply was not counted.
- Under the heading "Provider reserve", the page reads "Today: $2.00 (about A$3.04) of $1.50 (about
  A$2.28) (limit reached)" and "This month: $2.00 (about A$3.04) of $50.00 (about A$76)". Its route
  `second` sits under it, and reads "$2.00 (about A$3.04) no limit of its own" on both lines. Each
  count has a Reset button.
- After the raise, the second snapshot of step 3 reads "Today: $2.00 (about A$3.04) of $2.25 (about
  A$3.42)" under "Provider reserve", with no "(limit reached)", and the probe of `second` is
  answered with status 200.
- After the reset, the snapshot of step 4 reads "Today: $0.00 (about A$0.00) of $2.25 (about
  A$3.42)" under "Provider reserve", and the probe of `second` is answered with status 200.
- The page says that the figures in Australian dollars are approximate.
- The first query shows a `run_start` read of 0 and a `step_end` read above 0, in that order. The
  second shows one row, whose `amount` equals the `step_end` micros, so the task run's dollars are
  the gateway's count of its sandbox.
