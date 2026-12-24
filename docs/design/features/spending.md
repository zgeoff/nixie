# Spending

nixie shows what it costs and stops what could run away. Each task run has its own limit. Each paid
tool, such as web search, has an allowance for a day and a month. A page shows what each model
provider has cost. Caps at the provider and your bank cover overall spending, as
[the decision on limits](../../decisions/0012-spending-stop.md) says.

Task limits belong to [tasks](tasks.md). This feature owns the allowances and the page.

## Behaviours

| v1                                                                                                                                                                     | v2                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Limits on each task run, which you can raise                                                                                                                           | Kept, in tasks. Built                                                            |
| A task that reaches a limit pauses with its work kept                                                                                                                  | Kept, in tasks. Built                                                            |
| A paid tool has a daily and a monthly allowance: 5 and 50 dollars for web search, 2 and 20 for drawing, 1 and 10 for listening. A file can set others, also for a week | Changed: you set each on a page in place of a file. Open                         |
| A charge that would pass an allowance stops the call. The assistant hears which allowance and when it starts again, and no figure                                      | Kept, open                                                                       |
| Charges a paid call, and credits it when the service refuses without billing                                                                                           | Changed: every call is charged before it goes. Open                              |
| nixie keeps the charge when it cannot tell whether the service billed                                                                                                  | Kept, open                                                                       |
| You can say that a send whose outcome is unknown did not happen, which gives its charge back                                                                           | Kept, open. The card gets "It did not happen" with this feature                  |
| A phone call is charged by the minute, and ends when the next minute has no room                                                                                       | Kept, open                                                                       |
| A page of model spending today and this month, by provider                                                                                                             | Kept, open. The figures come from nixie's own records, because v2 has no gateway |
| Dollar figures also show in a currency you pick. The rate is read once a day, and the last good one stays when the source is silent                                    | Kept, open, marked as approximate                                                |
| A daily and monthly cap on all model spending and on all turns, its stop and its raise                                                                                 | Dropped by the owner. Caps outside nixie do this                                 |
| A gateway that counts and refuses requests, and the reset of its counts                                                                                                | Dropped by the owner                                                             |
| A purchase is checked against rules on its price                                                                                                                       | Kept, in [rules](rules.md) and the wallet                                        |

A service that has a limit or a prepaid balance of its own gets no allowance here, unless this table
lists it.

## In code

A feature with a paid tool declares the port it needs, and the distribution wires it to spending. No
feature names spending.

```ts
// In the paid feature.
export interface PaidPort {
  readonly readRoom: WiredReadPort<[charge: Omit<Charge, 'key' | 'cause'>], Charged>;
  readonly charge: WiredPort<[charge: Charge], Charged>;
  readonly settle: WiredPort<[key: string, billed: number | 'nothing' | 'unknown'], void>;
}

interface Charge {
  readonly key: string; // the action's ID, or the call and its minute; the same key charges once
  readonly tool: string;
  readonly dollars: number;
  readonly cause: readonly SubjectRef[];
}

// left is for the page. The refusal the assistant reads names the tool, the period and its restart.
type Charged =
  | { kind: 'charged' }
  | { kind: 'no-room'; left: number; period: 'day' | 'week' | 'month'; resetsOn: string };
```

```ts
// In spending. Each port names the event it writes, so a paid read can call it and stay a read.
export const paid = {
  readRoom: kit.readPort(readRoomLeft),
  charge: kit.port(writeCharge, { recordsUse: ['spending.charged'] }),
  settle: kit.port(writeSettled, { recordsUse: ['spending.settled'] }),
};
```

```ts
// web.search: charge in the commit that queues the send, and settle in the commit that ends it.
apply: async (tx, input) => {
  const charged = await options.paid.charge(tx.wired, {
    key: tx.action.id, tool: 'web.search', dollars: PRICE, cause: tx.action.cause,
  });

  return charged.kind === 'charged' ? tx.send({ key: tx.action.id, query: input.query }) : refuse(charged);
},
send: {
  record: async (tx, intent, outcome) => {
    await options.paid.settle(tx.wired, intent.key, toBilled(outcome));
  },
},

// done gives the price. Any other ending with mayHaveGone gives 'unknown', which keeps the charge.
// One without it gives 'nothing', which credits the charge.
function toBilled(outcome: Outcome<Hits>): number | 'nothing' | 'unknown';
```

- `check` calls `readRoom` first, so nobody approves a call that has none.
- No result carries a cost, so the model never sees one.
- The period is your local day, week from Monday, or month when the charge is made, by `readZone`. A
  credit goes to that period.
- A phone call charges each minute from its own step, under the call and the minute. With no room
  for the next minute, the call ends.

### Model requests

```ts
// The distribution, on the agent. The hook hears every request once: a turn, a summary and an ask.
onRequestPriced: async (wired, end) => {
  await models.noteRequestEnded(wired, end);
  await spending.recordRequest(wired, end, models.findPrice(end, end.usage)); // dollars, or null
},
```

`end` is the agent's `PricedRequest`. It names the provider, the model, the feature, the task run
and the `purpose`. An ask has `purpose: 'ask'` and a null thread. A request with no known price is
counted apart, and the total then says "at least". A task's own limit uses the hook of the tasks
feature, so it works without spending.

### Operations and data

```ts
'spending.read': { fromMs; toMs } // totals by provider, and how many had no price
'spending.allowances': {}
'spending.set-allowance': { tool; day?; week?; month? } // dollars, or null for none; yours only
'spending.set-shown-currency': { currency } // or null; yours only
```

| Event                                  | Clear                                                                     | Sealed |
| -------------------------------------- | ------------------------------------------------------------------------- | ------ |
| `spending.charged`, `spending.settled` | key, tool, period, millionths of a dollar, cause                          | none   |
| `spending.requested`                   | provider, model, feature, purpose, tokens, millionths of a dollar or null | none   |
| `spending.allowance-set`               | tool, limits                                                              | none   |
| `spending.rate-read`                   | currency, rate, day                                                       | none   |

The events hold no words, so the totals stay when a task or a message is forgotten. The worker
`spending.read-rate` names the rate's source in its `reaches`, and reads the rate once a day.

## One drawing, with everything in the middle

A drawing costs 40 cents, and 50 cents of the day's allowance are left.

1. **Two are asked at once.** Both pass `check`. The first `apply` charges, and the second finds no
   room in its own commit and is refused.
2. **A card that waits past midnight.** Nothing is charged until you approve, so the charge goes to
   the new day.
3. **A pause, then a stop.** The charge stands while the send waits. The stop abandons the send
   before any attempt, and `record` credits the 40 cents.
4. **A crash during the attempt.** The next start counts the attempt as unknown. The same charge
   covers each further attempt, because the key is the action's.
5. **A service that never answers.** A send that ends as `failed` with `mayHaveGone` keeps its
   charge. When nixie asks you instead, the charge stands until you answer.
6. **A forget while it is out.** The attempt runs to its end. `record` still gets the intent, so it
   settles the charge.
7. **A restore.** The totals go back to the copy, so the day can allow more than you set. The
   provider's own cap still holds.

## Core designs it uses

- [Sends](../core/sends.md): `record` hears every ending, with `mayHaveGone`.
- [Asks and reads](../../architecture/asks-and-reads.md): `onRequestPriced`.
- [Model providers](../core/model-providers.md): `findPrice` and `noteRequestEnded`.
- [Background network](../core/background-network.md): `reaches`, for the daily rate.
- [Kernel actions](../../architecture/actions.md): `impact.price`, which [rules](../core/rules.md)
  read for one action. No rule adds prices up.

## Open choices

- **Whether past spending gets a page.** Yes, because no decision drops it.
