# approvals

nixie holds a call that no rule allows, or that a rule asks about, until the user answers it. Every
card waits on the approvals page. A card that came from a conversation also pops up over that
conversation. A card that a call raised pops up on every page but the approvals page, as the
[calls map](feature-calls.md) says.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- parts: `/approvals` lists the cards as "Did it happen?", "Waiting for a tap", "Always asks",
  "Routine" by task, and "Put off". For when a card waits for a tap, read the
  [locked-secrets map](feature-locked-secrets.md).
- card: each card outside "Did it happen?" is one line that opens. It has "Approve", or the action's
  own name, "Reject" and "Ask me later".
- reject: "Reject" opens a note, and a second press sends it. "Keep it" goes back.
- edit: the user changes the card's text before approving. A card under "Did it happen?" has no
  "Edit", because "Send it again" sends the same words.
- always-allow: the user saves a rule from the card, under "Remember a permission". That takes a
  passkey. The card then says "Rule added", with "Undo".
- several: the user approves the ticked routine cards, or all of them, with one press.
- follow: after the user approves something that nixie sends, such as a web fetch, the card changes
  with no reload until it says how the send ended. While a pause or anything else holds what the
  user approved, the card says that nixie goes on "once the hold ends".
- pop-up: the conversation shows its cards one at a time over its page, until the user answers or
  dismisses each. A card in front stays there when a newer one comes. A dismissed card still waits
  in Approvals.
- one-card: `/approvals/<question ID>` shows one card, whatever became of it. Nothing links to it.
- put-off: a card that the user put off pops up when its time comes. Can't be driven: the browser
  keeps real time, and `advance-clock` moves only nixie's clock.
- rule-card: a card for a rule or a mandate, as the [rules map](feature-rules.md) says.
- list: the assistant can list every waiting card, including questions from tasks. Each result
  includes the card ID, tool and seen state, and who asked when that information is available.
- key: a request to connect with a pasted key waits on a card without showing the key there.
- sign-in: approving a Google or tool server sign-in opens that service's page in the browser.
- device code: approving a request to enrol a device shows its code on the answered card.
- hidden-tab: what the card does when the user comes back to its tab. Can't be driven: read why in
  the [chat map](feature-chat.md).

## How a user reaches it

- Open "Approvals" in the main navigation or in the pop-up, or "Answer in Approvals" under the
  conversation.

## How to drive it

With the starter rules, you decide each time the assistant asks to forget a note. Write a note as in
the [checklist example](feature-notebook.md#how-to-drive-it). Use the note's short ID to queue
`action script-reply --forget-note <short ID> --text '<reply>'`. Send a message as the
[chat map](feature-chat.md) says, then queue the reply for the turn that your answer starts, and
answer in the pop-up:

```wringer
bun verify proposals --tool notebook.forget
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify browser goto /
bun verify browser click --role button --name 'Forget note'
bun verify db query "select operation, state from kernel_actions where operation = 'notebook.forget' order by asked_at_ms desc limit 1"
bun verify model received --text 'approved it at'
```

Check the name before the approval time in `bun verify model input`. The preview uses Juniper Vale.

To check the assistant's list, leave a card from chat and a question from a task waiting. Use the
[tasks map](feature-tasks.md) to raise the task question. Queue `proposals_list` with
`action script-reply --tool-calls` and send a message. Omit `by` to see every waiting card. Compare
the result in `model input` with a second request using `{"by":"me"}`, which shows the assistant's
own proposals in the current work. Filter by tool name and compare the returned IDs and seen state
with the cards you opened.

To check a held key, start the web search connection from chat as the [web map](feature-web.md)
says. Restart the server with `bun verify action advance-clock --minutes 1 --off` to keep the
waiting card. Approve and check that a search works. On a fresh test build, reject instead and check
that the service stays disconnected.

On `local`, follow the [Google map](feature-google.md) to set up a client for the stand-in. Queue
`google_connect` in chat, then approve the card and look for the service's sign-in page. To check a
device code, queue `devices_issue_code` and approve its card. Read the code on the answered card in
the approving browser. Compare each answer with activity and `model input`. The activity record
leaves out the address and code, and the model sees marks in place of those values.

A task's card has "Edit" and "Remember a permission", which a forget's card lacks. To hold one, take
`tasks.create` out of the actions of the rule `allow-tasks`, as the [rules map](feature-rules.md)
says. Queue a task as the [tasks map](feature-tasks.md) says, and send a message. Open the card's
line, edit the brief, and approve the task:

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name 'Create a task'
bun verify browser click --role button --name Edit
bun verify browser type --role textbox --name Brief --value 'Write down the harbour tides.'
bun verify browser click --role button --name Approve
bun verify browser snapshot --until-text 'nixie ran it'
```

Hold a second task to save a permission from its card, and take it back:

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name 'Create a task'
bun verify browser click --text 'Remember a permission'
bun verify browser click --role button --name 'Always allow'
bun verify browser click --role button --name Undo
```

Check the web fetch only on `local` with the scripted model. If you approve a fetch on `preview`,
nixie can send a real request. To track the fetch, write a rule that asks before each fetch of
`https://tides.example/slow`, and queue that fetch, as the [web map](feature-web.md) says. The page
takes 8 seconds to answer. Read the card's ID with the query below, press "Approve", and open
`/approvals/<question ID>` at once. The card there says that nixie is sending the fetch, then how
the send ended.

```wringer
bun verify db query "select question_id from kernel_questions join kernel_actions using (action_id) where kernel_questions.state = 'open' and operation = 'web.fetch' order by raised_at_ms desc limit 1"
```

## Gotchas

- Queue the next reply before you answer a card. Each answer starts a conversation turn, including
  "Ask me later".
- Add a passkey, as the [sign-in map](feature-sign-in.md) says, before you press "Always allow".
- Start the next feature with fresh data after changing `allow-tasks` or saving a permission. Other
  maps use the starter rules.
- The pop-up's buttons that answer or dismiss a card stay off for the first moment that the card is
  in front.
- "Reject" and "Ask me later" have the same name on every open card, so press them by ref when
  several are open.
