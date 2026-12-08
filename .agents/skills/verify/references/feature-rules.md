# rules

A rule conflict means nixie changed a rule while the definitions repo changed the same rule. nixie
keeps its own version in force until the user chooses. The rules page lists each conflict with both
versions side by side, and the user keeps one.

## Sub-features

- conflicts: `/rules` shows the region "Rule conflicts", headed "Conflicts", with "The repo changed
  a rule that nixie also changed.". Each entry names the rule, such as `ask-mail`, shows "Nixie's
  rule" beside "The repo's rule" in words, and has the buttons "Keep nixie's rule" and "Keep the
  repo's rule".
- resolve: after a choice, the entry leaves the list, and the list "Resolved conflicts" shows
  "<rule> now reads:" with the version that applies.
- empty: with no conflict, the page shows the heading "Rules" and the "Approvals" link only.

## How a user reaches it

- Open the "Rules" link on the approvals page, or open `/rules`.

## How to drive it

Start the run with `NIXIE_VERIFY_RULE_CONFLICT=1`. It gives the rule `ask-mail` a change in nixie
that denies `mail.send`, and has the repo ask before `mail.reply` and `mail.send`, so the first seed
lists the conflict. Read the rule's state, then choose on the page:

```wringer
bun verify db query "select rule_id, state from runtime_rules"
bun verify browser goto /rules
bun verify browser snapshot --until-text "Keep the repo's rule"
bun verify browser click --role button --name "Keep the repo's rule"
bun verify browser snapshot --until-text 'Resolved conflicts'
```

Read the choice beyond the page. Keeping the repo's rule retires nixie's change:

```wringer
bun verify db query "select payload from records where kind = 'rules.conflict_resolved'"
```

## Gotchas

- The conflict is gone after one choice. To drive the other button, start a new run with
  `NIXIE_VERIFY_RULE_CONFLICT=1 bun verify up --restart`.
- A start without the variable has no conflict, so the page shows no list.
