# Calls

The user can start a voice call from the browser or answer a ring from the assistant. The speech
model answers directly. Each call has a separate thread where nixie records the transcript, runs
tools and writes a closing report. The carrying device is the browser session that starts or answers
the call.

Before you change how nixie handles calls, trace the affected path through the diagram and the code.
Read [Rings](#rings) before changing how calls start and [Hang-up](#hang-up) before changing how
nixie charges for a call.

```mermaid
flowchart LR
    Browser <-->|Call state, audio and playback signals| Server[Calls module]
    Server <-->|Audio, transcripts and tool requests| Speech[Speech adapter]
    Server -->|Web push ring| Browser
    Server <-->|Tool execution and approvals| Task[Call task]
    Task -->|Closing report| Conversation
```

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
recheck whether do not disturb is on, whether the call is still ringing and how much time remains.
Set the push lifetime based on the time left and skip retries because the user cannot answer a late
notification. Send fixed text in the push. When the call first connects, nixie tries to speak the
reason it rang if nixie can still read that reason.

The first device session to answer before expiry carries the call. A retry from that session while
connecting preserves its claim. If the sender withholds the push or no push service accepts it, mark
the call as missed if it is still ringing. An answer, a decline or a timeout can wake the thread
that rang. When a push failure ends the ring, skip waking the thread from the end record. An
unanswered ring closes without a turn, a charge or a summary.

## Grok Voice

The server opens the speech socket with its credential. The carrying browser redeems a single-use
ticket with its signed-in session to connect to the relay. Unused tickets expire. The browser
forwards microphone frames while unmuted. The server records the caller's words and the assistant's
replies on the call thread. The text assistant can find completed calls by date with `log.read` and
pass the returned thread ID to read the transcript.

During playback the browser lowers the volume on possible speech. Only speech frames count toward an
interruption. After a confirmed cut the relay cancels generation, waits for quiet and submits the
buffered audio once. If cancellation or confirmation takes longer than five seconds, the relay
discards the pending input and asks the user to repeat. A cut reply can have unknown playback
progress even when the transcript is complete.

The host runs each tool round under a call task lease. The voice model sees a subset of direct tools
and can start longer work through `task.start`. The closing turn writes the report for text. When
the assistant requests hang-up, the browser can interrupt during the goodbye and for two seconds
after playback. The server meters the call until it ends. A device hang-up takes effect immediately.

## Speech connection

The server sends the persona and tool descriptions to the configured provider. The conversation may
send a brief as a task message. A cold call opens without the conversation's history or summary. The
assistant can request recent context with `log.read`. The provider sees the returned text. The host
checks permission before running tools. If the user agrees aloud, a pending action still waits for
[approval](../policy/approvals.md) in the client.

The browser gets microphone access before it sends a start or answer, so a microphone refusal cannot
claim the call. With voice on, the call API requires a full-scope session. Any full-scope session
can read or end the call. Only the carrying session can connect to speech. Allow one open attempt
per call at a time. Check that the session is still signed in before opening speech and again at
commit. If the call ends or the browser session is revoked while speech is opening, discard the
speech session. Signing out the carrying session ends its call.

Charge the first minute when the call goes live. If the budget cannot cover that minute, end the
call even if the speech session opened. If the provider rejects the credential on the first
connection, mark the call as dropped if it is still open. If a replacement session fails to open,
the browser can try again within its reconnect window.

The server reads the call state and minute count from the [event log](../core/event-log.md). After a
restart or dropped connection, the carrying device can reconnect within the grace period. It
requests a fresh relay ticket. The server restores readable history from the call thread and keeps
the original billing clock. A tool result from an earlier speech session cannot play into its
replacement.

## Hang-up

Count started minutes from the first connection. When you charge a minute, debit the daily and
monthly [call budgets](../policy/spending.md) in one transaction. Use the daily budget's charges to
count paid minutes once. Charge only unpaid minutes during the sweep and at hang-up. The sweep
meters live calls with a speech session while a price is set. A hang-up can charge unpaid minutes in
the end transaction while a price is set. When a budget cannot cover the next minute, nixie ends the
call and tries to say the budget line if it still holds a speech session.

Call budgets count started minutes at the configured rate. The provider can also charge for text
input, so the budgets do not cap the invoice. See
[xAI pricing](https://docs.grok.com/developers/pricing).

When the call ends, the conversation profile writes a summary without action tools. The conversation
gets that report and a transcript reference. If the call task stops, the server can report the end
without a summary. Repeated hang-ups preserve the original end reason.
