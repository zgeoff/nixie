# What counts as a payment

A checkout can send a card number as soon as it appears in a field. Even a page that never showed a
receipt might have charged the user. The wallet records that a payment is starting before the
browser types anything, so recovery can distinguish a payment that never began from one that might
have gone through.

```mermaid
flowchart TD
    Checkout[Checkout and card] --> Check{Still as approved?}
    Check -->|No| Refuse[Refuse before typing]
    Check -->|Yes| Start[Record the start]
    Start --> Fill[Fill and submit]
    Fill -->|Stopped before typing| Refuse
    Fill -->|Stopped after typing began| Unknown[Unconfirmed]
    Fill -->|Submitted| Page{On the checkout site with card fields and bank check gone?}
    Page -->|Yes| Moved{Unmarked card fields and a different page?}
    Moved -->|No| Paid[Paid]
    Moved -->|Yes| Unknown
    Page -->|No or unreadable| Unknown
    Start -->|Crash without a result| Unknown
    Unknown -->|Assistant confirms the payment from the page or receipt| Paid
```

The server decides whether it can [try again](sends.md). The [secrets service](secrets.md) checks
the fields before releasing the card to the browser. The assistant can point out the card fields
when the checkout does not identify them, including separate month and year fields. The browser
fills them with the saved values. While a card field holds a value, the browser leaves that value
out of page descriptions and withholds pictures of the filled checkout from the assistant.

## The shop and the payment frame

A shop can embed part of a payment processor's site in its checkout. The user sees the shop's page,
but the processor receives the card through this embedded page, called a frame. A rule allowing
purchases at the shop can cover that checkout without listing the processor separately. Rules that
require approval or forbid the processor can still match the frame. The page makes the payment, so
looking only at connections from the server would miss who receives the card.

A payment processor can also host the whole checkout. When the assistant names the shop, the wallet
uses that shop for spending totals and the check for a possible second payment. The rules still
judge the checkout site. Two shops can share a checkout site and have separate spending records and
repeat checks.

The browser can fill card fields on the checkout page or in a frame directly inside it. When the
wallet checks the payment rules, it includes the sites that host the fields and receive the form. A
change of card version while the action waits also stops the fill.

## The amount at the time of approval

A total that contradicts the declared amount stops the payment. When the checkout shows only `$`,
the assistant names the currency the shop charges in. A missing total leaves a different question
for the [rules](rules.md). The user may want to allow payment when the total is clear and ask when
it isn't. The server converts the amount into the currency the rules use. Without an exchange rate,
the price can still be unknown to the rules even when the checkout shows a total.

The wallet checks again for an earlier unconfirmed purchase just before typing. If a matching
payment became uncertain while this one waited, the old decision didn't account for the risk of
paying twice. The wallet refuses the later request so the next decision can take both into account.

## After the browser stops answering

The wallet checks its own record of starting the payment. If that record is absent, the browser
couldn't have received the card through this attempt. A restored copy is different. It might predate
the record, so absence in the copy proves nothing.

Once a payment might have gone through, nixie never retries it automatically. A return from a
processor to the shop alone leaves the payment unconfirmed, because the processor can return the
user after a cancellation too. The wallet also keeps the payment unconfirmed when a checkout with
unmarked card fields loads a different page. The assistant can record the payment as paid when the
page or a receipt shows it went through. Until the outcome is settled, the wallet includes the
purchase when checking for a possible second payment.

The user can [check an unconfirmed payment](../../guides/wallet.md#check-an-unconfirmed-payment)
against the bank's records. Marking a purchase as paid or never charged changes the wallet record
only. Marking it as never charged also takes it out of spending totals.
