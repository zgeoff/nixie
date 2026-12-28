# When the browser alerts the user

Two questions can arrive while the user is away and one can expire before the phone lights up. nixie
counts what still needs attention when it prepares the notice. The user can read the details after
opening nixie, so the push service and the lock screen don't need the words of a question.

```mermaid
flowchart LR
    Waiting[What waits now] --> Decide[Compare with last notice]
    Last[Items already covered] --> Decide
    Decide -->|Wait| Later[Check again]
    Later --> Waiting
    Decide -->|Tell the user| Notice[Notice]
    Ring[Incoming call] --> Push[Push per browser]
    Notice --> Push
    Push --> Service[Browser push service]
```

The [browser](web.md) reports when the user has nixie on screen. [Calls](calls.md) decide separately
when to ring. The user can [turn on notices](../../guides/notices.md) in several browsers.

## What the count hides

The server remembers which items a notice covered. A count of two can replace another count of two
and still warrant an alert if a new question replaced one the user answered. Conversely, when the
user answers one of two questions, a silent update can correct the number without asking for
attention again.

An unanswered question can expire without anyone touching a device. The server can schedule a fresh
count for that deadline and checks again just before recording a notice. After a restart it still
knows which items the previous notice covered, even if it has to restart the short wait that groups
new arrivals.

## When a notice waits

A live call holds back count updates. A recently visible page holds back alerts and a first count,
but a silent correction to a previous count can still go through. Urgency can break through quiet
hours. It doesn't cancel the wait for a live call to end.

The server checks each browser separately. For a browser that locks itself, it can say that
something changed without saying how many things wait. A ring carries a link back to nixie and can
arrive while a page is open. A push service accepting the notice doesn't mean the user answered.
