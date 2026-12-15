# phone

The assistant has a phone number of its own. A text wakes the conversation only when a wake rule
that the model set matches its sender, and the model then reads it with its phone tools. A text the
model sends waits for the user's approval, unless an "Always allow" rule covers that number.

## Sub-features

- wake-rule: the model sets a rule for texts from a number, such as `+61422222222`, with a time
  window.
- no-wake: check that nixie stores a text from a number outside the wake rules without starting a
  turn.
- wake: a matching text starts a turn, and the model reads it as outside content.
- send: on the approvals page, check the number on the `phone.send` card. Expand "Remember a
  permission" and choose "Always allow" for that number. Check that nixie sends the next text to
  that number without asking and still asks for another number.

## How a user reaches it

- Ask in the conversation to watch for a text, or to text someone. The model sets the rule, or calls
  `phone.send`.
- Text the assistant's number. Approve a held text on the approvals page.

## How to drive it

Start the test build with `NIXIE_VERIFY_PHONE=1` to give the assistant a number on an in-memory
provider. Queue a reply that sets the rule. Send a message as the [chat map](feature-chat.md)
describes, then read the rule.

```wringer
bun verify action script-reply --text 'I will watch for the text.' --phone-watch '{"from":"+61422222222"}'
bun verify db query "select match, window_ms from wake_rules"
```

Queue a reply for the turn that a matching text starts. Deliver a text with a code no earlier check
used. Advance the clock to the next poll. Check that `model received` finds at least one request
with the code. Look for the incoming text in `phone_texts` and the pending reply in
`data.proposals`.

```wringer
bun verify action script-reply --text 'I read the text and answered it.' --phone-read '{"from":"+61422222222"}' --phone-send '{"to":"+61422222222","body":"Thanks, I will be there."}'
bun verify action deliver-text --from +61422222222 --body 'Your code is 481516.'
bun verify action advance-clock --minutes 1
bun verify model received --text '481516'
bun verify db query "select short_id, received_at from phone_texts order by received_at desc limit 1"
bun verify proposals --tool phone.send
```

Deliver a text from another number, such as `+61433333333`. Check that nixie stored it in
`phone_texts` without starting a turn.

## Gotchas

- Run `action advance-clock --minutes 1` after each delivery, so the poll reads the number.
- `--phone-send` queues a held text, so the turn's closing reply comes before the user's answer.
  Queue a reply for the turn that the answer starts before you approve it.
- The provider in memory and `deliver-text` need the test build, so phone runs on `local` only.
