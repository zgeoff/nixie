# Conversation turns

The conversation is the user's one chat with nixie: a task that never closes. Each message the user
sends lands in the conversation's inbox and wakes a step, and the step runs one turn of the
assistant in the conversation's sandbox, where a guest program drives the harness. The event log is
the only durable copy of the conversation. The harness keeps its own session, a transcript inside
the sandbox, but nixie treats that session as a cache: a step resumes it when it can, and opens a
new one from the log when it can't. So a lost transcript costs a rebuild, which drops the detail of
the tools the turns used, and never the conversation.

A harness is the model loop that runs inside the sandbox, such as the Agent SDK, and the guest is
nixie's program that runs it and talks to the host over the wire. A session point is the place in
the harness's session where the next turn resumes. A step is one claim of the conversation task by
its runner. A step that isn't held, doesn't fail and keeps its lease ends in a commit that stores
the step's records, its read messages and its session point together.

[Tasks](tasks.md) owns steps, leases, inboxes and the commit. [The event log](event-log.md) owns
records and the writer. [Memory](memory.md) owns what memory puts into a session.
[Forgetting](forgetting.md) owns the erasure that starts a session cleanup.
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

The diagram shows a harness that keeps a session. nixie stores no session state: each step derives
it from the conversation's records, the one session point the task stores, and the current persona,
harness and compaction threshold, so a restart, a crash or a second runner with the same definitions
reads the same state from the same log.

A step resumes the stored point only when the current harness's session owns the point, the log
holds an opening since the harness last compacted the transcript itself, the persona matches the one
the session opened under, and no forget has come that the last committed turn didn't account for. So
a change of the conversation's harness rebuilds the session, and never hands one harness another's
point. These rules decide the rest:

- A forget wins over every other state, even past the compaction threshold, so a compaction never
  summarizes a session that a forget has invalidated.
- With no point, a summary newer than the last opening makes the next session open from that
  summary.
- A resumable session is compaction due when it is past the compaction threshold on a harness that
  can summarize and report its window.

A step opens a new session from every state except resumable and compaction due, and also from a
resumable session whose next message's images won't fit, as
[the inbox of a turn](#the-inbox-of-a-turn) explains. The step commit of a new session writes an
opening record with a new random session key, and every tool call in that session carries the key,
so the new session can't reach state that belongs to an earlier one, such as the pages the fetch
tool kept.

The stored point moves only with the step commit, and the guest resumes each turn by forking the
harness's session at that point. A turn that failed, overflowed or died therefore leaves a
transcript tail that no later turn resumes, and nixie needs no cleanup of the transcript to discard
it. A step that resumes a point the transcript no longer holds, such as one lost with its sandbox,
gets a lost-session failure from the guest, voids the replies of that turn and rebuilds in the same
step. When nixie replaces the conversation's sandbox, it copies the transcript at the stored point,
if one is stored, into the new sandbox unless that sandbox already holds it, and a failed copy only
logs, because the next turn rebuilds from the log.

A harness without a session, such as Codex, never stores a point, so every step opens a new session
from the log. Such a harness can't summarize or take messages during a turn, so the rules that need
those capabilities skip it.

A started task runs on the same session code with its own thread. A rebuilt task session that holds
the task's brief nowhere else pins the brief in its opening, so a rebuild never loses the task's
instructions. A definition's task with fresh context gives each piece of work a fresh session by
reading the log only from where that piece began. A voice call also runs on this code, from the
conversation's newest summary and recent turns, and it never compacts, because a call speaks each
answer at once and can't wait on a summary. [Calls](../channels/calls.md) owns the rest of a call.

## The opening of a session

A new session starts with an opening: a status block, the pinned memory and the memory index when
the session reads memory, the summary if one exists, and the recent turns after it. An opening with
recent turns can also hold an events note that lists what happened in nixie since the oldest of
them, such as a proposal the user settled. Build each part of an opening from nixie's stores and
never from the transcript, because a rebuild must work when the transcript is gone.

The recent turns hold the user's messages, the task messages and the assistant's replies, read back
from the newest until a token budget is spent, and never a tool call or a tool result, so a rebuilt
session loses the detail of the tools a turn used. The recent turns skip a voided reply, and stop at
the turn a summary covers and at a conversation reset.

The opening cues the assistant to check a decision's note or event ID before relying on the summary,
because the summary is a model's own reading of the session.

nixie sends the system prompt with every turn, so a prompt override takes effect at the open
session's first turn after the override is in force. A change to the persona invalidates the session
instead, so the next step opens a new one under the new persona.

## System prompts

The prompts module renders the session prompt, the task prompt, the compaction instruction and the
memory checkers' prompts from templates with named parts. The user's definitions can override a part
or a whole template. A template reads only the values its prompt declares, and the definitions parse
refuses an override that reads any other. Add a new value to a prompt by declaring it, so an
override can read it. Each time a seed puts a new set of definitions in force, nixie logs each
prompt whose override replaces or drops the safety part, because the assistant learns from that part
which text in a turn is not the user's own words.

## Replies

The host writes each reply to the conversation's thread the moment the guest reports it, behind the
task's lease, so the client shows it while the turn still runs. The step commit decides whether the
reply stands. Every reply the commit doesn't keep gets a void record, which the API marks for the
client, and a rebuilt session never reads a voided reply, so the assistant never builds on a reply
that its next session doesn't hold. These cases void a reply:

- A turn that throws or overflows voids every reply it wrote, and when the step compacts the
  session, a later step reruns an overflowed turn on the summarized session.
- The commit voids each reply written after the turn's last result, because the next turn resumes at
  that result.
- A runner that lost its lease writes nothing, and a void write can fail, so the next step that
  takes the conversation first voids every reply after the last commit or cleanup that has no void.

A session cleanup is the one exception: each reply before it that has no void by then stands,
because the user has read it, so the replies of the turn it aborted stand, and so do those of a
failed turn whose void write failed. Each reply records the inbox messages the turn had read when it
wrote it, and the conversation's rerun of that step skips those messages, so the user gets no second
answer. When those messages are all the step has, it marks them read and runs no turn.

A reply with an error text, such as the model API's refusal, waits for the commit instead, so a step
that fails before its commit writes none.

## The inbox of a turn

A turn takes the oldest messages in the inbox, up to a batch limit, the first task brief, and the
session's image budget, which always admits the first message. The step commits as read the messages
the guest reported the model read, and the records the host takes with no read, such as a silent
record. The inbox's read position never passes an unread message, so a message sent but never read
stays in the inbox, and a later step sends it again. A read reported after the turn's last result
doesn't count, for the same reason as a reply after it. Keep the batch limit at or under the number
of message IDs the Agent SDK reports on one reply, because a message it never reports stays unread
forever.

The turn's preamble, which can hold the task state, the events note and what memory recalled, rides
on the first message, because the Agent SDK reports a read by the message's ID, and a preamble in a
message of its own would hold no inbox record to acknowledge. A turn with no message, such as a
started task's first, sends the preamble alone when it has one.

On a harness that takes messages during a turn, when the turn's batch took the whole inbox, the host
passes each message that lands on the thread into the running turn. A message from the user cuts the
model call in flight when the harness can cut, so the assistant reads it before it finishes a reply
that ignores it. The live feed stops at a message that would pass the image budget and leaves it
unread, and the next step rebuilds the session when that message still won't fit, because the Agent
SDK repeats every image in every later request and the model API caps a request's images.

Each inbox message and each listed event with a known origin adds it to the step's sources before
the model reads it, because the [decision point](../policy/decision-point.md) judges each tool call
on those sources.

The end-silently tool lets the assistant end a turn silently, and refuses when the turn holds a
message from the user. After a silent end, the live feed passes no more messages, so a message that
lands then stays unread for a later step.

## Compaction

nixie compacts the conversation's session itself, and the guest turns the harness's own compaction
off, as [decision 0015](../../decisions/0015-own-compaction.md) records. A summary in the log is one
a forget can reach and a rebuild can read.

A turn that ends past the compaction threshold makes the step continue, and the next step compacts.
The compaction resumes the session at its point with nixie's instruction, so the model writes the
summary from the whole session against nixie's criteria. nixie seals the summary under its own key,
so a forget can erase it by destroying the key. The compacting step stores no point, so the step
after it opens a summarized session.

A failed compaction writes a failure record, and when work is waiting the step runs its turn on the
old session, and otherwise the step waits. The next step tries again, because the session is still
past the threshold. A resumed turn outside a call that passes the window on a harness that can
summarize gets one compaction in the same step, and when it succeeds, leaves its messages unread for
a rerun on the summarized session. A turn that passes the window after a failed compaction in its
own step fails the step, so a broken compactor stops the conversation where the user sees it.

Short of the threshold, past a lower share of the window, the next resumed turn's events note warns
once per session that a compaction is near, so the assistant can save what it wants to keep.

## A session cleanup

A forget that needs one runs a session cleanup on the conversation and on each task whose session
could hold the item, such as by its thread, its memory grant or its log grant, because a forgotten
item can sit in a transcript or a summary that the forget can't edit. The conversation's cleanup
aborts the running turn, waits for its step to end, and holds each new turn until the cleanup
attempt settles. It then writes the invalidation record, destroys the keys of every summary on the
thread, removes the fetch tool's pages for the thread, and, when a sandbox exists, has the guest
delete the harness's session files. Once the invalidation record is written, the next step opens a
new session from the log, with no summary and with recent turns back to the token budget.

A shutdown ends the cleanup's waits so nixie can stop, and the next start runs each open erasure's
cleanup again.

## The turn input log

The turn input log keeps the exact request bodies that a step's model calls sent, so the user can
read what the model was given. It is off unless the deployment configures it, and it captures only
the roles the config lists. The user can switch it off, or on, with no end or for a window that the
config bounds, and the newest switch wins over the config's default.

While the log is on, a step on a captured role opens a capture with a fresh key pair, and hands the
harness a base URL with a tag that holds the capture's ID and its public key. A gateway that the
config lists as a capture point writes the body of each tagged request it forwards to a model
endpoint it can capture, sealed to that key, into a spool folder, and nixie takes each file in,
seals it again under a key of its own, and stores it. The step's end closes the capture and destroys
its private key, so a file that arrives after the close can't be opened. A close that fails or a
crash leaves the capture open, and a later sweep or the next start tries the close again.

These rules keep the log safe:

- Opening a capture never fails a turn: any fault hands the step the untagged base URL. A fault in
  the key store leaves neither a request nor a miss, only a log line.
- A step that can't be captured, such as one on a harness that doesn't keep the tag, records a miss.
  The close also records a miss for each gap in the gateway's request counter and for the model
  calls the turn reported beyond the requests that arrived. A close at start has no count of the
  turn's calls, so it records only the gaps.
- nixie drops a request whose body holds the value of one of its own secrets, of the kinds it
  searches for and above a minimum length, and records a miss.
- Reading a request writes a record first, and a read whose record fails returns nothing, so every
  read shows in the log.
- An erasure holds new captures closed until it has removed the turn inputs it reaches. A forget
  removes every request on the forgotten threads and every request taken in at or after the
  forgotten record, because a later request on any thread may hold its text. When the forget can't
  find the record's sequence, it removes every request.
- Retention removes requests past a set number of days, then the oldest until the store fits its
  byte bound.
