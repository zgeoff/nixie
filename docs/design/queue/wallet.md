# Paying with a card

- **Status:** agreed
- **Decision records:** [0057](../../decisions/0057-every-optional-feature-has-a-switch.md)
- **Work items:** [the wallet](https://linear.app/zgeoff/issue/GEO-2757). It builds on
  [the wallet](../../architecture/connectors/wallet.md) and
  [the vault](../../architecture/connectors/vault.md).

The assistant pays with a card from the vault. It fills the card into a checkout the way it fills a
password, so the card's number never reaches the model. A purchase is a `spend` action under the
[budgets](../../architecture/policy/budgets.md) rules. A small purchase goes through without asking
only under a lift, and only when the total on the page matches the amount the assistant declared.
Every other purchase asks the user. Each card has a monthly budget of its own and lifts of its own,
so the assistant's card can lift small purchases while another card asks every time. A rule can also
name a card's [group](../../architecture/connectors/vault.md#groups) to ask or deny.

Read [the wallet](../../architecture/connectors/wallet.md) for what is built: the wallet feature,
the card entry, the card budgets, the shared rate source, the generic `canLift` check,
`wallet.read`, `wallet.cancel` and the `purchase.*` records. What is left is `wallet.pay` and the
fill of a card into a page. The builder builds both from the Contracts and Constraints below, then
moves what it built into the wallet and vault architecture docs and deletes this design.

## Shape

```mermaid
flowchart LR
  model[assistant] -->|"wallet.pay"| tool[tool reads origin and page total]
  tool --> point[decision point]
  point -->|"lift or the user's approval"| queue[action queue]
  queue --> broker[sign-in broker]
  broker -->|"read card"| vault[(vault)]
  broker -->|"fill frame"| guest[browser guest]
  guest -->|"fill, recheck total, submit"| page[checkout]
  queue --> record[(purchase.recorded)]
```

## Contracts

### The tool

```ts
wallet.pay({
  tab: 't1',
  amount: { value: '8.00', currency: 'EUR' }, // a decimal string, in the page's own currency
  item: 'one font licence',
  card: 'c3w8p1z6mt', // needed when the vault holds more than one card
  submit: 'E12',
  repeats: 'monthly', // optional: 'monthly' | 'yearly', for a subscription
});
// → { status: 'paid', purchase: 'pq3z8w1n5v', merchant: 'fonts.example.com',
//     pageTotal: '8.00 EUR', charged: '8.98 USD', cardCharge: 'about 13.85 AUD' }
//   charged: 8.00 EUR at the day's rate of 1.09 USD, plus the 3% margin. A page in USD gets no
//   margin, and its charged equals its amount.
//   The guest fills the card and reads the total again. It clicks submit only while the total
//   still equals the expectTotal the approval bound, or with no total check when the approval
//   bound none, as Spending below says.
//   When a bank check shows after the submit, the guest waits up to 5 minutes for the page to leave
//   it, and the user approves the check in the bank's app. When the page leaves, the call returns
//   'paid' only when the page holds no card field and no check; any other page returns
//   { status: 'unknown', purchase } with the reason 'bank_check_unclear'. When the page stays on
//   the check, the reply is bankCheck: 'timeout' and the call returns { status: 'unknown',
//   purchase } with the reason 'bank_check_timeout'. The user settles each.
```

`wallet.pay` refuses as [`account.sign_in`](../../architecture/connectors/vault.md#signing-in) does,
with these as well:

| Refusal         | When                                                         |
| --------------- | ------------------------------------------------------------ |
| `WHICH_CARD`    | the vault holds several cards and the call names none        |
| `NO_RATE`       | no exchange rate exists for the page's currency              |
| `NO_CARD_FIELD` | the guest finds no card field it may fill; carries `report`  |
| `TOTAL_CHANGED` | the total changed after the fill, so the guest never clicked |

`WHICH_CARD` and `NO_RATE` return from the prepare hook before the decision, so no approval card
shows.

```ts
// wallet module: the effects of wallet.pay
// wallet.pay: ['spend'], queued; destination: the tab's site place; amount: charged, below.
// The prepare hook reads the tab's origin, its URL and the checkout's total from the guest, and
// puts the card entry's version and the observed total inside the hashed call. It also sets the
// prepared call's canLift, which core reads for any spend: false when the page total is missing
// or differs from the declared amount, the card is locked, or the call repeats.
```

The approval card for a purchase shows the card's short ID, label and group, the merchant, the
declared amount, the total the guest read from the page or "no total found", `charged` in USD with
the card's currency beside it, and whether it repeats. A total that differs from the declared amount
shows both, marked as differing. An entry that changed since the proposal fails the answer as
`CONFLICT`, and the attempt as `ENTRY_CHANGED`.

### The fill frame for a card

```ts
// wire lib: the card's additions to the fill frame of the computer guest
type TotalRequest = { op: 'total'; tab: string }; // → { ok: true; pageTotal: string | null } | tab_gone
// FillRole gains 'card_number' | 'card_expiry' | 'card_code'
// InspectRequest.kind gains 'card'. account.inspect takes kind: 'card' to report a checkout's
//   card fields, and kind defaults to 'password'
// FillRequest gains frameOrigins: string[], the card's allowed payment frames
// FillRequest.submit gains expectTotal: string | null: the total the approval bound; null only when
//   the prepare hook found none, and then the guest clicks with no total check
// FillReply ok gains pageTotal: string | null and bankCheck: 'none' | 'passed' | 'timeout' (a
//   bank's check frame showed after the submit, and the page left it or didn't within 5 minutes);
//   its reasons gain 'total_changed'
```

### The purchase records

`wallet.pay` writes two of the
[purchase records](../../architecture/connectors/wallet.md#the-purchase-records):

- `purchase.submitting` before it asks the guest to submit.
- `purchase.recorded` for each call that clicks submit. Its `approval` is `lift`, or the ID of the
  approval. Its `rate` holds the exchange rate and its date, and is null when the page is in USD.
  `wallet.read` shows an approval's ID as `owner`.

## Constraints

The card on the page:

- A card part goes only into a field whose `autocomplete` names that part, in a frame whose own
  origin is the merchant's or one of the card's `frameOrigins`.
- A tab holds a filled card field from the fill until the page navigates after the submit, the guest
  finds no card field that still holds a value, the guest clears the fields after a refusal, or the
  tab closes. The guest keeps which tabs hold one.
- A card number shows in full in a picture, so while a tab holds a filled card field, every computer
  tool that returns a picture of it returns `FILLED_TAB` instead: `browser_screenshot` and
  `browser_scroll` on the tab, and `screenshot`, `screen_scroll` and any screen act while a window
  shows it, whichever window the act aims at. `browser_click`, `browser_fill`, `browser_download`,
  `screen_click` and `screen_type` return `FILLED_TAB` on that tab too, so only `wallet.pay` submits
  a payment.
- `wallet.pay`, `account.sign_in`, `account.sign_up` and `account.rotate` act on the desktop, so the
  wallet and vault parts add them to the core take-over guard's list. While you hold the desktop,
  they wait, as `computer.*` actions do.
- Before each screen act, the screen tool asks the browser guest, in the same computer sandbox,
  which windows show a tab that holds a filled card.
- Write the message of `FILLED_TAB` to tell the model that the tab holds a filled card, that
  screenshots and clicks are off while it does, and that `computer.browser_read` still reads the
  page. Write the descriptions of the computer tools to say the same.
- A card fill that fails writes the `account.fill_failed` record and the page dump that
  [a password fill](../../architecture/connectors/vault.md#debugging-a-fill) writes, with no
  screenshot.

Spending:

- Before the decision, the guest reads the checkout's total from the page. The guest reads the
  currency from an ISO code on the page or a symbol only one currency uses. A total in a symbol
  several currencies share, such as `$` alone, counts as no total found.
- The total matches when it equals the declared amount to the currency's minor unit. A lift passes
  only a prepared call whose `canLift` is true, and the prepare hook sets it as the effects sketch
  says.
- An approval binds the total the guest observed. The guest then clicks only while the page still
  shows that total, whether it matched the declared amount or the user approved a difference. With
  no total found, the approval binds none, and the guest clicks with no total check.
- When the page's currency is not USD, the server converts the amount to USD at the day's reference
  rate of the shared `RateSource` and adds `conversion_margin` for the bank's conversion fee. That
  `charged` amount is what a lift and the budget check, and the purchase record keeps the rate and
  its date. The card's own currency shows only as an approximate figure beside it.
- A lifting rule for `wallet.pay` names one card's budget, and its destinations are site places.
- The prepare hook resolves the card before the decision, from the call's `card` or the vault's one
  card, so the rule match and the ledger charge use the same card.
- A `wallet.pay` passes without asking only under a lifting rule whose budget is the card's, whose
  destinations include the merchant's site place and whose `perAction` covers `charged`, with
  `canLift` true, while the card's budget covers `charged`. The ledger reserves the charge as it
  does for every lift, so two purchases at the card's last room can't both pass. Every other
  `wallet.pay` asks the user.
- A one-off purchase approval on an unlocked card is a passkey check that the 10-minute passkey
  window covers. A purchase on a locked card takes a fresh tap, as every locked call does. A
  `wallet.pay` with `repeats` always asks for a fresh passkey tap, and its approval card says it
  repeats.
- A repeating purchase counts once, when it's made. nixie never sees a later charge.
- A lift charges the budget when the action queues, as
  [budgets](../../architecture/policy/budgets.md#lifts) says. A purchase the user approved never
  counts against the budget. A `wallet.pay` that ends before its click credits the charge, and the
  guest clears the card fields it filled.
- The action writes `purchase.submitting` before it asks the guest to submit. After a crash, an
  attempt with that record is an unknown outcome, and one without it credits the charge.
- Every `wallet.pay` that clicks submit writes a `purchase.recorded` record. After a crash, the
  answers `happened` and `drop` both write it from the `purchase.submitting` record, with the page
  total unknown, because the click may have happened. Only `didnt_happen` writes none.
- This build changes `answerUnknownOutcome` and budgets.md for `spend` actions:
  - a new choice, `didnt_happen`, credits the charge;
  - `happened` and `drop` keep the charge, because money may have left, where the built `drop`
    credits;
  - `retry` is refused for a `wallet.pay` whose attempt wrote `purchase.submitting`, because the
    checkout may already have taken the money.
- The card's own limit in the bank's app is the hard cap.
- The wallet adds a check for a repeating purchase and a purchase on a locked card to the list of
  fresh-tap checks that the proposals module keeps, as the
  [vault](../../architecture/connectors/vault.md#approving-a-call-on-a-locked-entry) does for a
  locked entry. The list holds one check for each feature, so the wallet's check sits beside the
  vault's. No passkey window covers the answer to a row that the check matches, and its card offers
  no "always allow". A batch answer refuses such a row with `PASSKEY_REQUIRED`, and the host's route
  refuses it too. No lift passes a `wallet.pay` on a locked card.

## Decisions

- **The page's total gates the lift.** The model's declared amount alone can be talked down, so a
  lift passes only when the page agrees with it.
- **A merchant can charge more than nixie recorded.** A checkout can show one total and charge
  another once it has the card, and a merchant that saved the card can charge it later. nixie sees
  neither. The bank's limit caps both, and the purchase records let the user spot them in the bank's
  app.

## Builder decides

- How the guest finds the card fields and the checkout's total, within the rules above.
- The tools' descriptions and the refusal wording.

## Out of scope

- Reading a card statement from the bank. The card has no API.

## Open questions

- **Does the bank ask for a 3-D Secure check on each purchase?** Settle it with a test purchase once
  the user has the card. Until then, `wallet.pay` waits up to 5 minutes for a bank check.
