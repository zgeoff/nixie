# notices-page

Contents: [Journey](#journey), [End state](#end-state).

The notices page at `/notices` turns web push notices on for the browser that shows it. The local
test build holds a VAPID key pair, so the page offers the Turn on notices button. A journey cannot
give the notification permission or reach a browser vendor's push service, so this journey checks
that the page offers the button, that the menu links it, and that nixie holds no subscription until
the user taps. The unit, browser and in-process tests cover the subscription and the notice itself.

Run this journey on `local` only. On `preview` and `prod`, skip it, and list the feature as not
verified there in your reply.

Before you start, run `bun verify up --restart` and `bun verify doctor`, then
[sign-in-enrol](feature-sign-in-enrol.md).

## Journey

1. Record every later command of this journey under this feature, and open the page:

   ```bash
   bun verify use --feature notices-page
   bun verify browser goto /notices
   bun verify browser snapshot --until-text 'Turn on notices'
   ```

   Expect: all three commands exit 0. The snapshot shows the heading "Notices" and the button "Turn
   on notices".

2. Check that nixie holds no subscription yet:

   ```bash
   bun verify db query "select count(*) as subscriptions from push_subscriptions"
   ```

   Expect: one row, with `subscriptions` 0.

## End state

- Step 1: the page offered the Turn on notices button, so nixie holds a VAPID key pair and the
  browser can receive notices.
- Step 2: tapping nothing left no subscription.

Once the end state matches, run `bun verify done`.
