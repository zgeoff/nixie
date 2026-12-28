# How work reaches a conversation

On Friday the fare check asks for approval. You carry on planning the trip, start a blind review and
restart nixie before answering. The check still gets its answer. The reviewer gets only the material
you chose to share. Use this walkthrough to judge the proposed boundaries behind
[one agent working in many threads](agents-and-threads.md).

Give each assignment its own inbox on the existing runner. The
[Friday experiment](work-in-a-thread/spikes/independent-work/results.md#friday) kept chat and check
independent that way. The [calendar experiment](#which-rules-follow-an-agent) supports one kernel
actor per distinct agent. Review [who owns each fact](work-in-a-thread/ownership.md) for the
proposed contracts and recovery rules.

## Decisions

- [A conversation can outlive the work in it](../decisions/0081-conversation-and-work.md).
- One agent can work in many places. Choosing a different model keeps the agent.
- Agents share nixie's memory when you enable it for them. Each can work with memory off.

## Shape

You read the conversation in a thread. For execution, keep the durable inbox and worker from the
existing threads service. The worker can resume after a crash. Each independent assignment has its
own inbox, including the ongoing chat. For example, the trip conversation stays open while three
assignments use separate inboxes. The letters stand for three different inbox IDs.

| Conversation | Assignment | Inbox | Agent    |
| ------------ | ---------- | ----- | -------- |
| trip         | chat       | a     | usual    |
| trip         | check      | b     | usual    |
| trip         | review     | c     | reviewer |

```mermaid
flowchart LR
  post[Post before switch] -->|recipient at acceptance| chat[Trip chat]
  friday[Friday schedule] --> check[Fare check]
  card[Answer to an approval] -->|original action| check
  chat -->|reply| history[Trip history]
  check -->|report| history
  history -->|Switch agents and share a quote| review[Independent review]
  next[Post after switch] --> review
  review -->|reply| history
```

You can open the work behind a report and write directly to the agent doing it. The same post, read
and interrupt operations apply there. A report in the trip history need not wake the agent answering
your next question.

| Question                    | Where to find the answer                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------- |
| Who said it?                | The message keeps its author and origin, even after a switch.                                        |
| Who acted?                  | The action records its actor and what led to the action.                                             |
| What can they do?           | The capability for this work limits operations. Rules decide whether a reachable action may proceed. |
| What did the model receive? | The turn links the work to its requests, including the model actually used.                          |
| Who hears back?             | Find the waiting work on the action. Look up the report destination separately.                      |
| What repeats?               | The standing instruction keeps the trigger, brief, agent and delivery choices.                       |

## Walkthrough

For this example, you choose a blind review and a report only you can read. Start the check fresh.
Give it no way to write shared memory or publish private material elsewhere.

1. **Set up the check.** You ask your usual agent to check fares each Friday. It can ask to read one
   account. Your rules require approval for each read. Each new check gets a new assignment ID, even
   when you let it continue from last week's context.
2. **Keep talking.** The check awaits approval. Meanwhile, you ask about your calendar. The agent
   can use the calendar if the chat allows it. The check still cannot. A reply to the approval
   identifies the action. A new post goes to the current chat unless you address the check directly.
3. **Get a second opinion.** You switch to a reviewer with persona and memory off. You select the
   original quote and ask it to check the arithmetic. The usual agent never writes the brief.
   Sharing alone starts no turn. The reviewer gets a fresh context. The earlier agent's summary,
   files and tool results stay with its work. After the switch, new posts go to the reviewer. The
   schedule and its pending check stay with your usual agent. A reply already underway can finish
   under its original author.
4. **Restart and answer.** You approve just this read on the original card. The check resumes under
   its own limits. A repeated delivery cannot repeat the action. If you cancelled the check first, a
   stale approval cannot restart it. A send already underway can still finish.
5. **Read the outcome.** The report appears once in the trip history. The reviewer cannot retrieve
   the report, raw result or attachment, even on its next turn or through search. If the destination
   closed, you can inspect the outcome on the original work. Nixie never guesses another recipient
   from the current speaker.
6. **Switch back.** Resume your usual agent's trip chat with its earlier context. The private report
   stays out of that context until you share it. A new assignment starts fresh when there is no
   continuing chat to resume.

## Contracts for review

Trace the Friday check through these calls. Check the
[return choices](work-in-a-thread/continuity.md#contracts) separately from the audience of the
report.

Names and signatures are provisional. The host supplies the authenticated caller. A model cannot
choose who signed its own action.

```ts
// The client supplies the same action key on every retry of this post.
const post = await conversation.post({ threadID: trip.id, text: 'Check the dates.' });
// → { messageID: 'm1', workID: 'chat' }

// You choose a report for yourself, with no delivery to an agent.
const weekly = await work.start({
  when: everyFriday,
  agentID: usual.id,
  brief: 'Check the ferry fares.',
  tools: [fareLookup], // Leave out calendar access and memory writes.
  returnOn: 'none',
  report: { threadID: trip.id },
});
// → { instructionID: 'weekly', state: 'scheduled', returnOn: 'none' }

// Internal call. The scheduler starts an occurrence for the same agent.
const check = await work.startOccurrence({ instructionID: weekly.instructionID, firingID: friday });
// → { workID: 'check', agentID: 'usual' }

// A blind review starts fresh. Share only the quote and question.
// The review cannot use memory, prior chat, earlier files or results, even through search.
await conversation.switchAgent({
  threadID: trip.id,
  agentID: reviewer.id,
  share: [figures],
  blind: true,
});
// → { chatWorkID: 'review' }

// Internal call. Publish a final reply under the assignment's capability.
await work.report({ workID: check.workID, messageID: summary });
// → { threadID: 'trip', messageID: 'm2', readerWorkIDs: [] }
```

```ts
// The conversation owns publication and delivery. IDs below are opaque strings.
interface Delivery {
  readonly messageID: string;
  readonly workID: string;
}

// A publication belongs to the conversation. An empty list means only you can read it.
interface Publication {
  readonly threadID: string;
  readonly messageID: string;
  readonly readerWorkIDs: readonly string[];
}

// The work service owns the assignment. The inbox is an existing runner thread.
interface Assignment {
  readonly workID: string;
  readonly inboxID: string;
  readonly agentID: string;
  readonly instructionID: string | null;
  readonly originMessageID: string | null;
  readonly returnTo: { readonly workID: string; readonly wake: boolean } | null;
  readonly report: (Omit<Publication, 'messageID'> & { readonly wake: boolean }) | null;
}
```

### Messages and context

- The conversation service records a post once, with its author and any pasted spans. It commits the
  post and its addressed deliveries together. Deduplicate each delivery by message and work.
- Give an agent only its own work and the messages you or an authorized sender give that work.
  Record the readers on each publication. A switch or redirect never adds readers. For this check
  the list is empty. Even your usual agent's chat cannot read the published report.
- Choose who gets a report when you set up the work. Keep the existing choices to wake the
  recipient, deliver on its next turn or keep the result with the work. Never follow the current
  speaker by default. Showing you a report alone creates no agent delivery.
- When you explicitly share, grant the receiving assignment access to the selected message by
  reference. This leaves the original publication unchanged. If the source goes away, the reference
  carries no text of its own. Independent records keep
  [their own contents](../decisions/0072-forget-is-narrow.md).
- Preserve the distinction between words you typed, pasted text and a quotation another agent
  shared. Sharing a message never turns it into a new instruction from you.
- Keep the ordered history as a view of published messages. Each recipient advances independently.
  Publishing for you, adding to an agent's next context and waking that agent are separate choices.
- Check access when selecting context and when retrieving a message, search result, tool result or
  file by ID.
- A blind review always starts fresh, even for a returning reviewer. Whether you delegate or switch,
  disable persona and memory for that assignment even if the agent normally uses both. Give it only
  your question, selected material and required instructions. Exclude prior work from retrieval. The
  agent's saved settings stay intact.
- Pin the model for an ordinary turn. Apply a requested change on the next turn of that work.
  Preserve recovery for an unavailable model. Never transfer private context between agents through
  a summary or retry.

### Execution and recovery

- Advance one step at a time per inbox. A waiting check releases its worker. Keep capacity available
  for user messages even when background work fills its slots.
- Give each firing one durable outcome. Preserve the instruction's overlap behaviour and deliver
  messages left between fresh starts once. A skipped check never advances the previous start time.
- For a continuing check, carry forward only the prior check's context that the new assignment may
  read. Keep old action results and pending approvals bound to their original work. Do not reuse a
  summary that contains excluded material.
- Only you can answer the check's card through an authenticated action. Match the question and
  version you saw to the pending action, its actor and its assignment. Reject stale answers. Quoting
  a card in chat grants nothing. A single approval creates no standing permission.
- Keep the original action key, work, limits and recipient through a restart. Bind new
  [retry keys](../decisions/0068-an-action-runs-once-under-its-callers-key.md) to the acting
  identity and work. Follow
  [send recovery](../decisions/0019-never-retry-a-possibly-sent-action-blindly.md) when an outside
  effect is uncertain.
- A nested script still counts against the assignment that started it, even after that assignment
  finishes.
- Check the worker's capability against the assignment and any final reply. Record the outcome and
  request any authorized publication in one transaction. On a silent finish, return only the status
  if the caller requested a return. Never publish a progress message in its place. If the
  destination has closed, keep the outcome locally. A retry returns that same outcome or the
  original publication ID even if the destination has changed since. A different assignment of the
  same agent cannot publish it.
- Keep a late result with its action if the work has ended. Forward only an authorized report or
  notice. Passing raw results back through a chain of callers can also transfer files.
- An interrupt targets a turn. Cancelling one check stops that occurrence and its pending approvals.
  Cancelling future checks removes the trigger. None erases the conversation.
- Forgetting the standing instruction stops its own work, withdraws pending approvals and removes
  messages still held for its next start. Published reports remain independent. Forgetting a report
  erases the report but retains a receipt without its text so a replay cannot publish it again.

## Designer's calls and assumptions

For work that should return to the calling agent without a visible report, see
[how the assistant picks up the result](work-in-a-thread/continuity.md#contracts).

These are recommendations for [the architecture review](https://linear.app/zgeoff/issue/GEO-3088).

**Keep the runner.** Reuse its durable delivery, step checks, scheduling and recovery. Keying
execution by agent and conversation alone fails when the same agent has two assignments there. A
script still needs an inbox even though it has no model. Keep model selection, prompts and
compaction in the agent layer.

**Reuse the task machinery.** Extend the existing task definition with the assigned agent and report
destination. That definition holds the standing instruction. Each new scheduled assignment uses a
task run. Keep one scheduler and one way to record a firing. Ordinary chat needs neither a task
definition nor a schedule.

**Keep delivery separate from execution.** The conversation service selects the recipient. The work
service records the assignment and its authority. Read the report destination from the standing
instruction when starting a check and keep that destination with the assignment. A conversation ID
never doubles as a second execution thread in an
[action's cause](../decisions/0065-a-cause-is-a-list-of-subject-references.md). Scripts already use
two execution threads to distinguish who asked from who acted.

### Which rules follow an agent

Give both agents permission to request the same calendar operation. Choose “allow from now on” for
your usual agent alone. The reviewer must still ask when it makes the same request. In both designs,
keep the agent on each message and distinguish the actor from the model.

| Representation                                                 | What the calendar example requires                                                                                                        |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| One assistant actor and a separate agent subject in each cause | Match the specific agent when offering or applying a personal rule. Restrict earlier assistant-only rules before enabling a second agent. |
| One actor per agent                                            | Keep the existing caller match. Resolve new actors at runtime and preserve their IDs across restarts.                                     |

**Use a distinct actor for each agent.** In the
[calendar cases](work-in-a-thread/spikes/independent-work/results.md#calendar), the same assistant
actor let the reviewer use an existing permanent permission. Adding an agent to a rule's task
subjects let either subject match. With separate actors, the caller and task had to match together.
A new actor also missed restrictions that named only the original assistant. Preserve
[those restrictions](work-in-a-thread/ownership.md#existing-rules) before activating another agent.
Rules that apply to everyone still apply.

Today the host recognizes actors installed at startup. In this proposal the agent feature owns
profiles. A trusted host registers an identity when creation succeeds under the distribution's
policy and resolves it again after restart. A failed or refused creation leaves no usable actor.
Retiring the agent prevents new assignments and preserves its historical identity. Never reuse that
ID for a clone. The kernel needs only the identity.

Registration grants no tools. The host issues a capability for the assigned actor and work. If it
cannot resolve the actor, it grants nothing. It never substitutes the default agent.

### Delegation

**Keep authority independent of delivery.** At delegation, limit the work to what the caller could
give at the start and still holds, what the recipient can do and what the assignment permits.
Preserve the original restrictions on destinations, accounts and spending. A recipient's own
standing permission cannot bypass a required approval for the delegated work. Keep revocation tied
to the work. A new report destination changes none of these facts.

While work continues, allow only what was permitted at the start and is still permitted now. Recheck
the current limits before resuming an action. A new persona, instruction or model cannot grant
permission. Check access at each start. When the same agent starts work, allow only what both its
[inherited limits](work-in-a-thread/ownership.md#changes-during-work) and current access permit.
Don't ask for approval just to run that check.

**Keep distribution code thin.** The distribution wires features and supplies defaults. A
destination for unsolicited news confers no special access to uploads, notes or skills. The kernel
needs no concept of a main chat, a named assistant or a particular messaging service.

### Try the boundaries in a group channel

Suppose someone in a group channel asks a support agent to close a ticket. Record who wrote the
message. If the request depends on membership, the connection must establish who asked and the
policy must allow that person to request closure of that ticket. The support agent also needs
permission to close it. Text alone proves neither fact.

Receiving a message need not register its author as a kernel actor. A distribution that lets people
act directly can give them identities without adding a new role at installation for every person.
This example tests the boundary. It adds no channel or additional user to the personal distribution.

## Existing installations

Preserve existing thread IDs as inbox addresses, along with original action keys, grants, waits and
pending questions. Keep old references readable. Rebuild visible history from recorded facts in
event order. Never assign an unknown historical author to today's default agent. Replaying a store
must produce no new posts, approvals, reports or sends. A restored store
[stays held until you resume it](../decisions/0079-a-restored-store-starts-held.md).

## Proposed defaults for review

The following choices make the examples concrete. They are proposals for the
[design review](https://linear.app/zgeoff/issue/GEO-3088).

| When you…                                    | Proposed behaviour                                                                                                                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start a new installation                     | Start with one ordinary agent. Use the first conversation for news that has no other destination.                                                                                            |
| Choose another destination for news          | Route new notices there. Keep existing assignments, access to uploads and the default agent unchanged.                                                                                       |
| Create or clone an agent                     | Show its model, persona, memory setting and requested access together. Copy configuration only. You grant only the access you explicitly approve. Never copy personal rules or pending work. |
| Approve an agent's request to create another | Approve the displayed configuration and limits together. Consent to creation gives neither agent permission to exceed those limits.                                                          |
| Switch to an agent for the first time        | Offer selected messages as quotes. Share nothing by default. Returning to an existing ordinary chat resumes it.                                                                              |
| Redirect a recurring report                  | Apply the change to future starts only. Only you can broaden the audience. Keep the outcome on the work if a recipient can no longer receive it.                                             |
| Retire an agent                              | Choose another default first if necessary. Show affected work and schedules. Stop that agent's active work, withdraw its questions and disable future starts. Never reassign them silently.  |
| Open an incomplete historical request        | Mark gaps in place. Keep saved input apart from reconstructed text and never fill a gap with today's settings.                                                                               |

## Builder decides

Internal names, indexes, file layout and test fixtures can vary. Keep public names and the
[remaining policy and interaction choices](https://linear.app/zgeoff/issue/GEO-3088) open for
review.
