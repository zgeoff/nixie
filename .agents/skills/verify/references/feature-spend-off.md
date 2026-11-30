# spend-off

Contents: [Journey](#journey), [End state](#end-state).

A nixie whose config has no `spendStop` section has no spending stop. It counts no model turn
against a limit, never pauses for spending, answers each `spend` procedure as if no stop stood and
no limit were set, and leaves `spend` out of the features that `nixie.read` reports. The web client
hides the Spending entry of its menu, and a direct visit to `/spend` shows the page that says the
feature is off in this nixie.

Run this journey on an `up` with no spending gateway, because the spend routes journey needs one:

- On `local`, run `bun verify use --target local`, then `bun verify up --restart` without
  `NIXIE_VERIFY_SPEND`. When an earlier journey started nixie with that variable, this `up` turns
  spending off again.
- On `preview`, the config has no `spendStop` section, so run the journey as it is.

Before you start, run that `up` and `bun verify doctor`, then do
[sign-in-enrol](feature-sign-in-enrol.md), because the journey needs a signed-in user.

## Journey

1. Record every later command of this journey under this feature, and open the conversation page:

   ```bash
   bun verify use --feature spend-off
   bun verify browser goto /
   bun verify browser snapshot --until-text 'Send'
   ```

   Expect: all three commands exit 0. The snapshot shows the Send button and, in the menu, no link
   named "Spending".

2. Visit the spending page by its address:

   ```bash
   bun verify browser goto /spend
   bun verify browser snapshot --until-text 'This feature is off in this nixie'
   ```

   Expect: both commands exit 0. The snapshot shows the text that the feature is off, and no list of
   routes or providers.

## End state

- In step 1, the menu held no Spending entry.
- In step 2, the spending page said that the feature is off in this nixie.

Once the end state matches, run `bun verify done`. When a command fails, follow its row in
[Exit codes](exit-codes.md), and skip `done`. When every command exits 0 but the end state differs,
such as a menu that still shows the Spending entry, skip `done` and follow step 5 of Check a change
in [SKILL.md](../SKILL.md). Fix the app's code when your change broke the feature. Otherwise list
the feature in your reply with the end state you expected and the `data` you got. When `done` itself
fails, follow its row in Exit codes and run the journey again.
