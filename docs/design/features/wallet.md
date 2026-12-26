# The wallet

The assistant pays at a checkout with one of your cards and never sees the card's number. The wallet
remembers what it bought, what each purchase cost and what repeats. You set a card's limit at your
bank, and your rules say which payments ask you first.

## The whole feature in code

```ts
// The assistant, on a checkout it has read. nixie types the card and presses pay in one step.
await assistant.act('wallet.pay', {
  viewID: 'vue_3k9a',
  submit: 'E12',
  amount: { value: '8.00', currency: 'EUR' }, // as the page shows it
  item: 'one font licence',
  entryID: 'acc_5c2w', // left out, your only card
  repeats: 'yearly', // left out, a single payment
});
// → { status: 'paid', purchaseID: 'pur_3n8t', charged: '9.10 USD', page: { text } }
//   { status: 'unconfirmed', purchaseID: 'pur_3n8t', reason, page }

await assistant.act('wallet.read', { limit: 20 }); // cards, purchases and what repeats
await assistant.act('wallet.cancel', { purchaseID }); // after it cancelled on the shop's own site

await you.act('wallet.mark-not-charged', { purchaseID }); // on the Wallet page
await you.act('wallet.forget', { purchaseID }); // from the payment, in the conversation
```

## What changes from v1, and why

- **A payment names a saved view of the checkout.** The rules, the card you approve and the fill all
  use the total the assistant read. The browser reads the total again just before it types and just
  before it presses pay, as in v1.
- **Exchange rates are fetched once a day.** The rules judge a payment from what nixie has stored,
  so they can't wait for a rates site. v1 fetched one for each payment.
- **The card names the site of each payment frame.** nixie types a card only into a frame that the
  payment's action names, as [page fills](../core/page-fills.md) say. A rule that asks or denies can
  name one too.

Everything else stays as in v1. A builder could overlook these:

- Forgetting a purchase erases what you bought and keeps the amounts, so the month's total stays
  right. You forget it from the payment in the conversation, and the Wallet page has no button.
- From the first key that nixie types, a payment that stops for any reason is unconfirmed. nixie
  never tries it again.
- A payment that matches an unconfirmed one asks you, unless a rule that you wrote names
  `wallet.repeat-unconfirmed`. It matches when the shop, the amount and the currency are the same,
  and any two dollars count as the same.
- A page that writes only `$` doesn't say which dollar. A payment that calls it anything but US
  dollars asks you, and so does one on a page with no total that nixie can read. The price is then
  the amount that the assistant declared. One in a currency with no exchange rate asks too.
- The rules, the card and the page count in US dollars. A price in another currency is converted
  with the margin added.
- A payment is `paid` only when the page ends on the site the card was typed on, with no card field
  and no bank check left.
- Blocking a site doesn't stop its payment frame inside another shop. A deny that you write yourself
  catches a payment frame only when it names one, and an allow for the shop covers the frame.

### What shouldn't come along

- **Budgets and the times you lifted one,** with the tool that set them and their field on old
  purchases. You set limits at your bank.
- **The refusal texts for card fields that no longer exist.**

## The detail

### What it declares and takes

```ts
const kit = defineFeature<WalletTables>()({
  name: 'wallet',
  subjects: {
    purchase: { shortIDPrefix: 'pur', forget: 'never' }, // the amounts
    item: { shortIDPrefix: 'itm', forget: 'plain' }, // what you bought, which a forget erases
    rates: { shortIDPrefix: 'rts', forget: 'never' }, // one, for the rates of every day
  },
  migrations: WALLET_MIGRATIONS,
  uses: {
    files: files.use(), // the pages of failed payments
    messages: threads.messages.use({ unconfirmed: unconfirmedMessage }),
  },
});

export interface WalletOptions {
  // The browser. The wallet names no other feature.
  readonly checkout: {
    readonly viewType: string; // 'computer.view', so that a view's short ID works in the input
    readonly readView: WiredReadPort<[viewID: string], BrowserView | null>;
    readonly fill: (request: FillRequest, view: BrowserView) => Promise<FillReport>;
    readonly readLanding: (
      view: BrowserView,
      asked: { paymentOrigins: readonly string[]; signal: AbortSignal },
    ) => Promise<Landing>;
    readonly readPageCopy: (view: BrowserView, signal: AbortSignal) => Promise<Uint8Array>;
  };

  // The cards, which the vault keeps, each as one secret with the parts number, expiry and code.
  readonly cards: {
    readonly entryType: string; // 'vault.entry', for the same reason
    readonly groupType: string; // 'vault.group'
    readonly readCard: WiredReadPort<[entryID: string], Card | null>;
    readonly listCards: WiredReadPort<[], readonly Card[]>;
    readonly seal: (card: Card) => CardSecrets; // each part of the secret, still closed
  };

  readonly isOwner: (actor: Actor) => boolean; // whether you act, as memory takes it. For `month`
  // readRates({ network, signal }): every currency in dollars, and the date. null with no computer
  readonly rates: RateSource | null;
  readonly conversionMargin: number; // for the fee of your bank
  readonly ownerName: string; // what the assistant calls you, for the texts that it reads
}
```

### How the app joins it

```ts
// The distribution.
const wallet = createWallet({
  checkout: {
    viewType: 'computer.view',
    readView: computer.readView,
    fill: (request, view) =>
      secretsService.unsealing.fillPage(request, (fill) => computer.fillPage(fill, view)),
    readLanding: computer.readLanding,
    readPageCopy: computer.readPageCopy,
  },
  cards: {
    entryType: 'vault.entry',
    groupType: 'vault.group',
    readCard: vault.readCard,
    listCards: vault.listCards,
    seal: vault.sealCard,
  },
  isOwner,
  ownerName: settings.ownerName,
  // adapters/rates-frankfurter, from v1, asking for every currency at once. The settings are v1's:
  // rates_url, and wallet_conversion_margin, 0.03 when left out
  rates: createFrankfurterRates({ url: settings.ratesURL }),
  conversionMargin: settings.walletConversionMargin,
});

createVault({ opens: { 'wallet.pay': (wired, input) => wallet.readRefsToOpen(wired, input) } /* … */ });

// Consent. A payment with no exchange rate counts as an unclear total.
alwaysAsk: ['wallet.repeat-unconfirmed', 'wallet.unclear-total', 'wallet.open-locked'],
tapLevels: { 'wallet.open-locked': 'every-time' },

// Starter rules.
{ name: 'allow-spending', ruling: 'allow', effects: ['wallet.pay'] },
{ name: 'allow-wallet-care', ruling: 'allow', effects: ['wallet.cancel'] },

// Rules you could add.
{ name: 'ask-over-50', ruling: 'ask', effects: ['wallet.pay'], impact: { price: { over: 50 } } },
{ name: 'ask-with-my-own-card', ruling: 'ask', effects: ['wallet.pay'], uses: [{ type: 'vault.entry', in: ['acc_5c2w'] }] },
```

| Operation                                  | Who may call it                 |
| ------------------------------------------ | ------------------------------- |
| `wallet.pay`                               | the conversation and tasks      |
| `wallet.read`                              | you, the conversation and tasks |
| `wallet.cancel`                            | the conversation and tasks      |
| `wallet.forget`, `wallet.mark-not-charged` | you alone                       |

Without a [computer](computer.md) there is no wallet: the conversation and tasks get none of these,
and nixie reads no rates. The Wallet page still lists what you bought before.

### `wallet.pay`

```ts
const pay = kit.operation({
  description: PAY_TEXT,
  input: payInput, // item is up to 200 characters
  content: ['item'],
  output: payOutput,
  refusal: payRefusal,
  effects: [
    'wallet.pay',
    'wallet.repeat-unconfirmed',
    'wallet.unclear-total',
    'wallet.open-locked',
  ],
  check: refuseBadPayment,
  impact: async (input, tx) => {
    const facts = await readPayment(tx, input); // the view, the card, the stored rate

    return {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [
        { kind: 'host', id: facts.view.host }, // exactly one, or no card is typed
        ...facts.frames.map((id) => ({ kind: 'payment-frame', id })), // 'https://pay.example'
      ],
      contacts: [], // the page sends the payment. nixie sends nothing of its own
      uses: [facts.card.entry, facts.card.group, facts.view.desktop],
      price: facts.price, // in dollars, from the declared amount. null with no rate
      effects: [
        'wallet.pay',
        ...(facts.repeatsUnconfirmed ? ['wallet.repeat-unconfirmed'] : []),
        ...(facts.isTotalUnclear || facts.price === null ? ['wallet.unclear-total'] : []),
        ...(facts.card.isLocked ? ['wallet.open-locked'] : []),
      ],
    };
  },
  describe: describePayment, // basis: the card, its version and the view
  apply: (tx, input) => tx.send(toPayIntent(input, tx.action.id)),
  send: {
    intent: payIntent,
    lane: (intent) => ({ name: intent.desktop, atOnce: 1 }), // shared with the browser's own acts
    timeLimitMs: 6 * 60_000, // a bank's check may take 5 minutes
    waitMs: 6 * 60_000 + 10_000, // past the limit, so the call hears that no answer came
    retry: { kind: 'never' },
    attempt: async (intent, context) => {
      const ready = await readReadyPayment(intent, context); // refuses a changed card or a new repeat

      await context.write((tx) => writeMayHavePaid(tx, ready)); // from here nothing tries again

      const report = await checkout.fill(
        {
          attempt: context, // names the shop, the frames and the tap
          tab: ready.view.tab,
          fields: ready.cardFields,
          expect: [{ control: ready.totalControl, text: ready.total }], // left out with no total
          submit: intent.submit,
        },
        ready.view,
      );

      const landing = report.hasFilled
        ? await checkout.readLanding(ready.view, {
            paymentOrigins: ready.paymentOrigins, // the approved frames, which are no bank's check
            signal: context.signal,
          })
        : null;

      return toPaymentResult(report, landing);
    },
    probe: async (intent, context) => {
      if (context.isRestored) return { kind: 'unknown' }; // the copy may be older than the note

      const note = await context.read((tx) => readMayHavePaid(tx, intent));

      return note === null ? { kind: 'missing' } : { kind: 'unknown' };
    },
    settlesWithinMs: 0, // the probe reads nixie's own note, which needs no time to show
    whenUnknown: 'fail', // nobody is asked. The purchase says unconfirmed
    record: writePurchase,
  },
});
```

[Page fills](../core/page-fills.md) says how secrets checks the card fields, their frames and the
expected total. The vault keeps each card as one secret with named parts, and locks it, as
[its locks](vault-locks.md) say. The wallet locks nothing. It alone checks that the number, the
expiry and the code each go into a field of their own kind.

**The card you approve** shows the shop, each payment frame's site, the total on the page, the price
in dollars, the item, your card's label, whether it repeats, and the picture of the checkout. For a
repeat it names the unconfirmed purchase and when it was made.

**Refusals before anything is typed:**

| Refusal                        | When                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------- |
| `bad-amount`                   | The amount isn't above 0, or has more digits than its currency                                      |
| `which-card`                   | No `entryID`, and you have more than one card. It lists them. With none, it says so                 |
| `total-mismatch`               | The page shows another amount or currency. It gives the one on the page                             |
| `total-changed`                | The total changed after the assistant read it                                                       |
| `no-card-field`                | A number, expiry or code field is missing or shows twice, sits in a deeper frame, or isn't on https |
| `posts-elsewhere`              | The form of a card field sends to a site that is neither the shop nor the frame's                   |
| `page-changed`, `card-changed` | The page or the card isn't the one that was approved                                                |
| `unconfirmed-repeat`           | An equal payment became unconfirmed after this one was asked for. Asking again shows you both       |

**What a payment ends as:**

| What happened                                                       | Ends as     | The reason it gives                                |
| ------------------------------------------------------------------- | ----------- | -------------------------------------------------- |
| nothing was typed                                                   | refused     | one of the refusals above, with a copy of the page |
| typed, and stopped before pay was pressed                           | unconfirmed | the page may have sent the card on its own         |
| pressed, and the page couldn't be read after                        | unconfirmed | the payment may have gone through                  |
| pressed, and a bank's check was still open after 5 minutes          | unconfirmed | your bank may still be asking you to confirm it    |
| pressed, and the page left the shop's site or still asks for a card | unconfirmed | nobody can tell from the page                      |
| pressed, and the page is on the shop's site with no card field      | paid        |                                                    |

- After a stop, the browser empties the card fields. Until they are empty or the page has gone, the
  tab gives no picture and takes no click.
- When a payment ends unconfirmed, its result gives the reason, and the tool's text tells the
  assistant to have you look at your bank. A crash, a pause or the time limit can cut a payment off
  after the note, and then no result can say so. For those, `record` sends a message to the thread
  that paid.
- A failed fill keeps a scrubbed copy of the page, in the vault's way, with `isListed: false`. It
  copies the item and the payment's action. The item copies the action too, so forgetting a refused
  payment, which made no purchase, takes both.

### The other operations

| Operation          | Input                                                                | What it does                                                                                                                     |
| ------------------ | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `read`             | `limit?` 1 to 50, 20 left out; `before?`, and `month?` for you alone | Each card with its label, group, whether it is locked and what it spent this month, then the purchases, and the ones that repeat |
| `cancel`           | `purchaseID`                                                         | Marks a repeating purchase as cancelled. It cancels nothing at the shop. Refused with `unknown-purchase` or `not-repeating`      |
| `mark-not-charged` | `purchaseID`                                                         | Takes an unconfirmed purchase out of the totals, and an equal payment then asks no more. Refused for a paid one                  |
| `forget`           | `purchaseID`                                                         | Erases the item, the page and the results that showed it. The amounts, the shop and the date stay                                |

For you alone, `read` also gives what the page shows: each shop's total, what the cards you forgot
spent, how many purchases have no price, and each purchase's page total, action and thread.

An unconfirmed purchase counts in the month's total until you mark it, because the money may have
gone.

### Prices and rates

- Amounts are whole millionths of a currency unit. A price is the amount times the day's rate, plus
  the margin, rounded up. A month is a UTC month.
- The worker `rates` looks every hour, and asks the site when it has no rate from today. Its
  `reaches` names the rates site. It asks for every currency at once, so the site doesn't learn what
  you buy.
- When the worker has read no rate for 24 hours, the price of a payment in another currency is
  unknown, so it has the effect `wallet.unclear-total` and asks. v1 asks too when the site is
  silent. A purchase keeps the rate and its date.

### What other features get

```ts
// The secret that a payment may open: the one of the card that its input names, or of your only card.
// Empty when it names none. The app puts it in the vault's `opens`.
wallet.readRefsToOpen; // WiredReadPort<[input: unknown], readonly string[]>
```

### Events and tables

| Event                                    | Clear                                                                                                                         | Sealed   |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------- |
| `wallet.payment-started`                 | the action, and what allowed it                                                                                               | nothing  |
| `wallet.purchased`, on the purchase      | the amounts, currency, rate, shop, card, status, repeats, what allowed it, and the IDs of the action, the thread and the item | nothing  |
| `wallet.item-kept`, on the item          | nothing                                                                                                                       | the item |
| `wallet.cancelled`, `wallet.not-charged` | nothing                                                                                                                       | nothing  |
| `wallet.rates-read`                      | the rates and their date                                                                                                      | nothing  |

`wallet.pay` writes the item in `apply`. `wallet.forget` calls `tx.forget` on it, which also erases
the record of that payment's action, the results that showed the item and the page of a failed fill.
The purchase stays. The tables are `wallet_purchases`, `wallet_items`, which finds the event that
seals an item, `wallet_started`, which holds the notes that the probe reads, and `wallet_rates`. No
event and no table holds a card's number, expiry or code.

### The Wallet page

- **Spent in a month** shows each card with its total, and each shop with its total and how many
  purchases it had. It opens on this month, and you can pick an earlier one. Purchases with no known
  price are counted beside it, and the cards you forgot share one line.
- **Purchases** lists the item, shop, date, charge and total on the page, what allowed it, whether
  it repeats, and a link to the conversation or task that paid. One that you marked says "You marked
  it as never charged".
- **Never charged** is a button on an unconfirmed purchase.
- The page has no Forget. The wallet's module gives `describeForget` for a payment, so Forget on the
  payment in the conversation runs `wallet.forget`.
- You add and lock cards on the [Vault](vault.md) page, and this page links there. One tap on the
  Vault page shows the whole card.
- The page watches `wallet.` events, and `events.erased` for an item that you forgot. The app also
  makes it watch `vault.` events, because it lists the cards.

### When something arrives in the middle

| Arrives                   | A payment                                                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a forget of the card      | One that is out ends, and its purchase stays. A queued one is refused with `card-changed`, and an open card is withdrawn                                                  |
| a pause, or you take over | One that is out ends. A queued one waits, and with a locked card asks for your passkey again                                                                              |
| a crash before the note   | The probe finds no note. The next attempt finds the checkout closed and refuses, and nothing was charged                                                                  |
| a crash after the note    | Unconfirmed                                                                                                                                                               |
| a silent shop or bank     | The time limit ends it as unconfirmed                                                                                                                                     |
| a restored copy of nixie  | Unconfirmed, because the copy may be older than the note                                                                                                                  |
| the same payment twice    | The second waits for the desktop. When the first is paid, the second finds that the page changed. When it is unconfirmed, the second is refused with `unconfirmed-repeat` |
| a rule that now denies    | The send is stopped before it starts                                                                                                                                      |

## How it's built

All of it is built, on the ports of the [computer](computer.md) and the [vault](vault.md).

These v1 tests come across under their titles:

- `modules/wallet/src/pay/`: `prepare-pay-call.heavy.test.ts`, `run-pay-attempt.heavy.test.ts`,
  `pick-pay-refusal.test.ts`, `pick-pay-status.test.ts`, `pick-pay-ambiguity.test.ts`,
  `pick-unconfirmed-reason.test.ts`, `build-charge.test.ts`, `is-repeat-refused.test.ts` and
  `build-purchase-settler.test.ts`
- `modules/wallet/src/read/read-wallet-cards.heavy.test.ts` and the tests in
  `modules/wallet/src/tool/`
- `apps/web/src/wallet/wallet-page.test.tsx`
- `apps/server/e2e/runtime-wallet-pay.test.ts`

One is new. nixie is killed right before the note and right after it, against a shop that counts its
charges. The first charges nothing, and the second is never tried again.

`bun verify` proves it with `pay-with-card` on the test shop: a paid one, one behind a bank's check,
and one that never answers, then the page.
