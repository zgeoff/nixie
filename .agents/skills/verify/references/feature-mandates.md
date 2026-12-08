# mandates

A mandate lets nixie act under allow rules until it ends, at midnight by default and within 24 hours
at most. The model can propose one, and the user can propose one on the mandates page. Each rule can
hold a condition, a `cel` expression with a note: the rule matches a call only when its fixed fields
match and the condition holds. The user starts a mandate from its approval card, which needs a
passkey.

## Sub-features

- proposal-card: the approvals page lists the mandate under "Always asks" as "Allow <tool>, until
  <time>, when its condition holds.". Expanded, it shows the title, the end, each rule with "nixie's
  note:", "The condition:" in words and a "Show the expression" control, what each rule will not
  cover, why nixie asked, and the buttons "Start the mandate", "Defer" and "Decline".
- mandates-page: `/mandates` lists the mandates "In force", each with its rules, its end and an "End
  now" button, and a form "Propose a mandate" with a title, an optional end and one group per rule.
- condition: once the mandate is in force, a call that its condition covers runs with no card, and a
  call it doesn't cover waits for approval as before.

## How a user reaches it

- The model proposes a mandate in a turn of the conversation. Open "Proposals", expand the entry,
  and press "Start the mandate".
- Open `/mandates` from the "Mandates" link on the approvals page, or by its path, and fill "Propose
  a mandate".

## How to drive it

On `local`, queue a reply that proposes a mandate with one conditional rule for `memory.remember`,
send a message as the `chat` map says, and read the card on the approvals page:

```wringer
bun verify action script-reply --rule-condition '{"title":"Owner facts","cel":"args.subject == \"owner\"","note":"Only for facts about the user."}' --text 'The mandate waits for your approval.'
bun verify browser goto /proposals
bun verify browser snapshot --until-text 'when its condition holds.'
```

Expand the entry with `browser click --ref` on the ref of its summary line, from the snapshot. A
browser that `bun verify` drives can't give a passkey, so start the mandate as the user would with
this action, then read the stored answer and the mandates page:

```wringer
bun verify action approve-held-mandate
bun verify db query "select state from proposals where family = 'rule_change'"
bun verify browser goto /mandates
```

To see the condition act, queue `action script-reply --memory '<fact>' --text '<reply>'` and send a
message that doesn't state the fact. The scripted call leaves `subject` out, so the subject is
`owner`: a condition on `"owner"` keeps the item at once, and one on another subject leaves it
waiting on the approvals page. Read `select state from memory_items` before and after.

## Gotchas

- `browser click --text` misses the entry's summary, whose text sits in several elements. Click its
  ref.
- The press of "Start the mandate" needs a passkey, which a browser that `bun verify` drives can't
  give. Say in `--not-reached` of `done` that you started the mandate with
  `action approve-held-mandate`.
- The test build's clock starts in 1970, so the mandate ends in 1970 on `local`.
- Earlier checks in the same run may leave memory items. Compare the rows before and after, never
  the count alone.
