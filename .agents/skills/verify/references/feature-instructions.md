# instructions

On Instructions, the user edits an agent's persona and guidance and previews the prompt for a
thread. The user can also approve edits an agent proposes.

## Sub-features

- persona: the user writes who the assistant is. nixie comes with none.
- part: the user edits one part of a prompt, or the layout that puts the parts in order.
- reset: the user puts the built-in text of a part back. A prompt that isn't in use has a reset of
  the whole prompt too.
- safety: the user sees on the page when their words replace or leave out the safety part. On a
  proposal's card, the "Safety" line updates when the user types in the card's boxes.
- history: the user sees who made each version and why. "Use this text" puts that version's words
  into the editor.
- proposal: the assistant proposes a change, which waits on a card.
- summaries: nixie uses the prompt "Summaries" to ask for a summary of a long conversation. Can't be
  driven: no command fills a conversation up to the size where the summary comes.
- calls: nixie sends the prompt "Calls" to the speech service each time a call connects or
  reconnects. Can't be driven: `speech sessions` leaves the prompt out of what it lists.
- unused: the user sees on the page that a prompt isn't in use after an upgrade drops a part they
  changed, and the log has a `prompts.unused` line. Can't be driven: a test build has one version of
  nixie.

## How a user reaches it

- Open "Instructions" in Friends and choose an agent, or open "Instructions" beside the agent in
  [Agents](feature-agents.md). Follow the same link after a reload to check who you are editing.
- Read the "Layout" of the shared prompt, then press "Edit" under the part you want to change.
- Ask in the conversation for a change, then open "Approvals".

## How to drive it

Write the persona, then send a message as the [chat map](feature-chat.md) says. Read what the turn
was sent with `model input --in-system`:

```wringer
bun verify browser goto /instructions
bun verify browser click --role button --name 'Edit Persona'
bun verify browser type --role textbox --name 'New text of Persona' --value 'You are Wren.'
bun verify browser click --role button --name Save
bun verify browser snapshot --until-text 'Saved as version'
```

Queue a proposal and the reply for the turn that your answer starts, and send a message. Propose the
change to `shared`, the prompt that every agent reads. After you send the message, read the words in
the box "Text to add" on the card at `/approvals`:

```wringer
bun verify action script-reply --prompt-append '{"prompt":"shared","part":"explanation","text":"Name each bird in Latin.","reason":"Two birds share a name."}' --text 'The change waits for you.'
bun verify action script-reply --text 'Latin it is.'
```

Press "Edit safety in Shared guidance" to replace the safety part, and "Reset safety in Shared
guidance" to put it back.

Choose a thread the agent takes part in. On a wide screen, read the saved prompt next to the editor.
On a phone, press "Preview full prompt". Change the agent's instructions. On a wide screen, check
that the preview follows when you stop typing. On a phone, press "Preview edit". Choose "Back to
edit" to check the cursor returns to your draft. Save it and send a message in that thread. Compare
the preview with the request in `bun verify model input --in-system`.

## Gotchas

- A change holds from the next turn on, so read the system prompt after another message. A change to
  "Calls" holds from the next time a call connects.
- A change lasts until `up --restart`, and shows in every other feature that uses the changed text.
