# Spending

## What you get

Each tool that costs money for every use, such as web search, has an allowance for the day and the
month. When one is used up, nixie stops using that tool until the next period, or until you raise
the allowance. You change one in a few seconds, on the Spending page.

The same page shows what each model has cost you today and this month, so you can see where the
money goes without opening each provider's site. The figures can show in your own currency too.

nixie sets no limit on the total. The caps at your providers and your bank do that, as
[decision 0012](../../decisions/0012-spending-stop.md) says. A task's own limit belongs to
[tasks](tasks.md).

## The whole feature in code

```ts
await you.act('spending.read', {}); // → the whole page, under "The four operations"
await you.act('spending.set-allowance', { tool: 'web.search', period: 'day', dollars: 12 });
await you.act('spending.list-charges', { tool: 'web.search', period: 'day' });
await you.act('spending.show-in', { currency: 'EUR' }); // or null, for dollars alone

// A paid feature charges in the commit that queues its send
const room = await options.paid.charge(tx.wired, { key: tx.action.id, dollars: 0.4 });
// → { kind: 'room' }, or { kind: 'no-room', period: 'day', resetsOn: '2026-11-04' }
```

## What changes from v1, and why

- **You set an allowance on a page.** v1 reads it from a file on the host, and a higher one waits
  until you approve it.
- **The model figures come from nixie's own records.** v1 reads them from its model gateway, and v2
  has no gateway.
- **The page shows paid tools beside models.** v1 shows tools only through a command on the host.
- **A second currency needs the wallet.** nixie shows your costs in another currency with the rate
  that the [wallet](wallet.md) already keeps. In an app with no wallet, you see dollars alone.
- **You lose the answer that gives a charge back.** In v1 the card of an
  [unknown outcome](../core/sends.md) has **It did not happen**. The four paid tools never raise
  that card, because each ends as failed when no answer comes.

Everything else stays as in v1. Five things are easy to miss: a charge may use up an allowance
exactly, a call that may have been billed keeps its charge, a credit goes back to the periods it
came from, the last good exchange rate stays when its source is silent, and the assistant never
reads a dollar figure from this feature.

## What shouldn't come along

- **The caps on all model spending and on all turns, with their stop and their raise.** Your
  provider's cap does this job.
- **The reset of a model's count.** It let work go on after a cap, and nothing stops at that count
  now.

## A choice only you can make

**Do paid tools keep an allowance in nixie, and does raising one take a passkey tap?** My pick is an
allowance for the day and the month, as in v1, and no tap. Only you can raise one, and your
provider's cap still holds.

- **The day alone** lets search reach 150 dollars in a month.
- **No allowance** leaves a runaway search to the provider's cap. This page then only shows costs,
  and web search, images, recordings and calls no longer wait for it.
- **With a tap,** nobody at your unlocked browser can raise an allowance.

In v1 you raise one in a file on the host, and then approve the change.

## The wiring

```ts
// modules/spending, built
const spending = createSpending({
  // The paid tools of this app, and the dollars each starts with. A week can be set too
  allowances: {
    'web.search': { label: 'Web search', day: 5, month: 50 },
    'images.draw': { label: 'Drawing', day: 2, month: 20 },
    'recordings.ask': { label: 'Listening to recordings', day: 1, month: 10 },
    'calls.minute': { label: 'Calls', day: 5, month: 50 },
  },
  findPrice: modelChoice.findPrice, // built: what a model request cost, or null
  readZone, // built: your day starts at midnight in this zone
  readRate: wallet.readRate, // the day's rate of a currency. Left out in an app with no wallet
});

// The app hands the port to each paid feature
createImages({ paid: spending.paidFor('images.draw') /* … */ }); // a name from the list above

// The app also passes each priced model request on
modelChoice.buildAgentModel({
  // …existing options
  onRequestPriced: spending.recordRequest, // from models, called after its own write
});

// The capabilities table. The assistant has none of these.
'spending.read': ['you', 'host'], // host: nixie spending, which prints it as JSON
'spending.list-charges': ['you', 'host'], // nixie spending --charges web.search --period month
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
  key: string; // the action's ID, or a call and its minute. A tool charges one key once
  dollars: number;
}

type Room =
  | { kind: 'room' }
  // '2026-11-04', or null when no new day starts the tool again
  | { kind: 'no-room'; period: 'day' | 'week' | 'month'; resetsOn: string | null };
```

## The four operations

**`spending.read`** is a read.

```ts
{
  day: '2026-11-03',
  tools: [
    {
      tool: 'web.search',
      label: 'Web search',
      allowances: { day: 5, week: null, month: 50 },
      used: { day: 1.2, week: 4.4, month: 9 },
      // { period: 'day', resetsOn: '2026-11-04', isAfterLoss: false } once a period has no room.
      // isAfterLoss: it waits because nixie can't read a charge
      full: null,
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
  // The second currency. null in an app with no wallet
  shown: {
    currency: 'EUR', // or null, for dollars alone
    rate: { dollars: '1.084', date: '2026-11-03' }, // dollars for one euro. null with no rate
  },
  lostThrough: null, // '2026-11-07' while an allowance waits after a charge that nixie can't read
  issues: [], // a sentence for each thing that nixie can't read, such as a damaged allowance
}
```

**`spending.set-allowance`** takes a tool, a period and its dollars, 0 or more, or null for no
limit.

- 0 turns the tool's paid use off. On the page, **No limit** is a box of its own, so nobody types 0
  to mean no limit.
- A lower allowance than the period's use stops the next call, and takes back nothing.
- A tool that isn't in the app's list is refused, with the names that are.
- It changes data and doesn't widen access. It is your own action, so it raises no card.
- Its record names the tool and the period, and keeps the dollars private, because the assistant can
  read what you did in [Activity](activity.md).
- The dollars are rounded up to a millionth once, as a charge is, and that number is kept, shown and
  held to. So no amount but 0 turns the tool off.

**`spending.list-charges`** takes a tool and a period, and returns the charges of the day, week or
month that runs now, oldest first: `{ charges: [{ key, dollars, atMs, isCredited }], isCut }`. The
key names the action, or the call and its minute. It gives the newest 200, and `isCut` says that
there are more.

**`spending.show-in`** takes a currency of three letters, or null. When the wallet has no rate for
it, the page shows dollars alone and says why. An app with no wallet refuses it.

On the host, two commands ask the running nixie, and each prints its answer as one line of JSON:

```sh
nixie spending # runs spending.read
nixie spending --charges web.search --period month # runs spending.list-charges, for the day by default
```

They take the place of v1's `budgets list` and `budgets ledger`, and use the same call as the other
[host commands](deployment.md).

## Charging

- Money is a whole number of millionths of a dollar, rounded up.
- `charge` refuses when a period's charges and this one together pass its allowance. Every period
  needs room, or nothing is charged. It reads and writes in one commit, so two calls can't both take
  the last of the room.
- When more than one period is full, the refusal names the one that ends last, because the tool
  works again only then.
- When the charge alone is more than an allowance, such as one of 0, no new period helps. `resetsOn`
  is then `null`.
- When nixie can't read an allowance that you set, or can't read every charge, there is no room, and
  the page says why. Falling back to the app's list could raise an allowance that you lowered. Set
  an allowance again to go on. The other tools then start from the app's list, and the page shows
  those amounts before you save.
- nixie reads the charges again at its next start. A charge whose record is damaged stays unread at
  every start. To go on without it, save an allowance. nixie then keeps the latest date that any
  zone has at that moment and adds 2 days, in case the clock is a little wrong. Each allowance
  counts from its first new day, week or month after that date, and waits until then. So the lost
  charge never lets a tool past an allowance. A tool with an allowance for the month can wait more
  than a month. One with no limit doesn't wait, so choose **No limit** for the month to use it
  sooner.
- Once you have gone on past a damaged record of the charges or the allowances, nixie doesn't notice
  a second one of the same kind. Once a start reads them all again, the next charge or save ends
  this, and a new loss stops the tools again.
- The day is the date in your zone when the charge is made. When the zone can't be read, it is the
  date in UTC, so a fault never lets a call go free. A week starts on Monday.
- A tool's day never goes back past its newest charge. When you fly west, or write from a device in
  another zone, the day it already used stays used. A newest charge more than 2 days ahead came from
  a wrong clock, and doesn't count for this.
- A wrong clock can give an allowance once more for each day that it shows. While the host's clock
  is set back or ahead by more than 2 days, the tools count in the day that the clock shows. When
  the clock is right again, they count in the real day, with what it already used.
- A key that was charged already returns `room` and charges nothing. So a send that tries again has
  one charge.
- A key belongs to its tool, so one paid feature never rides on the charge of another.
- A credit lowers the day, the week and the month that the charge was made in. A second credit does
  nothing.
- A key whose charge was given back is charged again, and needs room again. Otherwise the second use
  would be free.
- `mayBeBilled` is false only when the service said that it didn't bill, or nothing was sent. The
  paid feature decides, because it knows its service. A service that says so and bills anyway gets
  past the allowance, as in v1. The provider's cap still holds.
- A paid read stays a read, because `charge` and `settle` name the events they write with
  `recordsUse`.
- A call charges each minute before the minute starts. With no room, the [call](calls.md) ends.
- The app picks the tool's name, and the compiler refuses one that isn't in its list. So no paid
  feature can name the wrong allowance.

The assistant reads the tool, the period and the day it works again, such as "Web search has stopped
until 4 November, because of its allowance for the day. The Spending page says more." That holds
when the allowance is used up, and also when it waits after a lost charge, so the refusal needs no
field for the reason. With no such day, it reads "Web search has stopped, and a new day won't start
it again. The Spending page says why and what to do." It reads no figure, so it doesn't hold back
while there is room. The words belong to the paid feature's refusal. A date in another year has its
year too, such as "1 January 2027", here and on the page. The year is the one in your time zone, so
a paid feature reads your day for it.

You see the same sentence above the conversation, as in v1, until a later call ends some other way.
Every paid feature refuses with `kind: 'no-room'`, and the conversation's part of the client looks
for that kind in the last call that ended. It finds the call in the transcript, and reads the
refusal with `kernel.result`.

A paid tool's price doesn't count toward a task's own dollar limit. As in v1, that limit counts
model requests alone.

## Model requests

`recordRequest` hears each request once as it ends: a turn, a summary and a small question alike.

- The dollars come from `findPrice(wired, { provider, model }, usage)`, at the model's listed price.
  On a plan you pay up front, the figure is what the same work would have cost.
- A request that the provider refused costs 0. One that reported no use, or whose model has no
  price, counts as unpriced. So does one whose reported use would cost over a million dollars.
- A total with unpriced requests reads "at least".
- When `recordRequest` throws, models catches it and logs it. The turn goes on, the figure misses
  that request, and what models wrote about a refused key stands.

## What is stored

| Event                       | Clear                                                 | Sealed     |
| --------------------------- | ----------------------------------------------------- | ---------- |
| `spending.charged`          | key, tool, date, millionths of a dollar               |            |
| `spending.credited`         | key, tool                                             |            |
| `spending.requested`        | date, provider, model, millionths of a dollar or null |            |
| `spending.settings-changed` | which settings                                        | the values |

The allowances and the currency are settings, kept with `settingsFor`. An allowance that you never
set follows the app's list.

The tables are `spending_charges`, by tool and key, and `spending_requests`, one row for each date,
provider and model. Both are built again from the events. No event holds your words, so forgetting a
message or a task changes no figure.

Spending keeps no rate. It asks the wallet's port each time the page is read. A rate changes only
what the page shows, and every limit is in dollars.

## The Spending page

The page is `/spending`.

- **Paid tools** come first. Each has its name, a bar of the use against each allowance, and each
  allowance in a field with **No limit** and **Save**. Its charges open under it. A tool with none
  left says when it works again. When no new day helps, the page says why and what to do:

  | Why the tool stopped                  | What the page tells you to do                                                                        |
  | ------------------------------------- | ---------------------------------------------------------------------------------------------------- |
  | One charge is more than an allowance  | Raise that allowance                                                                                 |
  | nixie can't read an allowance you set | Set one again. The others then go back to the app's list                                             |
  | nixie can't read every charge         | Restart nixie. When that doesn't help, save an allowance again. The tools then wait for a new period |

- **Models** follow, by provider, each model with today and this month. A line says that these are
  list prices, and that a plan costs what you pay for the plan.
- **Also show in** sets the currency. Each figure then reads "$14.10, about €13.01", with the date
  of the rate. An app with no wallet leaves this field out.

The page opens with one read, and reads again when a charge or a setting changes.

## What comes across from v1

The import turns each v1 budget of a paid tool into its allowance, through `spending.set-allowance`
as you. When two budgets count the same tool and period, the lower one comes across. For a period
that v1 didn't limit, the tool keeps the allowance that the app starts it with. When v1 has a budget
on all model spending, the report tells you to set it at your provider. What v1 charged stays
behind, so each period starts from nothing.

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
6. **You restore a backup.** The totals go back to the copy, so each period can spend more than you
   set. The provider's cap still holds.

## How it's built

Steps 1 to 3 are built. The operation and the field of step 4 are built too, and wait for the
wallet's rates.

1. The port, the charges and their tables. The first paid feature needs only this step.
2. The four operations, the host's commands, the page's paid tools, and the notice above the
   conversation, in `apps/web/src/features/conversation/`.
3. The models option, `recordRequest` and the page's models.
4. The second currency, once the wallet has its rates.

Carry these v1 tests across:

- `modules/budgets/src/charge/`: `charge-budgets-in-transaction.test.ts`,
  `check-budget-room.test.ts`, `credit-budget-charges-in-transaction.test.ts` and
  `pick-charge-refusal.test.ts`
- `modules/budgets/src/ledger/to-micros-up.test.ts`
- `modules/budgets/src/read/read-budget-statuses.test.ts`
- `apps/web/src/spend/format-spend-amount.test.ts`
- `apps/web/src/components/budget-notice.test.tsx`
- `apps/server/src/budget/create-budget-commands.test.ts`

The tests cover two charges at once, a charge on each side of midnight, a repeated key, a zone that
can't be read, and a throw in `recordRequest` that leaves the note of a refused key.

With `bun verify`, use up the day's allowance, and see the assistant's search refused with the day
it works again. Set it to 0, and see the search stop, with the words that send you to the Spending
page. Raise it and see the search go. Send a message and see its cost under the model.
