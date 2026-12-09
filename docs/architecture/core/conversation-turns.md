# Conversation turns

The user has one conversation with nixie across sessions. The conversation keeps its inbox across
session changes. A session holds the context the assistant carries into the next turn. The user can
see replies while the assistant works, and nixie commits the inbox cursor with the resume point.
When nixie replaces a session, it builds the next one from the event log and current context.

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

[Tasks](./tasks.md) owns the step that claims the inbox. The [event log](./event-log.md) owns the
records that readers use to follow the conversation. [Tool calls](../connectors/tool-calls.md) and
[spending](../policy/spending.md) cover what happens when a turn calls a tool or uses its model
budget.

## The inbox and the turn

The conversation uses a fixed task that task controls refuse to close. The send path in
`modules/api/src/kept` commits the message and the result for its client message ID together, so a
retry can return the original sequence. A new send needs a live identity, an existing thread whose
task is still open, and valid attachments. The API refuses audio when the listen feature is off. For
a matching identity and operation, compare the retry with the original thread, attachment counts and
any text and attachment bytes still readable. A fingerprint would outlive a forget of that text.

The server wires the runner in `apps/server/src/conversation`. The runner in `modules/sessions/src`
builds the system prompt for the current turn, even on resume. It can add events and memory to the
inbox input. [Memory](./memory.md) owns what the runner can retrieve. Nixie can include pinned
context when opening a session. On resume, the runner can send changes to pinned memory and suppress
items the session already holds. When the turn has an inbox message, the preamble rides on the first
one so its acknowledgement covers the opening notices it carries.

If the guest supports live messages and the opening batch leaves no backlog, the runner can pass
later arrivals into the turn. The Agent SDK guest can cut a streaming reply for a new user message
before tool use starts. Accept guest acknowledgements through the last turn result for messages the
runner sent. The host acknowledges silent inbox records it takes. The inbox cursor stops before the
first unread record, so a queued message can reach a later turn. A turn can end silently for a
background wake. The silent end tool refuses once the turn has taken a message from the user.

## Replies and the session point

The runner checks its lease when writing live replies. Commit the turn result, inbox cursor and
session point together so a retry that resumes uses context and read progress from the same commit.
The harness defines the model loop's capabilities. To commit a turn, require a session point from a
harness with a session and reject one from a harness without a session. Accept context measurements
at turn commit from harnesses that declare that capability. A committed result can still void live
replies that arrived after the guest's last turn result.

On failure the cursor and point stay put. A later sweep voids live replies that a failed attempt
left unsettled. Session cleanup can interrupt a turn and keep its live replies. The invalidation
record lets the next step skip inbox messages those replies already answer. A guest failure marked
`model_api` fails the step without committing the provider's error text as a reply. Retryable
failures back off, while refusals that need the user can wait. An explicit retry clears the delay or
wait only for a ready or waiting conversation with a recorded step error.

## Session openings

The host owns the committed point. The Agent SDK guest in `guests/conversation/src/turn` forks the
transcript at the committed point, leaving uncommitted output behind. On resume, the guest reports a
lost session if it detects a missing point or compaction past it. The host also opens a new session
after a forget invalidates it, when the current persona differs from the one recorded at opening, or
when the first visible message would exceed the remaining image budget of a session that already
holds images. A policy change alone permits resume because the next tool call uses the current
policy.

The event log lets the host rebuild even when the selected harness cannot resume the stored point.
Replay a bounded slice of recent history after the readable summary's coverage, if there is one.
Keep the step's inbox messages and voided replies out of the replay. When the opening includes a
summary, ask the assistant to verify the summarized decisions against their notes or events.
[Forgetting](./forgetting.md) owns erasure of the session's copies.

## Compaction

Nixie disables Agent SDK auto-compaction so it can read and erase the summary itself. A resumable
session whose harness supports context measurement and summaries can compact when the reported
context reaches the threshold, even without another message. A resumed turn that overflows can
compact from the point before the attempt, void its replies and leave its inbox input for the next
turn. An opening turn that overflows fails the step.

The compactor in `modules/compaction/src` asks the guest for a summary without tools. The size
target can prompt one more call to shorten the summary. A successful compaction commits erasable
summary text with the point it summarizes and its log coverage, and clears the point used for
resume. Commit those changes together so a restart opens on the summary only after it stands in the
log. After a failed threshold summary, nixie can still try a turn on the old session. If the old
session then overflows, nixie keeps the compaction failure and fails the step. A failed overflow
summary likewise leaves a failure record and the inbox work unread.

## Turn input capture

Turn input capture records model request bodies at the gateway, after any guest rewrite. The capture
belongs to the step, so a turn, a rebuild attempt and summary calls in that step can share it. For a
role with logging on, `modules/turn-inputs/src` needs a configured source that matches the profile
URL. The gateway must confirm access to the spool, and the harness must preserve the capture tag. If
nixie finds no usable point when planning capture, it tries to record a miss and sends requests
without the tag.

The host tags the gateway URL with a capture ID and a public key. The gateway strips the tag and
uses the key to seal captured bytes in the spool, the folder intake reads. Intake can accept valid
files for an open capture and rejects bodies that contain a secret value it checks for. It seals
stored bodies with separate keys, so closing the capture can shred the spool key and still leave the
stored bodies readable. The host uses gaps in spool numbering and any reported call count to account
for missing captures. The [model gateway](../policy/model-gateway.md) owns the request route.

The host control socket lists metadata and misses. Keep the audit record ahead of the body read so a
failed audit write refuses the read. The off command closes open captures before returning success.
Stored bodies remain subject to retention unless the off command drops them. A forget holds new
captures closed during cleanup. It removes bodies on covered threads and bodies taken in at or after
the erasure's sequence cutoff on other threads, since later requests can carry the same text. A
removal with no sequence cutoff covers all threads.
