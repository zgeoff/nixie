# spending

The user reads what each paid tool and each model cost. The page is `/spending`. nixie never stops a
tool or a model because of its cost.

## Sub-features

- paid tools: open a tool's amount for today, this week or this month. Read that period's charges
  newest first. Check for "Credited back" on refunded charges. The total excludes them.
- an unknown price: for a charge with no price, look for "unknown price". Check for "at least" in
  the total, or "unknown" when the known charges add up to zero. To see an unknown price,
  [start a call](feature-calls.md) without setting a price per minute.
- models: what each model cost today and this month, by provider. Look for "at least" when nixie
  can't tell what one of its requests cost, and "unknown" when the others cost nothing.
- a second currency: each figure also shows about how much it is in the currency set in
  `NIXIE_DISPLAY_CURRENCY`, with the date of the rate. Can't be driven: the test build sets no
  second currency.
- on the host: `nixie spending` prints the same as one JSON line, and `--charges <tool>` prints the
  charges of a tool.

## How a user reaches it

- In "Tinker", open "Spending" under "Costs and health". To find it by group and page, type
  `costs spending` in "Find a setting or service". The list narrows as you type.
- Press "Clear the search" to bring back the other groups. Focus stays in the search field.
- The search covers only the settings this browser can open. On a build without grouped navigation,
  use the "Spending" link in the main navigation.

## How to drive it

Check web charges only on `local` with the scripted model. On `preview`, a search can cost money.
Follow the [web map](feature-web.md) to search. In Spending, open today's amount under "Web search".
Switch to "This week" and compare the total with the charges. Follow "Spending" back to the original
amount. Open a charge list again and reload to check that the link keeps the tool and period.

```wringer
bun verify browser goto /spending
bun verify browser snapshot --until-text 'Paid tools'
bun verify db query "select tool, date, micros, is_credited from spending_charges"
```

To check a model charge,
[add a priced model under "Test model"](feature-models.md#add-a-model-for-scripted-replies) and
choose it in "Conversation". Queue a reply with `action script-reply` and send a message. Open
"Spending" again and compare the model's cost with the day's rows.

```wringer
bun verify db query "select date, provider, model, micros, unpriced from spending_requests"
```

## Gotchas

- A short scripted reply from the default model shows as "under $0.01". Read its exact cost from
  `micros` in the `spending_requests` table.
- To start a new day, move the clock past midnight in the user's zone with `action advance-clock`.
  To see an open page turn to the new day, move the clock to the last minute before midnight, load
  the page, then move the clock past midnight. The page reads again within about a minute, with no
  reload.
