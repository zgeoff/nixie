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

Before you start, run `NIXIE_VERIFY_RULE_CONFLICT=1 bun verify up --restart` and
`bun verify doctor`. Run this journey once per `up`: the conflict is gone after one choice. When
step 2 finds no conflict, run that `up --restart` again and start over.

## Journey

1. Sign the browser in, and check that the rule holds a runtime change and no choice was recorded:

   ```bash
   bun verify use --feature rule-conflicts
   bun verify sign-in
   bun verify db query "select state from runtime_rules where rule_id = 'ask-mail'" --expect-data '{"rows":[{"state":"in_force"}]}'
   bun verify db query "select count(*) as resolved from records where kind = 'rules.conflict_resolved'" --expect-data '{"rows":[{"resolved":0}]}'
   ```

2. Open the rules page, and wait for the conflict. It lists `ask-mail`, with the nixie version
   showing a deny of `mail.send` and the repo version showing an ask for `mail.reply` and
   `mail.send`, and the 2 buttons.

   ```bash
   bun verify browser goto /rules
   bun verify browser snapshot --until-text 'ask-mail' --until-text "Keep nixie's rule" --until-text "Keep the repo's rule"
   bun verify judge 'The ask-mail conflict lists the nixie version with a deny of mail.send beside the repo version with an ask for mail.reply and mail.send.'
   ```

3. Keep the repo's rule, and see the conflict leave. The list reads again after the result shows, so
   one snapshot waits for both the result and the end of the conflict. It shows
   `ask-mail now reads:` followed by the ask rule with `mail.reply`.

   ```bash
   bun verify browser click --role button --name "Keep the repo's rule"
   bun verify browser snapshot --until-text 'Resolved conflicts' --until-text 'now reads:' --until-text 'mail.reply' --until-no-text "Keep the repo's rule"
   bun verify judge 'The text ask-mail now reads: is followed by the ask rule with mail.reply.'
   ```

4. Check what nixie holds:

   ```bash
   bun verify db query "select state from runtime_rules where rule_id = 'ask-mail'" --expect-data '{"rows":[{"state":"retired"}]}'
   bun verify db query "select json_extract(payload, '$.ruleID') as rule, json_extract(payload, '$.keep') as keep from records where kind = 'rules.conflict_resolved'" --expect-data '{"rows":[{"rule":"ask-mail","keep":"repo"}]}'
   ```

## End state

- Step 2: the rules page listed the conflict with both versions and the 2 buttons.
- Step 3: the conflict left the list, and the page showed the repo's version as the rule that
  applies.
- Step 4: the runtime change is retired, and nixie recorded one choice, `repo`, for `ask-mail`.
