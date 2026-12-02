# notices-page

The notices page at `/notices` turns web push notices on for the browser that shows it. The local
test build holds a VAPID key pair, so the page never says that nixie holds no keys. The journey's
browser refuses the notification permission and cannot reach a browser vendor's push service, so
this journey checks that the page shows the refused state, that the menu links the page, and that
nixie holds no subscription. The unit, browser and in-process tests cover the subscription and the
notice itself.

Run this journey on `local` only. On `preview` and `prod`, skip it, and list the feature as not
verified there in your reply.

## Journey

1. Sign the browser in, then open the page. It shows the refused state, never the line that nixie
   holds no web push keys, and the menu links the page:

   ```bash
   bun verify use --feature notices-page
   bun verify sign-in
   bun verify browser goto /notices
   bun verify browser snapshot --until-text 'heading "Notices"' --until-text 'This browser blocks notices from nixie. Allow them in its site settings.' --until-text 'link "Notices"' --until-no-text 'holds no web push keys'
   ```

2. Check that nixie holds no subscription yet:

   ```bash
   bun verify db query "select count(*) as subscriptions from push_subscriptions" --expect-data '{"rows":[{"subscriptions":0}]}'
   ```

## End state

- Step 1: the page showed that the browser blocks notices, so nixie holds a VAPID key pair and the
  page read the browser's own state.
- Step 2: nixie holds no subscription.
