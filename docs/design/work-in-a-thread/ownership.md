# Who owns each fact when an agent works

An agent can answer you, wait for an approval and receive a message from another thread, all in one
ongoing context. Keep who spoke, who acted and what each was allowed to do as separate records. See
[how a message reaches an agent](../work-in-a-thread.md) and
[how agents share a thread](multiplayer.md).

## Shape

```mermaid
flowchart LR
  you[You] --> thread[Thread]
  reminder[Due reminder or trigger] --> inbox
  other[Another thread] -->|message| thread
  thread --> inbox[Participant's inbox]
  inbox --> turn[Turn]
  agent[Agent identity] -->|actor and tools| turn
  turn -->|reply| thread
  turn -->|request| action[Kernel action]
  action -->|answer or result| inbox
```

### Where each change belongs

| Owner          | What it records                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------- |
| Agent profiles | Agent and actor IDs, instructions, model preference, tools, memory, retirement                    |
| Conversation   | Threads, participants, each participant's inbox, messages, authors, deliveries, scheduled threads |
| Reminders      | Notes, the addressed agent and existing thread, and each delivery                                 |
| Triggers       | What to listen for, and the agent and thread to wake                                              |
| Timers         | Due times and handled marks for reminders and scheduled threads                                   |
| Thread runner  | Reading position, wake count, interruption and the unfinished step                                |
| Agent loop     | Turns, transcript, summary, the model used and saved requests                                     |
| Kernel         | The acting actor, its cause and limits, questions, answers, action keys and sends                 |

### Keep the runner small

Give each participant one inbox for as long as it belongs to the thread. Use that inbox whether you
or an agent opened the thread, at once or on a schedule. The runner takes the next inbox with waking
messages and asks the host who works there. It enforces limits and never chooses an agent or a
destination.

Pass only the inbox ID where the runner expects a thread subject. The public thread ID covers
several agents, so using it there could give one agent another's files or control of its scripts.
Script execution stays internal and opens no visible thread.

## Contracts

Never accept an actor or a list of allowed operations from a model call. Names here are provisional.

```ts
// The host asks within the transaction that starts a step.
const worker = await host.resolve(tx, { inboxID: 'b' });
// → { kind: 'active', threadID: 'fares', agentID: 'usual', actorID: 'assistant',
//     grantID: 'g1' }

type Worker =
  | {
      kind: 'active';
      threadID: string;
      agentID: string;
      actorID: string;
      grantID: string; // The agent's current approved tools and limits.
    }
  | {
      kind: 'held';
      reason: 'missing-identity' | 'inconsistent-binding';
    }
  | { kind: 'stopped' };

// The kernel directory names retired actors in history. Only an active entry can act.
type DirectoryEntry =
  | { state: 'active'; actor: Actor; lifetime: SubjectRef | null } // null only if installed for good.
  | { state: 'retired'; actor: Actor }
  | { state: 'missing' };
```

The kernel supplies `Actor` and `SubjectRef`. A resolved worker holds no authority until the host
issues it a capability. A held or stopped worker makes no model request and no tool call. Show the
reason it is held. Never fall back to the default agent.

### Identity and permission

- Keep the installed assistant's actor for the original agent. Create a fresh actor for each new
  agent or clone. Never change either ID on an edit, a model trial or a change of default.
- Commit an agent's creation and its actor mapping together. Never register an actor for a denied
  creation or a failed transaction. Refuse duplicate IDs.
- Keep one actor directory in the kernel. The agent feature supplies its committed registrations.
  Rebuild them before workers start, including after a restore.
- Attach the registration's lifetime subject to every capability issued for that actor. Retiring the
  agent stops that subject in the same transaction, which also stops cached capabilities and
  withdraws open questions.
- Record the actor on each action, rule, grant and audit entry. Record the agent, its name at the
  time and the model on each reply. Never infer an old message's author from who is there now.
- Name the agent, the grant and the inbox in an action's cause. For a script, keep the inbox that
  runs it and its caller in their existing order.
- Show each requested grant separately when an agent is created, and give only what you approve.
  Keep it within the distribution's limits for assistants. Only you can approve a wider grant. A
  connected server's new tools reach an agent only if its grant covers that server.

### What an agent can do

Give an agent every operation you have, wherever it works, including on a live call. The agent can
use what its grant and your rules allow. Keep one list of operations for every thread and call. Keep
back only these:

- viewing stored passwords and keys
- adding or removing passkeys
- approving an agent's requests

So an agent can add or remove participants, change its own model in any thread, withdraw its own
waiting request from anywhere, and set or cancel a reminder during a call. Nixie still asks you
about an operation that needs your approval today.

### Existing rules

Keep personal approvals for the original assistant on its actor. Preserve rules without an actor
restriction for everyone they cover.

A rule that makes the original assistant ask, or refuses it, doesn't name a new agent. In the
[calendar experiment](spikes/independent-work/results.md#existing-restrictions), a second actor
passed such a rule. The proposed default is to extend existing ask and deny rules to every agent.
Show the affected rules when you approve the first additional agent, and narrow them only when you
say so. Inspect their exceptions and conditions too. If a rule cannot be extended without changing
its meaning, keep the new agent inactive until you settle it. Record your choice for later agents.

### Changes during work

Resolve the agent's tools when each turn opens. Use the same tools whether you, another agent, a
reminder, a trigger or a scheduled thread woke it. A tool you approve during a turn is available
from the next one.

- Pin the model, instructions and tool definitions for the turn. After a restart, resume with them
  only while access still permits it.
- Check today's rules on every new action. A standing approval can answer a question, but never adds
  a tool.
- Keep the operations, limits and budgets recorded on a pending action through a restart and later
  changes. Charge each budget once per action.
- When you narrow a grant, stop the old grant through the kernel. Withdraw its questions, cancel
  sends that can still be cancelled and interrupt the affected turns. Resume under the new grant.
  Keep recording the outcome of sends already underway.
- Put no limit on the model requests in one turn, and remove `NIXIE_MODEL_CALLS_PER_TURN`. A turn
  still ends when requests keep failing. The
  [wake limit](multiplayer.md#when-two-agents-speak-at-once) counts how often agents wake each
  other, and stays.
- Keep separate controls for interrupting a turn, cancelling a pending action, cancelling a
  reminder, stopping a trigger and cancelling a scheduled thread. Each leaves the others alone.

### Delegated actions

An agent can act on another agent's message, and can carry an instruction from one thread to
another. Record who wrote each message. Check each new action under the acting agent's own actor,
tools, limits and rules, whoever spoke last and however many agents are in the thread.

- Keep an action with the agent that asked for it, under its original key. On a retry or a restart,
  keep the denials, approval requirements, budgets and revocations recorded with its
  [cause](../../decisions/0065-a-cause-is-a-list-of-subject-references.md).
- Hold an action when nixie can't tell whose authority it uses.

An agent with the tool to list proposals can read every pending one, however its turn began. It can
withdraw a proposal that its own actor made, from any thread or call. Only you can approve. As
today, nobody can withdraw the question of whether an uncertain send went out.

### Commit and replay

| When                         | What commits together                                              | What a repeat does                                                                  |
| ---------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| You or an agent post         | Message, author, position and deliveries                           | Return the same message and recipients                                              |
| A reminder comes due         | Its handled mark and the message in its thread                     | Deliver nothing again                                                               |
| A trigger fires              | Its match and the message in the agent's inbox                     | Deliver nothing again                                                               |
| A scheduled thread comes due | Its handled mark, the new thread, its opening message and delivery | Open nothing again                                                                  |
| An agent takes messages      | Reading position and the turn's input                              | Resume the unfinished step                                                          |
| You answer a card            | The answer and the original action's change of state               | Return what became of it without acting twice                                       |
| You or a peer interrupts     | The target turn and its interruption                               | Leave pending actions, other turns, reminders, triggers and scheduled threads alone |

Use the client's action key for your post, the requesting step's key for an agent's, the reminder's
ID and due time for a note, and the schedule's ID and due time for a scheduled thread. Follow
[the timer rules](../../architecture/assistant/times.md) when a delivery is late or fails. An
uncertain outside effect follows
[the existing send decision](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md).

### Triggers

Keep `triggers_set`, `triggers_list` and `triggers_stop`. When an email or a text fires a trigger,
wake the agent that set it, in the thread where it set it. When you set one from the client, name
the thread, as today. Deliver the news through the inbox, and show it as outside text the way nixie
does today. You, or any agent with the tool, can stop a trigger, whoever set it. The
[design brief](https://linear.app/zgeoff/issue/GEO-3088) holds the open choice of what happens to an
agent's triggers when it leaves the thread.

### Reading a conversation

Store message text once and refer to it from each delivery. Use deliveries to choose what enters an
agent's input automatically. Never use them to limit a lookup.

Let an agent with a read tool read any ordinary thread, whoever started it or worked there. Do the
same for summaries, activity, moments and pending proposals. Apply these limits to every lookup,
including one by message ID or from a script.

- Show each failed turn with its reason. Wake nobody because a turn failed.
- Let an agent open [saved model inputs](prompts.md) as you can, when its grant allows.
- Redact known secrets. Return no erased words. A saved request can still contain them under
  [the forgetting decision](../../decisions/0072-forget-is-narrow.md).
- When an agent reads messages, return what was said, with no raw tool results. A saved model input
  can hold them.

### Opening a file

From any thread, let an agent open by ID each file you sent and each file it made. To bring a photo
into a new conversation, the agent passes the file's ID in `files`. Use today's file tools, and make
no copy. A file that another agent made still opens where it was made or given.

## Compatibility

Existing installations have [tasks](../../architecture/assistant/tasks.md) with their own threads,
limits and approvals. Keep old IDs, task subjects, event payloads and released migrations. Rebuild
the visible history from events, without creating deliveries or new IDs on a rebuild.

| Before the upgrade                    | Afterwards                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Main conversation                     | An ordinary thread with the original assistant and its inbox.                                          |
| Task with a thread                    | An ordinary thread with its recorded agent. You can keep writing there.                                |
| Timed start that reuses a thread      | A reminder for that thread and its recorded agent, with the same times and brief.                      |
| Timed start that opens a fresh thread | A scheduled thread for its recorded agent, with the same times and the brief as the opening message.   |
| Narrower tools, accounts or limits    | The agent's normal tools and accounts, even when they are wider. Check each action against your rules. |
| Missing identity                      | Hold the affected work and show the reason. Never substitute today's agent.                            |

- Keep action keys, so nothing already sent goes out twice.
- Follow the [design brief](https://linear.app/zgeoff/issue/GEO-3088) for pending approvals, running
  scripts, edited prompts and starts that wait for an event. How each one converts is still a
  proposal there. Never turn a start that waits for an event into a timed schedule.
- Start each agent's context from messages it sent or received in that thread. Keep unknown authors
  unknown.
- Keep the recorded author of a scheduled thread's opening message, and who set the schedule. Hold
  the schedule when either is unknown. Never show its message as yours by default.
- Keep the wake limit you set.
- Leave out of a lookup only what lookups leave out today. Keep the caption and file IDs of a file
  sent to you in view, and the reason a turn failed.
- Post no reports, completion messages or upgrade notices, and wake nobody because of the upgrade.
  Keep failure notices, briefs and posts already in history as they are.
- Hold a record that can't be converted, such as a wait for another thread's result, and show the
  reason.
- Keep a [restored store](../../decisions/0079-a-restored-store-starts-held.md) held until you
  resume it.

### Rules that name a task

Keep what each rule that refers to a task means, whether you wrote the rule or
[approved it with the task](../../decisions/0061-a-jobs-yes-is-a-rule-change.md). Before the
upgrade, check the filters and every `except` block of each one.

- Keep the task's subject in the cause of every action in its converted thread, old or new. Do the
  same in each thread its schedule opens. A rule that names one task then gives the same answer
  without an edit, unless the rule or an `except` block also mentions task runs (`tasks.run`).
- Treat a rule or an `except` block that needs both a task and `tasks.run` as one that stops
  matching. Every filter must match, and new work has no task run. An ask or deny rule would then
  miss the work, and an allow rule could allow what its `except` block left out. A permission you
  gave on a task's card needs both, so nixie would ask again.
- Never put an ended task run in the cause of new work. An ended run is a stopped cause, so the
  kernel would refuse the action.
- Show you each rule that mentions `tasks.run`, alone or with a task, before the upgrade converts
  anything. You decide what replaces it. Never drop or loosen one silently.

Use these rules to decide actions, as nixie does now. Never use one to hold a thread or take a tool
away.

## Checks for the integrated build

1. Register an agent, crash, and restart. Expect the same actor. Retire it with a card open and a
   cached capability. Expect both to stop, and its name to remain in history.
2. Wake the same agent by your message, a peer's message, a reminder, a trigger and a scheduled
   thread. Expect the same tools and the same list of pending proposals each time.
3. Retry a booking that must ask, before and after a restart. Expect the original action's card, for
   the agent that asked. Repeat with a denial and expect a refusal. Then send that agent a message
   from another agent and expect its tools and rules to stay the same.
4. Narrow a grant during a turn with a question open. Expect the question withdrawn and the next
   turn to use the new grant.
5. Upgrade a store with a task whose tools were narrower, a timed start that reuses a thread and one
   that opens a fresh thread. Expect each to match the table above, before and after two rebuilds,
   and expect the agent's normal tools on the first turn in each thread. Expect no message or wake
   from the upgrade itself. Add an ask rule and a deny rule that each name one task, and expect both
   to decide new actions in the converted threads. Add an ask rule for any task, a deny rule that
   names both a task and `tasks.run`, and an allow rule whose `except` block names both. Expect to
   see all three before the upgrade converts anything.
6. Ask for approval in one thread, then have the agent withdraw the request from another thread.
   Repeat from a call. Have a second agent try, and expect a refusal.
7. Send a photo in one thread and have the agent name its ID in a new one. Expect the agent there to
   open it. Repeat with a file the agent made.
8. Let a turn fail, then have an agent read that thread. Expect the failed turn and its reason, and
   no wake from the failure.
9. Set a trigger, restart, then let a matching email arrive. Expect one wake, for the agent that set
   the trigger, in the thread where it set it.
10. Let a turn make more than 100 model requests. Expect it to carry on.

## Decisions

- Agents work in ordinary threads, each with
  [one continuing context there](../../decisions/0081-conversation-and-work.md).
- The same rules apply however many agents are in a thread.
- An agent can do [what you can](#what-an-agent-can-do), with three exceptions.
- A task becomes an ordinary thread with its agent's normal tools and accounts, even when they are
  wider.
- A turn has no limit on its model requests.
- An agent can act on another agent's message, and nixie still checks each action against your
  rules.
- Keep the kernel's [capability checks](../../decisions/0064-capabilities-decide-reach.md) and
  [action causes](../../decisions/0065-a-cause-is-a-list-of-subject-references.md).

## Designer's calls and assumptions

- **Give each agent its own actor.** In the
  [calendar experiment](spikes/independent-work/results.md#calendar), this kept one agent's standing
  approval from covering another.
- **Your existing ask and deny rules cover every agent by [default](#existing-rules).** They still
  apply when an agent acts on another agent's message.
- **Widen the checks nixie has.** From reading the code, calls have a shorter list than threads in
  today's table of operations, a withdrawal must come from the thread that asked, and only the main
  conversation opens every file you sent. Change those checks, and add no second set of permissions.
- **Read who made a file from the inbox saved with it.** From reading the code, a file records the
  thread it was made in, and here [that is an inbox](#keep-the-runner-small), which belongs to one
  agent. Confirm this with a file made by a script.
- **The main conversation has no request limit today.** From reading the code, only a task's turn
  stops at 100 requests.
- **Never close a task's work to migrate it.** From reading the code, closing it withdraws its open
  cards. Confirm with a pending approval first.

## Accepted risks

- **A turn can keep making model requests.** You can see what it costs and interrupt it when you
  look. Caps at your providers limit the money.
- **An old task's agent can use tools the task didn't have.** Your rules still ask or refuse, and
  you settle [those that mention task runs](#rules-that-name-a-task) before the upgrade. You can
  read what the agent did in its thread.

## Builder decides

Choose internal names, indexes and fixture layout.
