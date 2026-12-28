# What the agent reads

Edit an agent's instructions and preview the full prompt in any of its threads. Then open a
conversation to see the saved request behind a reply, or a labelled reconstruction with gaps. When
nixie can't tell which request produced the reply, it shows **Unavailable**.

## Shape

```mermaid
flowchart LR
  settings[Shared and agent settings] --> render[Render for one agent in one thread]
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
compare Trip with Ferry fares, keep the draft and switch threads. To preview an agent before it has
a thread, leave the thread out. Mark values that are unknown until a turn starts. Show the whole
resulting system text, including spacing. Beside each part, show where it came from, who an edit
affects and why a part was left out.

```ts
// Illustrative calls. The host resolves the caller and checks access.
const preview = await instructions.render({
  agentID: 'usual',
  threadID: 'fares', // Optional.
  // Version 4 is the saved revision of this agent's instructions being edited.
  draft: { version: 4, instructions: 'Give distances in miles.' },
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

When a thread is given, check that the agent takes part in it. For an agent, use the existing list,
read, version and edit operations scoped to permitted sources. Include the target, scope, old and
proposed text and safety effects when an edit needs your approval. Apply the distribution's rules to
each target. In the [design brief](https://linear.app/zgeoff/issue/GEO-3088), I recommend requiring
your approval before an agent changes shared guidance. Only you can answer an approval.

### Assemble one prompt

Use one assembly for every thread and every turn. The
[proposed default text](agent-interface.md#default-system-text) fills these parts.

| In order                          | What to include                                                                                                                                                                                                                        |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared guidance                   | Start with the editable explanation of nixie. Explain who wrote a message and how to treat pasted material, quotes and tool output.                                                                                                    |
| Agent                             | Name the agent. Include its optional persona and instructions. State whether it can use shared memory.                                                                                                                                 |
| Thread                            | Give the thread's ID. Explain who sees the agent's text, what can interrupt it and how to end silently. Include guidance for enabled features.                                                                                         |
| Turn input, after the system text | Supply the actual tool definitions and ordered messages, each with its author and any other thread it came from. Include only messages and results that reached or came from this agent here, their summary, and its memory and files. |

Let the user edit shared wording, layout, persona and agent instructions. Show generated facts about
identity, permissions, delivery and silent endings read-only. Render them once in the order above,
outside the editable slots.

Keep templates and their version history in the instructions feature. Have the agent loop supply the
same facts for preview and execution. Keep the distribution to wiring and defaults. Preserve
separate prompts for calls and summarization.

- Give an agent the same introduction in every thread, whoever or whatever started the turn. Keep
  its name when you change models or threads.
- Derive feature guidance from actual access. Show the agent's tools separately in preview. Text
  describing a tool grants no access. Keep changing results out of the system prompt.
- Save edits for the next new turn. Pin the rendered text, source versions and tool definitions for
  that turn. Reuse them on restart subject to [access changes](ownership.md). If the transcript
  still opens with older definitions, replace those definitions at the turn boundary without losing
  the context this agent has in the thread. Record the new opening with the rendered definitions
  before the first request that uses them. Never start a turn for a prompt edit alone.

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

1. Use the reply's original reference to find the model message, then read its turn and request IDs.
   Preserve the reference on a message an agent sent to another thread. Reading a message grants no
   access to its inputs.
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
   section. If the reply cannot be matched to a request, or that request's recorded opening is
   missing, show **Unavailable** instead of a reconstruction. Never substitute today's prompt or a
   nearby request.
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

| Existing source                                                    | Proposed destination                                                                                                                                    |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Persona                                                            | Original agent. Show any task that excluded the persona and require an explicit choice.                                                                 |
| Unedited session and task defaults                                 | New shared guidance and generated facts.                                                                                                                |
| Edited session conversation or output                              | No automatic destination. Show the text and require an explicit choice to add it to the original agent, which applies it in every thread, or retire it. |
| Edited task inputs or instructions                                 | The same explicit choice.                                                                                                                               |
| Feature placement                                                  | Preserve its name and condition. Keep new generated fields outside the placement namespace.                                                             |
| Edited layout, frame, persona slot, safety text or unmapped source | Compare each original with the proposed replacement. Require an explicit choice before switching. Never merge two safety edits by name.                 |

Show all customizations in one preview. Group repeated uses by source version. You can accept a
mapping, edit its replacement or explicitly retire an override. Require review for any changed
scope, invalid reference or conflict. Recheck versions before applying. If a decision is pending,
leave the old installation intact. Activate the new rules together once resolved. Finish already
open turns with their pinned definitions. Preserve old source versions, memory exclusions, request
IDs and historical text without backfilling copies.

## Checks for the integrated build

- Preview a draft, save it and compare the system text byte for byte with the next turn under
  identical settings. Repeat for an agent with fewer tools and no persona.
- Start one turn from your message, one from another agent's and one from a reminder in the same
  thread. Expect the same system text and tools in all three requests.
- Change instructions between two requests and restart. Verify the old version on both requests, the
  new version on the next turn and the original input in history.
- Inspect a progress reply, a final reply, a silent turn and a message sent to another thread.
  Repeat with copying off, a deleted copy, a missing opening and a denied reader.
- Upgrade an untouched installation, a custom layout, edited chat and task templates, and a task
  with persona off. Expect each edit to wait for your choice. Rebuild twice. Verify source history
  and warnings. Never resend a message.

## Builder decides

Choose internal names, source references and text rendering controls. Keep the
[public operations and upgrade choices](https://linear.app/zgeoff/issue/GEO-3088) open for review.
