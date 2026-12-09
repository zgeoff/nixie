# Calls

The user can start a call from the browser, and the assistant can ring the user's devices. The
speech layer handles audio and small talk and passes requests to the assistant in a task with its
own thread. The assistant keeps its conversation context and tool policy, and the speech layer can
speak the answer after the turn ends. The carrying device can reconnect if the call loses its speech
connection.

Before you change how nixie handles calls, trace the affected path through the diagram and the code.
Read [Rings](#rings) before changing how calls start and [Hang-up](#hang-up) before changing how
nixie charges for a call.

```mermaid
flowchart LR
    Browser <-->|WebRTC audio| Speech[GPT-Live]
    Browser <-->|Call state and connection offers| Server[Calls module]
    Server -->|Web push ring| Browser
    Speech <-->|Transcripts, hand-offs and lines to speak| Server
    Server <-->|Requests and completed replies| Task[Call task]
    Task -->|Closing report| Conversation
```

The carrying device is the browser session that starts or answers the call. A hand-off is a request
the speech layer passes to the assistant, along with the ID that ties an answer to that request in
the speech session.

See [the client API](./api.md) for session checks and client action IDs,
[the web client](./web-client.md) for push subscriptions, and
[conversation turns](../core/conversation-turns.md) for the assistant's turn and its context.

## Rings

Nixie rings browsers through web push. The phone connector handles [texts](../connectors/texts.md).

Configure voice to enable the calls module. Before starting a call or sending a ring, require a
speech layer, a price from the voice definitions and room for one minute in each call budget. Check
for an open call in the transaction that creates the next one, so even an unanswered ring blocks a
competing start.

The assistant can use `call.ring` through the [decision point](../policy/decision-point.md) in the
conversation and in tasks with that grant. Leave the tool out of the call's own task so the
assistant cannot ring from a call. Nixie blocks assistant rings during do not disturb or quiet
hours, when there are no push subscriptions, or when the hourly ring limit is reached. The user can
allow rings during quiet hours in voice settings. The user can start a call without push, including
during quiet hours or do not disturb.

Commit the call before sending its push, so the link opens a call that exists. Before sending,
recheck do not disturb, whether the call is still ringing and how much time remains. Set the push to
expire when the ring expires and skip retries because the user cannot answer a late notification.
Send fixed text in the push. On the first connection, nixie tries to speak the reason for the ring
if nixie can still read it.

The first device session to answer before expiry carries the call. A retry from that session while
connecting preserves its claim. If the sender withholds the push or no push service accepts it, mark
the call as missed if it is still ringing. An answer, a decline or a timeout can wake the thread
that rang. If the thread gets the push failure in the tool result, skip waking it from the end
record. An unanswered ring closes without a turn, a charge or a summary.

## Speech connection

The speech adapter opens GPT-Live with the server's credential and attaches a WebSocket for
transcripts and commands. Audio goes directly between the browser and OpenAI over WebRTC. The
adapter disables events in both directions on the browser's data channel, so instructions and
commands stay on the server's connection. Nixie requests that OpenAI disable session storage.

The browser gets microphone access before it sends a start or answer, so a microphone refusal cannot
claim the call. With voice on, the call API requires a full-scope session. Any full-scope session
can read or end the call. Only the carrying session can connect to speech. Allow one open attempt
per call at a time. Check that the session is still signed in before opening speech and again at
commit. If the call ends or the browser session is revoked while speech is opening, discard the
speech session. Signing out the carrying session ends its call. Charge the first minute when the
call goes live. If the budget cannot cover that minute, end the call even if the speech session
opened. If the provider rejects the credential on the first connection, mark the call as dropped if
it is still open. If a replacement session fails to open, the browser can try again within its
reconnect window.

The call state and minute count come from the [event log](../core/event-log.md). The speech session,
outstanding hand-offs and the time allowed for reconnection stay in the server process. The carrying
device can send a fresh offer if the provider closes the session or warns that it is about to
expire, or if the server restarts and loses the session. Reconnecting keeps the call thread and the
original billing clock. Keep pending answers tied to the speech session where the user made the
request, so a turn that finishes after reconnection cannot speak into the new session. The sweep
drops a call that stays connecting past its limit or waits too long with no speech session.

## Call turns

The call task can open with the conversation's summary and recent turns. Use the task's creation
sequence to limit which messages it reads from the conversation thread. The assistant can send the
task a briefing from the conversation. Instruct the speech layer to handle greetings and thanks and
pass questions and requests to the assistant, which can use its memory and tools.

Use the hand-off's speech timestamp to group transcript fragments. Leave fragments that start after
that timestamp for the next request. Dictated messages and small talk do not wake the task by
themselves. Commit the buffered small talk with the request so the turn that starts on the hand-off
can read both. Keep speech text in erasable fields and quote requests and small talk when rendering
them for the assistant. See [Forgetting](../core/forgetting.md) for how nixie erases those fields.

If you send a completed turn's whole reply to several hand-offs, send it to each in order, starting
with the oldest. Try the fixed holding line when a request waits too long for an answer. Say that
the assistant could not finish if the turn fails, reaches a limit or returns an empty answer. Use
the approval line when a turn finishes within its limits and leaves a proposal from that turn
awaiting approval. If the user agrees aloud, keep the proposal pending for
[approval](../policy/approvals.md) in the client. Instruct the assistant to speak briefly and use
device tools for longer material. During a live call, mark the carrying session if it appears in the
device list. The call runner skips routine compaction so a spoken answer need not wait on a summary.

If the user interrupts an unanswered hand-off, cancel the holding line and interrupt the turn. When
the interrupted turn returns a result, close the acknowledged hand-offs that were in its inbox when
it started. Leave any hand-offs the turn took after it started unread so the next turn can answer
them. Cancel the planned hang-up when releasing the hand-offs from the interrupted turn. If the user
speaks over a reply, the adapter uses transcript timing to estimate how much of the reply the user
heard. Record that estimate with the reply.

## Hang-up

Count started minutes from the first connection. When you charge a minute, debit the daily and
monthly [call budgets](../policy/spending.md) in one transaction. Use the daily budget's charges to
count paid minutes once. Charge only unpaid minutes during the sweep and at hang-up. The sweep
meters live calls with a speech session while a price is set. A hang-up can charge unpaid minutes in
the end transaction while a price is set. When a budget cannot cover the next minute, nixie ends the
call and tries to say the budget line if it still holds a speech session.

When the assistant hangs up, try to send the turn's answer first and bound the wait for playback.
Preserve the committed end reason on repeated hang-ups. When the closing turn returns reply text,
send the text to the conversation as a written report. If the task has stopped, the server can
report the end without a summary. If the task stops soon after the call ends, the sweep can report
the end without a summary.
