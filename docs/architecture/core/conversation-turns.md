# Conversation turns

The user has one conversation across devices. Nixie gives it a permanent task and an inbox that
survives changes of model or transcript. One turn can include several model answers and tool calls.
The user can read a reply as soon as nixie stores it, even while the assistant is still working.

```mermaid
flowchart LR
    User[User] --> Inbox[Conversation inbox]
    Inbox --> Step[Loop step]
    Log[Event log] -->|Transcript and history| Step
    Step -->|Request| Guest[Loop guest]
    Guest -->|Answer| Step
    Step -->|Messages, results and progress| Log
    Log -->|Replies| User
    Step -->|More work| Step
```

A turn is the work up to a recorded turn end. A [step](./loop-steps.md) is the part a runner can
claim and commit under one lease. The [transcript](./loop-records.md) can span many turns. A fresh
[guest](./loop-guest.md) can answer each request because the host keeps that transcript.

## The inbox and the turn

The API commits a message and the result for its client message ID together. After a lost response,
the device can retry and get the original sequence. For the same identity and operation, the API
compares the thread, attachment counts and any text and bytes still readable. Keeping a fingerprint
of the original message would leave a way to recognise it after a forget.

When the host starts a turn with a new transcript, it combines readable history with the current
prompt and [memory](./memory.md). The host leaves pending inbox messages out of that history because
it sends them separately. Pinned memory can change between turns, so the host can send updates
without replaying the entire opening.

The host records which inbox entries contributed to each input. The step commits its read progress
only through the entries it can account for. A message that arrives during a request waits for a
later step. A retry can recognise input already in the transcript even if the host crashed before
committing its cursor.

## Replies

The host stores an assistant message and its visible text as a reply in one transaction. A later
tool failure or interruption cannot withdraw a reply the user could already have read. When a forget
forces a new transcript, the host can use the inbox sequences on a stored reply to avoid answering
the same message again.

The host ends a turn when the model finishes without calls, refuses the request or reaches its
output limit. A tool, an interrupt or the model call limit can also end the turn. The host refuses
`turn.end_silently` once a turn takes a user message, even if an earlier step advanced the cursor. A
normal reply can still end without visible text.

A model API error fails the step without turning the provider's error text into a reply. Nixie backs
off after a retryable error and can wait for the user after a refusal. An explicit retry clears the
wait or delay for a ready or waiting conversation with a recorded step error.

## Compaction

The host can start a turn by asking for a summary when the latest reported context reaches the
configured share of the model's context window. It counts cached and uncached input and the answer,
so tokens the provider reports for images count too. If a turn request overflows the context window,
the host can ask for a summary before trying the turn request again.

When asking for a summary, the host replaces images with text and sends no tools. On success the
host commits the model's answer, the summary and a fresh transcript opening together. Only then can
it discard the superseded transcript's keys. The model keeps the same prompt and tools through
compaction and can reuse loaded tools without another search. The host checks for changes to the
prompt and tools together at the start of the next turn.

A step can ask for one summary. When a threshold summary fails, the turn can continue on the
existing transcript. When the host needs a summary to recover from overflow, failure stops the step.
If the first turn request after compaction still overflows, nixie waits for help because a second
summary would have no more history to compress.

## Turn input capture

The transcript records the input the host prepared. With the optional turn input log on, the
[model gateway](../policy/model-gateway.md) captures request bodies so the user can inspect the
bytes a provider would receive. One capture covers the requests of one step. If the host cannot open
it, the step can still send its requests.

The host tags the gateway URL with a capture ID and a public key. The gateway strips the tag and
seals captured bytes in its spool. The host rejects bodies that contain a secret value it checks
for. It stores accepted bodies under separate keys, so closing a capture can destroy the spool key
without making accepted bodies unreadable.

The host writes an audit record before opening a stored body and refuses the read if the write
fails. Turning capture off closes open captures. [Forgetting](./forgetting.md) also reaches those
copies, including requests on other threads that could have carried the same text.
