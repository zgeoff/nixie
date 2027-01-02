# agents

In Friends, choose who starts a new thread and what each agent can use.

## Sub-features

- list: check the default agent and the preferred model on each row. With several agents, search by
  name or model. Expand "Review access" to see the current choices.
- add: give the agent a name. Pick a model, set up memory and choose which tools, skills, accounts
  and places the agent can use. You can also write a persona and instructions.
- change: open "Edit" to change the agent's settings. Open "Instructions" on the row to read that
  agent's [prompt](feature-instructions.md).
- clone: open "Actions for" the agent and choose "Clone". Check the settings after you name the
  copy.
- default: choose "Make default" on a different agent. Start a [thread](feature-chat.md) and check
  who answers. Return to an older thread and check who stayed in it.
- retire: open "Retire" on an agent other than the default. Read which approvals and scheduled work
  would end, then cancel. In a disposable test build, retire a copy and open its old messages.

## How a user reaches it

Open "Friends" in the main navigation or go to `/agents`.

## How to drive it

Open a new agent and name it.

```wringer
bun verify browser goto /agents
bun verify browser click --role button --name 'Add an agent'
bun verify browser type --label Name --value 'Orchard guide'
bun verify browser snapshot
```

Under "Tools", pick "Choose…" and search for a tool. Tick it and clear the search. Check the
selection before you press "Add agent". If asked, use a [passkey](feature-sign-in.md) or open
[Approvals](feature-approvals.md). Reload and check the tool in "Review access".

```wringer
bun verify browser goto /agents
bun verify browser snapshot --until-text 'Orchard guide'
```

Click "Instructions" in that agent's row by its ref, because every row has a link of that name.
Check that "Agent" shows the same agent.

## Gotchas

- "Default" follows changes to the tool list. "None" gives the agent no tools. A list of selected
  tools stays the same when nixie gains another tool.
- Give every agent a limited set of tools. Check that you can still pick a tool that none of them
  uses when you edit one.
- A [rule](feature-rules.md) still decides whether an action goes ahead.
