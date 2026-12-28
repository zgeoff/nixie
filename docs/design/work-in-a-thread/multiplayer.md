# Several agents in one thread

Invite a second agent to help with a question. Both agents can start at once. You can see who
answered, inspect what each received and remove either one without losing the thread. The
[decision to let agents join](../../decisions/0082-agents-join-a-thread.md) settles participation.
The following delivery and permission defaults are proposals for review.

## Shape

```mermaid
flowchart LR
  you[Your message] --> post[One shared post]
  post --> a[Rowan's inbox]
  post --> b[Slate's inbox]
  a --> turnA[Rowan's turn]
  b --> turnB[Slate's turn]
  turnA -->|reply| history[Thread history]
  history -->|wake Slate within limit| b
  turnB -->|reply| history
  history -->|wake Rowan within limit| a
  turnB -->|silent| done[No delivery]
```

## Contracts for review

```ts
// Client calls. Only you change membership.
const slate = await threads.addAgent({ threadID: 'picnic', agentID: 'slate' });
// → { threadID: 'picnic', agentID: 'slate', membershipID: 'guest', membershipVersion: 2 }
// Optionally pass share: [quoteID] to deliver an earlier message.

await threads.send({
  threadID: 'picnic',
  membershipVersion: slate.membershipVersion,
  message: 'Where should we eat if it rains?',
});
// → { threadID: 'picnic', messageID: 'm1' }

// If Slate is still drafting, removal stops that draft.
await threads.removeAgent({ threadID: 'picnic', membershipID: slate.membershipID });
// → { threadID: 'picnic', membershipID: 'guest', joined: false }
```

- Use the same
  [thread, publication and delivery records](../work-in-a-thread.md#contracts-for-review) for one
  agent or several. Start with one membership. Add no group mode, chair or speaking order. Show each
  participant's name and model. Allow only one active membership per agent. Never infer identity
  from a display name.
- Show what a new participant will receive before adding them. Start with future shared posts and
  any earlier messages you explicitly share by reference. Joining alone starts no turn. With a read
  tool, the agent can [look up the earlier conversation](ownership.md#reading-a-conversation). It
  may already know facts through shared memory. For an independent opinion, start a fresh thread.
- At the start of a turn, record the audience shown to the speaker. On publication intersect that
  audience with current memberships. Someone joining mid-draft receives neither that draft nor its
  reply unless you share it later. For a human post use the membership version shown in the
  composer. If it changed, keep the draft and return a stale-audience refusal without publishing.
  Refresh the list and let the person send again. A retry of an accepted action still gets its
  original receipt. If membership changes while a tool runs, finish the tool in its original
  context. Take messages for the changed audience in a fresh turn.
- Publish once, in commit order. In that transaction, record the author and eligible membership IDs
  and deliver once per recipient assignment. A participant with an active scheduled check receives
  the post there, never a second copy in its chat. Include the author's own reply in its history
  without waking it. On retry, use only the recorded recipients. Each participant advances its own
  reading position with its durable turn input.
- Treat an agent's name or a reply to a shared post as showing whom you are addressing. Everyone in
  the audience still receives the post and decides whether to respond. A name in text cannot grant
  permissions. A private return, approval answer or schedule trigger goes only to its original
  recipient. A report marked for you alone wakes nobody.
- Give each agent its own transcript, summary, model choice, tools and requests. Render another
  agent's words as an attributed message. Never give its tool results, uploads, private instructions
  or authority to peers just because they can see its reply. Words an agent puts into a shared reply
  become visible to the other participants. Show the audience to the agent, including when it posts
  from a check. Keep separate memory access settings against the same shared memory.
- Remove by membership ID. Reject stale removals and attempts to remove the last participant. Show
  affected work in the existing action preview. If an active check or continuing schedule depends on
  this agent in this thread, require the user to stop it before removal. A schedule elsewhere that
  reports here continues.
- On removal stop pending chat turns and exclude that membership from later deliveries. Check
  membership again before publishing or acting. Withdraw its open approvals. Cancel sends that
  haven't begun. Keep unavoidable late results on the original action. Retain published words with
  their author. Rejoining creates a fresh membership and assignment with no predecessor. Stop
  delegated work dependent on the removed membership's grant. Leave independent work intact.

## When two agents speak at once

Start by letting a peer finish its current draft. Deliver new peer posts in order on its next model
request. If it has just finished with unread posts, wake it once for the batch, subject to the
existing wake limit. When you write, stop each unfinished draft. Let any running tool finish and
present its result with your message. Never replay a tool solely because another participant spoke.

- Do not wait for everyone before publishing. A reply can be stale by the time it arrives. Let the
  agent see the intervening messages on its next request. Show each live draft under its own author.
  Only committed messages reach peers.
- Silence is a successful turn with no post. It wakes nobody. Preserve the configured wake limit
  across restarts. Count one hop per peer reply, independent of audience size. Keep the sending
  inbox as the source even when a feature publishes for it. For a batch of peer messages use the
  highest incoming count. This differs from the runner's current lowest-count choice. Keep the
  change local to group delivery.
- A new human post or scheduled firing starts a new chain even in a mixed batch. A peer post,
  approval answer, tool result, retry or internal timer keeps the existing count. A timer starting
  scheduled work counts as a new firing. At the limit keep the message readable without waking a
  peer. Show the limit notice to the person only. A pending tool can still finish.
- Use the
  [same interruption and delivery rules](../work-in-a-thread.md#when-a-check-comes-due-during-chat)
  for scheduled work. A scheduled check uses its own authority and return destination. A peer's
  chat, silence or tool call cannot finish it or become its report.

## One request to book, two agents ready

Two agents can submit distinct actions before either sees a reply. Retrying each action under its
own key still permits two bookings. An announcement that one agent will act helps the conversation
but reserves nothing.

Start with the existing approval mechanism. In the standard distribution I propose requiring
one-time approval for external commitments from a shared conversation, such as sending an email,
placing an order or booking a ticket. Apply the rule to declared operations and effects, including
scripts and delegated work. Keep reads concurrent. Keep stricter refusals in force. Apply this
default to outward sends, purchases and changes to external records. Hold unclassified external
writes for approval. Use the recorded audience of the inputs behind the action. If any came from a
shared discussion, retain that restriction even if someone has since left.

Show the acting agent, destination and action alongside other pending requests from the thread. Use
the existing versioned approval card. Approving Rowan's booking authorizes that action only. Slate's
separate proposal stays unsent unless you approve it too. Preserve action keys across retries and
follow [send recovery](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md) when an
outcome is uncertain.

You have to approve each booking separately. You can still approve both by mistake. This avoids
guessing which requests mean the same thing or introducing a separate lock across agents. Review the
proposed rule in the [build brief](https://linear.app/zgeoff/issue/GEO-3088).

## What the experiment changed

Four models tried all six pairs in a toy host. Each saw the shared conversation and only its own
tool results. In the initial trials a peer post interrupted a pending request. A simulated tool
already in progress finished. No moderator chose who replied.

| Observation                                                                                                                                      | Design consequence                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| In each pair, only the named agent answered a direct question. Both agents contributed to each open discussion.                                  | Try natural addressing and a silent ending before adding a turn allocator.              |
| All six pairs combined two private notices through public replies.                                                                               | Give agents independent tools and contexts. Sharing a message is enough to collaborate. |
| In a four-agent discussion two participants were interrupted five times each without posting.                                                    | Test letting peers finish drafts while keeping human interruption.                      |
| In two longer four-agent trials, ten replies took 34 request starts with interruptions and 20 with drafts allowed to finish. Both hit the limit. | Measure wasted requests and keep the wake limit even with silence guidance.             |
| Two reservations committed before the first confirmation in a pilot. All six pairs booked once when a tool could also publish progress.          | Check authority before a real send even when agents coordinate well.                    |

With extra guidance to stay silent when there was nothing to add, two of four further group
discussions ended naturally. The other two reached the host limit.

These were small, scripted scenarios with live models and simulated actions. Five formatting
failures needed fresh attempts. The first booking protocol ended a turn on speech, so two pairs
promised a booking and never acted. Treat that as a harness limitation. Request counts include
cancelled starts. Timing includes client overhead. These trials establish neither production latency
nor reliable prevention of duplicates.

## Checks for the integrated build

1. Post once, run two agents concurrently and restart after one reads. Expect one publication, no
   self-wake and just the outstanding delivery. Verify each saved request separately. A silent turn
   produces no extra input for its peer.
2. Interrupt two drafts with a human message. Repeat while a tool is running and while two agents
   reply at once. Check action counts, input order, independent reading positions and the wake limit
   through restart.
3. Join, remove and rejoin around queued posts, a private report, an approval and a late result.
   Check that the private report stays out of direct reads, search, summaries and attachments.
   Replay old events and expect no delivery to a new participant. Start a scheduled check in the
   thread for an agent that joined late. Expect none of the earlier posts in its context unless you
   shared them.
4. Race two bookings from one post, including a nested script and a restart after dispatch. Approve
   one card only. Expect one authorized send, even after replay. Verify that two independent lookups
   can still run in parallel. Never count polite model behaviour as enforcement.

## Builder decides

Choose internal indexes, worker scheduling and how to group visibly pending drafts. Keep the
[participation defaults and external action policy](https://linear.app/zgeoff/issue/GEO-3088) for
review.
