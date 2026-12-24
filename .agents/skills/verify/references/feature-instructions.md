# instructions

The persona and the prompts say how the assistant works. The user writes them part by part on one
page, and approves a change that the assistant proposes.

## Sub-features

- persona: the user writes who the assistant is. nixie comes with none.
- part: the user edits one part of a prompt, or the layout that puts the parts in order.
- reset: the user puts the built-in text of a part back.
- safety: the page says when the user's words replace or leave out the safety part.
- history: each version shows who made it and why. "Use this text" puts its words into the editor.
- proposal: the assistant proposes a change, which waits on a card.
- summaries: the prompt "Summaries" asks for a summary of a long conversation. Can't be driven: no
  command fills a conversation up to the size where the summary comes.
- unused: the page says that a prompt isn't in use after an upgrade drops a part the user changed,
  and so does the health page. Can't be driven: a test build has one version of nixie.

## How a user reaches it

- Open "Instructions" in the main navigation, then press "Edit" under a text.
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

Queue a proposal and the reply for the turn that your answer starts, and send a message. The card on
`/approvals` holds the words in the box "Text to add":

```wringer
bun verify action script-reply --prompt-append '{"prompt":"session","part":"conversation","text":"Name each bird in Latin.","reason":"Two birds share a name."}' --text 'The change waits for you.'
bun verify action script-reply --text 'Latin it is.'
```

Press "Edit safety in The conversation" to replace the safety part, and "Reset safety in The
conversation" to put it back.

## Gotchas

- "Edit" and "Reset" carry the name of their text, such as "Reset Layout in Tasks". The prompts are
  "The conversation", "Tasks" and "Summaries".
- A change holds from the next turn on, so read the system prompt after another message.
- A change lasts until `up --restart`, and shows in every other feature's turns.
