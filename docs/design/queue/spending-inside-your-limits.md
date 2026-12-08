# Spending inside your limits

- **Status:** agreed
- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md)
- **Work items:** [spending inside your limits](https://linear.app/zgeoff/issue/GEO-2973)

nixie pays with an unlocked card whenever your rules allow the purchase, with no approval card and
no tap. Your bank's limit on the card caps the spending, so nixie drops its own card budgets and
lifts. The card form drops the payment frames field too: the guest fills the merchant's page and the
frames that page embeds directly, and tells the broker which frames it picked. The wallet page shows
what nixie spent, where, and why.

Build from this design and from the [wallet](../../architecture/connectors/wallet.md),
[vault](../../architecture/connectors/vault.md) and
[decision point](../../architecture/policy/decision-point.md) docs, which describe what is built.

## Shape

```mermaid
flowchart LR
  model[assistant] -->|"wallet.pay"| prepare[prepare reads card, origin and total]
  prepare --> point[decision point]
  point -->|"a rule allows"| queue[action queue]
  queue --> broker[payment broker]
  broker -->|"fill frame"| guest[browser guest]
  guest -->|"page and its direct frames"| page[checkout]
  guest -->|"picked frame origins"| broker
  broker --> record[(purchase records)]
  record --> view[wallet page]
```

## Contracts

Every amount named `charged` or `spent` is an estimate in US dollars, as a decimal string: the
page's total at the day's reference rate, plus `conversion_margin` for a page in another currency,
as `charged` is today. With no page total, the estimate uses the declared amount. When the rate
source has no rate, `charged` is null and the purchase goes ahead. Every `pageTotal` carries the
checkout's own currency code.

### The decision point and rules

```ts
// policy module
export const alwaysAskEffects: ReadonlySet<string> = new Set([
  'account_origin',
  'policy_widen',
  'budget_raise',
  'install_package',
]); // `spend` leaves the set
```

```yaml
# the starter rules: a new rule
allow-spending:
  outcome: allow
  tools: [wallet.pay]
  destinations: ['*'] # a merchant the rule names needs no place entry, so no purchase asks about it
  note: Your bank's limit on each card caps the spending.
```

A rule you wrote to cap each purchase stops allowing anything, so it never allows more than it did.
No purchase asks just because it spends, so the `lift` field goes from the rule format, and the
ledger stops charging spend:

- An allow rule that holds `lift` matches nothing, with a warning, wherever it comes from: the
  definitions, the rule store, a mandate or a proposed rule. A new mandate or a rule edit that sends
  `lift` is refused with the parser's fault.
- A budget file with `counts: spend` is skipped with a warning, so it never shows as 0 forever.
- The parser drops a rule that holds `lift` before it normalizes the rule, so no path, such as a
  missing card budget, turns it into a plain allow.
- A rule edit that removes `lift` from an allow rule counts as a widening, and asks.
- A decision recorded under a lift still parses. Its replay compares against the recorded outcome,
  because today's policy can't rebuild it, and reports it as a lift decision.

The consent checker never allows a `wallet.pay`: a purchase needs a rule that allows it, or your
answer on an approval card.

### Paying

```ts
const result = await tools.call('wallet.pay', {
  tab: 't3',
  amount: { value: '42.50', currency: 'AUD' },
  item: 'Replacement kettle',
  submit: 'e12',
});
// → { status: 'paid', purchase: 'p7k2m9', merchant: 'shop.example',
//     pageTotal: '42.50 AUD', charged: '28.31' }
//   or { refused: 'TOTAL_MISMATCH', pageTotal: '47.50 AUD' }
```

```ts
// wallet module: the prepared call of `wallet.pay`
interface PreparedPay {
  // …existing fields
  alwaysAsk: boolean; // true for a locked card: it asks even when a rule allows, because only a tap opens its key
  // `canLift` and `liftBudget` go
}
```

```ts
// wallet module: purchase.submitting and purchase.recorded
interface PurchaseFields {
  // …existing fields
  pageTotal: string | null; // the total the guest read last, at the click; null when it never found one
  charged: string | null; // null when the rate source had no rate
  // from the action's task ID; null on a record written before this change
  origin: { kind: 'conversation' } | { kind: 'task'; task: string } | null;
  allowedBy: AllowedBy; // replaces `approval`; read from the decision the queue stored for the action
}

type AllowedBy =
  | { kind: 'rule'; rule: string; revision: number }
  | { kind: 'approval'; approval: string }
  | { kind: 'lift' }; // only a record written before this change, whose `approval` was `lift`
```

### The fill

```ts
// libs/wire: the fill and inspect requests lose `frameOrigins`, which a password fill always sent empty.
// A password fill still fills the top frame's origin alone.

// libs/wire: a new ask from the guest, once per card fill, after it picks its fields.
// The guest types nothing until the broker answers.
interface CardFramesPicked {
  kind: 'card_frames_picked';
  fill: string; // the fill's ID
  origins: string[]; // the origin of each frame that holds a picked card field, the top frame's included
}

// guests/computer: what the guest reads for each frame
interface FrameFields {
  // …existing fields
  parentFrameIndex: number | null; // null for the top frame
}
```

### The card

```ts
// libs/contract: vault.add with kind 'card'
type CardAdd = {
  kind: 'card';
  label: string;
  secret: { number: string; expiry: string; code: string };
  group?: string;
  // `currency`, `frameOrigins` and `monthlyBudget` go, from `vault.update` too, and so does
  // `BAD_BUDGET`. `cardCharge` goes from the result and the records, because it only guessed.
  // A request that still sends either is refused as an unknown field, so the change is breaking.
};
```

The migration drops the card limits, which the bank's limit replaces. Every purchase stays in the
purchase records.

```text
vault_entries (libs/db, a new migration)
  frame_origins   dropped
  budget          dropped
    currency        dropped
wallet_purchases
  charged_micros  becomes nullable

wallet_budgets    dropped
```

### The spending view

```ts
const month = await nixie.client.wallet.spending({ month: '2026-12' });
// → {
//     cards: [{ shortID: 'c4', label: 'Revolut', spent: '212.40' }],
//     merchants: [{ merchant: 'shop.example', spent: '28.31', purchases: 1 }],
//   }

await nixie.client.wallet.markNotCharged({ purchase: 'p7k2m9' }); // an unconfirmed purchase your bank never charged

const page = await nixie.client.wallet.purchases({ before: null }); // `before` is a purchase's short ID
// → {
//     purchases: [{
//       shortID: 'p7k2m9', at: '2026-12-08T10:42:00Z', // when the purchase was submitted
//       merchant: 'shop.example', status: 'paid', // or 'unconfirmed' when nixie couldn't tell
//       item: 'Replacement kettle', charged: '28.31', pageTotal: '42.50 AUD',
//       card: 'c4', repeats: null, // `card` is null for a card the vault forgot
//       allowedBy: { kind: 'rule', rule: 'allow-spending', revision: 1 },
//       origin: { kind: 'task', task: 'k2' },
//     }],
//     next: null,
//   }
```

```ts
// libs/contract: the wallet contract
type Spending = {
  // every card the vault holds, 0.00 included, then one row with a null short ID for forgotten cards
  cards: { shortID: string | null; label: string; spent: string }[];
  merchants: { merchant: string; spent: string; purchases: number }[]; // highest `spent` first
  unpriced: number; // purchases this month with a null `charged`, which no `spent` counts
};
```

The web client shows both on a wallet page at `/wallet`: this month's total for each card, the
merchants, and the purchases, newest first. A purchase from a task links to the task, and one from
the conversation links to the conversation. A purchase with no page total shows "no total found",
and an unconfirmed one says the money may have left, with a button to mark it as never charged. The
page reminds you that your bank's limit on each card caps the spending.

## Constraints

- A `wallet.pay` that an allow rule matches runs with no approval card and no passkey, unless the
  card is locked.
- A `wallet.pay` on a locked card always asks, even when a rule allows it, and its answer takes a
  fresh tap.
- A purchase that repeats takes no tap of its own. The rules decide it like a one-off purchase, and
  on a locked card it takes the lock's tap like any purchase.
- When the page's total differs from the declared amount or names another currency, `prepare`
  refuses with `TOTAL_MISMATCH` and the page's total, before the decision point.
- The guest compares the declared amount with the total it can read at the click, as well as at
  `prepare`. A total that appears or changes by the click cancels the click with `TOTAL_CHANGED`.
- When the guest finds no total at `prepare` or at the click, the purchase goes ahead on the
  declared amount, and the record's `pageTotal` is null.
- The checkout's top frame and every frame the guest types into use HTTPS. Any other refuses with
  `NO_CARD_FIELD`.
- The guest fills a card part only into a visible, enabled input in the top frame or in a frame
  whose parent is the top frame.
- A card field in a frame nested deeper refuses the whole fill with `NO_CARD_FIELD`, and the guest
  types nothing.
- When 2 visible fields name the same card part, the fill refuses with `NO_CARD_FIELD`, and the
  guest types nothing.
- The card's form posts to the top frame's origin, to the origin of the frame it sits in, or to
  none. Any other target refuses with `CROSS_ORIGIN_SUBMIT`.
- The guest asks `card_frames_picked` and waits for the answer before it types the first card part.
  The guest picks origins only from the frames it may fill under the constraint above.
- Reading the card's lock is the broker's last step before it answers `card_frames_picked`, and a
  card locked since the decision cancels the fill before anything is typed.
- The guest types each card part into the same frame it picked the field in. A frame that navigated
  or went away since the pick cancels the fill with `STALE_ELEMENT`.
- The scan passes the card number and code only in a request that comes from the merchant's page or
  a picked frame: its `Origin` header is the top frame's origin or a picked origin, or it has no
  `Origin` header and goes to the top frame's origin.
- The picked origins stay allowed until the fill's call returns, the wait for a bank's check
  included. After that, the scan refuses every request that holds the card.
- A bank's check is a large frame whose origin is neither the top frame's nor a picked origin.
- Once the guest has typed any card part, every refusal ends the attempt as an unconfirmed purchase,
  because the page may have submitted on its own. The broker writes `purchase.submitting` before the
  first card part is typed, with the total read at `prepare`. An unconfirmed purchase takes its `at`
  and its `pageTotal` from that record.
- Every outcome of a `wallet.pay` that nixie can't tell, such as a crash after the submitting
  record, ends as an unconfirmed purchase and asks you nothing. It counts in `spent` until you mark
  it as never charged.
- `wallet.read` returns each card's `spent` for the month in place of `liftBudget`, `liftSpent`,
  `left` and `approvedSpent`, and no longer lists lifts.
- `wallet.budget_set` records and `purchase.recorded` records already in the log replay with no
  error. A budget record changes nothing.

## Decisions

- **The rules are the consent.** A rule that allows a purchase decides what nixie may buy. Keeping
  the card from outsiders is nixie's own job: the merchant's page and the frames it embeds directly
  are where the card belongs, and nixie refuses anywhere else without asking you.
  [0059](../../decisions/0059-the-rules-are-the-consent.md)

## Designer's calls and assumptions

- **Purchases that repeat follow the rules.** The bank's limit counts every monthly charge, so a
  subscription fits under the same cap. You can still write a rule that asks for them, with a check
  on `repeats`.
- **The card keeps no currency.** nixie could only guess the charge in the card's own currency, and
  the bank's app shows the real one. Dropping it leaves the card form with the card and its group.
- **A total that differs refuses, and asks nothing.** The model declared a price the page doesn't
  show, so it reads the page again and declares the right one.
- **A missing total goes ahead.** Some checkouts show no total the guest can read, and refusing
  would block them. The bank's limit caps a wrong amount.
- **The guest reports the frames it picked.** Only the guest knows which frames hold the card
  fields, and the scan runs in the broker. Moving the scan into the guest would put it beside the
  page it guards.
- **Assumes a seed from the definitions in force parses the rule files again, so a lift that an
  earlier seed stripped, because its card's budget was gone, is still in the text.**
  `run-in-force-seed` passes the stored definitions to the seed. Before building the parser change,
  the builder checks that those are the files and not parsed rules. When they are parsed rules, the
  migration also drops every stored allow rule that reaches `wallet.pay` and that a seed stripped of
  its lift.
- **A lift on an allow rule fails closed.** Skipping the rule keeps the seed working for a
  definitions repo written for the old format, and never widens what a rule allowed.
- **Assumes the card fields of common payment providers sit in a frame whose parent is the top
  frame, and that their requests carry the frame's origin in `Origin`.** The Fetch standard sets
  `Origin` on every POST and every CORS request. Before building the fill and the scan, the builder
  pays with a test card on the public test checkouts of 3 providers that embed card fields in a
  frame, such as Stripe, Adyen and Braintree, and checks both facts in each. The builder runs the
  check in a nixie computer guest, asks the owner for a test account where a provider needs one, and
  puts the results in the PR description. When a provider fails either fact, the builder stops and
  brings the result to the owner.

## Accepted risks

- **nixie buys something you didn't want, under a rule that allows it.** It reaches you. You see it
  on the wallet page and in your bank's app, and you return the item or dispute the charge, then
  narrow the rule.
- **A merchant's page embeds a hostile frame, and the card goes into it.** It reaches you through
  charges on the card. You see them in your bank's app, and you freeze the card there. The
  merchant's own page could take the number without a frame, so a list of frames would stop nothing
  more.
- **A card has no limit at the bank.** Nothing caps its spending. The card form and the wallet page
  tell you to set one at your bank.
- **A page charges more than it showed, or shows no total.** It reaches you through the card. The
  bank's limit caps it, and the purchase record shows the declared amount and "no total found".
- **The merchant's page or a payment frame forwards the card to another host, or a redirect carries
  it on.** A payment frame usually sends the card to its provider's own API on a sibling host, so
  the scan checks where a request comes from and lets it go to any host. A check of each destination
  would also stop an accidental redirect to another host, but it would block those payment frames,
  and the merchant could still forward the card from its own server. It reaches you through charges
  on the card, and you freeze the card at your bank.
- **The page sends the expiry alone, or relays the card in a form the scan can't read.** The scan
  looks for the number and the code, which the expiry is useless without. A page that encrypts or
  reshapes the card before it sends it is the merchant's page acting, which you trusted when the
  rule allowed it.
- **You lock a card while nixie is typing it in.** The broker reads the lock last before the guest
  types, so the purchase can finish after a lock made in the moments between that read and the
  click. The rule allowed the purchase when it started, and it shows on the wallet page.
- **A same-origin page that declines the card reads as paid.** The guest calls a purchase paid when
  the page ends on the checkout's origin with no card field. You see the purchase on the wallet page
  and no charge at your bank. The wallet totals count it until you compare them with your bank's
  app.

## Builder decides

- The names of internal functions, files and the migration.
- How the wallet page lays out the totals and the list.
- The wording of the notes about the bank's limit.
- How the broker waits for `card_frames_picked`, and its time limit.

## Out of scope

- A cap on each purchase. A later rule feature can add one, such as a check on `charged`.
- Removing the consent checker. Its own review under 0059 removes it, and until then it never allows
  a purchase.
- Adding `allow-spending` to an existing deployment's definitions. The starter rules apply only at
  the first seed, so the release notes tell you to copy the rule.
- The look of the vault's group picker. A separate issue covers the vault page.
- The other gates in the always-ask set. Each gets its own review against
  [0059](../../decisions/0059-the-rules-are-the-consent.md).
- Reading the bank's own limit or statement. nixie shows only what nixie spent.
