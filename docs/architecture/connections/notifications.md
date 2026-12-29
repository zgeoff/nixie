# When the browser alerts the user

Two questions can arrive while the user is away and one can expire before the phone lights up. nixie
reads what still needs attention as it sends the notice, so the notice shows the question of each
card that waits then. The assistant can send words of its own, and a due reminder sends its name.

```mermaid
flowchart LR
    Waiting[What waits now] --> Decide[Compare with last notice]
    Last[Items already covered] --> Decide
    Decide -->|Wait| Later[Check again]
    Later --> Waiting
    Decide -->|Tell the user| Notice[Notice]
    Ring[Incoming call] --> Push[Push per browser]
    Message[Message or due reminder] --> Push
    Notice --> Push
    Push --> Service[Browser push service]
```

The [browser](web.md) reports when the user has nixie on screen. [Calls](calls.md) decide separately
when to ring. The user can [turn on notices](../../guides/notices.md) in several browsers.

## What the lock screen shows

A push is encrypted for one browser, so the push service never reads the words. The phone shows
them, also while it is locked, unless the phone hides them.

The cards that wait share one notice, with a line for each, and a new one replaces it. Each message
has a notice of its own, so a change in what waits never removes it.

The server remembers which items a notice covered. A notice of two cards can replace another notice
of two and still warrant an alert if a new question replaced one the user answered. Conversely, when
the user answers one of two questions, a silent update can correct the notice without asking for
attention again.

An unanswered question can expire without anyone touching a device. The server can schedule a fresh
notice for that deadline and checks again just before recording it. After a restart it still knows
which items the previous notice covered, even if it has to restart the short wait that groups new
arrivals.

## When a notice waits

A live call holds back the notice of what waits. A recently visible page holds back its alerts and
its first notice, but a silent correction to a previous one can still go through. Urgency can break
through quiet hours. It doesn't cancel the wait for a live call to end.

Only quiet hours hold a message or a reminder, and they don't hold one that the assistant marks
urgent.

The server checks each browser separately. A ring carries a link back to nixie and can arrive while
a page is open. A push service accepting the notice doesn't mean the user answered.
