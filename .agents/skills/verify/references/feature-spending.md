# spending

The user reads what each paid tool and each model cost, and sets how much a paid tool may cost in a
day, a week or a month. The page is `/spending`.

## Sub-features

- paid tools: each with its use, a bar against each allowance, and a line that says when a tool with
  none left works again. "Show the charges" opens each charge of the day, the week or the month.
- set an allowance: a field with "Save" for each period. An empty field goes back to the amount that
  the app started the tool with, which is no limit for a week.
- a refused call: at its allowance a paid tool refuses, and a notice above the composer says so
  until a later call ends some other way. Only "Drawing" can refuse, because nixie has no feature
  yet that uses the other paid tools. Draw a picture as the [images map](feature-images.md) says,
  save what it cost as the allowance of a day, and ask for another picture.
- a damaged record: when nixie can't read an allowance, every paid tool stops, and a line at the top
  says what to do. Can't be driven: the test build has no way to damage a stored record.
- models: what each model cost today and this month, by provider. A cost that nixie can't tell shows
  as "at least" an amount, or as "cost not known".
- a second currency: each figure also shows about how much it is in the currency that the
  `NIXIE_DISPLAY_CURRENCY` setting names, with the date of the rate. Can't be driven: the test build
  sets no second currency.
- on the host: `nixie spending` prints the same as one JSON line, and `--charges <tool>` prints the
  charges of a tool.

## How a user reaches it

- Open "Spending" in the main navigation.

## How to drive it

Each tool has a form for each period, such as "Web search, a day". Take the refs of its field and of
its "Save" from the snapshot:

```wringer
bun verify browser goto /spending
bun verify browser snapshot --until-text 'Paid tools'
bun verify db query "select payload from events_log where kind = 'spending.settings-changed' order by seq desc limit 1"
```

Type an amount, press "Save", and read the new allowance beside the use. Reload the page to see that
it stayed. Type a word or 0 in place of an amount, and read what the page asks for. Then save the
field empty, and read the app's own amount again.

To see what a model cost, queue a reply with `action script-reply`, send a message, and open the
page again. Read the day's rows beside it:

```wringer
bun verify db query "select date, provider, model, micros, unpriced from spending_requests"
```

## Gotchas

- The scripted model has no price until you type one in, as the [models map](feature-models.md)
  says. Its cost shows as not known, or as "at least" an amount once some requests have a price.
- The day starts at midnight in the user's zone, so `action advance-clock` past it starts a new day.
