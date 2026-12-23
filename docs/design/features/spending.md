# Spending

nixie shows what it costs and stops what could run away. Each task run has its own limit. Each paid
tool, such as web search, has an allowance for a day and a month. A page shows what each model
provider has cost. Caps at the provider and your bank cover overall spending, as
[the decision on limits](../../decisions/0012-spending-stop.md) says.

Task limits belong to [tasks](tasks.md). This feature owns the allowances and the page.

## Behaviours

| v1                                                                                                                                                                         | v2                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Limits on each task run, which you can raise                                                                                                                               | Kept, in tasks. Built                                                            |
| A task that reaches a limit pauses with its work kept                                                                                                                      | Kept, in tasks. Built                                                            |
| A paid tool has a daily and a monthly allowance: 5 and 50 dollars for web search, 2 and 20 for drawing, 1 and 10 for listening. A file can set others, also for a week     | Changed: you set each on a page in place of a file. Open                         |
| A charge that would pass an allowance stops the call. The assistant hears which allowance and when it starts again, and no figure                                          | Kept, open                                                                       |
| nixie charges a direct paid call before it goes, and credits it when the service refuses without billing. It charges an approved call after, so one can pass the allowance | Changed: every call is charged before it goes. Open                              |
| nixie keeps the charge when it cannot tell whether the service billed                                                                                                      | Kept, open                                                                       |
| A phone call is charged by the minute, and ends when the next minute has no room                                                                                           | Kept, open                                                                       |
| A page of model spending today and this month, by provider                                                                                                                 | Kept, open. The figures come from nixie's own records, because v2 has no gateway |
| Dollar figures also show in a currency you pick. The rate is read once a day, and the last good one stays when the source is silent                                        | Kept, open, marked as approximate                                                |
| A daily and monthly cap on all model spending and on all turns, its stop and its raise                                                                                     | Dropped by the owner. Caps outside nixie do this                                 |
| A gateway that counts and refuses requests, and the reset of its counts                                                                                                    | Dropped by the owner                                                             |
| A purchase is checked against rules on its price                                                                                                                           | Kept, in [rules](rules.md) and the wallet                                        |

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
```

- `check` calls `readRoom` first, so nobody approves a call that has none.
- A send whose outcome is unknown keeps its charge, and so does one that you drop when it may have
  gone through.
- A send that a stop abandons before its first attempt gets its charge back.
- The period is your local day, week from Monday, or month when the charge is made. A credit goes to
  that period.

### Model requests

```ts
agent({
  // …existing options
  onRequestEnded: spending.recordRequest, // NEW: every request, whichever feature's thread made it
});

type RequestSpent = RequestEnded & {
  readonly feature: string;
  readonly threadID: string | null; // null for a request with no thread
  readonly run: SubjectRef | null;
  readonly dollars: number | null; // null when nixie knows no price
};
```

Each feature hears of its own requests today, and a task's limit still uses that. The page needs one
place that hears them all, once each, in the commit that records the request.

### Operations and data

```ts
'spending.read': { fromMs; toMs } // totals by provider, and how many had no price
'spending.allowances': {}
'spending.set-allowance': { tool; day?; week?; month? } // dollars, or null for none; yours only
```

| Event                                  | Clear                                                                  | Sealed |
| -------------------------------------- | ---------------------------------------------------------------------- | ------ |
| `spending.charged`, `spending.settled` | key, tool, period, millionths of a dollar, cause                       | none   |
| `spending.requested`                   | provider, model, feature, work, tokens, millionths of a dollar or null | none   |
| `spending.allowance-set`               | tool, limits                                                           | none   |

The events hold no words, so the totals stay when a task or a message is forgotten.

## What it needs from the core

- **Agent:** one hook for every model request, priced, including a request with no thread.
- **Model providers:** a price for each model. A model with a price of zero that is not free counts
  as having no price.
- **Kernel:** `record` hears of an abandoned send, and whether it may have gone, in the commit that
  ends it. Built.
- **Kernel:** a purchase and a paid call both state `impact.price`, which rules read. Built.

## Open choices

- **Whether past spending gets a page.** Yes, because no decision drops it.
