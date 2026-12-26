# spending

The user reads what each paid tool and each model cost. The page is `/spending`. nixie never stops a
tool or a model because of its cost.

## Sub-features

- paid tools: each with what it cost today, this week and this month. "Show the charges" opens each
  charge of the day, the week or the month. A search that the service didn't bill shows as given
  back.
- an unknown price: a charge reads "unknown price" when nixie knows no price for it. The total then
  reads "at least", or "unknown" when the prices that nixie knows come to zero. To see one, empty
  the price of a square picture under "Drawing settings" and draw a picture, as the
  [images map](feature-images.md) says. Or start a call with no price of a minute saved, as the
  [calls map](feature-calls.md) says.
- models: what each model cost today and this month, by provider. A total reads "at least" when
  nixie can't tell what one of its requests cost, and "unknown" when the others cost nothing.
- a second currency: each figure also shows about how much it is in the currency set in
  `NIXIE_DISPLAY_CURRENCY`, with the date of the rate. Can't be driven: the test build sets no
  second currency.
- on the host: `nixie spending` prints the same as one JSON line, and `--charges <tool>` prints the
  charges of a tool.

## How a user reaches it

- Open "Spending" in the main navigation.

## How to drive it

To see what a paid tool cost, make a search with the steps in the [web map](feature-web.md). Then
open the page, and read the charge under "Web search":

```wringer
bun verify browser goto /spending
bun verify browser snapshot --until-text 'Paid tools'
bun verify db query "select tool, date, micros, is_credited from spending_charges"
```

To see what a model cost, queue a reply with `action script-reply`, send a message, and open the
page again. Read the day's rows beside it:

```wringer
bun verify db query "select date, provider, model, micros, unpriced from spending_requests"
```

## Gotchas

- The scripted model has no price until you type one in, as the [models map](feature-models.md)
  says. Until then its cost reads "unknown".
- To start a new day, move the clock past midnight in the user's zone with `action advance-clock`.
  To see an open page turn to the new day, move the clock to the last minute before midnight, load
  the page, then move the clock past midnight. The page reads again within about a minute, with no
  reload.
