# Voice calls

- **Status:** draft
- **Work item:**
  [Voice calls without a second model on every request](https://linear.app/zgeoff/issue/GEO-2986)

You can switch from text to speech and refer to the last two options without repeating them. The
voice model hears you and answers directly. When it needs help, it asks nixie for a tool result or
starts a background task. You can keep talking while that task runs.

Try Grok Voice first with invented histories. Keep production on its current path until the owner
approves the sharing rules and accepts a call on the device.

## Shape

```mermaid
flowchart LR
  device[Calling device] <-->|Audio| media[Audio transport]
  media <-->|Audio| speech[Speech provider]
  device -->|Playback events| adapter[Speech adapter]
  speech <-->|Session events| adapter
  adapter <-->|Context, tool requests and results| call[Call thread]
  text[Text conversation] -->|Optional briefing| call
  tools -->|Read recent messages on request| text
  call -->|Readable log at hang-up| report[Closing task on the loop]
  report -->|Summary and thread ID| text
  call -->|Tool request| tools[Host tool runner]
  tools -->|Result or approval request| call
  tools -->|Start work| loop[Task on the loop harness]
  loop -->|Live update| call
  loop -->|Durable report| text
```

Keep the [call lifecycle](../../architecture/channels/calls.md) and separate call thread. Replace
the hand-off to the call model and the wait for its written reply. The host runs no model guest for
a spoken exchange or a direct tool request. An optional briefing and a delegated task each use the
[ordinary loop](../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md) independently of
audio playback.

## Contracts

### Speech

The calls module owns `SpeechLayer`. The server selects an adapter when it reads the voice
configuration. The adapter translates the provider's connection setup, speech events, tool
identifiers and interruption signals. The call thread sees the same events with a test double.

```ts
// Prefer direct audio. A relay takes a device stream instead of an offer and answer.
const audio = { route: 'direct', sdpOffer } as const;
const opened = await speech.open({ audio, voice, instructions, context, tools });
// → { sessionID: 's7', route: 'direct', sdpAnswer: '…' }
// During the call, the host receives a tool request and returns its recorded outcome.
await speech.send('s7', {
  kind: 'results',
  responseID: 'm3',
  results: [{ requestID: 'r4', text: 'Two deliveries due.' }],
});
// → 'accepted' once the session includes the results, or 'unknown' on connection loss

// Calls module. Keep the existing refusal types.
interface SpeechLayer {
  readonly model: string;
  open(input: OpenSpeech): Promise<OpenedSpeech | SpeechRefused>;
  events(sessionID: string): AsyncIterable<SpeechEvent>;
  playback(sessionID: string, event: Playback): void;
  send(sessionID: string, update: SpeechUpdate): Promise<'accepted' | 'unknown'>;
  close(sessionID: string): Promise<void>;
}

interface OpenSpeech {
  audio: { route: 'direct'; sdpOffer: string } | { route: 'relay'; stream: DeviceAudio };
  voice: string;
  instructions: string;
  context: CallLine[];
  tools: { name: string; description: string; inputSchema: object }[];
}

// DeviceAudio carries live audio both ways on the authenticated device connection.
type OpenedSpeech =
  | { sessionID: string; route: 'direct'; sdpAnswer: string }
  | { sessionID: string; route: 'relay' };
type CallLine = {
  source: 'user' | 'assistant' | 'brief' | 'report' | 'outcome';
  text: string;
};
type SpeechUpdate =
  | { kind: 'context'; lines: CallLine[] } // silent
  | { kind: 'results'; responseID: string; results: { requestID: string; text: string }[] }
  | { kind: 'say'; turnID: string; text: string }; // host notice without a user utterance

// Device to host. Count played audio from the start of this response.
type Playback = {
  kind: 'overlap' | 'quiet' | 'drained'; // Draining one response need not end its turn.
  turnID: string;
  responseID: string;
  playedMs: number;
};

type SpeechEvent =
  | { kind: 'started'; turnID: string; startedAtMs: number }
  | { kind: 'heard' | 'spoke'; turnID: string; startedAtMs: number; text: string | null }
  | { kind: 'requests'; turnID: string; responseID: string; requests: ToolRequest[] }
  | { kind: 'cut'; turnID: string; by: 'user' | 'provider'; heardChars: number | null }
  | { kind: 'played' | 'silent'; turnID: string }
  | { kind: 'retry'; turnID: string; stage: 'cancel' | 'commit' }
  | { kind: 'session_ending' | 'dropped' };

type ToolRequest = { requestID: string; name: string; input: unknown };
```

- Bind each event stream to the authenticated carrying session and its current speech connection.
- Emit `started` at confirmed speech onset, before waiting for words. Order turns by that event.
  Measure offsets from the first connection on the call clock. Preserve the original onset on late
  transcripts. Use the supplied turn ID for a host notice.
- Give each user utterance and its answer one turn ID. Give each response, including a tool round, a
  session-unique ID. Accept at most one final transcript per speaker per turn. Attach late
  transcripts by ID without reopening the turn. Process a cut immediately.
- Forward speech without waiting for transcription. The adapter joins final segments in playback
  order across tool rounds. Keep partial captions out of the log. Mark missing text unavailable if
  the connection ends before the final arrives. Never invent words from a summary or an audio
  duration.
- Store the transcript on the host. Discard audio as it streams through playback and turn buffers.
  Require final text for both speakers in the adapter tests. Test cuts separately from complete
  replies because a provider can finish generating before the device finishes playing.
- Collect the whole round before dispatch. Return one result per request in order, then continue the
  same turn. A model may acknowledge a request while waiting. Speak the answer after the final
  round. Apply the existing tool limits. Two rounds in the comparison are an example.
- The adapter emits `played` only after the final reply drains and no tool round remains. Draining
  an acknowledgement leaves the turn open. End each turn once on `played`, `silent`, `cut` or
  `retry`. Queue context in the adapter during speech. When idle, send queued updates one at a time.
  Wait for the provider to accept them all before starting a response. With an empty queue, respond
  immediately. Continue capturing audio throughout.
- Confirm the opening context and tools before returning success. If an update fails or applies only
  in part, return `unknown` and drop the connection. Emit `dropped` on unexpected context loss.
  Reject a provider that silently drops instructions.
- Give each tool invocation a stable ID within its session, including on redelivery.
- Allow audio in both directions while a request waits. Send only complete tool arguments to the
  host.
- Keep tools and context updates on the server. Bind each audio segment to its turn and response
  before playback. The carrying device sends playback events to the host on that connection. Accept
  one overlap and its matching quiet signal even if generation has ended. Ignore duplicate signals
  and stale connections. A drain cannot undo a cut. Reject a transport that cannot bind playback to
  the correct reply.
- At configuration load, reject a provider without a tested adapter. Before starting or ringing,
  look up the minute price in voice definitions by provider, model and voice together. Pin the tuple
  and price in the call record. Refuse a missing or mismatched rate. If the pinned settings become
  unavailable, end the call at its recorded rate. Keep connection refusals for failures that require
  the device connection. Never switch providers mid-call.
- Keep provider names, voices, codecs and wire formats out of the call runner. Validate the selected
  voice and model in the adapter. Reject unsupported settings with the field to change.

### Interruptions

- On the device, request echo cancellation and noise suppression. Learn the room level while
  connecting. Keep sending every microphone frame while live and unmuted, including quiet speech. On
  mute, discard buffered input. Never use a playback threshold to filter the caller's words.
- Lower playback locally after two 20 ms frames of speech over a reply. Restore it if speech stops.
  After five speech frames, fade out and signal one interruption. Reset the count after four
  consecutive gaps. Silence never advances it. Keep these values tunable.
- On a confirmed interruption, stop the old reply immediately on the host. Cancel generation if
  active, discard queued audio and ignore late packets for that reply. If generation already ended,
  still cut any audio left on the device. Preserve the caller's first syllable.
- While the device plays a reply, the adapter owns turn detection. After the caller pauses, allow a
  short gap between syllables before submitting the buffered utterance once. Wait for the previous
  response to end first. Treat an already inactive response as ended. Request one answer only after
  confirmation. Restore automatic detection after confirmation or a normal drain with no
  interruption. Never let both paths submit the same speech.
- Start a five-second deadline when the caller finishes interrupting. On rejection or timeout while
  waiting for cancellation or confirmation, clear pending input and return to automatic detection.
  Emit `retry` for the new utterance so the device asks you to repeat on the same call. Ignore late
  confirmations, audio and tool requests from that turn. If the adapter cannot restore context or
  isolate the abandoned turn, reconnect. Never resend audio or repeat an action.
- Let the caller mark a bad interruption and save a local timeline of levels, playback, and which
  step failed. Exclude audio, transcripts and tool contents. Discard unsaved logs when the caller
  leaves or starts another call.

### Context

- When either side starts a call, create the call thread. Open with the approved persona and voice
  instructions. Never load text messages or a conversation summary automatically.
- When you call, wake the main conversation in parallel. It can send a relevant briefing through
  `task.message` or stay silent. Never wait for it to answer before connecting or speaking.
- Include a brief that arrived before connection once. Deliver later briefs silently at the next
  turn boundary. Follow the caller's topic even when the brief concerns something else.
- Use one owner-approved sharing rule for the provider. Cover audio, instructions, history, tool
  descriptions, arguments, results, briefs and reports. Withhold everything else, including tools
  whose results cannot be shared. Require the adapter to disable session storage and document
  provider retention before the owner enables it. Erasing data locally cannot undo sharing it with
  the provider.
- Quote history and briefs as data. Reserve space for an answer and a tool round within the model's
  context window. On reconnect, drop the oldest complete call exchanges first. Refuse to open if
  instructions, tools, briefs and pending outcomes still do not fit. Return a short refusal for an
  oversized result and leave any omitted skill unseen.
- Keep the call's transcript and tool results in its own erasable records. Apply the same access and
  forgetting rules to copied context as to the source. Send no raw memory dump or credentials.
- Before opening or updating a session, register its source record IDs, including messages returned
  by `log.read`, and the sources of each brief, task input, outcome and report with the
  [erasure runner](../../architecture/core/forgetting.md). Include derived copies when erasing a
  source. At the start of a forget, stop affected sessions and discard queued context before
  accepting more requests. Track generated copies against every record in the generating context.
  Recheck sources when saving the copy. Discard a result that raced with a forget. Reconnect from
  readable records after erasure.
- After any connected call ends, let one ordinary loop task write an attributed report from the
  readable call log. Include decisions, pending actions and task references. Deliver it once to text
  with the call thread's short ID, even when the summary fails. Attribute decisions only to explicit
  user statements or recorded actions. Freeze the readable transcript at close, marking missing
  finals unavailable. Include outcomes and task references even in the fallback report. Never insert
  spoken replies as the text model's own turns.

### Reading a past call from text

When you ask in chat what someone said on a call, the assistant can use the short ID in the closing
report to read the transcript. If the assistant no longer has that report in context, it can find
the call by date. Neither read wakes the voice model.

```ts
// Skip this lookup if you have the short ID.
log.read({ thread: 'conversation', include: ['calls'], from: '2026-04-09', to: '2026-04-10' });
// Pass the returned thread ID unchanged.
log.read({ thread: 'k7p4x2bm93' });
```

- Explain both reads in the `log.read` tool description. For a local date, convert both midnights to
  UTC. With `include: ['calls']`, list each connected call that overlapped the interval once, even
  if the report arrived later. Exclude calls that started at `to` or ended at `from`. Return the
  short thread ID, start and end times and any readable summary. If several calls still fit your
  question, the assistant asks which one you meant. List completed calls from the new runner by
  first connection through hang-up. Use `calls` alone without a search. Keep older records readable
  under their existing rules.
- Accept a call thread's short ID alongside task IDs. Return the speakers' words in turn order with
  their roles and timestamps. Mark interrupted replies and include the estimated number of
  characters played, or null when unknown. Never infer that you heard a whole reply from its
  transcript. Keep playback status separate from `isCut`, which means the page clipped the text.
- Keep the default conversation read unchanged. Page through the full readable transcript with
  `next` and `after`. Apply the same access and forgetting rules to listings, pages and individual
  records. Default to oldest first. Reverse whole turns for `order: 'newest'`. Treat past speech as
  history. Never act on a request just because it appears in a call.

### Reading recent messages

When you refer to an earlier exchange that the call and briefing cannot explain, the voice model can
read recent messages before asking you to repeat yourself. For an unrelated request, answer without
reading the conversation.

```ts
log.read({ thread: 'conversation', order: 'newest', limit: 10 });
// → { entries: [/* latest message first, with eventID, role, recordedAt and text */], next: null }

// Memory module. Extend the existing log.read input for all callers.
type LogReadInput = {
  // …existing fields
  order?: 'newest';
};
```

- With `order: 'newest'`, read in descending event sequence, starting at the latest matching entry
  when the tool runs. Count individual messages and replies. Read directly from the log without
  waking another model. Keep the existing page size, visibility and forgetting rules.
- Pass `next` as `after` with the same filters and order to continue toward older entries. New
  arrivals must neither repeat nor displace entries on later pages.
- Omit `order` to keep the
  [existing log reads](../../architecture/core/event-log.md#reading-the-log-from-a-tool). Reject
  `order` on a search or a single record. Keep word matches newest first and semantic matches in
  relevance order.
- Apply the provider sharing rule before sending results. If access is refused or the reference is
  still ambiguous, ask a short clarifying question. Never guess which action to take.

### Tools and work that continues after the call

- Build the tool list from registered definitions. Offer only tools the host can settle without a
  later model step. For other work the model explicitly calls `task.start` with grants within the
  call's authority. Never silently convert a direct request into a task.
- Run each tool round in a leased step of the call task without a model guest. Follow the
  [action queue](../../architecture/core/actions.md#action-queue) for queued tools. Release the
  lease after recording results or pending work. End speech separately from the task. Keep the task
  waiting until its accepted actions settle so stopping it cannot cancel them at hang-up.
- For a tool that requires a previous result, check its prerequisite in the tool handler against
  results delivered on this call. Refuse guessed references and dependencies in the same batch.
- Give the voice model only tools the call can use. Run each request through the same host checks
  for listed tools, input, covered skills, policy, approvals and spending as a text request.
- Key each request by call, connection and request ID. Pin the call thread's task identity,
  definitions and allowed tools on the host. Bind the request to the host's action ID before
  dispatch. Reuse its recorded result on redelivery. If an action's outcome is unknown, reconcile it
  before reporting success. Never repeat it to recover speech.
- Return a skill instruction as a tool result. A second call from the same model response cannot
  count those instructions as seen. Mark a full version seen only on acceptance of the batch. Clear
  the marks if the provider discards context. Reconnect if acceptance is unknown.
- Keep approvals in the client. Spoken agreement cannot approve an action. Return a pending result
  with the action ID in the current batch. Deliver the outcome silently when available. A cut
  cancels unsubmitted requests. Once queued, the action follows its existing approval and
  cancellation rules. Never describe a pending request as complete.
- For extended work, start a normal task and return its ID immediately. The voice model can say what
  started. Only the task's report establishes what finished.
- Address delegated reports to text from the start. Deliver each report once by ID. Offer a silent
  copy to the live call when sharing permits. Never treat the model's acceptance as proof that you
  heard the report.
- Forward direct action outcomes that arrive after the call ends to text once by action ID. In the
  end transaction, register pending actions for forwarding. Settle earlier outcomes in the closing
  report. Include late approvals and refusals even if the call task has stopped.

## Constraints

- When you call, play a soft repeating tone locally while connecting. Stop it immediately on
  readiness, cancellation or failure. Keep it out of the microphone stream and room calibration.
- For incoming calls, play a ringtone only while ringing. Respect device sound settings, quiet
  hours, do not disturb and ring limits. Stop on every device on answer, decline or expiry.
- Keep one carrying device, the reconnect window and minute charges. Reconnecting never restarts the
  billing clock. Charge delegated work once under its task budget.
- On interruption, stop playback, cancel undispatched requests and cancel any pending goodbye.
  Suppress late speech from the cut turn. Supply completed outcomes silently by action ID.
- Emit `played` only when the device confirms playback finished. Require a working completion signal
  in trials. Mark uncertain audio as cut. Use playback timing to estimate how many characters the
  device played. Return null if the count is unknown. Remove unplayed words from the provider's
  context or reconnect if the adapter cannot do so.
- Mark a cut reply as interrupted. If playback progress is unknown, omit that reply from renewed
  context. Never present an unheard instruction as a user decision.
- On reconnect, rebuild from the call log and the allowed opening context. Discard old session
  events and pending speech. Keep accepted tasks running. Supply pending action IDs and known
  outcomes as context. Resume reconciliation by action ID. Never replay a request to resume it.
- When the assistant requests hang-up, refuse new tools but keep listening and metering. Wait for
  the goodbye's final `played` or `silent` event, then allow two more seconds before closing. Start
  that timer once and retire the playback timeout. If playback never finishes, close at the existing
  playback timeout measured from the hang-up request.
- If you speak during the goodbye or those two seconds, cancel the pending hang-up and resume the
  call. Act on speech onset without waiting for a transcript. Ignore stale timers and playback
  events. A provider cut or drop during a pending goodbye ends the call.
- If you press hang-up, close immediately. Revocation and budget exhaustion also bypass both waits.
- Close and settle once even if the provider disconnects during hang-up. If the closing report
  fails, send the text conversation the existing no-summary report under the same call ID.

## How to compare providers

Run these tests against a fake and each real adapter. Change only the adapter and settings. Compare
the deployed route with direct sessions on the same device. Alternate the order. Reuse invented
speech, prompts, scripted results and tool delays. Include quiet speech. Exclude the old hand-off
path.

| What you do                                                    | What to check                                                                  |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Make a cold outgoing call and speak as soon as it connects     | Hear the first answer without a second prompt, a reload or another call.       |
| Answer a cold incoming call with a readable reason             | Hear why the assistant called without needing to speak first.                  |
| Answer a ringing call on another device or let it expire       | All ringing stops. A muted device stays silent.                                |
| Speak during goodbye or one second after playback              | Keep talking past the old deadline. No stale timer closes the call.            |
| Stay quiet after goodbye or press hang-up                      | Close once after two seconds of silence or immediately on your command.        |
| Finish a call with a tool lookup and a cut reply               | Read both speakers in order. Distinguish missing text from unheard audio.      |
| Play a brief noise followed by silence over a reply            | The volume may dip. The reply continues and no user turn starts.               |
| Interrupt with a short word as playback ends                   | Capture the word once, including its start. Suppress the rest of the reply.    |
| Withhold cancellation or confirmation, then deliver it late    | Repeat on the same call. Only the new request gets a reply.                    |
| Call about a delivery after comparing two train routes in text | No history lookup runs and the reply leaves out trains.                        |
| Refer to the second route before any briefing arrives          | One newest-first read identifies the route without waiting for the text model. |
| Refer to a route the briefing already identifies               | The voice model answers without another lookup.                                |
| Ask a question the model can answer from the opening context   | No tool or background model starts to answer it.                               |
| Ask for a lookup that needs two tool results                   | You hear one answer supported by both results.                                 |
| Interrupt a reply and change the request                       | Playback stops and the old answer never resumes.                               |
| Start a long task, keep talking, then hang up                  | The result appears once in text.                                               |
| Reconnect while a request waits                                | The action runs once and the new session never plays stale speech.             |
| Ask in text for a detail missing from the closing report       | Read the speaker and words by thread ID without waking the voice model.        |
| Ask by date after the report leaves context                    | Find a call across midnight. Later pages omit forgotten text.                  |
| Ask whether you heard an interrupted reply                     | Distinguish the recorded words from what played, including unknown progress.   |

Measure connection time, delay from end of speech to useful words, time to result, longest gap and
interruption delay at the device. Exclude acknowledgements. Show individual times for small samples.
Count guest starts, missed speech and false interruptions. Report added delay against the fastest
correct direct session, cost per completed call and blind listener ratings.

Reject a candidate that loses a request, bypasses a rule or repeats an action in the contract tests.
Compare speed only on correct answers and publish the failure rate alongside it. Keep the current
path available until the owner accepts the measured experience. At cutover, replace the voice
decision, remove the hand-off runner and reject a configured call role with instructions to remove
it. Keep the speech provider separate from the profiles used by the loop.

## Decisions

- Keep speech native and let the voice model answer directly. You accept a less capable model for
  ordinary conversation in exchange for faster replies.
- Keep calls separate so each model has its own context and the main conversation retains decisions.
- Let the conversation brief the call and use `log.read` on demand. A new call can concern a
  different topic from the last text exchange.
- Make the speech provider replaceable behind the existing adapter boundary.
- Try Grok Voice first. Both voices sounded acceptable in the listening trial. Grok started speaking
  sooner in the paired calls, but took longer to detect interruptions.
- Prefer direct device audio when the host can control tools and interruptions and receive both
  transcripts. Otherwise use a WebSocket relay through the host. Select the route before the call.
  Measure time to useful speech on the deployed route. A local relay or an echo test alone cannot
  establish the full delay.

## Builder decides

- Internal names, file layout, adapter event translation and the timing instrumentation.

## Open questions

- The owner decides which briefs and tool results the provider may receive. Until then, keep the
  [current speech prompt](../../architecture/channels/calls.md) and use invented histories in
  trials.
- The owner decides whether the measured call experience and provider settings are ready for
  production. Keep the [current voice decision](../../decisions/0014-voice-pipeline.md) in force
  until then.
