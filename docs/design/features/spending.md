# Spending

## What you get

Each tool that costs money for every use, such as web search, has an allowance for the day. When it
is used up, nixie stops using that tool until the next day, or until you raise the allowance. You
change one in a few seconds, on the Spending page.

The same page shows what each model has cost you today and this month, so you can see where the
money goes without opening each provider's site. The figures can show in your own currency too.

nixie sets no limit on the total. The caps at your providers and your bank do that, as
[decision 0012](../../decisions/0012-spending-stop.md) says. A task's own limit belongs to
[tasks](tasks.md).

## The whole feature in code

```ts
// modules/spending, NEW. Every name in it is new.
const spending = createSpending({
  // The paid tools of this app, and the dollars a day each starts with
  allowances: {
    'web.search': { label: 'Web search', dollars: 5 },
    'images.draw': { label: 'Drawing', dollars: 2 },
    'recordings.ask': { label: 'Listening to recordings', dollars: 1 },
    'calls.minute': { label: 'Calls', dollars: 5 },
  },
  findPrice: modelChoice.findPrice, // built: what a model request cost, or null
  readZone, // built: your day starts at midnight in this zone
  rates: createFrankfurterRates(), // adapters/rates-frankfurter, moved from v1
});

// The app hands the port to each paid feature
createImages({ paid: spending.paidFor('images.draw') /* … */ }); // a name from the list above

// The app also passes each priced model request on
modelChoice.buildAgentModel({
  // …existing options
  onRequestPriced: spending.recordRequest, // NEW option, from models, called after its own work
});

// The capabilities table. The assistant has none of these.
'spending.read': ['you'],
'spending.set-allowance': ['you'],
'spending.show-in': ['you'],
```

A paid feature declares the port it needs, and never learns who fills it:

```ts
interface PaidPort {
  // For check, so nobody approves a call that has no room
  readRoom: WiredReadPort<[dollars: number], Room>;
  // For apply, in the commit that queues the send
  charge: WiredPort<[charge: Charge], Room>;
  // For record, in the commit that ends the send. false gives the money back
  settle: WiredPort<[key: string, mayBeBilled: boolean], void>;
}

interface Charge {
  key: string; // the action's ID, or a call and its minute. One key charges once
  dollars: number;
}

type Room = { kind: 'room' } | { kind: 'no-room'; resetsOn: string }; // '2026-11-04'
```

```ts
await you.act('spending.read', {}); // → the whole page, below
await you.act('spending.set-allowance', { tool: 'web.search', dollars: 12 });
await you.act('spending.show-in', { currency: 'EUR' }); // or null, for dollars alone
```

## What changes from v1, and why

- **You set an allowance on a page.** v1 reads it from a file on the host.
- **Every paid call is charged before it goes,** in the same commit that queues it. So two calls at
  once can't pass the allowance together.
- **A paid tool has one allowance, for the day.** v1 has one for the month as well, which is the
  first choice below.
- **The model figures come from nixie's own records.** v1 reads them from its model gateway, and v2
  has no gateway.
- **The page shows paid tools beside models.** v1 shows tools only through a command on the host.

Everything else stays as in v1. Five things are easy to miss: a charge may use up an allowance
exactly, a call that may have been billed keeps its charge, a credit goes back to the day it came
from, the last good exchange rate stays when its source is silent, and the assistant never reads a
dollar figure from this feature.

## What shouldn't come along

- **The caps on all model spending and on all turns, with their stop and their raise.** Your
  provider's cap does the same job, and holds even when nixie counts wrong.
- **The reset of the counts.** It let work go on after a cap, and there is no cap.
- **The weekly allowance.** The app never sets one.
- **The commands on the host.** The page shows the same figures.
- **The notice above the conversation when an allowance is used up.** The refused call's own line
  says so.
- **"It did not happen" for a paid call.** Every paid tool ends as failed when no answer comes, and
  never asks you. So the [card for an unknown outcome](../core/sends.md) needs no fourth answer.

## Choices only you can make

1. **Which allowance does a paid tool have: a day, a day and a month, or none?** I'd keep only the
   day. It stops a runaway the same day, and the provider's cap covers the month. v1 has both: 50
   dollars a month for search and calls, 20 for drawing and 10 for listening. With only the day,
   search could reach 150 dollars in a month. Keeping the month adds a second amount to each tool
   here and on the page, and a call then needs room in both. The third way is no allowance at all,
   only the caps at each service. The feature is then the page of figures, and a runaway search
   stops only at the provider's cap.
2. **Does raising an allowance take a passkey tap?** I'd say no. Only you can do it, a task's limit
   takes none either, and your provider's cap still holds.

## The three operations

**`spending.read`** is a read.

```ts
{
  day: '2026-11-03',
  tools: [
    { tool: 'web.search', label: 'Web search', dollars: 5, usedToday: 1.2, usedThisMonth: 9 },
  ],
  models: [
    { provider: 'openrouter', model: 'fern-4', today: 0.8, thisMonth: 14.1, unpricedThisMonth: 2 },
  ],
  shown: { currency: 'EUR', perDollar: 0.92, readOn: '2026-11-03' }, // or null
}
```

**`spending.set-allowance`** takes a tool and its dollars a day, 0 or more, or null for no limit.

- 0 turns the tool's paid use off. On the page, **No limit** is a box of its own, so nobody types 0
  to mean no limit.
- A lower allowance than today's use stops the next call, and takes back nothing.
- A tool that isn't in the app's list is refused, with the names that are.
- It changes data and doesn't widen access. It is your own action, so it raises no card.

**`spending.show-in`** takes a currency of three letters, or null. Until a rate is read, and for a
currency that the source doesn't have, the page shows dollars alone and says why.

## Charging

- Money is a whole number of millionths of a dollar, rounded up.
- `charge` refuses when the day's charges and this one together pass the allowance. It reads and
  writes in one commit, so two calls can't both take the last of the room.
- The day is the date in your zone when the charge is made. When the zone can't be read, it is the
  date in UTC, so a fault never lets a call go free.
- A key that was charged already returns `room` and charges nothing. So a send that tries again has
  one charge.
- A credit lowers the day that the charge was made on. A second credit does nothing.
- `mayBeBilled` is false only when the service said that it didn't bill, or nothing was sent. The
  paid feature decides, because it knows its service.
- A paid read stays a read, because `charge` and `settle` name the events they write with
  `recordsUse`.
- A call charges each minute before the minute starts. With no room, the [call](calls.md) ends.
- The app picks the tool's name, and the compiler refuses one that isn't in its list. So no paid
  feature can name the wrong allowance.

The assistant reads the tool and the day it works again, such as "Web search has used today's
allowance. It works again on 4 November." It reads no figure, so it doesn't hold back while there is
room. The words belong to the paid feature's refusal.

A paid tool's price doesn't count toward a task's own dollar limit. As in v1, that limit counts
model requests alone.

## Model requests

`recordRequest` hears each request once as it ends: a turn, a summary and a small question alike.

- The dollars come from `findPrice(wired, { provider, model }, usage)`, at the model's listed price.
  On a plan you pay up front, the figure is what the same work would have cost.
- A request that the provider refused costs 0. One that reported no use, or whose model has no
  price, counts as unpriced.
- A total with unpriced requests reads "at least".
- When `recordRequest` throws, the turn goes on and the figure misses that request.

## What is stored

| Event                       | Clear                                                 | Sealed     |
| --------------------------- | ----------------------------------------------------- | ---------- |
| `spending.charged`          | key, tool, date, millionths of a dollar               |            |
| `spending.credited`         | key                                                   |            |
| `spending.requested`        | date, provider, model, millionths of a dollar or null |            |
| `spending.rate-read`        | currency, rate, date                                  |            |
| `spending.settings-changed` | which settings                                        | the values |

The allowances and the currency are settings, kept with `settingsFor`. An allowance that you never
set follows the app's list.

The tables are `spending_charges`, by key, `spending_requests`, one row for each date, provider and
model, and `spending_rates`. All are built again from the events. No event holds your words, so
forgetting a message or a task changes no figure.

The worker `spending.read-rate` reads the rate once a day while a currency is set, and again when
you change it. It names the source in its `reaches`. When the source fails, the last rate stays,
with its date. A rate changes only what the page shows, and every limit is in dollars.

## The Spending page

The page is `/spending`.

- **Paid tools** come first. Each has its name, a bar of today's use against the allowance, this
  month's total, and the allowance in a field with **No limit** and **Save**. A tool with none left
  says when it works again.
- **Models** follow, by provider, each model with today and this month. A line says that these are
  list prices, and that a plan costs what you pay for the plan.
- **Also show in** sets the currency. Each figure then reads "$14.10, about €12.97", with the date
  of the rate.

The page opens with one read, and reads again when a charge or a setting changes.

## When something arrives in the middle

A drawing costs 40 cents, and 50 cents of the day's allowance are left.

1. **Two are asked for at once.** Both pass `check`. The first charges, and the second is refused in
   its own commit.
2. **A card waits past midnight.** Nothing is charged until you approve, so it counts in the new
   day.
3. **You pause, then stop the task.** The charge stands while the send waits. Stopping ends the send
   before it left, which gives the 40 cents back.
4. **nixie crashes while the service draws.** The drawing fails, says that it may have gone, and
   keeps its charge.
5. **You raise the allowance.** The next call goes. Nothing that was refused starts by itself.
6. **You restore a backup.** The totals go back to the copy, so that day can spend more than you
   set. The provider's cap still holds.

## How it's built

Nothing is built yet. The prices, the hook for each request and settings are.

1. The port, the charges and their tables. The first paid feature needs only this step.
2. The three operations and the page's paid tools.
3. The models option, `recordRequest` and the page's models.
4. The rate's adapter and worker, and the currency.

Carry these v1 tests across:

- `modules/budgets/src/charge/`: `charge-budgets-in-transaction.test.ts`,
  `check-budget-room.test.ts`, `credit-budget-charges-in-transaction.test.ts` and
  `pick-charge-refusal.test.ts`
- `modules/budgets/src/ledger/to-micros-up.test.ts`
- `modules/budgets/src/read/read-budget-statuses.test.ts`
- `adapters/rates-frankfurter/src/build-frankfurter-rates.test.ts`
- `apps/web/src/spend/format-spend-amount.test.ts`

New tests cover two charges for the last of the room, a charge on each side of midnight, a repeated
key, and a zone that can't be read.

With `bun verify`, add a map for spending. Set an allowance to 0 and see the assistant's search
refused with the day it works again. Raise it and see the search go. Send a message and see its cost
under the model.
