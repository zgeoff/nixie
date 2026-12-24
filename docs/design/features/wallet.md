# The wallet

The assistant pays at a checkout with one of your cards, without ever seeing the card. The wallet
keeps what it bought, what it cost and what repeats.

## Behaviours

| Behaviour in v1                                                                                                                                                                                                                                                | In v2                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| nixie types the card and presses the pay control in one step, only while the page shows the approved total. A total that changed before it typed refuses. Once any part of the card was typed, every stop clears the fields and leaves the payment unconfirmed | Kept                                                                      |
| The declared amount must match the page's total and currency, or nixie refuses                                                                                                                                                                                 | Kept                                                                      |
| With several cards, the assistant must name one                                                                                                                                                                                                                | Kept                                                                      |
| Another currency converts at the day's rate plus a margin. With no rate, only a rule that names an amount stops matching                                                                                                                                       | Changed: with no rate, nixie asks. The owner chose this                   |
| nixie asks when the page shows no total, or a bare `$` for a declared dollar that isn't the US dollar                                                                                                                                                          | Kept: the price is then unknown, and the rules ask about an unknown price |
| nixie always asks about a payment that repeats an unconfirmed one: same merchant, same amount                                                                                                                                                                  | Kept, as an effect the distribution lists as always asking                |
| A locked card takes a fresh tap every time, whatever a rule says                                                                                                                                                                                               | Kept                                                                      |
| Before it types, nixie records that the payment may go out                                                                                                                                                                                                     | Kept                                                                      |
| A payment that may have gone out is never tried again. nixie keeps it as unconfirmed, tells the assistant to send you to your bank, and doesn't ask you what happened                                                                                          | Kept                                                                      |
| You alone can mark an unconfirmed payment as never charged. No total then counts it, and nixie stops asking about a repeat                                                                                                                                     | Kept                                                                      |
| An identical payment waits while one is filling                                                                                                                                                                                                                | Kept                                                                      |
| A restart, a changed card or a changed page refuses the payment with nothing typed                                                                                                                                                                             | Kept                                                                      |
| nixie waits up to 5 minutes for a bank's own check. The payment is paid when the page comes back to the shop with no card field. Any other end leaves it unconfirmed                                                                                           | Kept                                                                      |
| The assistant and the wallet page list what each card and merchant took this calendar month, purchases and subscriptions. Each purchase shows what allowed it and where it came from                                                                           | Kept                                                                      |
| A subscription is marked cancelled after it was cancelled at the shop. A one-time purchase is refused                                                                                                                                                          | Kept                                                                      |
| Forgetting a purchase erases what was bought and keeps the amounts                                                                                                                                                                                             | Kept                                                                      |
| The standard rules pay with no question. The bank's limit on each card caps the spending                                                                                                                                                                       | Kept                                                                      |
| A payment waits while you hold the desktop                                                                                                                                                                                                                     | Kept                                                                      |
| A card field in a deeper frame, or in a frame without https, refuses the whole payment. A hidden field counts for nothing. A failed fill keeps a scrubbed copy of the page                                                                                     | Kept                                                                      |
| With the wallet off, stored cards stay listed and take no changes                                                                                                                                                                                              | Kept                                                                      |

## The feature in code

```ts
const paid = await act('wallet.pay', {
  view: 'vue_3k9a', // the checkout the assistant read
  submit: 'E12',
  amount: { value: '8.00', currency: 'EUR' },
  item: 'one font licence',
  waitMs: 6 * 60_000, // the bank's check can take 5 minutes, and nothing else runs on the desktop then
});
// → { status: 'paid', purchase: 'pur_3n8t', charged: '9.10 USD', after: { text } }
//   { status: 'unconfirmed', purchase: 'pur_3n8t', note: 'your bank may ask you to confirm it' }
//   refused: { kind: 'which-card' | 'total-mismatch' | 'no-card-field' | 'page-changed' | 'card-changed' }
```

The wallet declares two ports and names no other feature:

```ts
interface WalletPorts {
  readonly checkout: {
    // The tab, its host, the shown total, the desktop, and the origin of each payment frame.
    readonly readView: WiredReadPort<[viewID: string], CheckoutView | null>;
    readonly fill: (request: Fill) => Promise<FillReport<AfterPayment>>; // from secrets, page scrubbed
  };
  readonly cards: {
    readonly readCard: WiredReadPort<[cardID: string], Card | null>; // label, group, version, isLocked
    readonly seal: (cardID: string) => readonly CardField[]; // sealed number, expiry and code
  };
}
```

```ts
const pay = kit.operation({
  description: 'Pays for what an open checkout shows, with one of your cards.',
  input: payInput,
  content: ['item'],
  output: payOutput,
  refusal: payRefusal,
  effects: ['wallet.pay', 'wallet.repeat-unconfirmed', 'wallet.open-locked'],
  check: refuseBadPayment, // the card, the amount and the total
  impact: async (input, tx) => {
    const facts = await readPayment(tx, input);

    return {
      changesData: true,
      undoable: false,
      destinations: [
        { kind: 'host', id: facts.view.host }, // exactly one, or the card isn't typed
        ...facts.view.frames.map((id) => ({ kind: 'payment-frame', id })), // 'https://pay.example'
      ],
      contacts: [], // the page sends the payment, and nixie sends nothing of its own
      uses: [facts.card.subject, facts.card.group, facts.view.desktop],
      price: facts.price, // null with no rate, no shown total or an unclear dollar
      effects: [
        'wallet.pay',
        ...(facts.repeatsUnconfirmed ? ['wallet.repeat-unconfirmed' as const] : []),
        ...(facts.card.isLocked ? ['wallet.open-locked' as const] : []),
      ],
      widensAccess: false,
    };
  },
  describe: describePayment, // basis: the card's version and the view
  apply: (tx, input) => tx.send(toPayIntent(input, tx.action.id)),
  send: {
    intent: payIntent,
    lane: (intent) => ({ name: intent.desktop, atOnce: 1 }), // shared with the browser's own acts
    timeLimitMs: 6 * 60_000,
    attempt: async (intent, context) => {
      const ready = await readReadyPayment(intent, context); // refuses a changed card, page or repeat

      await context.write((tx) => writeMayHavePaid(tx, ready)); // from here nothing tries again

      const report = await checkout.fill({
        attempt: context, // names the shop and the tap
        tab: ready.tab,
        fields: ready.cardFields,
        expect: [
          { control: ready.totalControl, text: ready.total },
          { control: ready.merchantControl, text: ready.merchant }, // as the card named it
        ],
        submit: intent.submit,
      });

      return toPaymentResult(report); // refused when hasFilled is false, else paid or unconfirmed
    },
    probe: async (intent, context) => {
      if (context.isRestored) return { kind: 'unknown' }; // the copy may be older than the note

      const note = await context.read((tx) => readMayHavePaid(tx, intent));

      return note === null ? { kind: 'missing' } : { kind: 'unknown' };
    },
    settlesWithinMs: 0, // the probe reads nixie's own note, which needs no time to show
    whenUnknown: 'fail', // nobody is asked
    retry: { kind: 'never' },
    record: writePurchase,
  },
});
```

After `missing`, the next attempt finds the checkout gone and refuses, so a crash before the note
charges nothing. When a payment ends as `failed` with `mayHaveGone`, `record` keeps it as
unconfirmed and sends the assistant a message to have you check with your bank. An identical payment
waits for the desktop. If the first one ends unconfirmed, the second is refused, and asking again
takes your answer.

- **Operations.** `wallet.pay`, `wallet.read`, `wallet.cancel` and `wallet.forget`. You alone have
  `wallet.mark-not-charged`.
- **Locked cards.** The vault keeps each card and locks it. The wallet gets it sealed, and locks
  nothing. A lock covers the number, the expiry and the code together, so one tap opens all three,
  once, within 2 minutes. A pause or a restart drops the key, and the card asks again.
- **Stored.** `wallet.purchase` keeps amounts, merchant, card and status. `wallet.item` keeps the
  words, so a forget of the item leaves the amounts.
- **Rates.** Pricing a payment reads only stored facts, so a worker keeps the day's rates while the
  wallet holds a card, with `wallet.refresh-rates`, a send whose `contacts` name the rates site. The
  margin is a package option, 3% when left out.

The distribution's part. Its starter rules allow payments. A rule for the shop covers a checkout
with payment frames, and the card still names each frame. A limit on one payment is a condition you
add, and a limit over time is your bank's.

```ts
createRules({
  consent: {
    alwaysAsk: ['wallet.repeat-unconfirmed', 'wallet.open-locked'],
    tapLevels: { 'wallet.open-locked': 'fresh' },
    // …
  },
});

createVault({ opens: { 'wallet.pay': wallet.readRefsToOpen } /* … */ });

const rule = { ruling: 'allow', operations: ['wallet.pay'], price: { atMost: 30 } }; // price is optional
```

## The core designs it uses

- [Sends](../core/sends.md): the desktop's lane, the time limit, the probe and `whenUnknown`.
- [Page fills](../core/page-fills.md): the fill, its report, `expect` and the payment frames.
- [The vault's locks](vault-locks.md): the tap that opens a card.
- [Secrets](../core/secrets.md): a stored card names no site, and the approved action names the
  shop.
- [Outside access](../core/outside-access.md): `contacts`.
- [Rules](../core/rules.md): an unknown price, `alwaysAsk` and `tapLevels`.
- [Files](../core/files.md): the picture of the checkout on the card, and the page of a failed fill.

## Open choices

- **Whether a deny or an ask on a website also covers a payment frame from that address.** It
  should. Today it doesn't, and v1 never shows the frames to its rules. The cost is that denying a
  payment company's site stops checkout in every shop that uses that company.
