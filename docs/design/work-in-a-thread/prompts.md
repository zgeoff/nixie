# What the agent reads

Edit the instructions for one agent and preview them in a chat and a scheduled check. Then open
either conversation to see the saved request or a labelled reconstruction with gaps. Start from the
reply you care about.

## Shape

```mermaid
flowchart LR
  settings[Shared and agent settings] --> render[Render for one assignment]
  draft[Unsaved edit] --> render
  render -->|draft| preview[Instructions preview]
  render -->|committed versions| turn[Turn]
  turn --> request[Model request]
  request -->|if enabled| copy[Saved body]
  request --> records[Turn records]
  copy --> access[Check original request access]
  records --> access
  access -->|saved or reconstructed| view[Beside the conversation]
```

## Contracts for review

Try a change to the agent's instructions in **Instructions**. Select the agent and thread. To
compare Trip with Ferry fares, keep the draft and switch threads. If the schedule hasn't run yet,
select the schedule. Use its saved limits and current access. Mark unknown runtime values and never
start a check for preview. Show the whole resulting system text, including spacing. Beside each
part, show where it came from, who an edit affects and why a part was left out.

```ts
// Illustrative calls. The host resolves the caller and checks access to the work.
const preview = await instructions.render({
  threadID: 'fares', // Or supply scheduleID before the first check.
  // Version 4 is the saved revision of this agent's instructions being edited.
  draft: { agentID: 'usual', version: 4, instructions: 'Give distances in miles.' },
});
// → { system, parts, tools, warnings }  No save, model call, wake or read receipt.

const input = await inspectReply({ messageID: 'fare-answer' });
// → { turnID: 'trip-turn', requestID: 'second', source: 'copy', body, gaps: [] }

// Select a particular request, including one with no reply.
await inspectRequest({ turnID: 'trip-turn', requestID: 'first' });
// → { turnID: 'trip-turn', requestID: 'first', source: 'reconstructed',
//     body, gaps: ['attachment unavailable', 'provider formatting unknown'] }
```

Use the existing versioned instruction editor, history, reset and approval flow. Keep the safety
check on an edit. Validate and render the preview exactly as you would a real turn. Keep drafts and
rendered text out of the action log. On a stale edit, keep the draft and show what changed before
saving again. Reject invalid templates and mismatched targets before rendering. Reserve the rendered
preview, reset and historical inspection for the user.

Check that the agent belongs to the thread and performs the chosen assignment or scheduled check.
For an agent, use the existing list, read, version and edit operations scoped to permitted sources.
Include the target, scope, old and proposed text and safety effects when an edit needs your
approval. Apply the distribution's rules to each target. For
[review](https://linear.app/zgeoff/issue/GEO-3088), I recommend requiring your approval before an
agent changes shared guidance. Only you can answer an approval.

### Assemble one prompt

Today we tell the model to speak as the task and treat chat messages as requests from a colleague.
In chat, we tell it you'll receive its text. Instead, tell the model who's speaking and who'll
receive the reply for this assignment.

| In order                          | What to include                                                                                                                                                                                                                                                                           |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared guidance                   | Start with the editable [explanation of nixie](../agents-and-threads.md#what-the-agent-learns-about-nixie). Explain who wrote a message and how to treat pasted material, quotes and tool output.                                                                                         |
| Agent                             | Identify the assigned agent. Include its optional persona and instructions. State whether it can use shared memory.                                                                                                                                                                       |
| Work                              | Explain who receives text, how the work ends, whether another turn can start and where a result goes. Include applicable instructions for enabled features and timers.                                                                                                                    |
| Turn input, after the system text | Supply the actual tool definitions and ordered messages. Put the brief in the opening input, with its author and the ID of the thread it came from. Include only the messages and results that reached or came from this participant, their summary, and the memory and files it may use. |

Let the user edit shared wording, layout, persona and agent instructions. Show generated facts about
identity, permissions, delivery and silent completion read-only. Render them once in the order
above, outside the editable slots. Keep the brief fixed for the assignment.

Keep templates and their version history in the instructions feature. Have the agent loop supply the
same work facts for preview and execution. Keep the distribution to wiring and defaults. Preserve
separate prompts for calls and summarization.

- Give the same agent the same introduction in chat and on Friday. Keep its name when you change
  models, schedules or threads. Build a review's instructions the same way. Preview them to check
  that shared guidance gives away no answer.
- Derive feature guidance from actual access. Show the assignment's available tools separately in
  preview. Text describing a tool grants no access. Keep changing results out of the system prompt.
- Explain [silent completion](continuity.md#what-a-silent-finish-means) wherever a model can reply.
  Never instruct it to send a previous reply again.
- Save edits for the next new turn. Pin the rendered text, source versions and tool definitions for
  that turn. Reuse them on restart subject to [access changes](ownership.md#changes-during-work). If
  the transcript still opens with older definitions, replace those definitions at the turn boundary
  without losing the messages this participant sent or received. Record the new opening with the
  rendered definitions before the first request that uses them. A prompt edit alone never starts a
  turn.

## Inspect the input

Turn on **Show what the model was sent**. Keep the ordinary conversation on the left. On the right,
show one selectable plain-text dump, starting with the input behind the latest reply. Select an
earlier reply to move the right pane. Keep the selection steady as new messages arrive. Use the
existing conversation page and basic controls.

In a [shared thread](multiplayer.md), identify the author and model above the input. Two agents
answering the same post can see different messages. Select a reply to see only that agent's request.
Show which peer messages arrived after the request started outside the saved body. Keep concurrent
drafts and silent turns separate by author.

For example, the agent looks up a fare and then replies. Open the second request, including the tool
result and everything sent with it. The reply itself came afterwards. If the first request produced
a progress message, selecting that message opens the first request. Never concatenate both bodies
into a context the model didn't receive.

1. Use the original reply reference on the publication to find the model message for that reply.
   Read the turn and request IDs from that message. Preserve the reference on a message an agent
   sent to another thread. Check access to the original request separately. Reading the message
   alone grants no access to its inputs.
2. Offer earlier and later requests in that turn, including retries and summaries, in recorded
   order. Offer a turn selector for silent, interrupted or failed turns. Show the outcome
   separately. Never infer success from a saved body.
3. Prefer the [saved body](../../architecture/assistant/request-copies.md). Use the existing
   authorized download and display the entire scrubbed body as inert text. Keep the provider's
   ordering, role markers, tool schemas and attachment representation. Exclude headers. Leave
   copying, retention and deletion under the existing controls.
4. For an absent or damaged copy, label the view **Reconstructed**. Use the recorded opening or
   renewal that applied to that request and only records available up to its start. Respect
   compaction and the original selection of recent messages. Mark missing text, files, budget
   decisions and provider formatting in place. When a selection is unknown, omit the uncertain
   section. If the request cannot be matched or its opening is missing, show **Unavailable**. Never
   substitute today's prompt or a nearby request.
5. Require the user's permission to inspect the original turn and to read request bodies for either
   path, independently of whether a copy exists. Check access to each reconstruction source. On any
   denial or selection change, clear the whole pane and ignore late responses. Mark missing sources
   as gaps only for an authorized reader. Never use reconstruction to bypass a refusal. Keep both
   views out of the action log and agent context.
   [Forgetting](../../decisions/0072-forget-is-narrow.md) can leave words in independent copies and
   summaries.

Reuse the recorded request ID, opening and turn records. For new requests retain the opening ID,
settings version and selection of included records and files with the request start. Reuse ranges of
records where possible. Preserve order and gaps without copying contents. Never re-fetch remote
files to fill gaps.

## How existing prompt edits carry over

Check the saved templates before activating the new design. Compare source identifiers and saved
versions. Don't try to infer the meaning of edited prose.

| Existing source                                                    | Proposed destination                                                                                                                    |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Persona                                                            | Original agent. Preserve explicit exclusions on existing work.                                                                          |
| Unedited session and task defaults                                 | New shared guidance and generated facts.                                                                                                |
| Edited session conversation or output                              | Chat guidance on the original agent. Keep it scoped to the original chat until reviewed.                                                |
| Edited task inputs or instructions                                 | Guidance limited to the existing work and schedules they governed.                                                                      |
| Feature placement                                                  | Preserve its name and condition. Keep new generated fields outside the placement namespace.                                             |
| Edited layout, frame, persona slot, safety text or unmapped source | Compare each original with the proposed replacement. Require an explicit choice before switching. Never merge two safety edits by name. |

Show all customizations in one preview. Group repeated uses by source version. You can accept a
mapping, edit its replacement or explicitly retire an override. Require review for any changed
scope, invalid reference or conflict. Recheck versions before applying. If a decision is pending,
leave the old installation intact. Activate the new rules together once resolved. Finish already
open turns with their pinned definitions. Preserve old source versions, memory exclusions, request
IDs and historical text without backfilling copies.

## Checks for the integrated build

- Preview a draft, save it and compare the system text byte for byte with the next turn under
  identical settings. Repeat for a check with fewer tools and no persona.
- Change instructions between two requests and restart. Verify the old version on both requests, the
  new version on the next turn and the original input in history.
- Inspect a progress reply, a final reply, a silent turn and a message sent to another thread.
  Repeat with copying off, a deleted copy, a missing opening and a denied reader.
- Upgrade a custom layout, an untouched installation and a check with persona off. Rebuild twice.
  Verify source history, warnings and scope. Never resend a message.

## Builder decides

Choose internal names, source references and text rendering controls. Keep the
[public operations and upgrade choices](https://linear.app/zgeoff/issue/GEO-3088) open for review.
