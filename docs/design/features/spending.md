# Spending

## What you get

One page shows what nixie costs you. It lists each tool that costs money for every use, such as web
search, and each model, with what each cost today and this month, so you can see where the money
goes without opening each provider's site. The figures can show in your own currency too, when the
settings name one.

nixie shows a cost and never stops at one. The caps at your providers and your bank limit the money,
as [decision 0012](../../decisions/0012-spending-stop.md) says. A price that nixie doesn't know
shows as unknown.

## The whole feature in code

```ts
await you.act('spending.read', {}); // → the whole page, under "The two operations"
await you.act('spending.list-charges', { tool: 'web.search', period: 'day' });

// A paid feature records its cost in the commit that queues its send
await options.paid.charge(tx.wired, { key: tx.action.id, dollars: 0.4 });
```

## What changes from v1, and why

- **No paid tool has a budget.** v1 stops a tool when its budget is used up. nixie shows the cost,
  and the provider's cap limits it.
- **The model figures come from nixie's own records.** v1 reads them from its model gateway, and v2
  has no gateway.
- **The page shows paid tools beside models.** v1 lists what the tools used with a command on the
  host.
- **A paid call is recorded before it goes.** The kernel commits the charge with the
  [queued send](../core/sends.md), so a crash can't lose it. v1 records an approved call's charge
  with its result.

Everything else stays as in v1. Five things are easy to miss: the settings name the second currency,
a call that may have been billed keeps its charge, a credit goes back to the periods it came from,
the last good exchange rate stays when its source is silent, and the assistant never reads a dollar
figure from this feature.

## What shouldn't come along

- **The budgets on paid tools, and the caps on all model spending and on all turns, with their stop
  and their raise.** A cap that you set at your provider limits the money, and nothing counts turns.
- **The reset of a model's count.** It let work go on after a cap, or corrected a count, and nothing
  stops at a count now. A wrong figure stays until its period ends, and your provider's own figure
  is right.
- **The notice above the conversation that a budget is used up.** There is none to use up.

## The wiring

```ts
// modules/spending, NEW. Every name in it is new.
const spending = createSpending({
  // The paid tools of this app, and the name that the page gives each
  tools: {
    'web.search': 'Web search',
    'images.draw': 'Drawing',
    'recordings.ask': 'Listening to recordings',
    'calls.minute': 'Calls',
  },
  findPrice: modelChoice.findPrice, // built: what a model request cost, or null
  readZone, // built: your day starts at midnight in this zone
  // The second currency, from the settings display_currency and rates_url. null shows dollars alone
  show: settings.displayCurrency === null
    ? null
    : { currency: settings.displayCurrency, rates: createFrankfurterRates({ url: settings.ratesURL }) },
});

// The app hands the port to each paid feature
createImages({ paid: spending.paidFor('images.draw') /* … */ }); // a name from the list above

// The app also passes each model request on as it ends, with a known price or without one
modelChoice.buildAgentModel({
  // …existing options
  onRequestPriced: spending.recordRequest, // NEW option, from models, called after its own write
});

// The capabilities table. The assistant has none of these.
'spending.read': ['you', 'host'], // host: the command that prints it
'spending.list-charges': ['you', 'host'],
```

A paid feature declares the port it needs, and never learns who fills it:

```ts
interface PaidPort {
  // For apply, in the commit that queues the send. It records the cost, and refuses nothing
  charge: WiredPort<[charge: Charge], void>;
  // For record, in the commit that ends the send. false takes the cost back out of the figures
  settle: WiredPort<[key: string, mayBeBilled: boolean], void>;
}

interface Charge {
  key: string; // the action's ID, or a call and its minute. A tool charges one key once
  dollars: number | null; // null when the feature doesn't know the price
}
```

## The two operations

**`spending.read`** is a read.

```ts
{
  day: '2026-11-03',
  dayEndsInMs: 50400000, // how long the day still lasts in your zone
  tools: [
    {
      tool: 'web.search',
      label: 'Web search',
      used: { day: 1.2, week: 4.4, month: 9 },
      unpriced: { day: 0, week: 0, month: 1 }, // how many charges had no known price
    },
  ],
  models: [
    {
      provider: 'openrouter',
      model: 'fern-4',
      today: 0.8,
      thisMonth: 14.1,
      unpricedToday: 0,
      unpricedThisMonth: 2,
    },
  ],
  // The second currency, or null when the settings name none
  shown: {
    currency: 'EUR',
    rate: { dollars: '1.084', date: '2026-11-03' }, // dollars for one euro. null with no rate
  },
  issues: [], // a sentence when some charges can't be read, and one when some model requests can't
}
```

**`spending.list-charges`** takes a tool and a period, and returns the charges of the day, week or
month that runs now, oldest first: `{ charges: [{ key, dollars, atMs, isCredited }], isCut }`. The
key names the action, or the call and its minute. `dollars` is null for an unknown price. It gives
the newest 200, and `isCut` says that there are more.

On the host, two commands ask the running nixie, and each prints its answer as one line of JSON:

```sh
nixie spending # runs spending.read
nixie spending --charges web.search --period month # runs spending.list-charges, for the day by default
```

They take the place of v1's `budgets list` and `budgets ledger`, and use the same call as the other
[host commands](deployment.md#the-host-commands).

## Charging

- Money is a whole number of millionths of a dollar, rounded up.
- `charge` records the cost and refuses nothing, whatever you have spent and whether or not the
  price is known.
- A paid feature that doesn't know its price passes null, both as `price` in the action's impact and
  as `dollars` to `charge`. A rule that names no price decides as usual. An allow rule that names
  one doesn't match, and an ask or a deny rule that names one does.
- The day is the date in your zone when the charge is made. A week starts on Monday.
- A key that was charged already charges nothing more. So a send that tries again has one charge.
- A key belongs to its tool, so one paid feature never rides on the charge of another.
- A credit lowers the day, the week and the month that the charge was made in. A second credit does
  nothing. A credit for an unknown price lowers the count of unknown prices.
- A key whose charge was given back is charged again. Otherwise the second use would show as free.
- `mayBeBilled` is false only when the service said that it didn't bill, or nothing was sent. The
  paid feature decides, because it knows its service. When a service says so and bills anyway, the
  page shows less than the service billed.
- A paid read stays a read, because `charge` and `settle` name the events they write with
  `recordsUse`.
- A call charges each minute before the minute starts.
- A total that holds an unknown price reads "at least". When the prices that nixie knows come to
  zero, it reads "unknown".
- The app picks the tool's name, and the compiler refuses one that isn't in its list. So no paid
  feature can charge under the wrong name.

A paid tool's price stays out of the dollars that a [task run](tasks.md) shows. As in v1, those
count model requests alone.

## Model requests

`recordRequest` hears each request once as it ends: a turn, a summary and a small question alike.

- The dollars come from `findPrice(wired, { provider, model }, usage)`, at the model's listed price.
  On a plan you pay up front, the figure is what the same work would have cost.
- A request that models marks with `isFree` costs 0, such as one that the provider refused before it
  began. One that reported no use, or whose model has no price, counts as unpriced.
- A total with unpriced requests reads "at least", or "unknown" when the other requests cost
  nothing.
- When `recordRequest` throws, models catches it and logs it. The turn goes on, the figure misses
  that request, and what models wrote about a refused key stands.

## What is stored

| Event                | Clear                                                 |
| -------------------- | ----------------------------------------------------- |
| `spending.charged`   | key, tool, date, millionths of a dollar or null       |
| `spending.credited`  | key, tool                                             |
| `spending.requested` | date, provider, model, millionths of a dollar or null |
| `spending.rate-read` | the currency, its rate and the date                   |

The subjects are `spending.charge`, `spending.request` and `spending.rate`. Each has
`forget: 'never'`, because the totals are true only while every charge stays.

The tables are `spending_charges`, by tool and key, `spending_requests`, one row for each date,
provider and model, and `spending_rates`, one row for each second currency. All three are built
again from the events. A charge's amount may be null, so a migration allows it in
`spending_charges`. No event holds your words, so forgetting a message or a task changes no figure.

The worker `rates` reads the rate of the second currency once a day and keeps the last one. When the
site is silent, the last one stays, and the next try comes a day later, as in v1. Its `reaches`
names the rates site. In an app whose settings name no currency, there is no such worker. A rate
changes only what the page shows.

## The Spending page

The page is `/spending`.

- **Paid tools** come first. Each has its name, with today, this week and this month. Its charges
  open under it, and one with no known price says that its price is unknown.
- **Models** follow, by provider, each model with today and this month. A line says that these are
  list prices, and that a plan costs what you pay for the plan.
- When the settings name a second currency, each figure reads "$14.10, about €13.01", with the date
  of the rate. With no rate yet, it shows dollars alone.

The page opens with one read, and reads again after any `spending.` event: a charge, a model request
or a new rate. It reads again just after midnight in your zone too, because nixie writes no event
when a new day starts. It then reloads the charges that are open under a tool. When `issues` has a
sentence, the page shows it above the figures, because a total may then be too low.

## What comes across from v1

Nothing does. Each period starts from nothing, and what v1 charged stays behind. Set each cap at
your provider, as the import's report tells you. The report has a line for each limit that the
import drops:

- each budget, for a paid tool or for all model spending, whether you set it or v1 built it in;
- the limit on searches in a day;
- the limits on turns, in a day and in a month.

## When something arrives in the middle

A drawing costs 40 cents.

1. **Two are asked for at once.** Both go, and each has its own charge.
2. **A card waits past midnight.** Nothing is charged until you approve, so it counts in the new
   day.
3. **You pause, then stop the task.** The charge stands while the send waits. Stopping ends the send
   before it left, which gives the 40 cents back.
4. **nixie crashes while the service draws.** The drawing fails, says that it may have gone, and
   keeps its charge.
5. **You restore a backup.** The totals go back to the copy, so the page misses what was spent
   since. The provider's own figures still have it.

## How it's built

These steps build it:

1. The port, the charges and their tables. The first paid feature needs only this step.
2. The two operations, the host's commands and the page's paid tools.
3. The models option, `recordRequest` and the page's models.
4. The second currency, with its two settings, the worker, and the adapter
   `adapters/rates-frankfurter`, which the [wallet](wallet.md) uses too.

Carry these v1 tests across, without their cases for a budget that is used up:

- `modules/budgets/src/charge/charge-budgets-in-transaction.test.ts`
- `modules/budgets/src/charge/credit-budget-charges-in-transaction.test.ts`
- `modules/budgets/src/ledger/to-micros-up.test.ts`
- `modules/spend/src/rate/create-display-rates.test.ts`
- `apps/web/src/spend/format-spend-amount.test.ts`
- `apps/server/src/budget/create-budget-commands.test.ts`

The tests cover two charges at once, a charge on each side of midnight, a repeated key, a charge
with no known price, and a throw in `recordRequest` that leaves the note of a refused key.

With `bun verify`, add a map for spending. Have the assistant search the web, and see the search
under its tool. Send a message and see its cost under the model.
