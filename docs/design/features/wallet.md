# The wallet

The assistant pays at a checkout with one of your cards, without ever seeing the card. The wallet
keeps what it bought, what it cost and what repeats.

## Behaviours

| Behaviour in v1                                                                                                                                                       | In v2                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| nixie types the card and presses the pay control in one step, only while the page shows the approved total                                                            | Kept                                                                      |
| The declared amount must match the page's total and currency, or nixie refuses                                                                                        | Kept                                                                      |
| With several cards, the assistant must name one                                                                                                                       | Kept                                                                      |
| Another currency converts at the day's rate plus a margin. With no rate, nixie asks                                                                                   | Kept                                                                      |
| nixie asks when the page shows no total, or a bare `$` for a declared dollar that isn't the US dollar                                                                 | Kept: the price is then unknown, and the rules ask about an unknown price |
| nixie always asks about a payment that repeats an unconfirmed one: same merchant, same amount                                                                         | Kept, as an effect the distribution lists as always asking                |
| A locked card takes a fresh tap every time, whatever a rule says                                                                                                      | Kept                                                                      |
| Before it types, nixie records that the payment may go out                                                                                                            | Kept                                                                      |
| A payment that may have gone out is never tried again. nixie keeps it as unconfirmed, tells the assistant to send you to your bank, and doesn't ask you what happened | Kept                                                                      |
| You can mark an unconfirmed payment as never charged, and nixie then stops asking about a repeat                                                                      | Kept                                                                      |
| An identical payment waits while one is filling                                                                                                                       | Kept                                                                      |
| A restart, a changed card or a changed page refuses the payment with nothing typed                                                                                    | Kept                                                                      |
| A bank's own check on the page leaves the payment unconfirmed, and says so                                                                                            | Kept                                                                      |
| The assistant and the wallet page list cards with what each spent this month, purchases and subscriptions                                                             | Kept                                                                      |
| A rule can cap what payments spend in a day, a week or a month                                                                                                        | Kept                                                                      |
| A subscription is marked cancelled after it was cancelled at the shop. A one-time purchase is refused                                                                 | Kept                                                                      |
| Forgetting a purchase erases what was bought and keeps the amounts                                                                                                    | Kept                                                                      |

## The feature in code

```ts
const paid = await act('wallet.pay', {
  view: 'v3k', // the checkout the assistant read
  submit: 'E12',
  amount: { value: '8.00', currency: 'EUR' },
  item: 'one font licence',
});
// → { status: 'paid', purchase: 'pq3', charged: '9.10 USD', after: { text } }
//   { status: 'unconfirmed', purchase: 'pq3', note: 'your bank may ask you to confirm it' }
//   refused: { kind: 'which-card' | 'total-mismatch' | 'no-card-field' | 'page-changed' | 'card-changed' }
```

The wallet declares two ports and names no other feature:

```ts
interface WalletPorts {
  readonly checkout: {
    readonly readView: WiredReadPort<[viewID: string], CheckoutView | null>; // tab, host, shown total, desktop
    readonly fill: FillPage<AfterPayment>; // NEW the browser's own report, scrubbed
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
      destinations: [{ kind: 'host', id: facts.view.host }],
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
    lane: () => 'desktop', // NEW shared with the browser's own acts
    attempt: async (intent, context) => {
      const ready = await readReadyPayment(intent, context); // refuses a changed card, page or repeat

      await context.write((tx) => writeMayHavePaid(tx, ready)); // from here nothing tries again

      const after = await checkout.fill({
        tab: ready.tab,
        fields: ready.cardFields,
        expect: [{ control: ready.totalControl, text: ready.total }], // NEW read in the step that submits
        submit: intent.submit,
        actionID: intent.actionID, // NEW ties a locked card to its tap
        signal: context.signal,
      });

      return toPaymentResult(after); // paid or unconfirmed, never an error once the card was typed
    },
    probe: async (intent, context) => {
      const note = await context.read((tx) => readMayHavePaid(tx, intent));

      if (note !== null) {
        return { kind: 'landed', sent: { status: 'unconfirmed' } };
      }

      return context.isRestored
        ? { kind: 'landed', sent: { status: 'unconfirmed' } }
        : { kind: 'missing' }; // NEW
    },
    settlesWithinMs: 0, // the probe reads nixie's own note, so it waits for nobody
    retry: { kind: 'never' },
    record: writePurchase,
  },
});
```

After `missing`, the next attempt finds the checkout gone and refuses, so a crash before the note
charges nothing.

- **Operations.** `wallet.pay`, `wallet.read`, `wallet.cancel` and `wallet.forget`. You alone have
  `wallet.mark-not-charged`.
- **Stored.** `wallet.purchase` keeps amounts, merchant, card and status. `wallet.item` keeps the
  words, so a forget of the item leaves the amounts.
- **Rates.** A worker fetches the day's rates once a day with `wallet.refresh-rates`, a send through
  a rates adapter. The margin is a package option, 3% when left out.

The distribution's part. Its starter rules hold no payment rule, so each payment asks until you
write one.

```ts
createRules({ alwaysAsk: ['wallet.repeat-unconfirmed', 'wallet.open-locked'] }); // NEW

const rule = {
  allow: 'wallet.pay',
  price: { atMost: 30, total: { atMost: 100, period: 'month' } },
}; // NEW total
```

## What it needs from the core

- **Rules:** a list of effects that always ask, whatever a rule allows, which belongs to the
  distribution's configuration. A rule also needs a total over a period, which counts an unconfirmed
  payment as spent.
- **Secrets:** a page fill that checks shown text in the step that submits, ties a locked secret to
  the action, and gives back the browser's report as data.
- **Sends:** a lane shared by features that use one desktop, and a probe that knows the send came
  back from a restore. A copy made before the payment holds no note of it, so `missing` would be a
  lie.
- **Services as built:** `price`, `uses`, `context.write` and the probe carry the rest.
- **Files and pictures:** the approval card shows the saved picture of the checkout.
