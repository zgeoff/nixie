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
    Fill -->|Stopped after typing| Unknown[Unconfirmed]
    Fill -->|Submitted| Page{Back at shop with card fields and bank check gone?}
    Page -->|Yes| Paid[Paid]
    Page -->|No or unreadable| Unknown
    Start -->|Crash without a result| Unknown
```

The server decides whether it can [try again](sends.md). The [secrets service](secrets.md) checks
the fields before releasing the card to the browser. The user can
[check an unconfirmed payment](../../guides/wallet.md#check-an-unconfirmed-payment) against the
bank's records.

## The shop and the payment frame

A shop can embed part of a payment processor's site in its checkout. The user sees the shop's page,
but the processor receives the card through this embedded page, called a frame. A rule allowing
purchases at the shop can cover that checkout without listing the processor separately. Rules that
require approval or forbid the processor can still match the frame. The page makes the payment, so
looking only at connections from the server would miss who receives the card.

The card can go into the shop's own page or a frame directly inside it whose site the action named.
The browser can't follow the form into a further nested frame on the strength of the outer frame's
address. A change of card version while the action waits also stops the fill.

## The amount at the time of approval

A total that contradicts the declared amount stops the payment. A missing total leaves a different
question for the [rules](rules.md). The user may want to allow payment when the total is clear and
ask when it isn't. The server converts the amount into the currency the rules use. Without an
exchange rate, the price can still be unknown to the rules even when the checkout shows a total.

The wallet checks again for an earlier unconfirmed purchase just before typing. If a matching
payment became uncertain while this one waited, the old decision didn't account for the risk of
paying twice. The wallet refuses the later request so the next decision can take both into account.

## After the browser stops answering

The wallet checks its own record of starting the payment. If that record is absent, the browser
couldn't have received the card through this attempt. A restored copy is different. It might predate
the record, so absence in the copy proves nothing.

Once the payment might have gone through, nixie never retries it automatically. A normal return to
the shop with the card fields gone and no outstanding bank check counts as paid based on the page
alone. Only the bank can settle an uncertain charge for the user. Marking a purchase as never
charged takes it out of spending totals and the check for repeat payments. It doesn't send anything
to the shop.
