# spend-off

Contents: [Journey](#journey), [End state](#end-state).

A nixie whose config has no `spendStop` section has no spending stop. It counts no model turn
against a limit, never pauses for spending, answers each `spend` procedure with the error that the
feature is off, and leaves `spend` out of the features that `nixie.read` reports. The web client
hides the Spending entry of its menu, and a direct visit to `/spend` shows the page that says the
feature is off in this nixie.

Run this journey on an `up` with no spending gateway, because the spend routes journey needs one:

- On `local`, run `bun verify up --restart` without `NIXIE_VERIFY_SPEND`, then `bun verify doctor`.
  When an earlier journey started nixie with that variable, this `up` turns spending off again.
- On `preview`, the config has no `spendStop` section, so run the journey as it is.

## Journey

1. Sign the browser in, and open the conversation page. It shows the Send button and, in the menu,
   no link named "Spending".

   ```bash
   bun verify use --feature spend-off
   bun verify sign-in
   bun verify browser goto /
   bun verify browser snapshot --until-text 'Send' --until-no-text 'link "Spending"'
   ```

2. Visit the spending page by its address. It shows that the feature is off, and no list of routes
   or providers.

   ```bash
   bun verify browser goto /spend
   bun verify browser snapshot --until-text 'This feature is off in this nixie' --until-no-text 'Provider'
   bun verify judge 'The page says that the feature is off and lists no routes and no providers.'
   ```

## End state

- In step 1, the menu held no Spending entry.
- In step 2, the spending page said that the feature is off in this nixie.
