# When the browser alerts the user

Two questions can arrive while the user is away, and one can expire before the phone lights up. Just
before sending a notice, nixie checks which cards still need an answer and includes each card's
question. The same notice tells of each open
[platform issue](../server/starting.md#platform-issues). The assistant can send a separate message.

```mermaid
flowchart LR
    Waiting[What waits now] --> Decide[Compare with last notice]
    Last[Items already covered] --> Decide
    Decide -->|Wait| Later[Check again]
    Later --> Waiting
    Decide -->|Tell the user| Notice[Notice]
    Ring[Incoming call] --> Push[Push per browser]
    Message[Message] --> Push
    Notice --> Push
    Push --> Service[Browser push service]
```

The [browser](web.md) reports when the user has nixie on screen. [Calls](calls.md) decide separately
when to ring. The user can [turn on notices](../../guides/notices.md) in several browsers.

## What the lock screen shows

nixie encrypts each push for one browser, so the push service cannot read the text. The phone
displays the text even when locked, unless its settings hide notification previews.

Waiting cards and open platform issues share one notice, with one line for each. A tap opens the
page that fixes them when they all share one, and the approvals page otherwise. Each update replaces
that notice. When an issue that still waits says something new, the replacement makes no sound. Each
message has its own notice, so updating the cards leaves messages in place.

The server remembers which cards the previous notice covered. If a new question replaces one the
user answered, nixie can alert the user even though the number of questions stays the same. If the
user answers one of two questions and no new question arrives, nixie can remove the answered
question silently.

An unanswered question can expire without anyone touching a device. The server can schedule an
update for the expiry time and checks which cards still need an answer just before recording the
notice. After a restart, the server still knows which cards the previous notice covered, even if it
has to restart the short wait that groups new arrivals.

## When a notice waits

During a call, nixie holds all updates to the notice for waiting cards. While the user has nixie on
screen or has just left it, nixie holds the first notice and any further alerts. It can still update
an existing notice silently. An urgent card can trigger an alert during quiet hours, but the alert
still waits for a live call to end.

The user gets messages even during calls or with a page open. Quiet hours delay ordinary messages.
The assistant can mark a message urgent to send it straight away.

If a browser's push service says it's busy and took nothing, nixie can try again. For each browser,
nixie remembers how many of the three tries remain, even across a restart. Waiting for quiet hours
to end uses no attempt for a message. If the service might already have taken the notice, nixie
stops so the user doesn't get it twice.

The server checks each browser separately. nixie tries only once to notify a browser of an incoming
call. A ring carries a link back to nixie and can arrive while a page is open or during quiet hours.
A push service accepting the notice doesn't mean the user answered.
