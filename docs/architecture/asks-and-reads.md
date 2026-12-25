# Asks and reads

A feature can ask a model one small question, such as for the line that says what the assistant is
doing. It can read what a model did on any thread, and the assistant can read back the earlier tool
results of its own thread. The agent layer owns all of these and knows no caller: the distribution
hands each one to the features that need it. In the standard distribution, threads read back their
earlier results, and no feature asks a model or reads another thread yet. These words leave the
thread they came from, so a forget and a secret must be caught again on the way.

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

[Features](./features.md) says how a distribution wires a port, and
[request copies](./request-copies.md) says what happens to the bytes that one hook shows.

## Asks

An ask is one request with no tools, no thread and no retry. The caller picks a role, and the
distribution decides which model answers for it. The standard one gives each role the model that the
user picked for small requests. The rules judge the place that model is at, as they do for any
request, so the work that asks declares no place of its own.

An ask answers with text only when the model finished and nothing went wrong on the way. An answer
that was cut short, is blank or holds a secret that nixie knows is dropped whole, and the caller
gets the reason and no words. The question loses every known secret before it leaves. A caller that
shortens text for its question must scrub that text first, because half a secret matches nothing.

The agent doesn't know what a question quotes, so any forget ends every ask that is out. An ask
notes the log's last forget before it waits for its place, and compares it again in the transaction
that records its end. A forget in the last instant therefore still drops the answer. Moving that
second check out of the transaction would leave a gap that a forget fits in.

The log holds that an ask began and ended, and never its words. The sandbox it used goes in the
transaction that records the end, so a crash leaves both or neither. A sandbox that is still being
made when the ask ends goes in a later transaction. After a crash, the next start ends each ask that
was left open. An ask that left counts its usage even when its answer was dropped, because the
provider charges for it all the same.

A few asks run at once and the rest wait in order. The time limit starts when an ask gets its place,
so a long wait never uses up the time to answer. An ask inside a transaction would hold up every
other write until the model answers, so a feature never asks there.

## Reads of a thread

`readToolUses` gives the tool calls of a thread that a model ran, and reads past a summary and a
fresh start, because the log still holds those calls. It finds them by their place in the log, so a
stretch that starts at a tool result is found too. The operation `agent.turns` gives what each turn
of a stretch of time did and opens no words. The assistant's own tool, `results_read`, pages and
searches the results of the thread that asks. It takes no thread, so an assistant can't name another
thread's results.

These rules hold for each read that returns words:

- A read scrubs known secrets while a text is whole, before anything pages or shortens it. A cut
  could otherwise split a secret into two halves that nothing recognises.
- The words of a private call stay with the assistant, and so do the words after it in the same
  turn, because later words can repeat the private ones. The call itself still shows.
- A forgotten call keeps its name and outcome, loses its words, and is found by no search.
- A thread whose transcript was erased has no calls and no turns.

An open turn comes with its place in the log. A reader compares that place with the log's last
forget, so it knows after a restart too whether something was forgotten in this turn.

`readTranscript` names the transcript that asked for an action. A feature that gives the model short
IDs keys them by that name, so an ID from a transcript that ended opens nothing.

## Hooks

The distribution can give the agent hooks. A hook that throws never stops the work it hears of, and
the agent logs the failure.

`onRequestPriced` hears once of each request that ended, a summary, a failure and an ask included.
It runs in the transaction that records the end, so a crash never leaves a price without its
request. When a feature ends a thread while a request is out, no later step would record its end, so
the agent records it in the transaction that ends the thread, with no usage. When the hook throws,
its own writes are undone and the request stays recorded without a price.

`onTranscriptOpened` hears of each transcript that opens and of one that is erased, also in the
transaction that records it.

`onRequestSent` hears of a thread's request before the bytes leave, outside every transaction,
because it may write a large body somewhere slow. The agent hands it transactions of the host's own
for what it must record. The hook never hears of an ask: the agent can't say what an ask quotes, so
a forget could never find a copy of one.

A feature can word the instruction that asks for a summary, with `renderCompaction`. Its words take
the place of the agent's own, and the agent still frames them as a message from nixie, so the model
never takes them for something the user said.
