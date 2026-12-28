# Asks and reads

A feature can ask a model one question without giving it a turn. For example, while the user watches
the assistant work, nixie can read the turn's tool calls and ask for a short line about the work.
The [agent](agent.md) checks again for secrets and forgotten words because the answer can reach
someone outside the thread.

```mermaid
flowchart LR
  feature[a feature's work] -->|a question| ask[an ask]
  ask -->|a request with no tools| model
  ask -->|start and end, no words| log[(event log)]
  loop[the agent's loop] -->|the transcript| log
  log -->|calls, turns, transcript| reader[a reading feature]
  loop -->|hooks| distribution
  ask -->|the pricing hook| distribution
```

A transcript is what the model reads as the history of a thread. A new one opens after a summary, a
fresh start or a forget.

The distribution chooses which [features](../server/features.md) can read the work. A feature that
keeps [request copies](request-copies.md) needs the bytes of a request before it leaves.

## Asks

An ask is one request with no tools, no thread and no retry. The caller picks a role, and the
distribution decides which [model](models.md) answers for it. The activity line uses the model for
small requests. A call summary uses the conversation model. The rules check the model's location as
they do for any request, so the caller declares no place of its own.

The caller gets text only when the model finishes. If the answer is cut short, blank or contains a
known secret, nixie drops it and gives the caller the reason. The question loses every known secret
before it leaves. A caller that shortens text for its question must scrub that text first, because
half a secret matches nothing.

The agent doesn't know what a question quotes, so any forget ends every ask that is out. An ask
notes the log's last forget before it waits for its place, and compares it again in the transaction
that records its end. A forget in the last instant therefore still drops the answer. Moving that
second check out of the transaction would leave a gap that a forget fits in.

The log records the start and end of an ask without its words. The sandbox it used goes in the
transaction that records the end, so a crash leaves both or neither. A sandbox that is still being
made when the ask ends goes in a later transaction. After a crash, the next start ends each ask that
was left open. An ask that left counts its usage even when its answer was dropped, because the
provider charges for it all the same.

A few asks run at once and the rest wait in order. The time limit starts when an ask gets its place,
so a long wait never uses up the time to answer. An ask inside a transaction would hold up every
other write until the model answers, so a feature never asks there.

## Reads of a thread

A feature can read the calls a model made even before a summary or a fresh start, because the log
still holds those calls. The reader can start at a tool result and find the call by its position in
the log. It can also check what each turn did in a period without opening any words. The assistant's
own tool pages and searches the results of the thread that asks. It takes no thread, so an assistant
can't name another thread's results.

These rules hold for each read that returns words:

- A read scrubs known secrets while a text is whole, before anything pages or shortens it. A cut
  could otherwise split a secret into two halves that nothing recognises.
- A forgotten call keeps its name and outcome, loses its input and its result, and is found by no
  search.
- A thread whose transcript was erased has no calls and no turns.

An open turn comes with its place in the log. A reader compares that place with the log's last
forget, so it knows after a restart too whether something was forgotten in this turn.

A feature can find the transcript behind an action. For example, nixie ties the model's short
references to web pages to a transcript so a reference from an earlier transcript cannot open a
page.

## Hooks

The distribution can give the agent hooks. A hook that throws never stops the work it hears of, and
the agent logs the failure.

The pricing hook hears once about each completed request, including a summary, a failure or an ask.
It runs in the transaction that records the end, so a crash never leaves a price without its
request. When a feature ends a thread while a request is out, no later step would record its end, so
the agent records it in the transaction that ends the thread, with no usage. When the hook throws,
its own writes are undone and the request stays recorded without a price.

The transcript hook hears when a transcript opens or is erased, also in the transaction that records
it.

The request hook receives a thread's request before the bytes leave, outside every transaction,
because it may write a large body somewhere slow. The agent hands it transactions of the host's own
for what it must record. The agent can't tell what an ask quotes, so a forget couldn't find a copy
of the ask. The agent therefore leaves asks out of the request hook.

A feature can supply the instruction that asks for a summary. Its words take the place of the
agent's own, and the agent still frames them as a message from nixie, so the model never takes them
for something the user said.
