# From a ring to the conversation

The user can talk to the assistant while the conversation continues. A call has its own
[thread](../assistant/threads.md), so the speech model can use tools without waiting for a text
reply. The server keeps the work of the call separate from the connection carrying the sound, so
losing that connection doesn't undo a tool call.

```mermaid
flowchart LR
    Ring[Ring] -->|Answer| Tab[Browser tab]
    Tab <-->|Sound| Server[Server]
    Server <-->|Sound and words| Speech[Speech model]
    Speech -->|Tool request| Tools[Call tools]
    Tools --> Thread[Call thread]
    Thread -->|Report| Conversation[Conversation]
```

The user can [start a call](../../guides/voice-calls.md) directly. A ring goes through
[browser notices](notifications.md). The [conversation](../assistant/conversation.md) can send a
brief to the call without taking over its thread.

## What the speech model starts with

When a speech session opens or reconnects, nixie sends recent chat and the call so far as
background, so the caller can pick up where they left off.

For an agent with shared memory, the instructions end with the
[memory index](../assistant/memory.md), read afresh for each session. They hold no index when there
is no active memory or the index is turned off. A line of the index can hold the whole text of a
short memory. The speech model gets text that the index leaves out only when it asks for it.

## Who has the call

Several browsers can receive the same ring. The server checks the deadline at the moment of the
answer, even if it hasn't yet recorded a missed call. Once a browser answers, another session can't
take the call. The same tab can repeat an answer after losing the response. Another tab of the same
session can take over while the call is still connecting.

The speech service can send sound faster than the browser plays it. The server holds back sound and
signals together so a signal can't overtake the words it goes with. If the server loses contact with
the browser or speech service, the server gives it time to come back before recording a dropped
call. Forgetting a spoken line doesn't disconnect the call. The speech model can still use words it
has already heard.

## What the call leaves behind

The server keeps no call audio. A [recording](../../guides/recordings.md) that the user sends as a
file has a different lifetime. The assistant can ask about that file again.

When a live call ends, the server asks a model to summarise the transcript. If the user forgets a
line while the model is writing the summary, the summary can still include it. The
[report is a separate record](../../decisions/0072-forget-is-narrow.md). If the model gives no
summary, the conversation gets counts of actions instead.

An answer to a question can reach the call after the speech model stops listening. The server passes
on news the call missed and checks for further arrivals before closing the thread. It saves the
report in the conversation and ends the call thread together. A restart can't leave a closed call
with its report still waiting to go out.
