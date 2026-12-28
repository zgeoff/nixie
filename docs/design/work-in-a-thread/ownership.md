# Who owns each fact when an agent works

Several agents can answer the same post while a scheduled check waits for approval. Keep each
recipient, the original action and the caller that gets the result separate. Follow
[the Friday walkthrough](../work-in-a-thread.md#walkthrough) to see how the proposal works. We
[tested the runner and rule matcher](spikes/independent-work/results.md) in separate hosts.

## Shape

```mermaid
flowchart LR
  instruction[Schedule] --> chat[Visible thread]
  chat -->|post| assignment[Assignment]
  assignment --> inbox[Runner inbox]
  agent[Agent identity] -->|resolve actor| grant[Capability]
  assignment -->|limits and cause| grant
  inbox --> turn[Turn]
  turn -->|request| grant
  grant --> action[Kernel action]
  action -->|result| inbox
  turn -->|publish reply| chat
  turn -->|final result| assignment
  assignment -->|return once| caller[Calling assignment]
  turn -->|send a message| other[Another thread]
```

### Where each change belongs

| Who writes              | What stays there                                                                 | What another caller can ask for             |
| ----------------------- | -------------------------------------------------------------------------------- | ------------------------------------------- |
| Agent profiles          | Stable agent and actor IDs, versioned settings and retirement                    | Resolve the agent for this assignment       |
| Conversation            | Thread ID, membership, publications and addressed deliveries                     | Post, invite, remove, share or read a page  |
| Host binding            | Assignment, inbox address, limits, creator, return choice and completion receipt | Start, inspect or stop one assignment       |
| Existing task scheduler | Instruction versions, waits, firings and messages between starts                 | Start an occurrence or change future starts |
| Existing thread runner  | Ordered inbox, delivery keys, wake state, interrupt and step recovery            | Deliver, wake, take or interrupt            |
| Agent loop              | Turn, transcript, summary, model choice and request references                   | Resume a turn or inspect its inputs         |
| Kernel                  | Actor on the action, cause, question, answer, retry key and send outcome         | Act through a capability or answer a card   |

### Keep the runner small

See [how a message reaches the right agent](../work-in-a-thread.md#send-before-and-after-completion)
when someone writes during a check or after it ends.

Extend the conversation feature to own the threads you can open. Have the existing scheduler request
a thread through a port on each firing. Keep its schedule and notes between firings. Wire the port
in the distribution. Keep the assignment binding inside the feature that starts the model worker.
Expose no public operations to create, list or read bindings.

Keep the existing threads package for execution. Give the runner the right capability for the
current step through a trusted host lookup instead of selecting one configured assistant for every
step. The runner still enforces limits. It never selects the agent answering a conversation, picks
who receives a message or decides which chat gets a late result.

| Proposed operation          | Model tool             | Code                                          |
| --------------------------- | ---------------------- | --------------------------------------------- |
| `conversation.create`       | `threads_create`       | `nixie.threads.create({ message })`           |
| `conversation.send`         | `threads_send`         | `nixie.threads.send({ threadID, message })`   |
| `conversation.list`         | `threads_list`         | `nixie.threads.list({})`                      |
| `conversation.find`         | `threads_find`         | `nixie.threads.find({ query })`               |
| `conversation.history`      | `threads_read`         | `nixie.threads.read({ threadID })`            |
| `threads.read`              | `log_read`             | `nixie.log.read({ query })`                   |
| `conversation.change-model` | `threads_change_model` | `nixie.threads.changeModel({ model })`        |
| `conversation.stop-check`   | `threads_stop`         | `nixie.threads.stop({ threadID, messageID })` |

Use the existing tool naming convention. Keep `conversation.read` and `conversation.post` compatible
for old clients. The runner already exposes `threads.read` as `log_read` and `nixie.log.read`. Keep
those names. A `log_read` search covers every ordinary thread unless the caller names one thread, or
an agent whose threads to search. With no thread and no search, `log_read` reads the caller's own
thread. Accept the public thread ID and resolve its inboxes inside the host. Apply the
[same exclusions](#reading-a-conversation) to every way of reading, including direct message IDs and
scripts. Keep code and tool discovery in agreement.

Pass only the inbox ID where old runner code expects a thread subject. Keep the public thread ID out
of that position. Otherwise a change of speaker could pass along the previous agent's file access or
control of a script. Keep script execution internal. Give an agent's independent check a visible
thread. A tool call by itself needs none.

## Contracts

Use the [post and invitation contracts](../work-in-a-thread.md#contracts-for-review) at the
conversation boundary. Inside the host, resolve the authenticated worker from its inbox. Never
accept an actor ID or a list of allowed operations from a model call. Names here are provisional.

```ts
// The host asks within the transaction that starts a step.
const binding = await host.resolve(tx, { inboxID: 'b', assignmentID: 'check' });
// → { kind: 'active', agentID: 'usual', actorID: 'assistant', grantID: 'g1' }
// or { kind: 'held', reason: 'missing-identity' } or { kind: 'stopped' }

// The kernel directory can name a retired actor in history.
const entry = directory.findActor('reviewer');
// → { state: 'retired', actor: { id: 'reviewer', label: 'Reviewer' } }

// The kernel issues a capability only for an active entry.
type DirectoryEntry =
  | { state: 'active'; actor: Actor; lifetime: SubjectRef | null }
  | { state: 'retired'; actor: Actor }
  | { state: 'missing' };

// Work owns this result. IDs stand for references to durable records.
type Binding =
  | { kind: 'active'; agentID: string; actorID: string; grantID: string }
  | { kind: 'held'; reason: 'missing-identity' | 'inconsistent-binding' }
  | { kind: 'stopped' };
```

The kernel supplies `Actor` and `SubjectRef`. Only a permanently installed actor can omit a
lifetime. The binding identifies whose work may proceed. It grants no authority itself. The host
checks the assignment's limits and resolves the actor before it issues a capability. Missing,
retired or mismatched identities stop the step before any model request or tool call. A background
job never falls back to the default agent.

### Identity and permission

- Keep the original assistant actor for the original agent. Create a fresh actor for a clone. An
  edit, model trial or change of default never changes either ID.
- Commit creation and the agent-to-actor mapping together. Build the host lookup from committed
  events and rebuild it before workers start. A denied creation or failed transaction registers no
  actor. Refuse duplicate IDs to avoid shadowing an installed actor.
- Use the actor in caller rules, audit records, grant offers and action lookups. Keep the agent and
  model on the authored reply. Do not infer the speaker of an old message from today's recipient.
- Include independent references for the agent, grant and assignment in the cause. For a script,
  keep the executing inbox and caller in their existing order. Never insert the visible conversation
  as another runner thread.
- Stop a superseded grant through the kernel so an outstanding capability cannot survive a
  withdrawal. A replacement grant cannot increase the starting limits of active work.
- For delegation, check entitlement under both the originating work and the recipient. If either
  denies, refuse. If either requires consent, keep that requirement on the delegated action. One
  approval covers only the action shown. The recipient cannot spend against a fresh budget to evade
  an inherited limit.

The kernel owns one actor directory for activity, questions and capability creation. Keep installed
actors in their existing records. Extend the directory with a trusted provider of committed agent
registrations. The agent feature owns the profile and its registration events. Expose both sources
through the same actor listing. Include retired identities for display, but exclude them from
capability creation. Rebuild the directory before processing work after a restore or import.

The host attaches the registration's lifetime subject to every capability it issues for that actor,
including when the caller supplies no cause. Retiring the agent stops this subject in the retirement
transaction. A cached capability must stop too.

### Existing rules

Keep personal approvals for the original assistant on its actor. Preserve rules without an actor
restriction for everyone they cover. Before activating a second agent, inspect existing restrictions
that name the original actor. Also inspect exceptions and conditions that could make a previously
restricted action permissible under another actor.

The proposed default is to preserve existing ask and deny restrictions across agents. Show the
affected rules when you authorize the first additional agent. Require an explicit choice before
narrowing their coverage. If the existing rule cannot be translated without changing its meaning,
keep the new agent inactive until you settle that rule. Never silently apply a broader allowance.
Record the chosen scope so future agents follow it too.

### Changes during work

When the same agent starts new work, inherit the operations and limits of the calling assignment by
default, including tools available on demand. A narrower selection, including an empty tool list,
restricts the work. Reject a selection outside the caller's limits before starting work. Save those
limits and the grant references on the schedule. Closing the chat leaves them intact. Revoking a
grant still stops dependent work. At each start, intersect the saved limits with current access.
Keep existing assignments and schedules within their recorded limits on upgrade. See
[how results return](continuity.md#contracts) for the separate delivery choices.

An agent with the tool to list proposals can read any pending proposal. The agent gains no right to
approve, withdraw or carry out a proposal by reading it. Change no tool grant on a wake, a change of
model or a background turn. Never transfer a one-time approval to another action.

Use the distribution's allowed operations for assistants as the outer limit for each new agent. Give
the agent only the subset you approve. On the creation card, show each requested grant separately
from the settings. Grant only the access you approve. If the card shows no grants, give the agent no
access. An agent cannot grant itself access by editing its profile. A connected server's new tools
stay out of existing assignments unless an existing grant explicitly covers that server and the
distribution permits them.

At the start of an assignment capture the agent, the brief or standing instruction version, the
permitted operations, account and destination limits and inherited budgets. Each step intersects
those limits with current access. New access requires a new assignment. The user can continue in the
same visible conversation.

Check today's rules on each new action within those limits. A permanent approval can therefore cover
a later action in an open chat, but it cannot add a tool. For delegated work, keep the original
grant references after the parent finishes. Check every inherited limit and charge each distinct
budget once per action. Stopping a grant revokes the work that depends on it. Never create a
standing rule for the caller from a recipient's approval.

Pin the model, rendered instructions and tool definitions when the turn opens. On restart, resume
that turn with its recorded choices only while access still permits them. When you replace a grant
with a narrower one, stop the old grant, withdraw its questions and abandon sends the kernel can
still cancel. Interrupt the affected turn and resume only under the replacement, with a context
rebuilt from permitted sources. With no replacement, stop dependent work. Keep recording outcomes of
sends already underway on their original actions.

### Delegated actions

Today's policy input carries one actor. Work records the ordered delegation chain and the authority
references for each link. A trusted policy adapter reads that chain from the assignment, checks each
link through the existing rules engine and returns one decision. The model never supplies the chain.
If a link cannot be resolved, hold the action. Reevaluate the same chain for the initial request,
the answer and each send attempt. Combine the reasons and keep the earliest expiry when more than
one caller requires consent.

For each caller in the chain evaluate the proposed action under that caller's own identity and the
cause of the assignment that delegated it. Evaluate the recipient under its own assignment. Keep the
chain for audit and revocation. Never pool the callers' subjects into one list for rule matching. A
rule for one task could otherwise apply to another.

If an approval is needed, show the performing agent, the originating work and which limits require
the question. Offer a single approval only for delegated actions. Change permanent rules separately.
Normal completion leaves the inherited limits in force. Cancelling an occurrence revokes its
dependent work but leaves the schedule intact. Retiring the originating agent revokes its grants,
including those used by other agents on its behalf. Independent work by those agents continues.

Keep the name recorded at the time beside each authored reply. Let the user inspect the current name
and retirement state through history. The host resolves only active identities when issuing new
capabilities.

### Commit and replay

| When                     | What commits together                                          | What a repeat does                                                      |
| ------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------- |
| You post                 | Author, message, position and addressed deliveries             | Return the same message and recipients, even after a membership change  |
| A trigger fires          | Firing outcome, assignment and first delivery when starting    | Resume or return the recorded outcome                                   |
| A worker takes a message | Reading position and input to the turn                         | Resume the unfinished step without consuming another assignment's input |
| You answer               | Versioned answer and transition of the original action         | Return the closed state without acting twice                            |
| Work finishes            | Outcome, optional reply reference and any return to the caller | Return the receipt even after closure or forgetting                     |
| You or a peer interrupts | Target turn and interruption state                             | Leave other assignments and future starts alone                         |

Use the stable client action key for a post. For a scheduled start use the instruction and firing
identity. A return has one receipt per assignment and caller captured at start. A message an agent
sends to another thread uses the action key of the step that sent it. Reuse the original action and
send keys during recovery. An uncertain outside effect follows
[the existing send decision](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md).

### Reading a conversation

Store the message text once. Keep a reference in the publication and one in each addressed delivery.
Use deliveries to decide what enters an agent's context automatically. Never use them to limit a
deliberate lookup.

Let an agent read any ordinary thread when its assignment includes the read tool. Do the same for
summaries, activity, moments and pending proposals. Check the caller's identity and its tools. Never
check who started the thread, who participates or which assignment asks. An agent with an empty tool
list still cannot look anything up.

Keep these limits on every lookup.

- Leave out what only you can see, such as nixie's notice that a turn failed or that agents reached
  the wake limit. Leave out older messages [marked for you alone](#compatibility).
- Keep [saved model inputs](prompts.md#inspect-the-input) for you alone.
- Redact known secrets. Return no erased words.
- Return what was said, with no raw tool results. Check access to a file separately, because a known
  file ID confers no access.
- Grant nothing to act with. The reader keeps its own tools, accounts and approvals.

A reference to a forgotten source returns no text. A separately retained model request can still
contain quoted words under [the forgetting decision](../../decisions/0072-forget-is-narrow.md).

Each [participant](multiplayer.md) gets an independent assignment and reading position. Before
delivering a post, check current membership and the audience recorded at publication. Removing an
agent never reroutes an approval, script or returned result.

## What the design must leave possible

Use these examples to check the design. Leave the extra features out of this build, as specified in
the [design brief](https://linear.app/zgeoff/issue/GEO-3088).

| Example                             | Constraint on this design                                                                                                                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Inspect a pending proposal          | Derive tool availability from the assignment's capability. An agent with the tool can read every pending proposal. Check separately whether it may withdraw one. Only you can answer an approval after you authenticate. |
| Acknowledge a post with a reaction  | Give the event an author and a reference to the message. Recording it need not publish a text reply or wake anyone.                                                                                                      |
| Fork a conversation                 | Give the new work a separate context from a chosen point. Reading history grants no ownership of pending actions, approvals or budgets. Shared memory can still affect both branches.                                    |
| Silence reminders for part of a day | Distinguish when a reminder falls due from whether to deliver it now and whether to wake an agent. Keep recurrence and exceptions independent of agent identity.                                                         |
| Mark a note private                 | Hide it from your ordinary view but keep a deliberate way for you to open it. Decide separately which agents may read it.                                                                                                |

### A concrete tool check

In the standard distribution a scheduled task can withdraw its own pending proposal, but only the
conversation has the model tool that lists proposals. The listing treats every task as belonging to
the main conversation. If you only move the tool into another list, that assumption stays.

In a test, start scheduled work from a chat without specifying tools. Check that the chat and the
scheduled assignment can each list every pending proposal, including those of other agents. Repeat
with an empty tool list. Expect no listing tool and a refusal of a direct call.

Today withdrawal checks for the same actor and any shared subject in the cause. For new work,
require the proposing actor and the originating assignment. Never treat a shared agent lifetime or
grant as proof that two assignments are the same. Test that the chat cannot withdraw the Friday
check's proposal even when both use the same agent.

## Compatibility

Use existing IDs for old inboxes. Record the default agent's mapping to the installed assistant.
Preserve task and task run subjects in existing causes so rules, stops and late results keep
working. Never rewrite old event payloads or released migrations. Add versioned projections that can
rebuild the public history without manufacturing new deliveries.

| Before upgrade                           | How to resolve the original work                                                                        |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Main conversation                        | Keep its runner address and original assistant. Give the visible history a separate ID.                 |
| Continuing task with several occurrences | Keep one visible thread. Match each task run and inbox to its own assignment.                           |
| Fresh task                               | Give each started check a thread. Keep messages between starts on the schedule.                         |
| Active script or late reply              | Follow the original action and recorded caller. Preserve the old key, limits and result recipient.      |
| Incomplete attribution                   | Hold pending work. Display the historical origin that is known. Never guess from the latest occurrence. |

An ended task with readable history can accept a follow-up through a fresh inbox. Never reopen its
ended runner, restore forgotten words or reinstate the old trigger. For a schedule that has never
fired, keep the schedule alone until the first start.

Give each migrated thread one membership for its recorded agent. Never create another participant
from a quoted name or a reply reference. Keep the old inbox for an active occurrence until it
finishes. Use a new inbox for the next assignment. For continuing work, carry forward only the
messages that participant sent or received. Record each mapping once and replay it from events.
Never allocate replacement IDs during a projection rebuild.

For each existing conversation, task and script, compare the following before upgrade and after two
projection rebuilds.

- The original record order, message origins and missing words agree. Keep unknown authors unknown.
- Open questions retain their action, version and recipient. Pending sends retain their keys.
- A held restore stays quiet. Resuming it cannot return a result again, repeat a sent message or
  create a second occurrence.
- An agent finds no message that only you could see before, by ID, search, summary or attachment.
- A missing mapping holds the affected work for inspection. No other agent inherits it.
- If the old record cannot establish the starting grant, account limits or remaining budget, hold
  that work too. Never substitute the agent's current, possibly wider access.

Some messages are already marked for you alone, such as a notice that a turn failed. Keep the mark
they carry, and leave them out of every agent's lookup, search and summary after the upgrade. Agents
can still read the caption of a file the assistant sent you. Offer no such mark for the replies of
new work.

Use an existing task's `report` setting as its return choice. When another task started it, use the
thread of the occurrence that started it as the origin and return the result to that task's
assignment. If that task is between starts, keep the result for its next start. If it has ended,
keep the result with the work. Today a task that starts another under `none` still gets a status
notice. Keep that notice. When no starter is recorded, you or the main conversation started the
task. Use the main conversation as the origin and return the result to the assistant there.

Today a task with no recorded starter also posts its result or completion status in the main
conversation, unless `report` is `none`. When the task ends itself, it posts the reason there under
every setting. After the upgrade, post none of these, and return them under the task's return
choice. Keep today's failure notices. Leave earlier posts in history and never post or return them
again.

Keep existing briefs unchanged. To have existing work write in a thread, ask your assistant to
message that work or replace it.

## Decisions

Keep [the conversation separate from execution](../../decisions/0081-conversation-and-work.md). Keep
the kernel's [capability checks](../../decisions/0064-capabilities-decide-reach.md) and
[action causes](../../decisions/0065-a-cause-is-a-list-of-subject-references.md).

## Designer's calls and assumptions

Use the existing runner and scheduler. Prefer one actor per deliberate agent. The
[calendar cases](spikes/independent-work/results.md#calendar) distinguish this choice from sharing
the assistant actor. Before release, repeat the checks with the proposed host lookup, delegation
rules and real agent loop together.

## Builder decides

Choose internal names, indexes and fixture layout. Keep the
[public names and user choices](https://linear.app/zgeoff/issue/GEO-3088) for review.
