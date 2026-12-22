# chat

The user types a message into the conversation page and presses Send. nixie records the message,
runs a turn of the model, records the reply, and shows the reply under the message.

## Sub-features

- turn: the "Conversation" list shows the message after "You", then the reply after "nixie ·
  assistant".
- tool-calls: while a turn runs, a collapsed group such as "Used 1 tool" stands above the reply.
- failed-turn: when the model gives no answer, a message after "nixie · conversation" says why, and
  an alert with the button "Retry" stands above the composer.
- forget: each message and reply has a "Forget" button, which asks you to confirm with "Forget for
  good" or "Keep". A forgotten message stays in the list as "— forgotten".
- composer: the textbox "Message" and the button "Send".

## How a user reaches it

- Open `/`, the "Conversation" link of the main navigation, type into "Message" and press "Send".

## How to drive it

Queue the reply first, then send the message the way a user does, and read the records the turn
wrote. `data.records` holds your message, then the reply:

```wringer
bun verify action script-reply --text 'The heron left the pond at dawn.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'Where did the heron go?'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'The heron left the pond at dawn.'
bun verify conversation turn
```

To see a tool call, queue a reply that makes one, such as a reminder, and send a message. The
records name each tool the turn called, and how the call ended:

```wringer
bun verify action script-reply --text 'I will remind you.' --reminder '{"text":"Feed the heron","inMinutes":600}'
bun verify browser type --role textbox --name Message --value 'Remind me to feed the heron.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'I will remind you.'
bun verify conversation turn
```

Read what the model was sent with `bun verify model input`, or count the requests that hold a text:

```wringer
bun verify model received --text 'Where did the heron go?'
```

To see a failed turn, send a message with no reply queued. Then queue a reply, and press "Retry".

To forget a message, press its "Forget" by ref, then "Forget for good". Read the page, then the
erasure beyond it:

```wringer
bun verify browser click --role button --name 'Forget for good'
bun verify browser snapshot --until-text 'forgotten'
bun verify db query "select kind from events_log where kind like '%erased%' order by seq desc limit 3"
```

## Gotchas

- `conversation turn` reads only the records since `use --feature`, so run `use` before you send.
- The tool group goes from the page after a reload. Read the turn's calls in `conversation turn`.
- Only the user can forget a message: the model has no tool for it, so no reply can ask to.
