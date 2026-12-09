# rule-condition

Contents: [Journey](#journey), [End state](#end-state).

A [rule can hold a condition](../../../../docs/architecture/policy/rules.md): a `cel` expression
with a note. The rule matches a call only when its fixed fields match and the condition holds. The
approval card shows the rule's sentence, the note, the condition in words and the expression behind
a control.

Run this journey on `local` only, because the scripted model exists only in the test build. The test
build's scripted model proposes a mandate whose one allow rule covers `memory.remember` under a
condition on its `subject` argument. A memory item that the user's own words do not state waits for
approval unless an allow rule covers the write. The starter rules cover no memory write, so a write
waits unless the condition covers it, and then nixie keeps it at once. The scripted call leaves
`subject` out, so the subject is `owner`. The first condition is never true and the second always
is.

Run the steps in order, once per `up`: a second pass fails at step 5, where the `memory_items` table
must be empty. Before a second pass, run `bun verify up --restart` and `bun verify doctor`.

## Journey

1. Sign the browser in, then script the model: it proposes a mandate whose condition is never true,
   then replies.

   ```bash
   bun verify use --feature rule-condition
   bun verify sign-in
   bun verify action script-reply --rule-condition '{"title":"Shared facts","cel":"args.subject == \"shared\"","note":"Only for facts about shared things."}' --text 'The mandate waits for your approval.' --expect-data '{"replies":2}'
   ```

2. Send the message.

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Let me remember shared facts without asking.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Let me remember shared facts without asking.' --reply 'The mandate waits for your approval.'
   ```

3. Open the approvals page and read the card. The "Always asks" list holds "Allow memory.remember,
   until <time>, when its condition holds." The time is the end of the mandate's term on the test
   build's clock, so the check only looks for a clock time. Then expand the item. The expanded card
   shows "nixie's note:" with the note, "The condition:" with the condition in words, and a "Show
   the expression" control that holds the expression, each under the rule it belongs to. Press the
   control to show the expression.

   ```bash
   bun verify browser goto /proposals
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Always asks' --until-text 'Allow memory.remember, until' --until-text 'when its condition holds.' --get snapshot)
   PATTERN='until .*[0-9]{2}:[0-9]{2}.*when its condition holds'
   [[ $SNAPSHOT =~ $PATTERN ]]
   ITEM_LINE=$(awk -v text='listitem "Allow memory.remember, until' 'index($0, text) { left = 4 } left > 0 && index($0, "[cursor=pointer]") { print; exit } { left-- }' <<<"$SNAPSHOT")
   [[ $ITEM_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   SNAPSHOT=$(bun verify browser snapshot --until-text "nixie's note:" --until-text 'Only for facts about shared things.' --until-text 'The condition:' --until-text 'args.subject' --until-text 'is "shared"' --until-text 'Show the expression' --get snapshot)
   CONTROL_LINE=$(grep -m1 -F 'Show the expression' <<<"$SNAPSHOT")
   [[ $CONTROL_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   bun verify browser snapshot --until-text 'args.subject == "shared"'
   bun verify judge 'The note, the condition in words and the expression each sit under the "Allow memory.remember" rule they belong to, and the note is labelled as nixie note.'
   ```

4. Approve the mandate. The approvals page asks for a passkey, which a journey cannot give, so the
   action answers with the exemption that a host answer has.

   ```bash
   bun verify action approve-held-mandate --expect-data '{"approved":1}'
   bun verify db query "select state from proposals where family = 'rule_change'" --expect-data '{"rows":[{"state":"approved"}]}'
   ```

5. Make a call that the condition does not cover. The scripted model remembers a fact about the
   user, then replies. The message does not state the fact. The mandate's rule does not match, so
   nixie holds the item.

   ```bash
   bun verify action script-reply --memory 'The user keeps bees on the allotment.' --text 'I will ask before I remember that.'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'I took the bees some sugar water today.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'I took the bees some sugar water today.' --reply 'I will ask before I remember that.'
   bun verify db query "select state from memory_items" --expect-data '{"rows":[]}'
   bun verify db query "select state from proposals where family = 'memory'" --expect-data '{"rows":[{"state":"pending"}]}'
   ```

6. Script a second mandate whose condition is always true, with an exception for the task definition
   `weekly-digest`, and send the message. The conversation's call runs in no task, so the exception
   never skips it.

   ```bash
   bun verify action script-reply --rule-condition '{"title":"Owner facts","cel":"args.subject == \"owner\"","note":"Only for facts about the user.","except":[{"tasks":["weekly-digest"]}]}' --text 'The second mandate waits for your approval.'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Let me remember facts about me without asking.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Let me remember facts about me without asking.' --reply 'The second mandate waits for your approval.'
   ```

7. Read the second mandate's card, whose sentence ends with the exception, then approve the mandate
   and check both mandates.

   ```bash
   bun verify browser goto /proposals
   bun verify browser snapshot --until-text 'when its condition holds, except when it runs as a task of the definition'
   bun verify judge 'The second "Allow memory.remember" card ends its sentence with the exception for the task definition weekly-digest.'
   bun verify action approve-held-mandate
   bun verify db query "select state from proposals where family = 'rule_change' order by created_at" --expect-data '{"rows":[{"state":"approved"},{"state":"approved"}]}'
   ```

8. Make a call that the second condition covers. The second mandate's rule matches, so nixie keeps
   the item with no hold, and the proposals still hold only the `pending` row of step 5.

   ```bash
   bun verify action script-reply --memory 'The user keeps hens on the allotment.' --text 'I remembered that.'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'I fed the hens this morning.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'I fed the hens this morning.' --reply 'I remembered that.'
   bun verify db query "select state from memory_items" --expect-data '{"rows":[{"state":"active"}]}'
   bun verify db query "select state from proposals where family = 'memory'" --expect-data '{"rows":[{"state":"pending"}]}'
   ```

## End state

- Step 3: the card shows the note, the condition in words and the expression, each under its own
  rule and labelled by whose note it is.
- Step 4: the first mandate is approved.
- Step 7: the second mandate's card names its exception for the task definition `weekly-digest`.
- Step 5: nixie held the item that the first condition did not cover.
- Step 8: the item that the second condition covers is active, and nixie added no hold.
