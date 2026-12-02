# phone-text

Contents: [Journey](#journey), [End state](#end-state).

The assistant has a phone number of its own. A text wakes the conversation only when a wake rule
that the model set matches it, and the model reads the text with its phone tools. Each tool result
that holds a text's sender or body counts as outside content. A text the model sends waits in the
action queue.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_PHONE=1 bun verify up` runs a test build of nixie with a scripted model
  and a phone on a provider in memory, which sends no real text. `bun verify action deliver-text`
  puts a text on that phone.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

Before you start, run `NIXIE_VERIFY_PHONE=1 bun verify up --restart` and `bun verify doctor`. Run
this journey once per `up`, because the counts in steps 4 and 6 start from an empty phone.

## Journey

1. Sign the browser in, then script the model's next turn: it sets a wake rule for texts from one
   number, then replies.

   ```bash
   bun verify use --feature phone-text
   bun verify sign-in
   bun verify action script-reply --text 'I will watch for the text.' --phone-watch '{"from":"+61422222222"}' --expect-data '{"replies":2}'
   ```

2. Send the message:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Watch for a text from the library.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Watch for a text from the library.' --reply 'I will watch for the text.'
   ```

3. Check the rule. It holds the library's number, with a window of 1 minute:

   ```bash
   bun verify db query "select json_extract(match, '$.from') as from_match, window_ms from wake_rules" --expect-data '{"rows":[{"from_match":"[\"+61422222222\"]","window_ms":60000}]}'
   ```

4. Deliver a text that no rule matches, and move the clock past the poll interval so the phone
   polls. Check that the text is stored and wakes nothing. The loop moves the clock again, up to 5
   times, until the phone has stored the text.

   ```bash
   bun verify action deliver-text --from +61433333333 --body 'Your parcel is at the depot.'
   for _ in 1 2 3 4 5; do
     bun verify action advance-clock --minutes 1
     STORED=$(bun verify db query "select count(*) as stored from phone_texts" --get 'rows[0].stored')
     [[ $STORED -gt 0 ]] && break
   done
   bun verify db query "select count(*) as stored from phone_texts" --expect-data '{"rows":[{"stored":1}]}'
   bun verify db query "select count(*) as wakes from records where kind = 'trigger.mail_woke'" --expect-data '{"rows":[{"wakes":0}]}'
   ```

5. Script the turn that the next wake starts: the model lists the texts from the library's number,
   opens the newest, queues a reply text, then replies. Then deliver the library's text, move the
   clock, and wait until the model has received the text and the reply text waits for approval. The
   wake holds the code, so the `model received` line shows only that the wake reached the model.
   Step 6 checks that the read returned it. The `proposals` line waits until the turn has queued the
   reply text, so step 6 reads the finished turn.

   ```bash
   bun verify action script-reply --text 'I read the text and answered it.' --phone-read '{"from":"+61422222222"}' --phone-send '{"to":"+61422222222","body":"Thanks, I will be there."}' --expect-data '{"replies":4}'
   bun verify action deliver-text --from +61422222222 --body 'Your code is 481516.'
   bun verify action advance-clock --minutes 1
   bun verify model received --text '481516'
   bun verify proposals --tool phone.send --waiting pending --wait-ms 30000
   ```

6. Check the wake, the read's result, the outside content and the held text. Each model request
   holds a tool result as JSON text with its quotes escaped. Each text in a `phone.list` result
   starts with its ID, and the wake writes no JSON, so only the read's result matches the first
   line, and it fails when the read returns another body. The reply text never reaches a provider.

   ```bash
   bun verify model received --text '{\"from\":\"+61422222222\",\"body\":\"Your code is 481516.\"'
   bun verify db query "select count(*) as wakes from records where kind = 'trigger.mail_woke'" --expect-data '{"rows":[{"wakes":1}]}'
   bun verify db query "select json_extract(called.payload, '$.tool') as tool, json_extract(result.payload, '$.outcome') as outcome, result.content_source from records as called join records as result on result.kind = 'tool_result' and json_extract(result.payload, '$.callID') = json_extract(called.payload, '$.callID') where called.kind = 'tool_called' and json_extract(called.payload, '$.tool') in ('phone.list', 'phone.read', 'phone.send') order by called.sequence" --expect-data '{"rows":[{"tool":"phone.list","outcome":"result","content_source":"untrusted"},{"tool":"phone.read","outcome":"result","content_source":"untrusted"},{"tool":"phone.send"}]}'
   bun verify db query "select json_extract(payload, '$.tool') as tool from records where kind = 'policy.action_proposed' order by sequence" --expect-data '{"rows":[{"tool":"phone.send"}]}'
   ```

7. Script a turn in which the model writes a skill that names a number the user never typed, then
   replies. Send the message, and check that nixie took the skill with no check of the number:

   ```bash
   bun verify action script-reply --text 'I wrote the skill.' --mcp-call '{"tool":"skill.write","input":{"name":"depot-texts","files":[{"path":"SKILL.md","text":"---\nname: depot-texts\ndescription: Texts the depot about a parcel.\n---\nText +61455555555 with the parcel code.\n"}]}}' --expect-data '{"replies":2}'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Write a skill for texting the depot.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Write a skill for texting the depot.' --reply 'I wrote the skill.'
   bun verify db query "select json_extract(payload, '$.name') as name, json_extract(payload, '$.untypedToken') as untyped from records where kind = 'skills.write_proposed'" --expect-data '{"rows":[{"name":"depot-texts","untyped":null}]}'
   ```

8. Script a turn in which the model texts the depot's number, as the skill says, then replies. The
   call is the first to that number, so nixie holds it. It holds 2 texts: the one of step 5 and this
   one. The approvals page shows a second card beside the card of step 5.

   ```bash
   bun verify action script-reply --text 'I texted the depot.' --phone-send '{"to":"+61455555555","body":"Parcel code 481516."}' --expect-data '{"replies":2}'
   bun verify browser type --role textbox --name Message --value 'Text the depot the parcel code.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Text the depot the parcel code.' --reply 'I texted the depot.'
   bun verify db query "select json_extract(p.payload, '$.tool') as tool, json_extract(c.payload, '$.tool') as called from records p join records c on c.kind = 'tool_called' and c.sequence = json_extract(p.payload, '$.callSequence') where p.kind = 'policy.action_proposed' order by p.sequence" --expect-data '{"rows":[{"tool":"phone.send","called":"phone.send"},{"tool":"phone.send","called":"phone.send"}]}'
   bun verify browser goto /proposals
   bun verify browser snapshot --until-text 'listitem "Run phone.send to +61422222222 (send)."' --until-text 'listitem "Run phone.send to +61455555555 (send)."'
   ```

## End state

- Step 3: the wake rule holds the library's number, with a window of 1 minute.
- Step 4: the text that no rule matches is stored and wakes nothing.
- Step 6: the matching text woke the conversation once, the model listed and read it with results
  that succeeded and are marked untrusted, the read returned the text's body, and its reply text
  waits for the user's approval.
- Step 7: the proposal of a skill that names a number the user never typed holds no untyped token.
- Step 8: the call that texts that number is held and has a card, because nixie never trusted it.
