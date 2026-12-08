# Spending inside your limits

- **Status:** draft
- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md)
- **Work items:** [spending inside your limits](https://linear.app/zgeoff/issue/GEO-2973)

nixie pays with a card whenever your rules allow the purchase, with no approval card and no tap.
Your bank's limit on the card caps the spending, so nixie drops its own card budgets, and the card
form asks for the card and its group alone. The wallet page shows what nixie spent, where, and why.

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
  broker --> record[(purchase records)]
  record --> view[wallet page]
```

## Contracts

### The decision point

```ts
// policy module: always-ask-effects
export const alwaysAskEffects = [
  'account_origin',
  'policy_widen',
  'budget_raise',
  'install_package',
] as const;
// `spend` leaves the set. A `wallet.pay` goes through stages 5 to 9 like any other call.
```

A lift stays as an option for a rule that wants a cap on each purchase. Its `budget` names a budget
that a definitions file defines, because the wallet fills no budgets any more.

### The starter rule

```yaml
# deploy/compose/definitions/rules/starter.yaml
allow-spending:
  outcome: allow
  tools: [wallet.pay]
  destinations: ['*'] # names every site, so stage 5 gives each merchant the `rule` permission
  note: Your bank's limit on each card caps the spending.
```

### Paying

```ts
const result = await tools.call('wallet.pay', {
  tab: 't3',
  amount: { value: '42.50', currency: 'AUD' },
  item: 'Replacement kettle',
  submit: 'e12',
});
// → { status: 'paid', purchase: 'p7k2m9', merchant: 'shop.example', pageTotal: '42.50 AUD', charged: '28.31' }
//   or { refused: 'TOTAL_MISMATCH', pageTotal: '47.50 AUD' }
```

```ts
// wallet module: the prepared call of `wallet.pay`
interface PreparedPay {
  // …existing fields
  alwaysAsk: boolean; // true only for a locked card, because only the user's tap opens its key
  // `canLift` and `liftBudget` go
}
```

```ts
// wallet module: purchase.recorded
interface PurchaseRecorded {
  // …existing fields
  allowedBy: { rule: string; revision: number } | { approval: string }; // replaces `approval`
}
```

### The card

```ts
// libs/contract: vault.add with kind 'card'
type CardAdd = {
  kind: 'card';
  label: string;
  currency?: string;
  secret: { number: string; expiry: string; code: string };
  group?: string;
  // `frameOrigins` and `monthlyBudget` go, and so does `BAD_BUDGET`
};
```

```text
vault_entries (libs/db, a new migration)
  frame_origins   dropped
  budget          dropped
wallet_budgets    dropped
```

```ts
// libs/wire: the fill frame of a card
interface CardFill {
  // …existing fields
  // `frameOrigins` goes
}

// guests/computer: what the guest reads for each frame
interface FrameFields {
  // …existing fields
  parentFrameIndex: number | null; // null for the top frame
}
```

### The spending view

```ts
const month = await nixie.client.wallet.spending({ month: '2026-12' });
// → {
//     cards: [{ shortID: 'c4', label: 'Revolut', spent: '212.40' }],
//     merchants: [{ merchant: 'shop.example', spent: '28.31', purchases: 1 }],
//   }

const page = await nixie.client.wallet.purchases({ before: null });
// → {
//     purchases: [{
//       shortID: 'p7k2m9', at: '2026-12-08T10:42:00Z', merchant: 'shop.example',
//       item: 'Replacement kettle', charged: '28.31', pageTotal: '42.50 AUD',
//       card: 'c4', repeats: null,
//       allowedBy: { rule: 'allow-spending' },
//       origin: { kind: 'conversation', turn: 'u81' }, // or { kind: 'task', task: 'k2' }
//     }],
//     next: null,
//   }
```

```ts
// libs/contract: wallet contract. Amounts are US dollars as decimal strings, like `charged`.
type Spending = {
  cards: { shortID: string; label: string; spent: string }[]; // every card the vault holds, 0.00 included
  merchants: { merchant: string; spent: string; purchases: number }[]; // highest `spent` first
};
```

The web client shows both on a wallet page at `/wallet`: this month's total for each card, the
merchants, and the purchases, newest first. A purchase links to the conversation turn or the task
that made it.

## Constraints

- A `wallet.pay` that an allow rule matches runs with no approval card and no passkey, unless the
  card is locked.
- A `wallet.pay` on a locked card asks whatever a rule says, and its answer takes a fresh tap.
- A purchase that repeats needs no fresh tap. The rules decide it like a one-off purchase.
- When the page's total differs from the declared amount or names another currency, `prepare`
  refuses with `TOTAL_MISMATCH` and the page's total, and nothing reaches the decision point.
- When the guest finds no total on the page, the purchase goes ahead on the declared amount.
- The guest fills a card part only into a visible, enabled input in the top frame or in a frame
  whose parent is the top frame.
- A card field in a frame nested deeper refuses the whole fill with `NO_CARD_FIELD`, and the guest
  types nothing.
- When 2 fields name the same card part, the fill refuses with `NO_CARD_FIELD`, and the guest types
  nothing.
- The card's form posts to the top frame's origin, to the origin of the frame it sits in, or to
  none. Any other target refuses with `CROSS_ORIGIN_SUBMIT`.
- The scan of the fill's requests passes the card number only in a request to the top frame's
  origin, or in a request whose `Origin` header is the origin of a frame the guest typed a card part
  into.
- `wallet.read` returns each card's `spent` for the month in place of `liftBudget`, `liftSpent`,
  `left` and `approvedSpent`, and no longer lists lifts.
- `wallet.budget_set` records already in the log replay with no error, and change nothing.

## Designer's calls and assumptions

- **Purchases that repeat follow the rules.** The bank's limit counts every monthly charge, so a
  subscription fits under the same cap. A rule can still ask for them, with a check on `repeats`.
- **A total that differs refuses, and asks nothing.** The model declared a price the page doesn't
  show, so it reads the page again and declares the right one. An approval card would only ask you
  to spot the difference yourself.
- **A missing total goes ahead.** Some checkouts show no total the guest can read, and refusing
  would block them. The bank's limit caps a wrong amount.
- **The card's currency stays.** The purchase record shows the approximate charge in it.
- **Assumes a browser sets the `Origin` header on a request that a payment frame's script sends.**
  The Fetch standard sets it on every CORS and POST request. Before building the scan, the builder
  pays on a test checkout of one payment provider that embeds its card fields in a frame, and checks
  that the request carrying the number has the frame's origin in `Origin`. When it doesn't, the
  builder stops and brings the result to the owner.

## Accepted risks

- **nixie buys something you didn't want, under a rule that allows it.** It reaches you. You see it
  on the wallet page and in your bank's app, and you return the item or dispute the charge, then
  narrow the rule.
- **A merchant's page embeds a hostile frame, and the card goes into it.** It reaches you through
  charges on the card. You see them in your bank's app, and you freeze the card there. The
  merchant's own page could take the number without a frame, so a list of frames would stop nothing
  more.
- **A card has no limit at the bank.** Nothing caps its spending. The card form tells you to set one
  at your bank.

## Builder decides

- The names of internal functions, files and the migration.
- How the wallet page lays out the totals and the list.
- The wording of the card form's note about the bank's limit.
- Whether `wallet_budgets` goes in the same migration as the columns.

## Out of scope

- The look of the vault's group picker. A separate issue covers the vault page.
- Every other gate in the always-ask set and the decision point. Each one gets its own review
  against [0059](../../decisions/0059-the-rules-are-the-consent.md).
- Reading the bank's own limit or statement. nixie shows only what nixie spent.
