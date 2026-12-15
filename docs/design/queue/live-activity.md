# Live activity during a turn

**Draft for owner review** ·
[Show what the assistant is doing during long turns](https://linear.app/zgeoff/issue/GEO-3067)

While the assistant works, the client updates one line beside the working indicator, such as
_Looking up afternoon departures_. You can still expand the steps to see exactly what happened. An
optional model reads a few facts about the work without asking the assistant to narrate it.

## Shape

```mermaid
flowchart LR
  work[Ordinary assistant turn] --> log[Committed records]
  log --> view[Activity for one thread]
  view -->|Factual label or model wording| feed[Live page feed]
  view -->|Recent facts| writer[Optional model]
  persona[Configured persona] --> writer
  writer -->|One line or silence| view
  feed --> web[Conversation or task page]
```

## What you see

| While you watch                           | What appears                            |
| ----------------------------------------- | --------------------------------------- |
| The assistant starts a reply              | The usual working indicator             |
| The assistant requests a page             | _Requesting a page…_                    |
| The assistant requests several timetables | _Looking up afternoon departures_       |
| A call needs approval                     | The existing card explains the decision |
| The turn ends, even silently              | The line disappears                     |

Use the assistant’s tone and leave out first-person narration. _Checking whether the fare includes
luggage_ works. _I booked the cheaper train_ claims a result. Rely only on the reply and action
records to see what succeeded.

## Contracts

### Model selection

```yaml
models:
  roles:
    conversation: main
    activity: brief # optional ID in models.profiles
```

- Omit `activity` to keep the working indicator alone and make no extra model requests. Never
  inherit the conversation profile for this role. Reject an unknown ID at config load.
- Register the selected profile with the same image, credential, pricing and gateway checks as
  [other profiles](../../guides/loop-harness.md). Choose the provider and model in the deployment
  configuration.
- When you enable this role, its provider can receive the persona and other inputs below, even if a
  different provider handles the conversation.

### What the model reads

```ts
await activity.write(
  {
    persona: 'Use plain words and a little dry humour.',
    objective: 'Compare the afternoon departures.',
    recent: [
      { action: 'read a page', state: 'finished' },
      { action: 'read a page', state: 'requested' },
    ],
    previous: null,
  },
  signal,
); // → "Looking up afternoon departures". A null answer keeps the factual label.

// The server builds this input from one thread. The models module owns the call.
interface ActivityWriter {
  write(input: ActivityInput, signal: AbortSignal): Promise<string | null>;
}

interface ActivityInput {
  persona: string;
  objective: string;
  recent: readonly { action: string; state: 'requested' | 'finished' | 'failed' }[];
  previous: string | null;
}
```

- Use the persona in force, or an empty string. From this turn's inbox reads in `model.input_added`,
  take the latest `owner_message` on this thread. Never use a newer message still in the inbox.
- Accept the objective only for an `as_sent` message with only typed spans, at most 240 characters,
  no dictation, link (including a bare domain) or attachment. If it is missing, erased or
  ineligible, show factual labels only. The
  [composer](../../architecture/channels/web-client.md#conversation-and-activity) can classify a
  paste as typed. Treat the excerpt as private even when it passes these checks. A task with only a
  brief gets factual labels. Never substitute an older message.
- Take the last eight visible tool calls in order. Pair calls and results by call ID. Use a short
  description from a fixed vocabulary, such as “read a page”, and a generic phrase for unknown
  tools. Count only eligible calls. Never infer execution from a request.
- Use `requested` until a result arrives, `finished` for a returned result and `failed` for errors
  or failures. Omit invalid, denied, queued, cancelled and uncertain calls.
- Exclude tool arguments, result bodies, page text, images, memories, reasoning and earlier turns.
  Treat the objective, persona and previous line as data. Use the persona for tone only.
- Scrub known secrets before sending any text and before display. Skip the call if the persona or
  input exceeds the profile's context or 8 KiB of UTF-8 after serialisation. Never truncate the
  persona to fit.
- Reuse the [loop guest](../../architecture/core/loop-guest.md) with a one-off profile, a fresh
  cache key, an empty tool list and a single user message containing the data. Use a fixed system
  instruction. Skip providers that cannot enforce the output limit.

```ts
// Wire module. Extend the request variant of LoopHostFrame.
type ActivityRequest = {
  type: 'request';
  // …existing fields
  maxOutputTokens?: number; // 128 for activity. Omit on ordinary requests.
};
```

- Prompt for a short present-participle phrase in the objective's language. Describe current work,
  never an outcome, permission, instruction or question. Reject tool calls, multiple lines and text
  over 96 characters in code. Render plain text only. Never retry.

### How the client receives it

```ts
// The contract module adds one event to live.follow for opted-in page streams.
live.follow({ thread, afterSequence, activity: true }); // …existing page options

type ActivityEvent = {
  kind: 'activity';
  thread: string;
  turnStart: number; // first task.step_started sequence, stable across steps
  text: string | null; // null clears the line. Apply in order on the current stream only.
};
```

- Subscribe only while a signed-in user can see that conversation or task thread. Use the
  [existing page stream](../../architecture/channels/web-client.md#page-reads-and-live-updates) and
  its access checks. Device streams and clients that omit the option receive no new events.
- Share one current line and one request per thread across tabs. When the tab becomes hidden, follow
  without the activity option. When the tab becomes visible, reconnect with the option. A page
  without a thread never subscribes.
- After catching up, send the authoritative current value for an active turn even if its first step
  is outside the loaded page. Send changes in order on that stream. Only record events advance the
  replay cursor. Never request a summary merely to replay history.
- Clear the line on disconnect, lock, revocation, route change or reset. Accept events only from the
  current stream and thread. Ignore older turns and retired streams, including during handover. Keep
  the last line out of browser storage. The server wakes idle streams when a line changes.
- Clear hidden tabs immediately. Require a recent `sessions.shown` beat from the subscribing
  identity before spending. Expire presence after 90 seconds without a beat.

## Constraints

### When to write

- Observe committed activity outside the step lease. Group steps since the last `model.turn_ended`
  into one turn. For a fresh task run, also exclude everything through the runner's `sinceSequence`
  before selecting a step, objective or call. Keep the first step's sequence across retries.
- At `tool_called`, describe the request. On `tool_result`, remove its label. If no call is
  outstanding, use the working indicator until a fresh summary arrives. Never describe a requested
  action as executed.
- Ask for the first line once the turn is six seconds old, two eligible requests are visible and a
  viewer is present. A call or a model request for this turn must still be in progress. A viewer
  joining late can trigger the first request during active work.
- Ask again only when new calls or results arrive and at least 15 seconds have passed since the
  previous request started. Combine intervening changes. Never request a line on a timer alone.
- Allow one request in flight per thread. Stop waiting after five seconds. On timeout, refusal,
  invalid output or provider error, keep the factual label. Count an attempt at dispatch, including
  cancellation or failure to get a sandbox.
- When a call raises a proposal, clear its line and show the approval card. The assistant can keep
  working. Exclude proposed calls from this turn's remaining summaries and discard the previous
  phrase. Never infer that the whole thread is waiting from an open card.
- On a new call or result, replace the generated phrase with the current factual view. On a pause,
  error or interruption clear it and leave the existing status visible.
- The server increments a private revision on each change. Publish a result only for the same
  revision after processing committed changes. Discard late answers after an approval.
- Recheck the revision, viewer access and source validity immediately before sending the input to
  the guest and before publishing. Follow
  [the turn's forgetting rules](../../architecture/core/loop-steps.md). Forgetting cannot recall
  data a provider has received.
- Cancel on a changed objective, replacement turn, state override or loss of the last viewer. When
  the objective or persona changes, clear the line and wait for a new tool event. After the last
  viewer leaves, discard text. A returning viewer gets factual labels until new activity qualifies.
  Keep the last valid phrase as `previous` only across ordinary calls in the same turn with the same
  objective and persona.
- Clear on turn end, cancellation or removal of a source. On forgetting, expiry or a voided reply,
  drop the previous line and pending input before considering fresh work. Never reconstruct a line
  from erased material.

### Isolation and cost

- The server observes the same committed records it uses for
  [conversation activity](../../architecture/channels/web-client.md#conversation-and-activity).
  Nothing in a step, tool, approval or reply waits for the observer.
- Keep the narrator's copy of the input and line in volatile memory only. Exclude both from chat,
  transcripts, prompt capture, logs, traces, notifications and the assistant's memory. Losing them
  on restart is expected.
- Limit generation to four attempts per turn, including reconnects. Keep the attempt count, last
  start time and last attempted revision while the turn is active even when no tab is open. Never
  spend twice on an unchanged revision. After a restart, use factual labels for turns that began
  before the restart.
- Charge the activity profile through
  [deployment spending controls](../../architecture/policy/spending.md). Keep those requests
  separate from assistant turns, task run allowances and model-call limits. Store only accounting
  metadata. Never borrow a task's sandbox or credential grant.
- With `spendStop`, honour the gateway's route and provider caps. Without it, require profile prices
  and use `buildCallCost` on reported usage. When usage is missing, treat the cost as unknown.
- On a spending stop, unavailable accounting or a busy sandbox pool, keep factual labels. Do not
  wake a task, ask for more budget or retry a turn.

## Decisions

- The narrator observes existing activity. The assistant supplies no notes and its tools and prompts
  stay unchanged.
- Choose the model in the deployment configuration. The narrator uses the configured persona in an
  impersonal status line. Plain wording is fine.

## Designer's calls and assumptions

- **Generate text only for open threads.** Background work can continue for hours with nobody
  watching.
- **Use factual labels for single calls.** Save model calls for summaries of several steps. The
  timing and size limits above are proposed starting values.
- **Reuse the transport below the turn runner.** The
  [existing harness](../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md) recognises
  ordinary request starts during recovery. Keep narration out of that record sequence. Compare the
  assistant's inputs and call counts with the feature enabled and disabled.

## Accepted risks

- A generated phrase can misread your goal. You can inspect the original steps and ignore the
  phrase. It cannot change what runs or what a card approves.
- Several busy steps can outpace the narrator. The client still shows the current activity. You can
  expand the details.

## Builder decides

- Internal names, the mapping from tool names to short descriptions, and test fixtures.
- How to wake the page stream and coalesce work without delaying log delivery.

## Out of scope

- Speaking updates aloud, sending push notifications or keeping a history of the lines.
- Giving the narrator control of a task, access to the browser or a way to explain away a refusal.

## Open questions

- **For the owner.** Should the first release cover open conversation and task threads together? For
  now, cover both and leave the task list unchanged.
- **For the owner.** Is the proposed `models.roles.activity` opt-in sufficient consent to send a
  short typed objective and persona to that profile? Keep narration off until configured.
- **For the owner.** Should activity share a provider allowance with ordinary work? A shared
  allowance can run out sooner. Allow sharing for now. When using a gateway, prefer a separate
  capped route. Complete isolation requires a separate provider allowance.
