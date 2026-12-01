# notices-page

Contents: [Journey](#journey), [End state](#end-state).

The notices page at `/notices` turns web push notices on for the browser that shows it. The local
test build holds a VAPID key pair, so the page never says that nixie holds no keys. The journey's
browser refuses the notification permission and cannot reach a browser vendor's push service, so
this journey checks that the page shows the refused state, that the menu links the page, and that
nixie holds no subscription. The unit, browser and in-process tests cover the subscription and the
notice itself.

Run this journey on `local` only. On `preview` and `prod`, skip it, and list the feature as not
verified there in your reply.

Before you start, run `bun verify up --restart` and `bun verify doctor`, then
[sign-in-enrol](feature-sign-in-enrol.md).

## Journey

1. Record every later command of this journey under this feature, and open the page:

   ```bash
   bun verify use --feature notices-page
   bun verify browser goto /notices
   bun verify browser snapshot --until-text 'blocks notices'
   ```

   Expect: all three commands exit 0. The snapshot shows the heading "Notices" and the text "This
   browser blocks notices from nixie. Allow them in its site settings.", with no text that says
   nixie holds no web push keys. The menu holds the link "Notices".

2. Check that nixie holds no subscription yet:

   ```bash
   bun verify db query "select count(*) as subscriptions from push_subscriptions"
   ```

   Expect: one row, with `subscriptions` 0.

## End state

- Step 1: the page showed that the browser blocks notices, so nixie holds a VAPID key pair and the
  page read the browser's own state.
- Step 2: nixie holds no subscription.

Once the end state matches, run `bun verify done`.
