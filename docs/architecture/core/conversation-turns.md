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
so tokens the provider reports for images count too.

The summary request is the transcript as the last request sent it, with that request's answer and
the compaction instruction appended. It keeps the same cache key, system prompt, tools and messages,
so the provider reads the transcript from its prompt cache. The instruction is a user message after
the last message, or one more text block when the last message is already a user message. The host
has not yet stored the new messages that started the turn, so the summary leaves them out, and the
transcript that the compaction opens takes them after the summary.

Tools stay in the request so that the cached prefix matches, and an answer that calls a tool fails
the compaction. The model keeps the same prompt and tools through compaction and can reuse loaded
tools without another search. The host checks for changes to the prompt and tools together at the
start of the next turn.

On success the host commits the model's answer, the summary and a fresh transcript opening in one
transaction, so a stop at any point leaves either the old transcript or the whole new one. Only then
does it discard the superseded transcript's keys.

A step asks for at most one summary. A summary request that the instruction pushes past the frame
the guest reads fails the compaction too. When a summary fails, the turn continues on the existing
transcript, and the next turn start tries again. The host checks the threshold only at the start of
a turn, so a summary never cuts into a turn's tool rounds. A turn that grows past the window between
tool rounds overflows, and the host recovers as [Overflow](#overflow) says.

Once per session, when the latest context reaches `heads_up`, the host tells the model that
compaction is near and how many tokens are left before it, so the model can save what it wants to
keep.

The transcript that a compaction opens holds, in order:

1. the status and the pinned memory;
2. the memory index and the blocks of the open tasks;
3. the pinned brief;
4. the summary, followed by a cue to check each decision's note or event ID before relying on it;
5. the newest messages and replies, word for word, up to `recent_tokens`.

The newest exchanges can repeat what the summary covers, and the host does not trim the summary to
avoid that. The opening replays no note of the events in that span, because the summary holds the
events that still matter. The summary instruction tells the model that its newest exchanges may
follow the summary word for word, which stays true when `recent_tokens` is 0 or no exchange fits.

Set each limit in the `compaction` section of the config:

| Field            | Default | Sets                                                                        |
| ---------------- | ------- | --------------------------------------------------------------------------- |
| `threshold`      | 0.8     | the share of the context window at which a turn starts with a summary       |
| `heads_up`       | 0.7     | the share at which the model is told that compaction is near                |
| `summary_tokens` | 2000    | the length of the summary the instruction asks for                          |
| `recent_tokens`  | 20,000  | the most tokens of recent messages and replies after a compaction's summary |

Older event logs can hold `model.compacted` records, and the web shows them as compaction markers.

## Overflow

When the model API refuses a turn request for its size, the host asks for no summary. It opens a new
transcript from the log, as it does when a [forget](./loop-records.md#lifetime-of-a-copy) replaces
one. The new transcript holds the status, pinned memory, open tasks and brief, the newest stored
summary, and the recent messages and replies after it, up to `rebuild_tokens` in the `memory`
section of the config. It keeps the prompt and tools of the transcript it replaces, and it holds no
tool result.

The session records a `model.session_opened` notice with the reason `overflow`. The host then sends
the turn's request again on the new transcript, with the unread inbox. The new transcript also
carries, whole and with their images, the turn's messages that an earlier step already read, so the
model still sees the request it is answering. A turn that overflowed after earlier tool rounds can
redo work, and the event log still holds each result.

A retry counts against a task's request limit, so a task that has sent its last allowed request ends
with the limit outcome and does not rebuild. A rebuild keeps the newest summary and the turns after
it, so it drops the recent exchanges that a compaction repeats after its summary. When an overflow
hits a transcript old enough for the result retention rule to replace it, the host still records the
reason `overflow` and carries the turn's inputs.

The first request on a rebuilt transcript holds no earlier tool result. A tool result over the
[200,000-character limit](../connectors/tool-calls.md#the-calls-scope-and-result) is refused, so no
single result is more than that. The limit counts characters, and a model window counts tokens, so a
window smaller than the sum of the results a request holds can still overflow, and nixie does not
check the window against the limit. If the rebuilt request overflows too, its input is larger than
the model's window, such as a long message, its images or several long results. A second rebuild
would hold the same input, so nixie waits for help. The step error and the conversation's error
notice name the profile and its `context_window`, and say that the newest message or tool result is
larger than the model's window. To get past it, choose a model with a larger window or forget the
oversized record. A new model for the profile opens a new transcript at the next step, and the turn
goes on.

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
