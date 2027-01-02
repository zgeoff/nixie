# From a ring to a report

The user can talk to the assistant while the conversation continues. Every call has a parent thread,
which is the thread it was made from, and belongs to one agent there. The call itself runs on a
[thread](../assistant/threads.md) of its own, so the speech model can use tools without waiting for
a text reply. The server keeps the work of the call separate from the connection carrying the sound,
so losing that connection doesn't undo a tool call.

```mermaid
flowchart LR
    Ring[Ring] -->|Answer| Tab[Browser tab]
    Tab <-->|Sound| Server[Server]
    Server <-->|Sound and words| Speech[Speech model]
    Speech -->|Tool request| Tools[Call tools]
    Tools --> Thread[Call thread]
    Thread -->|Report| Parent[Parent thread]
```

The user can [call a thread](../../guides/voice-calls.md) from its page. The parent thread of a ring
is the one that the ringing agent works in. The ring goes through
[browser notices](notifications.md). The parent thread can send a brief to the call without taking
over the call's own thread.

## What the speech model starts with

When a speech session opens or reconnects, nixie sends the recent chat of the parent thread and the
call so far as background, so the caller can pick up where they left off. Each reconnect needs the
original [account and permission](../assistant/models.md#work-in-progress). Changing the default
affects the next call. Stopping live speech on the original account ends the call.

For an agent with memory on, the instructions end with the [memory index](../assistant/memory.md),
read afresh for each session.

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

Only the conversation account can receive the transcript for a summary, and only with permission for
call summaries. Without that permission, the server still posts a report with counts of actions. The
user can read why the summary is missing beside the transcript.

If the user forgets a line while the model is writing the summary, the summary can still include it.
The [report is a separate record](../../decisions/0072-forget-is-narrow.md).

An answer to a question can reach the call after the speech model stops listening. The server passes
on news the call missed and checks for further arrivals before closing the call's own thread. It
posts the report to the parent thread and ends the call's own thread together. A restart can't leave
a closed call with its report still waiting to go out.

Every agent in the parent thread reads the report, and only the agent that was on the call wakes for
it. What the call set up, such as a trigger, a sent file or a late result, also returns to the
parent thread.
