# rule-conflicts

Contents: [Journey](#journey), [End state](#end-state).

A rule conflict means nixie changed a rule while the definitions repo changed the same rule. nixie
keeps its own version in force, and the rules page, `/rules`, lists the conflict with both versions
side by side and 2 buttons: "Keep nixie's rule" and "Keep the repo's rule". After a choice, the
conflict leaves the list and the page shows the version that now applies.

Run this journey on `local` only. Start nixie with `NIXIE_VERIFY_RULE_CONFLICT=1` and `up`: `attach`
starts nothing, so the variable has no effect there. The variable gives the rule `ask-mail` a
runtime change that denies `mail.send`, and has the definitions hold an ask rule for `mail.reply`
and `mail.send` in its place. The first seed lists the conflict.

Before you start:

- Run `NIXIE_VERIFY_RULE_CONFLICT=1 bun verify up --restart` and `bun verify doctor`.
- Run [sign-in-enrol](feature-sign-in-enrol.md) when you have not since `up`.
- Run this journey once per `up`: the conflict is gone after one choice. When step 2 finds no
  conflict, run `bun verify up --restart` as above and start again. For any failed command, follow
  [Exit codes](exit-codes.md).

## Journey

1. Record the next commands under this feature, and check that the rule holds a runtime change and
   no choice was recorded:

   ```bash
   bun verify use --feature rule-conflicts
   bun verify db query "select state from runtime_rules where rule_id = 'ask-mail'"
   bun verify db query "select count(*) as resolved from records where kind = 'rules.conflict_resolved'"
   ```

   Expect: the one row in `data.rows` of the first query has `state` `in_force`, and `resolved`
   is 0.

2. Open the rules page, and wait for the conflict:

   ```bash
   bun verify browser goto /rules
   bun verify browser snapshot --until-text "Keep the repo's rule"
   ```

   Expect: the page lists the conflict `ask-mail`, with "Nixie's rule" showing a deny of `mail.send`
   and "The repo's rule" showing an ask for `mail.reply` and `mail.send`, and shows the buttons
   "Keep nixie's rule" and "Keep the repo's rule".

3. Keep the repo's rule, and see the conflict leave:

   ```bash
   bun verify browser click --role button --name "Keep the repo's rule"
   bun verify browser snapshot --until-text 'now reads'
   bun verify browser snapshot --until-no-text "Keep the repo's rule"
   ```

   The list reads again after the result shows, so take the page from the last snapshot. Expect: all
   3 commands exit 0, and the last snapshot shows `ask-mail now reads:` followed by the ask rule
   with `mail.reply`, and no "Keep the repo's rule" button.

4. Check what nixie holds:

   ```bash
   bun verify db query "select state from runtime_rules where rule_id = 'ask-mail'"
   bun verify db query "select json_extract(payload, '$.ruleID') as rule, json_extract(payload, '$.keep') as keep from records where kind = 'rules.conflict_resolved'"
   ```

   Expect: the first query returns one row with `state` `retired`. The second returns one row with
   `rule` `ask-mail` and `keep` `repo`.

## End state

- Step 2: the rules page listed the conflict with both versions and the 2 buttons.
- Step 3: the conflict left the list, and the page showed the repo's version as the rule that
  applies.
- Step 4: the runtime change is retired, and nixie recorded one choice, `repo`, for `ask-mail`.
