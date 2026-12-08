# notices

The notices page turns web push notices on for the browser that shows it. When something waits for
the user and no client shows nixie, nixie sends each subscribed browser a notice with a count, and a
tap opens the proposals.

## Sub-features

- page: `/notices` shows the heading "Notices", a link to "Proposals", and what a notice holds.
- blocked: in a browser that refuses the notification permission, the page says "This browser blocks
  notices from nixie. Allow them in its site settings.", and nixie stores no subscription.
- subscribe: in a browser that allows notices, the page subscribes it, and `push_subscriptions`
  gains a row.

## How a user reaches it

- Open "Notices" in the main navigation.

## How to drive it

The browser that `bun verify` drives refuses the permission and reaches no push service, so read the
blocked state and the empty store:

```wringer
bun verify browser goto /notices
bun verify browser snapshot --until-text 'This browser blocks notices from nixie.'
bun verify db query "select count(*) as subscriptions from push_subscriptions"
```

## Gotchas

- Say in `--not-reached` of `done` that the subscription and the notice itself were not reached. The
  repo's unit, browser and in-process tests cover them.
- The local test build holds a key pair for push, so the page never says nixie holds no keys.
