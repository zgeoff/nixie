# coding

The user connects one coding service, and the assistant starts coding sessions there or joins one.
The sessions run outside nixie. nixie follows each one, and tells the assistant when it waits, ends
or writes a note.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- connect: `/coding-service` takes the address, the key and the machines, then shows what is
  connected. It asks for a new key once the service refuses the old one, and disconnects.
- start: the assistant starts a session from a repository. A start from a known host runs at once,
  and any other start asks on a card, which also offers to mark the host known.
- join: the assistant finds a session that nixie did not start, and joins it after a card.
- session: open `/coding/<id>` to read the brief, answer a question or check earlier events in
  "History". Pause and resume. For a joined session, "Stop following" leaves it running. On one that
  nixie started, "Stop" also stops it in the coding service. Check each confirmation.
- history: after a session ends, "Remove from list" keeps its history at the same address. Open
  "Session actions" and choose "Forget" to erase it.
- told: the assistant hears of each event it watches for, and of each answer to a message.
- menu: the assistant reads the permission menu and answers with the option number and exact label.
- service: a real coding service. Can't be driven: the build under test talks to the stand-in alone.

## How a user reaches it

- Open "Coding service" in Tinker to connect or disconnect the service.
- Open "Coding" in Stuff to browse sessions.
- Ask the assistant in the conversation to start, join, steer or stop a session.
- Open "Approvals" in Gossip for a start from an unknown host, or a join.

## How to drive it

Add a passkey first, as the [devices map](feature-devices.md) says, because "Save" waits for a tap.
Then connect the stand-in, with any key of 8 characters or more, because nixie refuses a shorter
one:

```wringer
bun verify browser goto /coding-service
bun verify browser type --role textbox --name 'Address' --value 'https://coding.example'
bun verify browser type --label 'Key' --value 'pear-pear-pear'
bun verify browser type --role textbox --name 'Machines, the usual one first' --value 'studio/default'
bun verify browser click --role button --name 'Save'
```

For a start with no card, first mark `code.example` known, as the [places map](feature-places.md)
says. Queue the start, then send a message as the [chat map](feature-chat.md) says:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"coding_start","input":{"name":"Fix the gate","brief":"Make the gate close.","repo":{"url":"https://code.example/garden/gate.git","ref":"main"}}}]}' --text 'It is started.'
```

Say what the session does next. Queue one reply before each event below, because each one wakes the
assistant that started the session. Read what reached the service with `coding sessions`:

```wringer
bun verify action script-reply --text 'It asks about the wood.'
bun verify action coding-session --name 'Fix the gate' --state waiting --question 'Oak or pine?'
bun verify action script-reply --text 'It lacks a hinge.'
bun verify action coding-session --name 'Fix the gate' --note '{"label":"blocked","text":"The hinge is gone."}'
bun verify action script-reply --text 'It is done.'
bun verify action coding-session --name 'Fix the gate' --state ended --reply 'The gate closes.'
bun verify coding sessions
```

Write to the session on its page, then answer from the service with
`bun verify action coding-session --name 'Fix the gate' --answer 'Pine.'`.

To join a session, put one in the service, then queue the search and the join. Answer the card in
`/approvals`:

```wringer
bun verify action coding-session --name 'Paint the shed' --add
bun verify action script-reply --tool-calls '{"calls":[{"name":"coding_find_sessions","input":{}},{"name":"coding_start","input":{"name":"Paint the shed","brief":"Say when it is done.","session":{"from":"coding_find_sessions","where":{"name":"Paint the shed"},"field":"codingID"}}}]}' --text 'I asked to join it.'
```

To open a session directly, use `/coding/<coding ID>` with the ID from `coding_find_sessions`.

Steer or stop it the same way, with `coding_steer` or `coding_stop` and the `codingID` from
`coding_list`. A session that nixie joined keeps running in `coding sessions` after the stop.

Add a session with
`bun verify action coding-session --name 'Inspect the mill' --add --permission-menu` and join it as
above. Read the menu by calling `coding_choose` with only the session's `codingID`. In
`bun verify model input`, find the menu token and the number of the "Allow once" option. Call
`coding_choose` again with the same `codingID`, the returned token as `menuToken`, the option number
and the exact label. Check the choice in `bun verify coding sessions`.

After the menu closes, queue a reply for the waiting event. Have the same session ask a question
with
`bun verify action coding-session --name 'Inspect the mill' --state waiting --question 'Steel or brass?'`.
Answer with `coding_steer`. Run `bun verify coding sessions` to read the answer the stand-in
received.

To restart nixie while a start is out, hold the start with the first command, and send the message.
Once `coding sessions` lists the session, run the second, which stops nixie, moves its clock and
starts it again:

```wringer
bun verify action coding-service --hold-start
bun verify action advance-clock --minutes 1 --off
```

To have the service refuse the key, run `bun verify action coding-service --key refused`, and
`--key taken` once the page asks for a new one.

## Gotchas

- Give a session each event with `action coding-session`, because it does nothing by itself.
- nixie asks for the state of a session only after an event of the session, so give the event before
  you look for the state on the page.
- To see a message to a session wait, pause nixie as the [pause map](feature-pause.md) says. A stop
  still goes out, and a note still arrives.
- After you stop a session on its page, wait up to 25 seconds for the assistant to hear of the end,
  because the stand-in writes no event for a stop.
- Two sessions can have the same name. `--name` picks the newest.
