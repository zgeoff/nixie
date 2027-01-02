# texts

The assistant has a phone number of its own. It sends texts from it, reads the ones that arrive, and
can wait for one. nixie asks the user before a text goes to a number they don't know. On `local`, a
stand-in answers in place of the phone provider, so no real text goes out.

## Sub-features

- connect: the user types the number and an API key of its provider on `/texts`, and confirms with a
  passkey.
- number: look for the connected number above "Replace the key" and "Disconnect". Check that the
  number stays in view while you edit the key. The page shows no texts.
- wait: a text that the assistant waits for comes into the conversation and starts a turn. nixie
  keeps any other text and starts no turn.
- read: the assistant lists the texts that arrived, reads one and forgets one. The user asks for
  that in the conversation.
- send: a text to an unknown number puts a card in Approvals, where the user can edit the words or
  mark the number known. A text to a known number goes at once, and one to a blocked number never
  goes.
- real-provider: a text at the real provider. Can't be driven: it needs a paid number.

## How a user reaches it

- In Tinker, open "Texts".
- In the conversation, ask the assistant to send a text, read incoming texts or tell you when one
  arrives.

## How to drive it

Use `local` for these steps. A preview has no text provider stand-in even with scripted replies.
Read the stand-in's number and key, and type them on the page:

```wringer
bun verify texts provider
bun verify browser goto /texts
bun verify browser type --role textbox --name 'Phone number' --value '+15550100002'
bun verify browser type --label 'API key secret' --value 'pearTreeOrchardGateLanternQuartz'
```

Fill "Account SID" and "API key SID" the same way, and press "Connect". If the browser asks for a
passkey, press "Add a passkey".

Check the number above "Connected to Twilio" or beside it. Press "Replace the key" and then
"Cancel". Press "Disconnect" and check the number in the dialog. Press "Keep" and check that the
number stays connected. "Disconnect it" erases the key and stops queued texts.

Queue a reply that sets a wait, and send a message as the [chat map](feature-chat.md) says. Before
you deliver the text, queue the reply for the turn that the text starts:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"triggers_set","input":{"when":{"on":"texts.arrived","match":{"body":"garden"}}}}]}' --text 'I will listen.'
bun verify action script-reply --text 'The gate is open.'
bun verify action deliver-text --from +15550100001 --body 'The garden gate is open'
```

To read what arrived, queue a reply that calls `texts_list`, send a message, and find the texts in
`bun verify model input`.

To send a text, queue a reply that calls `texts_send`, and send a message. Answer the card in
Approvals as the [approvals map](feature-approvals.md) says. Then read the text at the stand-in:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"texts_send","input":{"to":"+15550100001","body":"On my way"}}]}' --text 'The card waits for you.'
bun verify texts provider
```

## Gotchas

- nixie asks the provider for new texts every 20 seconds, so wait that long before you say that a
  text did not arrive.
- nixie saves a wrong key too. To see on the failures page that `texts.poll` keeps failing, move the
  clock a few minutes.
- `action reset-data` empties the stand-in too.
