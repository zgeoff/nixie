# How work reaches a conversation

[Open Ferry fares](agents-and-threads.md#open-the-check) to talk to the agent checking prices. The
agent can send a message to Trip without working inside Trip. After the check finishes you can still
write to the same agent in Ferry fares. You need only the thread ID.

## Decisions

- [A conversation can outlive the work in it](../decisions/0081-conversation-and-work.md).
- [Agents can participate together](../decisions/0082-agents-join-a-thread.md).
- In the initial build, agents [send ordinary messages](#write-to-another-thread) to other threads.
  [An agent's post interrupts a draft as yours does](work-in-a-thread/multiplayer.md#when-two-agents-speak-at-once).
- One agent can work in many places. Choosing a different model keeps the agent.
- Agents share nixie's memory when you enable it for them. Each can work with memory off.

## Shape

Give each independent conversation its own durable thread. Use the same operation whether a person,
an agent or a scheduled check opens it. Give each participant an independent inbox. Inside the host,
an assignment binds one agent, its limits and a runner inbox to that thread for as long as the agent
needs them. A thread can outlive many assignments.

```mermaid
flowchart LR
  friday[Friday schedule] --> fares[Ferry fares]
  you[You] -->|include a bike| fares
  fares -->|current recipient| check[Check inbox]
  card[Approval] -->|original action| check
  check -->|send a message if useful| trip
  you -->|ask about the inn| trip
  trip -->|shared post| usual[Usual agent inbox]
  trip -->|same shared post| review[Reviewer inbox]
  fares -->|post after completion| next[Follow-up inbox]
```

| Thread you open              | Who receives the post | Internal assignment | Runner inbox |
| ---------------------------- | --------------------- | ------------------- | ------------ |
| Trip after invitation        | Usual agent           | Chat                | a            |
| Ferry fares on Friday        | Usual agent           | Friday check        | b            |
| Trip after invitation        | Reviewer              | Chat                | c            |
| Ferry fares after completion | Usual agent           | Follow-up           | d            |

The [earlier experiment](work-in-a-thread/spikes/independent-work/results.md#friday) tested separate
inboxes behind one view. It supports keeping those inboxes separate. The two visible threads and the
follow-up above are proposed behaviour.

| Question                    | Where to find the answer                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------- |
| Who said it?                | The message keeps its author and origin, even after someone leaves.                                  |
| Who acted?                  | The action records its actor and what led to the action.                                             |
| What can they do?           | The capability for this work limits operations. Rules decide whether a reachable action may proceed. |
| What can they look up?      | With a read tool, any ordinary thread. Nothing they read grants an action.                           |
| What did the model receive? | The turn links the work to its requests, including the model actually used.                          |
| Who hears back?             | Find the waiting work on the action, and the caller that gets the result on the assignment.          |
| What repeats?               | The standing instruction keeps the trigger, brief, agent, creator and return choice.                 |

## Walkthrough

For this example, you invite a reviewer to Trip. Start the check fresh. Let it send messages to
other threads, but give it no way to write shared memory.

1. **Schedule from Trip.** Ask your usual agent for a check in a fresh thread each Friday. The check
   can request access to one account. It cannot read your calendar. Your usual agent in Trip can.
2. **Open Ferry fares.** Ask the agent to include a bike while it waits for approval. Keep the
   original pending action unchanged. If the new request needs a different action, ask for that
   separately. Keep discussing your calendar in Trip.
3. **Invite a reviewer to Trip.** Share the original quote. Both participants receive your next
   question and can answer concurrently. Neither inherits the other's account access. The schedule
   and its pending approval stay with your usual agent.
4. **Restart and approve.** The card identifies the original action in Ferry fares. Repeat delivery
   and check that the read happens once. A cancelled check rejects a stale answer. A send already
   underway may still finish.
5. **Read the message in Trip.** The check writes both fares in Ferry fares, sends the best one to
   Trip, then ends silently. You, the reviewer and your usual agent's chat in Trip all receive the
   message.
6. **Ask a follow-up.** Write in Ferry fares after the check finishes. Use the same thread with a
   new assignment. The agent starts with the messages it sent and received there, including both
   fares, so it can explain the difference. The reply stays in Ferry fares. Next Friday's check
   starts another thread even if you are still talking in this one.

## Contracts for review

```ts
// The usual agent schedules the check from Trip, so the host records 'trip' as its origin.
const weekly = await nixie.schedules.create({
  when: everyFriday,
  message:
    'Compare the ferry fares with a bike. List what makes up each fare in your own thread, then send Trip the best one.',
  tools: ['fare_lookup', 'threads_send'], // Without threads_send, it can write only in its own thread.
});
// → { scheduleID: 'weekly', version: 1 }

// When Friday comes, the schedule links to the resulting thread.
await threads.send({ threadID: 'fares', message: 'Include a bike both ways.' });
// → { threadID: 'fares', messageID: 'm1' }

const joined = await threads.addAgent({ threadID: 'trip', agentID: reviewer.id, share: [figures] });

// In Ferry fares the check writes 'Morning $42 with the bike. Evening $36, plus $12 for the bike.'
// It has threads_send and Trip's ID, so it can write there too. Then it ends its turn silently.
await nixie.threads.send({ threadID: 'trip', message: 'Morning boat. $42 with the bike.' });
// → { threadID: 'trip', messageID: 'fare-note' }
await threads.send({
  threadID: 'trip',
  membershipVersion: joined.membershipVersion,
  message: 'What do you both think of that quote?',
});

// After Friday's check finishes, the same call reaches the same history.
await threads.send({ threadID: 'fares', message: 'Why was the evening boat dearer?' });
// → { threadID: 'fares', messageID: 'm2' }
await schedules.send({ scheduleID: weekly.scheduleID, message: 'Next week include a trailer.' });
```

The client supplies the membership version shown when composing (omitted in the single-agent
examples) and retries with the same action key. The host supplies the sender and resolves the
recipients inside the write transaction. Only internal calls take assignment or inbox IDs.

```ts
// The conversation owns the thread and each publication. A message's recorded sender gives its
// author and source thread.
interface Thread {
  readonly threadID: string;
  readonly membershipVersion: number;
  readonly participants: readonly Participant[];
}
interface Participant {
  readonly membershipID: string;
  readonly agentID: string;
  readonly chatAssignmentID: string | null;
  readonly checkAssignmentID: string | null;
}
interface Publication {
  readonly threadID: string;
  readonly messageID: string;
  readonly recipientMembershipIDs: readonly string[]; // Who gets it as input, not who may read it.
}

// The host records each eligible recipient once per message.
interface Delivery {
  readonly messageID: string;
  readonly assignmentID: string;
}
interface Assignment {
  readonly assignmentID: string;
  readonly threadID: string;
  readonly inboxID: string;
  readonly membershipID: string;
  readonly agentID: string;
  readonly scheduleID: string | null;
  readonly originMessageID: string | null; // The recorded creator gives the origin thread.
  readonly continuesAssignmentID: string | null;
  readonly returnTo: { readonly assignmentID: string; readonly wake: boolean } | null;
}
```

### Send before and after completion

- Resolve the retry key before looking up [participants](work-in-a-thread/multiplayer.md). Opening a
  thread reads history. For each intended recipient, deliver the post to its active check if
  present, otherwise its chat. Deliver once to that participant. Serialize acceptance with
  completion. If the post commits first, consume it before finishing. Otherwise start a follow-up
  for that recipient. A retry never does both. A post can wake a waiting check without approving it.
- On a follow-up, keep that participant's identity, model and any tighter limits on its tools,
  including delegation restrictions. Recheck current access. Never renew a spent budget, expired
  grant or one-time approval. If the agent cannot act, keep the history readable and explain why.
  Never silently fall back to another agent.
- Record the predecessor on a continuation. Start its context from the messages the same participant
  sent or received in this thread, including earlier continuations. Leave out raw results and
  private files. Never expand original recipient lists. Start a new membership without a
  predecessor.
- Do not carry over a completed check's trigger, approval or return. A follow-up is ordinary chat.
  Keep a later answer to an old action with its original assignment. A new message cannot revive a
  stopped action.
- Apply existing overlap choices only to an unfinished occurrence of that schedule. With `count`,
  deliver the trigger to the active check. With `wait`, defer it. With `skip`, ignore it. Keep the
  scheduler's existing exceptions for idle checks. Chat alone never counts as an overlapping check.
- Adding a participant never redirects accepted messages, pending approvals or returns. A check
  starts in its own thread. It can reuse that thread on later firings.

### When a check comes due during chat

Suppose the schedule reuses Ferry fares instead of starting a fresh thread as in the walkthrough. At
08:59 you ask why bikes cost extra. At 09:00 the weekly check comes due while the agent is
answering. Deliver the scheduled message once in Ferry fares, in the same order as other inputs. Let
the agent finish the reply already in progress. For the same agent, take ready inputs in recorded
order. A waiting action becomes ready when its answer arrives. Newer chat messages cannot push the
check back.

- Record the firing and its delivery together using the
  [existing retry key](work-in-a-thread/ownership.md#commit-and-replay). A new occurrence has its
  own assignment and inbox in the same visible thread. Give the check its scheduled limits and the
  messages this participant sent or received in that thread. With a read tool, the agent can look up
  the rest. Never mix a chat reply and scheduled work in one turn.
- For the scheduled participant only, route new chat posts to the check while it is active. Show the
  active check beside the message box. Other participants receive the shared post in their own
  inboxes. Leave earlier deliveries intact. Restore the scheduled participant's chat when the check
  ends if they still belong to the thread. Build its context as for a follow-up. Never copy raw tool
  results. If no chat existed, the next post starts a follow-up as usual.
- An approval or wait belongs only to the assignment that requested it. Either assignment may resume
  when its answer arrives. Only the check's own outstanding work keeps the occurrence open. An
  unread chat post or pending chat approval never defers the firing.
- Deliver the trigger only to the scheduled participant. Adding another agent never gives it the
  brief, account or permission to perform the check.
- Return only the check's final reply as its result. The explanation about bikes never becomes the
  result. After a restart, redelivering the firing cannot create a second check, repeat a message
  the check sent to Trip or lose the question.

### Write to another thread

- When an agent starts or schedules work, derive the origin thread from the recorded creator. Show
  its ID and the author with the brief and each scheduled message. The origin grants no access and
  causes no post. Work you start yourself has no origin.
- Refuse the call unless the assignment's tools include `threads_send`. The sender needs no
  membership in the destination.
- Deliver to everyone participating there at commit, including the same agent, under the usual
  [interruption and wake limit](work-in-a-thread/multiplayer.md#when-two-agents-speak-at-once).
- Show the author and link the source thread, where an answer goes with the same `threads_send`. The
  message carries none of your authority.
- Let the agent decide whether to write. Never publish its final reply in another thread, ask again
  for a message or treat silence as a failure.
- Keep the message separate from [the returned result](work-in-a-thread/continuity.md#contracts).

### Messages and context

- In the client, derive the status link beside the request from the originating message and the
  check's thread ID. Only the user sees it. Keep it out of all model inputs.
- The conversation service records a post once, with its author and any pasted spans. It commits the
  post and its addressed deliveries together. Deduplicate each delivery by message and work.
- Automatically give an agent only its own work and the messages you or an authorized sender give
  that work. Record the recipient memberships on each publication. Never add a recipient to an
  existing message on a join or a redirect.
- Let an agent with a read tool look up any ordinary thread, whoever started it or worked there.
  Treat summaries, activity, moments and pending proposals the same way. Never check membership,
  assignment or ancestry on a lookup. A lookup wakes nobody and adds no recipient. It grants no
  tool, account, file or approval.
- Never infer the caller that gets a result from who spoke last. Showing you a result doesn't by
  itself deliver it to an agent.
- When you explicitly share, add the selected message to the receiving participant's context by
  reference. This leaves the original publication unchanged. If the source goes away, the reference
  carries no text of its own. Independent records keep
  [their own contents](../decisions/0072-forget-is-narrow.md).
- Preserve the distinction between words you typed, pasted text and a quotation another agent
  shared. Sharing a message never turns it into a new instruction from you.
- Keep the ordered history as a view of published messages. Each recipient advances independently.
  Publishing for you, adding to an agent's next context and waking that agent are separate choices.
- On every lookup, redact known secrets and return no erased words. Check access to a file
  separately, even when its ID appears in a message.
- Start a review as an ordinary fresh thread. Say in the brief what to judge and what to leave out.
  Keep the agent's usual persona and memory setting. Limit its tools as for any
  [delegated work](#delegation).
- Pin the model for an ordinary turn. Apply a requested change on the next turn of that work.
  Preserve recovery for an unavailable model. Never copy one agent's context into another's through
  a summary or retry.

### Execution and recovery

- Advance one step at a time per inbox. A waiting check releases its worker. Keep capacity available
  for user messages even when background work fills its slots.
- Give each firing one durable outcome. Preserve the instruction's overlap behaviour and deliver
  messages left between fresh starts once. A skipped check never advances the previous start time.
- In a reused thread, start with the messages this participant sent or received, both in earlier
  checks and in the chat between them. Leave out a post that never reached this participant. In a
  fresh thread start with only the schedule, its opening context and notes for this firing. Keep old
  action results and pending approvals bound to their original work. Do not reuse a summary that
  contains anything left out here.
- Only you can answer the check's card through an authenticated action. Match the question and
  version you saw to the pending action, its actor and its assignment. Reject stale answers. Quoting
  a card in chat grants nothing. A single approval creates no standing permission.
- Keep the original action key, work, limits and recipient through a restart. Bind new
  [retry keys](../decisions/0068-an-action-runs-once-under-its-callers-key.md) to the acting
  identity and work. Follow
  [send recovery](../decisions/0019-never-retry-a-possibly-sent-action-blindly.md) when an outside
  effect is uncertain.
- Count a nested script against the assignment that started it, even after that assignment finishes.
- Check the worker's capability against the assignment and any final reply. Record the outcome and
  any return to the caller in one transaction. On a silent finish, return only the status if the
  caller requested a return. Never return a progress message in its place. If the caller has ended,
  keep the outcome locally. A retry returns that same outcome. A different assignment of the same
  agent cannot finish the work.
- Keep a late result with its action if the work has ended. Return only a final reply or a status.
  Passing raw results back through a chain of callers can also transfer files.
- An interrupt targets a turn. Cancelling one check stops that occurrence and its pending approvals.
  Cancelling future checks removes the trigger. None erases the conversation.
- Forgetting the standing instruction stops its own work, withdraws pending approvals and removes
  messages still held for its next start. Messages already sent remain independent. Forgetting a
  message erases its words but retains a receipt without them, so a replay cannot post it again.

## Designer's calls and assumptions

These are recommendations for [the architecture review](https://linear.app/zgeoff/issue/GEO-3088).

**Keep the runner.** Reuse its durable delivery, step checks, scheduling and recovery. A later
question can have the same agent and thread as an earlier check but different limits and actions. A
script still needs an inbox even though it has no model. Keep model selection, prompts and
compaction in the agent layer.

**Treat a message from another thread as a peer post.** Its sender needs no membership, because the
tool already limits who can write. Everyone there at commit gets it, because the sender saw no
audience. It counts even from the same agent, so an agent can't keep waking itself.

**Reuse the task machinery.** Extend the existing task definition with the assigned agent. That
definition holds the standing instruction. Each new scheduled assignment uses a task run. Keep one
scheduler and one way to record a firing. Ordinary chat needs neither a task definition nor a
schedule.

**Keep delivery separate from execution.** The conversation service resolves the recipients. The
work service records the assignment and its authority. Read the return choice from the standing
instruction when starting a check and keep it with the assignment. A conversation ID never doubles
as a second execution thread in an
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
to the work. Writing to another thread changes none of these facts.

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
must produce no new posts, approvals, returns or sends. Keep what only you could see before the
upgrade [out of every agent's reach](work-in-a-thread/ownership.md#compatibility). A restored store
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
| Add another agent                            | Keep everyone already there. Deliver future posts and only the earlier messages you select. With a read tool, the new agent can look up the rest.                                            |
| Retire an agent                              | Choose another default first if necessary. Show affected work and schedules. Stop that agent's active work, withdraw its questions and disable future starts. Never reassign them silently.  |
| Open an incomplete historical request        | Mark gaps in place. Keep saved input apart from reconstructed text and never fill a gap with today's settings.                                                                               |

## Builder decides

Internal names, indexes, file layout and test fixtures can vary. Keep public names and the
[remaining policy and interaction choices](https://linear.app/zgeoff/issue/GEO-3088) open for
review.
