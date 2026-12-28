# Picking up where you left off

You ask your assistant to compare two sailings overnight. You spend the rest of the evening talking
about something else. In the morning you can ask for a recommendation without restating the brief,
finding a report or remembering where the work ran. Your assistant can use the result in the trip
chat without access to the check's private records.

## An evening and a morning

**At dinner**, you write in the trip conversation.

> Compare the morning and evening ferries for Saturday. Include the bike. It can wait until I ask.

Your assistant can say “I'll check both with the bike.” The check starts with the brief and the trip
chat as its recipient. The assistant gets a receipt before saying it started. You spend the next
hour debating whether a tandem counts as one bike. Talking about it doesn't start another
assignment.

**Overnight**, the check finds that the morning ferry costs $42 including the bike. The evening fare
is $36 plus $12 for the bike. The check keeps the source material and returns the two totals to the
chat. It writes nothing into the visible conversation and wakes nobody.

**In the morning**, you ask “Which would you take?” The fares are the only outstanding comparison
you asked for in this chat. A possible answer is “I'd take the morning boat. It's $42 with the bike.
The evening one looks cheaper until you add the bike, which brings it to $48.” You can inspect the
input behind that reply and follow the figures back to the check. The assistant chooses its own
words.

If the check is still waiting for your permission to open the booking, the assistant can point to
the existing card. If two comparisons fit the question, it can ask “The boats or the cabins?” The
assistant can't book on a guess about what you want.

## Shape

```mermaid
flowchart LR
  chat[Trip chat] -->|brief| check[Fare check]
  check -->|record outcome| record[Work record]
  record -->|final reply reference| inbox[Trip chat inbox]
  question[Morning question] --> inbox
  inbox --> reader[Check what this chat can read]
  reader --> turn[Chat turn]
  turn -->|reply| history[Trip conversation]
  turn -->|look up earlier work| reader
```

Decide separately who can read the result, when their agent receives it, whether delivery starts a
turn and what nixie shows you. In the Friday example you ask for
[a report only you can read](../work-in-a-thread.md#walkthrough). Here you want the trip chat to use
the result without posting it to you.

## Contracts for review

By default the agent supplies only a brief. The host identifies the acting agent, the calling
assignment and where to return the result. These names are provisional.

```ts
await work.start({ brief: 'Compare both Saturday sailings including one bike.' });
// → { workID: 'fares', state: 'started', returnOn: 'next-turn' }

// If you ask to hear straight away, publish the answer in this chat.
await work.start({
  brief: 'Compare both Saturday sailings including one bike.',
  report: { threadID: trip.id, readerWorkIDs: [], wake: false },
});
// → { workID: 'fares', state: 'started', returnOn: 'next-turn', reportTo: 'trip' }
```

Choose one call. I propose `next-turn` as the default for new work started from chat. This changes
the default for immediate work. Keep the timing of existing work and schedules on upgrade. Use
`returnOn: 'wake'` when the calling agent needs a turn to continue work. When you ask for the answer
immediately, publish the final reply once to the agreed destination. A wake alone cannot fulfil that
promise.

Start work through the kernel under the step's existing action key. Commit the start, the original
request reference and the [return destination](../work-in-a-thread.md#contracts-for-review)
together. A retry after a crash returns the same assignment. Never start a second paid check to
recover a lost receipt.

For a private return, set `returnTo` to the calling assignment and leave `report` empty. The second
example publishes for you and also returns the same answer quietly to the original chat. For a
report to you alone, set `report` with no agent readers and set `returnOn: 'none'` to leave
`returnTo` empty. When both are empty, keep the result on the work. Deduplicate overlapping
recipients by message and assignment if both paths apply.

Use the existing `Delivery` to send a reference to the check's final reply. The assignment and
message together identify that result. Never include raw tool results, private files or a transcript
in the return. A check with no final reply records its outcome without inventing a message or
reusing words from an earlier turn.

Here `next-turn` means the result waits in the inbox without requesting a turn. If a turn is already
open, its next request can include the result. If you write about the tandem first, the assistant
can keep talking about the tandem. The fare comparison remains available when you ask about it
later.

A conversation can also receive a publication for you. Apply the
[publication and reader rules](../work-in-a-thread.md#messages-and-context) to it. Returning a
result to the calling assignment requires no visible publication. Never publish a second copy just
because the chat received its input.

```ts
// An agent looking back can ask without supplying an assignment ID.
await work.find({ query: 'Saturday sailings' });
// → { items: [{ workID: 'fares', state: 'finished', messageID: 'r1' }], next: null }

await work.read({ workID: 'fares', messageID: 'r1' });
// → { messageID: 'r1', text: 'Morning $42. Evening $48. Both include the bike.' }
```

## What the agent gets

- Use assignment records, deliveries and outstanding questions as the source. Keep a reference to
  the request that started the work. Never infer a commitment or create work from casual
  conversation.
- When assembling turn input, derive a small list of work started here, newest changes first.
  Include open work and recent outcomes up to the configured limit. A reference can outlive the
  delivery that first told the agent about it. Refresh it from the record after compaction. Do not
  repeat the result text on every turn.
- Give the calling chat only changes and results authorized for that assignment. When only you can
  read a report, withhold the status, question and result from the chat. Check access before
  including even a title, count or indication that another assignment exists. Never grant access
  just because assignments share an agent, a model or a destination.
- A private return includes status for the starting chat. Question details require the
  [proposal read permission](ownership.md#a-concrete-tool-check). A publication or shared quote
  alone grants access to that message only.
- Supply the permitted subject, current state and short result or reason for waiting. Keep a
  reference for details. Mark reports as data from the originating work. A report never counts as a
  request from you.
- Group pending changes by assignment and show the latest state. Keep outstanding questions
  separate. Take only the deliveries represented in the saved input. When more remain than the
  context budget allows, keep them unread for the next request that has room. Never start another
  turn just to empty a backlog of quiet results.
- Reserve room for your post and required updates before quiet results. When a result is too large,
  deliver a readable reference and fetch the text in permitted pages.
- Limit the lookup above to work linked to this chat assignment and permitted for it. Use the same
  access check for automatic context, search and direct reads. Order search results by most recent
  change and page through them with a continuation scoped to the assignment. A final page returns
  `next: null`. Searches never advance the inbox. Omit the query to browse. Give the same response
  for unknown and unauthorized work. Show a missing result only to callers still entitled to know
  the work exists.
- On a follow-up, use the link to the original request or a permitted search to recover the result
  even after unrelated turns or compaction. A new conversation receives no automatic digest of other
  conversations. A blind review receives none of this context.
- Record the references and words actually supplied with the request so you can tell whether a bad
  answer came from missing context or a bad inference.

## What can interrupt you

| Situation                                    | Expected behaviour                                                                                                                                              |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| You ask for the answer as soon as it arrives | Publish the answer once under its original author, even after a switch. If the destination closed, keep the result with the work and give you a private notice. |
| You want to discuss it later                 | Make the result available on the next turn without a wake or a visible progress message.                                                                        |
| You ask to hear only about a price drop      | A successful check with no drop can finish quietly. A failed check never counts as an unchanged price.                                                          |
| Work needs your approval                     | Keep one card for the action. A follow-up can refer to it. Starting work elsewhere under the same grant adds no approval of its own.                            |
| A scheduled check fails                      | Keep the failure notice. If no permitted recipient remains, notify you directly without exposing details to another agent.                                      |
| You change the subject                       | Leave the result available. A context update never obliges the assistant to recap unrelated work.                                                               |

## Recovery and limits

- Resolve the recipient when the work starts. If you switch agents, hold the result for its
  permitted recipient. Never send it to the replacement. If the recipient has ended, keep the
  outcome with the work for inspection.
- When another agent is selected, show you a quiet link beside the original request to return to the
  chat that has the result. Keep it out of the message history and the replacement agent's context.
  A follow-up asking for an opinion alone never authorizes a new paid check.
- Commit delivery once per result and recipient. Advance the reading position with the durable turn
  input. A restart resumes that turn. A repeat does not create another wake, report or card. Never
  assume you've seen a result because an agent read it.
- If reading context fails, leave the reading position unchanged. If access narrows before a resumed
  request, rebuild under the new limits. Do not read historical request copies to get around a
  missing source. For independent records, follow the
  [forgetting decision](../../decisions/0072-forget-is-narrow.md).
- Recheck access before a later lookup. If the result is no longer available, distinguish that from
  unfinished work. Never fabricate a fare or rerun a costly check on a retry.
- Keep approval, delivery and notification decisions in code. Leave wording, conversational
  judgement and the choice of what deserves explanation to the agent. Express the facts about its
  work in the prompt without prescribing a personality.

## Designer's calls and assumptions

For the price example, the instruction names a baseline total and the terms to match. Use the
check's verified observation on those terms to decide whether the price fell. Only a successful
comparison can establish that the price stayed the same. If the source cannot supply a comparable
total, report the failed comparison. Never infer an unchanged price from silence. This example needs
no general language for conditions. The agent can choose how to phrase the news. It cannot suppress
an update you required.

Use the existing turn context and delivery machinery. Derive updates from work records so the
assistant needs no separate diary, no new polling loop and no model call to prepare a briefing. Keep
prompts stable and supply changing facts alongside turn input.

For
[silence after a direct message and reactions](ownership.md#what-the-design-must-leave-possible),
see the other examples. Neither is required here. Keep the current requirement to reply to a direct
message until that choice changes.

## Checks for the integrated build

1. Complete the fare comparison twice under one action key across a restart. Expect one assignment
   and one delivery, no chat wake and no visible report.
2. Ask about the tandem first. Compact the chat, then ask about the fares. Check the model input for
   both totals, even when the list is full. A permitted lookup can supply them in a later request of
   the same turn.
3. Switch to a blind reviewer before delivery. Check that even the subject and count are absent from
   its input and search. Switch back and recover the original result.
4. Let the check wait on approval. Ask for progress twice. Expect one card for the same action.
   Withdraw access before resuming. Check that the next request omits the result.
5. Compare an unchanged price, a drop and an unreadable fare. Only the first qualifies as a quiet
   success when you asked to hear about drops.
6. Switch to another ordinary agent and ask for an opinion. Expect the link for you alone, no new
   paid check and no result in that agent's lookup.
7. Repeat [the proposal visibility check](ownership.md#a-concrete-tool-check) for `work.find` and
   `work.read`. An unrelated assignment cannot find the comparison or read it by supplying both IDs,
   even when the same agent does both jobs.

## Builder decides

Choose private names, query shape and indexes. Set the context budget in distribution configuration.
Review [the open product choices](https://linear.app/zgeoff/issue/GEO-3088) before committing to
public operations.
