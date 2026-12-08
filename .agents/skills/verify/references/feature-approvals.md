# approvals

When an ask rule matches a tool call the model makes, nixie holds the call until the user answers it
on the approvals page. Nothing runs while the call waits. Once the user approves it, nixie runs the
call, and the model reads its outcome in a turn of its own. The test build starts with the starter
rules that the Compose recipe ships, whose rule `ask-permanent-deletes` holds every call that
deletes, such as `forget.message`.

## Sub-features

- empty: with nothing waiting, the approvals page reads "Nothing waits for your answer."
- held-call: the approvals page, `/proposals`, lists the call under its risk group, such as
  "Routine", then under the task that made it, such as "Conversation", as a collapsed entry like
  "Run forget.message (delete).".
- card: expanded, the entry shows the call's input as terms and values (for `forget.message`, the
  record, its kind and its text), "Asked because: a rule of yours asks before it.", the task, the
  list "How this came about", when it lapses, and the buttons "Run <tool>", "Defer" and "Decline".
- batch: each routine entry has a "Select" checkbox, and the group has "Approve selected" and
  "Approve all routine".
- approve: "Run <tool>" settles the proposal as approved, nixie runs the call, and the model's next
  turn reads the outcome. For `forget.message`, the erased message leaves the conversation page.
- decline: "Decline" settles the proposal, and the model's next turn reads the decline.
- links: the page links "Mandates" and "Rules", which the `mandates` and `rules` maps cover.

## How a user reaches it

- The model calls a tool that an ask rule holds, during a turn of the conversation.
- Open "Proposals" in the main navigation, expand the entry, and press "Run <tool>" or "Decline".

## How to drive it

With nothing waiting, sign in and read the empty page:

```wringer
bun verify sign-in
bun verify browser goto /proposals
bun verify browser snapshot --until-text 'Nothing waits for your answer.' --wait-ms 10000
```

To hold a call on `local`, send a message as the `chat` map says, so the conversation has one to
erase, and read its sequence with the query below. Queue a reply that calls `forget.message` on it
with `action script-reply --forget-message <sequence> --text '<reply>'`, then send a message as the
`chat` map says. Check that nixie holds the call, and queue the reply for the turn that the answer
starts:

```wringer
bun verify db query "select sequence, payload from records where kind = 'owner_message' order by sequence limit 1"
bun verify proposals --tool forget.message --waiting pending
bun verify action script-reply --text 'Thanks, I have your answer.'
```

Answer it on the page, the way the user does:

```wringer
bun verify browser goto /proposals
bun verify browser click --text 'Run forget.message (delete).'
bun verify browser click --role button --name 'Run forget.message'
```

Then read the answer and the call's effect beyond the page:

```wringer
bun verify proposals --tool forget.message --waiting none --wait-ms 10000
bun verify db query "select state from proposals where family = 'action'"
bun verify db query "select kind from records where kind in ('proposals.settled', 'action.outcome', 'erasure.finished') order by sequence"
```

## Gotchas

- Queue a reply before you answer: the answer starts a model turn, and on `local` a turn with no
  queued reply waits for one.
- The `proposals` table also holds memory proposals and rule changes: read the rows whose `family`
  is `action`.
- `proposals --waiting pending` passes only when one call of the tool waits. Earlier checks since
  the last `up` may leave calls; run `up --restart` when you need a clean count.
- After an answer, the page keeps the entry, marked "Approved, applied", until you open it again.
- A proposal lapses in less than a minute on `local`, so answer it soon after the turn.
- The `proposals` command reads a list that only the test build serves, so it runs on `local` only.
