# Conversation turns

The conversation is the user's one chat with nixie: a task that never closes. Each message the user
sends lands in the conversation's inbox and wakes a step, and the step runs one turn of the
assistant in the conversation's sandbox, where a guest program drives the harness. The event log is
the only durable copy of the conversation. The harness keeps its own session, a transcript inside
the sandbox, but nixie treats that session as a cache: a step resumes it when it can, and opens a
new one from the log when it can't. So nothing the transcript alone holds ever counts: a reply
stands only once a step commits it, a summary lives in the log, and a lost transcript costs a
rebuild and never the conversation.

A harness is the model loop that runs inside the sandbox, such as the Agent SDK, and the guest is
nixie's program that runs it and talks to the host over the wire. A session point is the place in
the harness's session where the next turn resumes. A step is one claim of the conversation task by
its runner, which ends in a commit of the step's records, its read messages and its session point in
one transaction behind the task's lease.

[Tasks](tasks.md) owns steps, leases, inboxes and the commit, and the conversation is one task among
them. [The event log](event-log.md) owns records and the writer. [Memory](memory.md) owns what
memory puts into a session: the pinned items and the index in each opening, and the items a turn
recalls. [Forgetting](forgetting.md) owns the erasure that starts a session cleanup.
[Sandboxes](../connectors/sandboxes.md) owns the sandbox, the guest and the wire.
[The model gateway](../policy/model-gateway.md) and [spending](../policy/spending.md) own the checks
that can hold a step before its turn. [Definitions](definitions.md) owns where the persona and the
prompt overrides come from.

## Sessions

```mermaid
stateDiagram-v2
    state "compaction due" as compaction_due
    [*] --> fresh
    fresh --> resumable: open
    summarized --> resumable: open
    invalidated --> resumable: open
    lost --> resumable: open
    unkept --> resumable: open
    resumable --> resumable: resume
    compaction_due --> resumable: resume
    compaction_due --> summarized: compact
```

nixie stores no session position. Each step derives the session's position from the conversation's
records and the one session point the task stores, so a restart, a crash or a second runner reads
the same position from the same log. The rules apply in this order, and the first that matches wins:

1. A forget since the last turn ended makes the session invalidated, even past the compaction
   threshold, so a compaction never summarizes a session that a forget has invalidated.
2. A stored point that the current harness's session doesn't own counts as no point. A change of the
   conversation's harness therefore rebuilds the session, and never hands one harness another's
   point.
3. With no point, a summary newer than the last opening makes the session summarized.
4. No opening record, or none since the harness compacted the transcript itself, makes the session
   fresh with no point and lost with one.
5. A persona that differs from the one the session opened under makes it invalidated.
6. Any other session with no point is unkept. A session with a point is compaction due when it is
   past the compaction threshold on a harness that can summarize and report its window, and
   resumable otherwise.

A step opens a new session from every state except resumable and compaction due. Opening a new
session writes an opening record with a new random session key, and every tool call in that session
carries the key, so state that belongs to one session, such as the pages the fetch tool kept, ends
with it.

The stored point moves only with the step commit, and the guest resumes each turn by forking the
harness's session at that point. A turn that failed, overflowed or died therefore leaves a
transcript tail that no later turn resumes, and nixie needs no cleanup of the transcript to discard
it. A step that resumes a point the transcript no longer holds, such as one the harness compacted
itself or one lost with its sandbox, gets a lost-session failure from the guest, voids the replies
of that turn and rebuilds in the same step. When nixie replaces the conversation's sandbox, for a
new model key or a new spec, it copies the transcript at the stored point into the new sandbox. A
failed copy only logs, because the next turn rebuilds from the log.

A harness without a session, such as Codex, never stores a point, so every step after the first
opens an unkept session from the log. Such a harness can't summarize or take messages during a turn,
so the rules that need those capabilities skip it.

A started task runs on the same session code with its own thread and frame. Its session pins the
task's brief, and a definition's task gives each of its task runs a fresh session by reading the log
only from where that task run began. A voice call also runs on this code: its session opens with the
conversation's summary and recent turns up to the moment the call began, then the call's own thread,
and it never compacts, because a call speaks each answer at once and can't wait on a summary.
[Calls](../channels/calls.md) owns the rest of a call.

## The opening of a session

A new session starts with an opening that nixie builds from the log alone: a status block, the
pinned memory and the memory index, the summary if one exists, the recent turns after it, and the
events note those turns carried. An events note lists what happened in nixie between turns, such as
a proposal the user settled. Build each part of an opening from the log, because two rebuilds from
one log, with the clock and the status lines fixed, must give the same opening.

The recent turns hold the user's messages, the task messages and the assistant's replies, read back
from the newest until a token budget is spent, and never a tool call or a tool result. A rebuilt
session therefore holds what was said and the events of those turns, and loses the detail of the
tools a turn used. The recent turns skip a voided reply, and stop at the turn a summary covers and
at a conversation reset. With no summary, a rebuild reaches back only as far as the token budget.

The opening carries a cue that the assistant wrote the summary from recollection and should check a
decision's note or event ID before relying on it, because the summary is a model's own reading of
the session.

nixie sends the system prompt with every turn, so a change to a prompt override takes effect at the
next turn of the open session. A change to the persona invalidates the session, so the next step
opens a new one under the new persona.

## System prompts

The prompts module renders the session prompt, the task prompt, the compaction instruction and the
memory checkers' prompts from templates with named parts. The user's definitions can override a part
or a whole template. A template reads only the values its prompt declares, and the definitions parse
refuses an override that reads any other. Add a new value to a prompt by declaring it, so an
override can read it. nixie logs each prompt whose override replaces or drops the safety part,
because the assistant learns from that part which text in a turn is not the user's own words.

## Replies

The host writes each reply to the conversation's thread the moment the guest reports it, behind the
task's lease, so the client shows it while the turn still runs. The step commit decides whether the
reply stands. Every reply the commit doesn't keep gets a void record. The API marks a voided reply
for the client, and a rebuilt session never reads one, so the assistant never builds on a reply that
its next session doesn't hold. These cases void a reply:

- A turn that throws voids every reply it wrote.
- The commit voids each reply written after the turn's last result, because the next turn resumes at
  that result and its session never held them.
- A turn that overflowed voids its replies, and the step reruns it on a summarized session.
- A runner that lost its lease writes nothing, so the next step that takes the conversation voids,
  before it does anything else, every reply after the last commit that has no void.

A turn that a session cleanup aborted is the one exception: its replies stand, because the user has
read them. Each reply records the inbox messages the turn had read when it wrote it, and the rerun
of that step skips those messages, so the user gets no second answer.

A reply with an error text, such as the model API's refusal, is held by the turn and written only at
the commit.

## The inbox of a turn

A turn takes the oldest messages in the inbox, up to a batch limit and the session's image budget,
and the step commits as read only the messages the guest reported the model read. A message sent but
never read stays in the inbox, and the next step sends it again. A read reported after the turn's
last result doesn't count, for the same reason as a reply after it. Keep the batch limit at or under
the number of message IDs the Agent SDK reports on one reply, because a message it never reports
stays unread forever.

The turn's preamble, which holds the task state, the turn's events note and what memory recalled,
rides on the first message. The Agent SDK reports a read by the message's ID, so a preamble in a
message of its own would hold no inbox record to acknowledge. A turn with no message, such as a
started task's first, sends the preamble alone.

On a harness that takes messages during a turn, the host passes each message that lands on the
thread into the running turn. A message from the user cuts the model call in flight when the harness
can cut, so the assistant reads it before it finishes a reply that ignores it. The live feed stops
at a message that would pass the image budget, and the next step rebuilds the session, because the
Agent SDK repeats every image in every later request and the model API caps a request's images.

Each message and each listed event adds where its content came from to the step's sources before the
model reads it, so the [decision point](../policy/decision-point.md) judges each tool call on
everything the turn has read.

The assistant can end a turn silently through the end-silently tool when only a task message or a
timer woke it. The tool refuses when the turn holds a message from the user, so the user always gets
a reply. After a silent end, the live feed passes no more messages, so a message that lands then
stays unread and wakes the next step.

## Compaction

nixie compacts the conversation's session itself, and the guest turns the harness's own compaction
off, as [decision 0015](../../decisions/0015-own-compaction.md) records. A summary in the log is one
a forget can reach and a rebuild can read.

A turn that ends past the compaction threshold makes the step continue, and the next step compacts
before its turn. The compaction resumes the session at its point with nixie's instruction, so the
model writes the summary from the whole session against nixie's criteria. A summary over its token
cap gets one call to cut it, and a failed cut keeps the long summary. nixie seals the summary's text
under its own key and records the sequence it covers, and the step stores no point, so the next step
opens a summarized session.

A failed compaction writes a failure record, and the step runs its turn on the old session. The next
step tries again, because the session is still past the threshold. A turn that passes the window
gets one compaction in the same step, which voids the turn's replies, and the step leaves its
messages unread for a rerun on the summarized session. A turn that passes the window after a failed
compaction in its own step fails the step, so a broken compactor stops the conversation where the
user sees it.

Past a lower heads-up share of the window, the next turn's events note carries a warning that a
compaction is near, once per session, so the assistant can save what it wants to keep.

## A session cleanup

A forget runs a session cleanup on the conversation and on each started task, because a forgotten
item can sit in a transcript or a summary that the forget can't edit. The conversation's cleanup
aborts the running turn, waits for its step to end, and holds each new turn until the cleanup
finishes. It then writes the invalidation record, destroys the keys of every summary on the thread,
removes the fetch tool's pages for the thread, and has the guest delete the harness's session files.
The next step reads an invalidated session and opens a new one from the log, with no summary and
with recent turns back to the token budget.

A shutdown ends the cleanup's waits so nixie can stop, and the next start runs the cleanup again.

## The turn input log

The turn input log keeps the exact request bytes that each model call of a step sent, so the user
can read what the model was given. It is off unless the deployment configures it, and it captures
only the roles the config lists. The user can switch it off, or on for a window that the config
bounds, and the newest switch wins over the config's default.

Each step opens a capture with a fresh key pair, and hands the harness a base URL with a tag that
holds the capture's ID and its public key. A gateway that the config lists as a capture point writes
each request it forwards, sealed to that key, into a spool folder, and nixie takes each file in,
seals it again under a key of its own, and stores it. The step's end closes the capture and destroys
its private key, so a file that arrives after the close can't be opened.

These rules keep the log safe:

- Opening a capture never fails a turn: any fault hands the step the profile's own base URL, and the
  model call goes on untagged. A fault in the key store leaves neither a request nor a miss, only a
  log line.
- A step that can't be captured, such as one on a harness that doesn't keep the tag, or behind a
  gateway that answered that it can't capture, records a miss. The close also counts every model
  call that no request covers, so the log states what it lacks.
- nixie drops a request whose body holds the value of one of its own secrets, and records a miss.
- Reading a request writes a record first, and a read whose record fails returns nothing, so every
  read shows in the log.
- An erasure holds new captures closed while it runs. A forget removes every request on the
  forgotten threads and every request taken in at or after the forgotten record, because a later
  request on any thread may hold its text.
- Retention removes requests past a set number of days, then the oldest until the store fits its
  byte bound.
