# notices

The user can turn on web push notices for the current browser on the Notices page. When something
waits for the user and no client shows nixie, nixie sends each subscribed browser a notice with a
count. The user can tap the notice to open the proposals. When the user enables
[automatic locking](feature-client-lock.md), nixie hides the count even while the browser is open.

## Sub-features

- page: `/notices` shows the heading "Notices", a link to "Proposals", and what a notice holds.
- blocked: in a browser that refuses the notification permission, the page says the browser blocks
  notices and how to allow them, and nixie stores no subscription.
- subscribe: in a browser that allows notices, the page subscribes it, and `push_subscriptions`
  holds its subscription. Can't be driven: the browser that `bun verify` drives refuses the
  permission and reaches no push service.

## How a user reaches it

- Open "Notices" in the main navigation.

## How to drive it

Read the blocked state, and that the store holds no subscription for this browser:

```wringer
bun verify browser goto /notices
bun verify browser snapshot
bun verify db query "select * from push_subscriptions"
```

## Gotchas

- Say in `--not-reached` of `done` that the subscription and the notice itself were not reached. The
  repo's unit, browser and in-process tests cover them.
- The local test build holds a key pair for push, so the page never says nixie holds no keys.
