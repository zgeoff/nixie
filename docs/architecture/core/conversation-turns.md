# Conversation turns

The user has one conversation with nixie across sessions. Nixie keeps the same inbox when it changes
sessions. A session holds the context the assistant carries into the next turn. The user can see
replies while the assistant works, and nixie commits the inbox cursor with the resume point. When
nixie replaces a session, it builds the next one from the event log and current context.

```mermaid
flowchart LR
    User[The user] --> Inbox[Conversation inbox]
    Inbox --> Host[Conversation runner]
    Host -->|Prompt, messages and session point| Guest[Assistant in the guest]
    Guest -->|Live replies and turn result| Host
    Host -->|Live replies and step commit| Log[Event log]
    Log -->|History for a session opening| Host
    Log -->|Replies| User
```

The guest is the program that runs the assistant's model loop in a sandbox. A session point is the
place in that loop's transcript where the next turn can resume. Compaction replaces the context
through a session point with a summary that nixie can put into a new session.

Before changing inbox delivery, live replies, session state or model request capture, trace the
affected handoff in the code. For inbox or session changes, check which messages a retry reads and
where the next turn can resume.

See [tasks](./tasks.md) for how a step claims the inbox and the [event log](./event-log.md) for the
records you can use to follow a conversation. See [tool calls](../connectors/tool-calls.md) and
[spending](../policy/spending.md) for what happens when a turn calls a tool or uses its model
budget.

## The inbox and the turn

Nixie assigns the conversation a fixed task and refuses to close it through task controls. The API
commits the message and the result for its client message ID together, so a retry can return the
original sequence. To send a new message, the caller needs a live identity, an existing thread whose
task is still open, and valid attachments. The API refuses audio when the listen feature is off. For
a matching identity and operation, compare the retry with the original thread, attachment counts and
any text and attachment bytes still readable. A fingerprint would survive erasure of the text.

The server wires the runner. The runner builds the system prompt for the current turn, even on
resume. It can add events and memory to the inbox input. See [memory](./memory.md) for what the
runner can retrieve. Nixie can include pinned context when opening a session. On resume, the runner
can send changes to pinned memory and suppress items the session already holds. When the turn has
inbox messages, attach the preamble to the first message so acknowledging that message also
acknowledges the opening notices.

If the guest supports live messages and the opening batch leaves no backlog, the runner can pass
later arrivals into the turn. The Agent SDK guest can interrupt a streaming reply to take a new user
message before tool use starts. Accept guest acknowledgements for messages the runner sent, up to
and including the last turn result. The host acknowledges silent inbox records it takes. Stop the
inbox cursor before the first unread record so a queued message can reach a later turn. A turn can
end silently for a background wake. The silent end tool refuses once the turn has taken a message
from the user.

## Replies and the session point

The runner checks its lease when writing live replies. Commit the turn result, inbox cursor and
session point together so a retry that resumes uses context and read progress from the same commit.
The harness defines the model loop's capabilities. To commit a turn, require a session point from a
harness with a session and reject one from a harness without a session. Accept context measurements
at turn commit from harnesses that declare that capability. When committing the result, the runner
can still void live replies that arrived after the guest's last turn result.

On failure, keep the cursor and session point where they are. A later sweep voids live replies that
a failed attempt left unsettled. Session cleanup can interrupt a turn and keep its live replies. Use
the invalidation record in the next step to skip inbox messages that the kept replies already
answer. A guest failure marked `model_api` fails the step without committing the provider's error
text as a reply. Nixie backs off after a retryable failure and can wait for the user after a refusal
that needs their input. An explicit retry clears the delay or wait only for a ready or waiting
conversation with a recorded step error.

## Session openings

The host owns the committed point. The Agent SDK guest forks the transcript at that point, excluding
uncommitted output. On resume, the guest reports a lost session if the committed point is missing or
the transcript has been compacted past that point. The host also opens a new session when erasure
invalidates the current session, when the current persona differs from the one recorded at opening,
or when the first visible message would exceed the remaining image budget of a session that already
holds images. Allow a session to resume after a policy change because the next tool call uses the
current policy.

Rebuild from the event log even when the selected harness cannot resume from the stored point.
Replay a bounded slice of recent history. If there is a readable summary, start after the history it
covers. Keep the step's inbox messages and voided replies out of the replay. When the opening
includes a summary, ask the assistant to verify the summarized decisions against their notes or
events. See [forgetting](./forgetting.md) for how nixie erases the session's copies.

## Compaction

Nixie disables Agent SDK auto-compaction so it can read and erase the summary itself. When the
reported context reaches the threshold, nixie can compact a resumable session even without another
message if the harness supports context measurement and summaries. If a resumed turn overflows,
nixie can compact from the point before the attempt, void the attempt's replies and leave its inbox
input for the next turn. If an opening turn overflows, fail the step.

The compactor asks the guest to summarize without using tools. Nixie can ask the guest once more to
shorten the summary to the target size. After a successful compaction, commit the erasable summary,
the point it summarizes and the history it covers in the same transaction that clears the resume
point. After a restart, nixie can open a session from the summary only once that commit is in the
log. After a failed threshold summary, nixie can still try a turn on the old session. If the old
session then overflows, nixie keeps the compaction failure and fails the step. If summarizing after
an overflow fails, record the failure and leave the inbox input unread.

## Turn input capture

For turn input capture, record model request bodies at the gateway after any guest rewrite. Keep the
capture with the step so a turn, a rebuild attempt and summary calls in that step can share it. To
capture requests for a role with logging enabled, configure a source that matches the profile URL.
The gateway must confirm access to the spool, and the harness must preserve the capture tag. If any
of those checks fails, nixie tries to record a miss and sends requests without the tag.

The host tags the gateway URL with a capture ID and a public key. The gateway strips the tag and
uses the key to seal captured bytes in the spool folder. The intake process reads that folder, can
accept valid files for an open capture and rejects bodies that contain a secret value it checks for.
Seal stored bodies with separate keys so nixie can shred the spool key when it closes the capture
and still read the stored bodies. The host uses gaps in spool numbering and any reported call count
to account for missing captures. See the [model gateway](../policy/model-gateway.md) for how nixie
routes requests.

The host control socket lists metadata and misses. Write the audit record before reading a body, and
refuse the read if the write fails. The off command closes open captures before returning success.
Retention still applies to stored bodies unless the off command drops them. During erasure, keep new
captures closed. Remove bodies on covered threads and any bodies accepted at or after the erasure's
sequence cutoff on other threads, because later requests can carry the same text. When there is no
sequence cutoff, remove bodies across all threads.
