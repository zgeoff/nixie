# Calls

The user can start a phone-style call from the browser, and the assistant can ring the user's
devices for one. The speech layer handles the audio and small talk, while delegated requests go to
the assistant in a task with its own thread. The assistant keeps its conversation context and tool
policy, and the speech layer can speak the answer after the turn ends. A live call outlives its
speech connection, so the carrying device can reconnect.

Before you change how nixie handles calls, trace the affected path through the diagram and the code.
Check the rules in the sections for the behavior you are changing. For starts, read Rings. For
charges, read Hang-up.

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

Voice configuration enables the calls module. Both kinds of start still require a speech layer, a
price from the voice definitions, and room for a minute in both call budgets. Check for an open call
in the transaction that creates the next one, so even an unanswered ring blocks a competing start.

The conversation and tasks granted `call.ring` can ring through the
[decision point](../policy/decision-point.md). The call's own task leaves that tool out to prevent a
call from starting another ring. Do not disturb, quiet hours, missing push subscriptions and the
hourly ring limit hold assistant rings. Voice settings can let rings through quiet hours. The user
can start a call without push, including during quiet hours or do not disturb.

Commit the call before sending its push, so the link opens a call that exists. Recheck do not
disturb and the ring's state and time left before sending. Base the push lifetime on the time left
in the ring and skip retries, since a late notification cannot be answered. The push carries a fixed
notice. On first connection nixie tries to speak the ring's reason if it is still readable.

The first device session to answer before expiry carries the call. A retry from that session while
connecting preserves its claim. If the sender holds the push or gets zero acceptances, the server
marks the call missed if it is still ringing. An answer, a decline or a timeout can wake the thread
that rang. When the tool result tells that thread about a failed push, the end record needs no wake.
An unanswered ring closes without a turn, a charge or a summary.

## Speech connection

The speech adapter opens GPT-Live with the server's credential and attaches a WebSocket for
transcripts and commands. Audio goes directly between the browser and OpenAI over WebRTC. The
adapter disables events in both directions on the browser's data channel, so instructions and
commands stay on the server's connection. Nixie requests that OpenAI disable session storage.

The browser gets microphone access before it sends a start or answer, so a microphone refusal cannot
claim the call. With voice on, the call API requires a full-scope session. Such a session can read
or end the call, while the carrying session alone can connect it. Allow one open attempt per call at
a time. Check that the session is still signed in before opening speech and again at commit. A
hang-up or revocation during the provider open prevents nixie from keeping the session. Signing out
the carrying session ends its call. The first connection goes live with its first minute charge, so
a successful provider open can still end at the budget check. A credential refusal on first connect
ends a still-open call as dropped. If a replacement session fails to open, the browser can try again
within its reconnect window.

The call state and minute count come from the [event log](../core/event-log.md). The speech session,
outstanding hand-offs and reconnect wait live in the server process. When the provider drops its
session, signals that it is nearing expiry, or the server loses the session on restart, the carrying
device can send a fresh offer. Reconnecting keeps the call thread and the original billing clock.
Keep pending answers tied to the speech session that heard the request, so a turn that finishes
after a swap or restart cannot speak into the new session. The sweep drops a call that stays
connecting past its limit or waits too long with no speech session.

## Call turns

The call task can open with the conversation's summary and recent turns. Its creation sequence
bounds messages from the conversation thread, and the conversation can brief it by message. The
speech layer gets its own instructions. They tell it to handle greetings and thanks itself and
delegate questions and requests so the assistant can use its memory and tools.

The speech adapter groups transcript fragments by when they start relative to the hand-off's speech
timestamp, leaving fragments that start later for the next request. Dictated messages and small talk
do not wake the task by themselves. The hand-off commits the buffered small talk beside the request,
so the turn that wakes on it can read both. Keep speech text in erasable fields and quote requests
and small talk when rendering them for the assistant. [Forgetting](../core/forgetting.md) owns how
those fields are erased.

When sending a completed turn's whole reply to several hand-offs, send it oldest first. Try the
fixed holding line when a hand-off waits too long for an answer. Use the couldn't-finish line for a
failure, a limit or an empty answer. Use the approval line when a turn finishes within its limits
and leaves a proposal from that turn awaiting approval. Spoken agreement leaves the proposal pending
for [approval](../policy/approvals.md) in the client. The call prompt asks the assistant to keep
speech short and use device tools for longer material. While the call is live, the device list marks
the entry for the carrying session if present. The call runner skips routine compaction so a spoken
answer need not wait on a summary.

If the calls module receives a cut for an unanswered hand-off, cancel the holding line and interrupt
the turn. When the cut turn returns a result, close the acknowledged hand-offs from its starting
inbox and leave the ones it took during the turn unread so the next turn can answer them. Drop the
planned hang-up when releasing the cut turn's hand-offs. For speech over a playing reply, the
adapter estimates the heard prefix from transcript timing. Record that estimate against the reply.

## Hang-up

Count started minutes from the first connection. When you charge a minute, debit the daily and
monthly [call budgets](../policy/spending.md) in one transaction. Nixie counts the minute once from
the daily budget's charge, so the sweep and hang-up charge only unpaid minutes. The sweep meters
live calls with a speech session while a price is set. A hang-up can charge unpaid minutes in the
end transaction while a price is set. When a budget cannot cover the next minute, nixie ends the
call and tries to say the budget line if it still holds a speech session.

When the assistant hangs up, try to send the turn's answer first and bound the wait for playback.
Preserve the committed end reason on repeated hang-ups. When the closing turn returns with reply
text, it submits that text to the conversation as a written report. If the task has stopped, the
server can report the end without a summary. The sweep can fill that gap when the task stops soon
after the call ends.
