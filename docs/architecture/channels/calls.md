# Voice calls

A call is a live voice conversation between the user and nixie. The `modules/calls` package owns the
call's state, its records, its price and the rule that a call ends when its budget runs out. It
never talks to a speech provider. It holds the `SpeechLayer` interface, and the server passes in an
adapter that implements it. For the whole feature, see the
[voice design](../../design/platform/channels/voice.md). The server wires the
[GPT-Live adapter](#the-gpt-live-adapter) when the config's `voice` section sets the `gpt-live`
provider and the secrets file holds its credential. When the config has no `voice` section, calls
are off. The server starts no calls part, offers the model no call tool, leaves `voice` out of
`nixie.read`, and answers each `calls` procedure with `FEATURE_OFF` to a signed-in session. When the
secrets file lacks the `voice` section's credential, the server wires no adapter, and `calls.start`
answers `SPEECH_UNAVAILABLE`. Only the `voice` section switches calls on. The `devices` section
switches [devices](devices.md) on its own, and a call needs no `devices` section to run. A test
build wires the fake that the next section describes in place of the adapter.

## The speech layer

`SpeechLayer` is the whole of what the module asks of a provider:

- `open` takes the browser's SDP offer and the voice settings, and returns the SDP answer and a
  provider session ID. A provider that refuses its credential returns a refusal in place of a
  session.
- `events` takes a session ID and returns the session's stream of `SpeechEvent`s. `open` returns no
  events.
- `answer` and `say` tell the provider what to speak. `close` ends the session once the speech layer
  has finished the line it is speaking, so a hang-up doesn't cut off the last line. After a time
  limit, it ends the session anyway. The module sends each answer with `final: true`.
- `model` names the provider's model that speaks the call. Each `call.spoke` record carries it.

The package's `test-utils` holds a fake layer in memory. It records each `open`, `answer`, `say` and
`close`, including an `open` that it refused. A test emits each `SpeechEvent` into a session by
hand. A test build of the server wires the same fake and lets the test harness start a call and emit
events.

## The GPT-Live adapter

`adapters/speech-gpt-live` implements `SpeechLayer` on OpenAI's GPT-Live. The server creates each
session from the device's WebRTC offer and joins it on a sideband WebSocket, so the device carries
the audio and the key never leaves the host. The adapter reaches OpenAI only through the
[credential store](../connectors/credentials.md), through one fetcher: it creates the session, and
its [socket opener](../connectors/credentials.md#the-socket-opener) opens the sideband. `model` is
`gpt-live-1`, and each `call.spoke` record carries it.

The adapter creates each session with these settings:

- client delegation, so each request reaches nixie as a delegation event;
- the provider's longest acknowledgement delay, with an empty thinking part sent on each delegation,
  which keeps the speech layer silent while nixie's turn runs, so it never claims a result or
  promises one;
- `store: false`;
- a data channel that carries no event in either direction, so the device reads no instructions and
  sends no command.

The adapter turns the provider's events into `SpeechEvent`s:

| Provider                                                    | Event                                                                                                                                                             |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| input transcript slices, then a short quiet gap             | `heard`, with the slices' text and their span on the session's timeline                                                                                           |
| a delegation                                                | `heard` for the slices up to its offset, then `hand_off`. The delegation holds no request text, so the request is that speech.                                    |
| output transcript slices, then a short quiet gap            | `spoke` with the speech layer's own small talk, never a line that the module sent through `say` or `answer`                                                       |
| the first input slice while an answer plays                 | `cut`, counted after a short wait for the last words' transcript, in characters of the sent answer. The provider reports no cut.                                  |
| the end of an answer whose parts all landed or were refused | `answer_played`, once per answer, with the time to its first words and whether it stopped short, as [timing a turn](#timing-a-turn) describes                     |
| a timer, a warning time before the session's expiry         | `session_ending`. The provider sends no warning, and the expiry comes from `session.started`, or the provider's standard limit after the open when it gives none. |
| `session.closed`, or a sideband that ends                   | `dropped`, unless a `close` asked for it. The module starts a [reconnect](#reconnect) wait, and the sweep ends the call as `dropped` when the wait runs out.      |

An output slice and a cut both belong to the line that started last at or before them, so two
answers that overlap keep their own transcript and their own cut. Once that line has ended or been
cut, the moment belongs to no line, never to an earlier one. A line the provider acknowledged keeps
playing until its first words arrive, a later line speaks, the next delegation comes or the session
ends, so late words stay the line's own and never come out as small talk. A close waits for those
first words only a few seconds, because an acknowledged line may never be spoken. A cut ends its
line. When the session ends, the adapter raises `answer_played` for each answer not yet timed, then
`heard` and `spoke` for the speech not yet raised, before `dropped`.

The cut counts what the user heard by aligning the words that the speech layer said before the
user's speech to the words of the sent answer, and takes the sent text up to the last aligned word.
The speech layer paraphrases, so the count is an estimate, and the device keeps playing for a moment
after the cut.

Other rules of the adapter:

- `answer` sends the answer as commentaries on the delegation. The provider takes at most 500 tokens
  in a commentary. The adapter counts a text's UTF-8 bytes, which are never fewer than its tokens. A
  text of 400 bytes or fewer goes as one commentary. A longer text goes as several of at most 400
  bytes each, split at the end of a sentence. Every word of the text goes out in order. `final`
  marks the end inside nixie, because the provider has no close for a delegation.
- `say` sends a commentary with no delegation, which the speech layer words as its own. It splits a
  long line the same way.
- `close` waits for the line that the speech layer is speaking, for a bounded time, and then closes
  the session. A close that nixie asked for raises no `dropped`.
- A provider error is logged as `calls.speech_provider_error` with the session ID, and the session
  stays open. A create request that the provider answers with 401 or 403 is
  `VOICE_CREDENTIAL_REFUSED`, and any other failure, including a sideband that does not open in
  time, is `SPEECH_UNAVAILABLE`.
- Every `open` creates a session from a fresh offer of the device. The adapter holds no state across
  sessions.

The adapter's tests run against a fake GPT-Live as a loopback HTTPS and WebSocket site. The GPT-Live
test in `adapters/speech-gpt-live/evals/gpt-live/` opens 2 real sessions. In one, it says one line
and one short answer, and checks that `session.started` gives the expiry as a number. In the other,
it sends an answer of about 2,400 characters, which goes as 7 commentaries, and checks that GPT-Live
speaks each sentence in order. CI holds no model credential, so a person runs it by hand with
`NIXIE_GPT_LIVE=1` and `OPENAI_API_KEY` set, through
`bun run test:gpt-live adapters/speech-gpt-live/evals/gpt-live/say-and-answer.gpt-live.test.ts`. The
test starts a headless browser, so run `bun run test:chromium` first on a fresh checkout.

## The call's states

A call is `ringing`, `connecting`, `live` or `ended`. An ended call carries who ended it: `you`,
`nixie`, `budget`, `missed`, `declined` or `dropped`.

| Step                                             | What happens                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `calls.start`                                    | A full-scope session starts a call, and a retry of one action ID answers with the call's thread. One write transaction checks the refusals, creates the call, asks the server to create the call task, and writes `call.started` and `call.answered`. The call is `connecting`, and the starting session carries it.                                                                           |
| `calls.answer`                                   | A full-scope session answers a ringing call. One write transaction checks that the call is `ringing` and writes `call.answered` with the answering session, which then carries the call. The call is `connecting`. A retry of one action ID, or a second answer from the session that carries the call, returns the first result and writes nothing.                                           |
| `calls.connect`                                  | The carrying session sends its SDP offer. The module opens a speech session, and the transaction that makes the call `live` charges its first minute.                                                                                                                                                                                                                                          |
| `calls.get`                                      | Reads the call as the carrying device needs it: its state, its thread, who ended it, and `reconnect`, the reason the call waits for a new offer. A device that answered a ring learns the call's thread here, because `calls.answer` names none.                                                                                                                                               |
| `calls.hangUp`                                   | Ends the call with `endedBy: 'you'`, and answers with the call's `endedBy`. A call that the server ended first, as `budget` for one, answers with that reason, so the device never shows its own hang up for it. A second hang up of an ended call returns the same result. A hang up of a `ringing` call declines it, as [a ring that nobody answers](#a-ring-that-nobody-answers) describes. |
| `calls.getDoNotDisturb`, `calls.setDoNotDisturb` | A full-scope session reads or sets whether nixie may ring the user. The setting is one `call.do_not_disturb_set` record per change, folded into a row of its own, so it outlasts a restart and a restore.                                                                                                                                                                                      |
| `call.hang_up`                                   | The call's turn asks to end the call. Once the turn's answers have gone to the speech layer, the call ends with `endedBy: 'nixie'`.                                                                                                                                                                                                                                                            |
| `call.ring`                                      | The conversation, or a started task granted the tool, rings the user, as [ringing the user](#ringing-the-user) describes. The call is `ringing`.                                                                                                                                                                                                                                               |

`calls.start` refuses with one of these errors, checked in this order. A server with no `voice`
section never reaches the first one, because the API answers `FEATURE_OFF` before the call gets to
the module. `VOICE_OFF` is the module's own check, for a module that runs without voice configured,
as in a test.

| Error                 | When                                                                               |
| --------------------- | ---------------------------------------------------------------------------------- |
| `VOICE_OFF`           | The module's config holds no `voice` section.                                      |
| `SPEECH_UNAVAILABLE`  | The config holds `voice`, and the server wired no speech adapter.                  |
| `VOICE_PRICE_MISSING` | `price_per_minute` is missing from `voice/voice.yaml`. The message names the file. |
| `CALL_RUNNING`        | Another call has not ended.                                                        |
| `CALL_BUDGET_REACHED` | `call-day` or `call-month` has no room for a minute.                               |

`calls.start` returns the call's `thread`, which is its task's ID, so the carrying device can find
the proposals that the call's turn makes. `calls.answer` returns no thread.

### Ringing the user

`call.ring` takes the `reason` for the ring. It goes through the decision point like every tool,
with the effect `note`, so a rule that names the tool can hold the ring for review. The conversation
lists it, a started task holds it only when its start grants it, and a call's thread never holds it.
One write transaction checks the refusals, in this order:

| Answer                      | When                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| `refused: 'do_not_disturb'` | The user turned do not disturb on.                                                         |
| `refused: 'quiet_hours'`    | The time falls in the config's `quiet_hours`, and `voice.ring_in_quiet_hours` is false.    |
| `refused: 'call_running'`   | Another call, ringing ones included, has not ended.                                        |
| `refused: 'no_device'`      | No device session holds a push subscription, or the config has no `channels.push` section. |
| a tool error                | nixie rang 3 times in the last hour, or any other `calls.start` refusal applies.           |

The bound of 3 rings an hour stops a thread that rings again each time a ring is missed, because the
wake that a missed ring sends starts a new hop count.

With no refusal, the same transaction creates the call and its task, writes `call.started` with
`startedBy: 'nixie'` on the conversation's thread, and writes `call.rang` on the thread that rang,
with the reason as an erasable field and the number of devices. After the commit, the channels
module sends one loud web push, "nixie is calling", to every stored subscription, with no retry, as
[notices](notices.md#when-a-notice-goes-out) describes. The push links to `/call?ring=<callID>`,
which opens the client's answer screen, and never holds the reason. The push service keeps the push
only for the time the ring has left, so a device that comes online after the ring is over never
shows it. The service worker shows the ring under a tag of the call's own, so a notice never
replaces it.

The push reads the stored subscriptions, then asks the calls module how long the ring has left, just
before it sends. To answer, the calls module reads do not disturb and the call again. When do not
disturb is on by then, or the call no longer rings, the push sends nothing and tells the calls
module why. When the push sends nothing, or no push service takes it, the call ends as `missed` at
once. The tool then answers `ringing: true` when a device answered meanwhile, `do_not_disturb` when
do not disturb stopped the push, and `no_device` otherwise. The calls module takes do not disturb
from the push's own read, so a switch that changes after the push can't change the answer. The
tool's own end wakes no thread, because the tool's answer already tells the thread that rang. A
decline or a sweep that ended the ring before the push came back already woke that thread. When the
removal of a gone subscription fails, the ring still counts each device that the push reached.

A call's task runs no turn and starts no sandbox for a ring that no device answered, whether the
call still rings or has ended, and `call.started` wakes no thread, so a ring asks the model for
nothing until the user answers. Once the answered ring connects, the speech layer says the reason
first, as a `call.spoke` line on the call's thread.

### A ring that nobody answers

A call that nixie started is `ringing` until a device answers it. `calls.answer` refuses a call that
does not exist as `CALL_NOT_FOUND`, and a call that is not `ringing` as `WRONG_STATE`, so the second
of 2 devices that answer is refused and the first keeps the call. The one exception is a second
answer from the session that already carries the call, which returns the first result. Once
`voice.ring_seconds` have passed since the ring started, `calls.answer` refuses it as `WRONG_STATE`,
and the sweep ends it as `missed`. A `missed` end reads the call again in its transaction and ends
it only while it still rings, so a sweep or a push that read the ring before a device answered it
leaves the answered call alone.

A `ringing` call that ends has run no turn and opened no speech session. Its end writes `call.ended`
with no minute charged and closes the call's task in the same transaction. It writes no
`call.closing`, so the task runs no last turn. A hang up ends such a call as `declined`, and any
other end keeps its own reason.

The thread that rang wakes once, with the outcome of its ring: `call.answered` goes on that thread
alone, and the end of a ring that nobody answered wakes it. Every end of a call that a started task
rang also writes `call.ended` on that task's thread. The summary of an answered call still goes to
the conversation, and wakes it.

`calls.connect` refuses a call that does not exist or has ended, a session that does not carry the
call, and a call that is connected and waits for no new offer, or that another connect is opening. A
connect claims the call before it opens a speech session, so one call never holds two sessions. The
API checks that the calling session is live after the instructions are read and before the session
opens and again in the transaction that makes the call `live`, and a session revoked in between is
refused as `UNAUTHORIZED` with its speech session closed. A speech session that no connect keeps,
because the call ended or the charge failed, is closed. When the provider refuses its credential,
the call ends as `dropped`.

## Reconnect

A live call waits for a new offer from the carrying device in these cases, each with a `cause`:

| Cause           | When                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------- |
| `session_limit` | The speech layer raises `session_ending`, a warning time before the provider's session limit. |
| `dropped`       | The speech layer raises `dropped`. The module forgets the session.                            |
| `restart`       | The call is live and this process holds no session for it, as after a server restart.         |

`calls.get` reports the cause in `reconnect`, and the module publishes the `calls` live topic when a
wait starts, so the device reads the call again at once. The device answers with an ICE-restart
offer on its open peer connection and a fresh `calls.connect`. A connect on a live call that waits
opens a new speech session from the call's instructions, charges nothing, writes `call.reconnected`
with the cause, closes the old session, starts the watch of the new one and has the speech layer say
the `reconnect` line.

The old session's hand-offs go with it: the new session never heard them, so the answer to a request
still in progress is not sent, as after a restart. The watch of the old session keeps reading it
while it closes, and takes only its `spoke` lines and its `answer_played` timings, so a line or an
answer that finishes during the swap still lands on the call's thread. A hang-up closes the session
the same way. Each hand-off holds the speech session that made it, and an answer goes only to that
session, so a turn that ends while the sessions swap sends nothing to the new one. An answer that
finds no hand-off of the current session logs `calls.answer_dropped`. A connect that fails leaves
the call waiting, so the device may send another. A device whose connection failed while the module
still holds the session gets `CALL_CONNECTED` until the speech layer reports `dropped`. The sweep
ends a live call as `dropped` once it has held no session for the reconnect limit. A call that holds
its session while it waits for a `session_limit` offer keeps charging its minutes.

Every end of a call, hang-up included, first charges each started minute that is still unpaid, so a
hang-up between sweeps costs the minute the call had started. A call whose budget has no room for
one of those minutes ends as `budget`, with the budget line, in place of the way it was ending. The
charge reads the call inside its own transaction, so a call that ended since a sweep looked is never
charged. A budget line that fails to speak never keeps the speech session open.

A sweep runs on a short interval and cleans up after a crash or a silent provider. It ends a call
that stayed `connecting` past its limit, counted from its answer, starts the reconnect wait of a
`live` call whose speech session is gone and ends the call when the wait runs out, and charges each
further started minute of a live call. It also writes the report of a call whose task stopped before
its last turn, as [the call's last turn](#hand-offs) describes.

## The device

The web client carries the call: the audio, the microphone and the peer connection live in the
browser, and the server never reads them. For the call screen, the call bar and the reconnect from
the device's side, read the client's [call section](./client.md#the-call). Three of its facts rest
on this module:

- The device ends a call it hangs up, and reads `endedBy` from the `calls.hangUp` answer, so a call
  that the server ended first shows its own reason.
- A device that cannot bring a call back within its own reconnect limit, counted from the first
  loss, shows it as `dropped` and hangs it up on the server. The server records the end as `you`
  only when that hang-up ends the call, and a call that already ended keeps its own reason.
- A turn that makes a proposal never waits for the answer. It ends on the `needs_approval` line, or
  on the `couldnt_finish` line when it hit its turn limit. The user answers on the card, which the
  [client](./client.md#the-call) shows on the call screen, and a spoken answer approves nothing.

## Records

The calls module owns these record kinds. The model sees `call.started`, `call.answered` and
`call.ended` on the conversation's thread, `call.rang`, `call.answered` and `call.ended` on a
started task's thread that rang, and `call.handed_off`, `call.heard_cut`, `call.reconnected` and
`call.closing` on the call's thread. It reads each `call.spoke` line beside the hand-off that
follows it. Of these kinds, only `call.rang`, `call.spoke` and `call.handed_off` hold text that the
user can ask nixie to forget. The user's dictated speech is an `owner_message`, whose text sits in
its [erasable fields](../core/erasable-fields.md) as every message's text does.

| Kind                      | Thread       | What it records                                                                                                                                                                                                              |
| ------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `call.started`            | conversation | A call began, who began it and the ID of its task.                                                                                                                                                                           |
| `call.answered`           | rang         | A session answered the call and carries it: the starting session of a call the user started, or the session that answered a ring. It goes on the thread that rang, or the conversation's thread for a call the user started. |
| `call.do_not_disturb_set` | none         | The user turned do not disturb on or off. The model never sees it.                                                                                                                                                           |
| `call.ended`              | conversation | The call ended, with who ended it, how many minutes it charged and whether it wakes its thread. A copy goes on the thread that rang, when a started task rang. An end with no `wake` field wakes its thread.                 |
| `call.spoke`              | call         | One line that the speech layer said, with its line ID: its own small talk, the holding line, the `couldnt_finish` line, the `needs_approval` line or the ring's reason. It holds no other speaker.                           |
| `call.handed_off`         | call         | A request that the speech layer passed to nixie's turn, with its short ID.                                                                                                                                                   |
| `call.heard_cut`          | call         | The user talked over a reply, and how many characters of it they heard.                                                                                                                                                      |
| `call.closing`            | call         | The call ended, and its thread now runs a last turn that writes the summary.                                                                                                                                                 |
| `call.rang`               | rang         | nixie rang the user, with the reason as an erasable field and the number of devices. A forgotten reason reads as forgotten.                                                                                                  |
| `call.reconnected`        | call         | The call moved to a new speech session, with the cause.                                                                                                                                                                      |
| `call.turn_timed`         | call         | How one answered hand-off played, with timings and flags only, never audio or text, as [timing a turn](#timing-a-turn) describes. The model never sees it.                                                                   |

The `calls` projection folds `call.started`, `call.rang`, `call.answered`, `call.ended` and
`budget.charged` into one row per call, in the same transaction as each record. A `call.started`
whose `startedBy` is `nixie` makes a `ringing` row, which `call.answered` moves to `connecting` with
the answering session and the time of the answer. `call.rang` changes no state, and keeps its
sequence on the row, so the end of the call finds the thread that rang. A second `call.ended` on
that thread changes nothing. `doNotDisturbProjection` folds `call.do_not_disturb_set` into the one
row of `call_do_not_disturb`.

A call is `live` once its first `call_minute` charge exists, and its minute count is the number of
its `call-day` charges, one per minute, so no record marks the connection. The kinds `call.started`,
`call.answered` and `call.ended` change the `tasks` live topic, because a call is a task in the task
list. Every call kind that changes a call's state, and also `call.reconnected` and
`call.do_not_disturb_set`, changes the `calls` topic, which `calls.get` and `calls.getDoNotDisturb`
read under.

## The call thread

A call is a task of the `call` runner, which no start tool picks. `calls.start` creates the task in
the transaction that creates the call, with the call's short ID and the conversation's newest
sequence at that moment, called `seedThrough`. The runner runs the same turn code as a started task,
with these differences:

- The task claims from a pool of its own, so a call's turn never waits behind a conversation turn.
  One loop claims by default, and `tasks.callClaimLoops` sets another count.
- The task takes no pause and no meter. The call budgets limit what a call spends.
- The task holds one sandbox, as any task that keeps sandboxes does.
- The turn runs on the profile that `models.roles.call` names. When the role is unset, it runs on
  the conversation's profile. The turn-input log can capture the `call` role.
- The session's prompt is the conversation's prompt followed by the voice prompt and a rule for the
  call's turn: keep a spoken reply to about 3 sentences, put a longer answer on a device with the
  device tools, and say where it is. The rule goes to the call's turn only. The speech layer's
  instructions hold the voice prompt without that rule. A real GPT-Live session summarised or cut
  short a 2,400-character answer in 3 of 3 tries, and short answers worked every time.
  [Devices](devices.md#the-calls-device) describes how the turn finds the call's device.
- A new session opens with two threads: the conversation's summary and recent turns through
  `seedThrough`, then the call's own thread. The call's thread shows the user's speech, the speech
  layer's small talk and the replies.
- The call gets the conversation's tool list with `call.hang_up`, so its connectors answer a request
  such as "what is on today". It never gets `task.start`, `worker.run` or `task.report`. The server
  registers `call.hang_up` with every other tool, and only a call's list names it.
- The session never compacts. A turn that passes the context window fails, and its hand-offs get the
  `couldnt_finish` line.

## Hand-offs

After a call connects, the module reads the speech session's events and writes each one to the
call's thread:

| Event           | What the module writes                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `heard`         | An `owner_message` whose one span has the source `dictated`. It never wakes the call, because only a hand-off starts a turn while the call is live. |
| `spoke`         | A `call.spoke` record at once, so the call screen captions the line as it is said and a hang-up before the next hand-off keeps it.                  |
| `hand_off`      | `call.handed_off`, which wakes the call's task.                                                                                                     |
| `cut`           | See below.                                                                                                                                          |
| `answer_played` | `call.turn_timed`, for a hand-off whose answer this process sent. It wakes nothing.                                                                 |

A `call.spoke` record wakes nothing, and the turn reads no line of its own for it: the turn reads
each line of small talk beside the hand-off that follows it. The call's task runs one turn over what
it has not read. When the turn ends, the module joins the text of all the turn's replies and sends
it to the speech layer in one `answer` call for each hand-off the turn took: the ones it started
with and the ones that landed during it, oldest first. A hand-off that already has its answer gets
no second one.

Some turns send a fixed line in place of their replies. The line claims no outcome, so the speech
layer never makes one up, and the module writes it as a `call.spoke` record:

- A turn that fails or passes a limit sends the `couldnt_finish` line, even when it left a proposal
  waiting.
- Any other turn that ends with a proposal still waiting for the user sends the `needs_approval`
  line. A proposal counts when the turn's task asked for it or it sits on the call's thread, after
  the turn's step first started, so a rerun of the step still counts its first attempt's proposal.
- Any other turn that writes no text sends the `couldnt_finish` line.

A turn that throws answers every hand-off that landed on the call's thread since it started, as one
that fails does. A turn that the user cut sends nothing. Each hand-off it started with closes, with
no answer and no holding line, and a hand-off that landed during it stays unread for the next turn
to answer. A cut turn also drops a hang-up it asked for.

When no answer has been sent `hold_after_ms` after a hand-off, the module sends the `holding` line
through `say`. That line is not part of the answer. The module writes it as a `call.spoke` record
once the speech layer has it. A second hand-off during a running turn joins that turn as a mid-turn
message, and the turn answers it with the same text as the first.

What a `cut` event does depends on when it arrives:

- Before the module sent an answer, it interrupts the call's turn and stops the hand-off's holding
  line. The GPT-Live adapter raises a `cut` only while an answer plays, so on GPT-Live this case
  never arises: when the user talks over the holding line, the turn keeps running.
- After the module sent a reply, it writes `call.heard_cut` with the reply's record and the count of
  characters heard. The next turn reads the reply split where the user stopped hearing it, both in a
  session that continues and in one that rebuilds.

A cut on a hand-off that got the `couldnt_finish` or `needs_approval` line, or that a cut turn
closed, does nothing: the speech layer spoke none of a reply, and the turn has ended.

### Timing a turn

Each answer that the speech layer plays gets one `call.turn_timed` record on the call's thread, for
the tuning pass. The record holds timings and flags only, never audio or text, so the tuning pass
can read it without reading what the user said:

| Field              | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `handOffWaitMs`    | From the hand-off to the answer's send, on the module's clock: the time nixie's turn took.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `firstAudioMs`     | From the answer's send to the first words of its transcript that reach the adapter. It is null when the speech layer spoke none of the answer.                                                                                                                                                                                                                                                                                                                                                                                           |
| `cutOffByLayer`    | The user did not talk over the answer, and a sentence of the answer had none of its content words spoken, or the speech layer spoke fewer than three quarters as many words as the answer holds and a sentence had less than two thirds of its content words spoken, in any order. Content words are numbers and words of 4 or more letters, other than filler, or every word of a sentence that has none. The speech layer paraphrases and reorders, so it is an estimate, and a reply padded with words of its own can count as whole. |
| `interruptedByYou` | The user talked over the answer, as a `cut` records.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

The adapter raises `answer_played` once the speech layer goes quiet after the answer's last part,
once the provider refuses the last part it waited on, once the answer's cut is raised, or when the
session ends, so the fixed lines that answer a hand-off are timed too. An answer that finishes while
a hang-up or a reconnect closes its session is still timed, from the hand-offs of that session. The
record comes from events the module already reads, so it asks the model for nothing, and it is no
inbox kind, so it wakes no turn. A hand-off that a turn closed with no answer, or one whose answer
this process never sent, as after a restart, gets no record.

When the call ends, `call.closing` lands on the call's thread. The task's last turn reads it, writes
the summary as its reply, and the step reports that reply to the conversation as a `report` message
that wakes it, because the `call.ended` notice told the conversation a summary follows. A last turn
that fails reports with no summary and names the call's task.

A call whose task is `failed`, `stopped`, `done` or `closed` runs no last turn. The transaction that
ends such a call writes the report itself, with no summary and the call's task named, in place of
`call.closing`. When the task stops after the call ended and before its last turn ran, the sweep
writes the same report for a call that ended in the last day. A task that has sent a report gets no
second one from either place.

## The conversation's wakes

`call.started`, `call.answered` and `call.ended` are inbox kinds of the conversation, and
`call.rang`, `call.answered` and `call.ended` of a started task that rang. `call.answered` wakes its
thread, and `call.started` and `call.rang` wake nothing, so a ring costs no turn until it is
answered or ends. `call.ended` wakes its thread when its `wake` field says so:

- the end of a call the user started wakes the conversation;
- the end of a ring that nobody answered wakes the thread that rang, unless the tool's own answer
  already told that thread;
- the end of an answered ring wakes nothing, because its answer woke the thread that rang and its
  summary wakes the conversation.

A call that the user starts writes `call.started` and `call.answered` in one transaction, so one
turn reads both. The conversation reads each as a `call` system message, and it may end the turn
silently. It briefs the call with `task.message`.

## Price and budget

Each started minute of a live call charges the budgets `call-day` and `call-month` in one
transaction, with the purpose `call_minute`. The price per minute comes from `price_per_minute` in
`voice/voice.yaml`, in dollars. A deployment sets it from its provider's price. nixie has no default
for it, so a call refuses until it is set.

`call-day` and `call-month` are [built-in budgets](../policy/budgets.md#paid-tools) of $5 a day and
$50 a month. A budget file in the definitions with the same ID replaces either. When a minute does
not fit, the call says the `budget` line, ends with `endedBy: 'budget'` and keeps the minutes it
charged before.

## Limits of the speech layer

- The speech layer's instructions hold the voice prompt and no memory block. Its small talk saves
  nothing to memory, and `dictated` text never counts as memory evidence.
- The speech layer answers small talk only, and hands every request to nixie's turn, so Claude
  writes each answer.
- One call runs at a time, because nixie works for one person.
- The user's call audio goes to OpenAI, as [decision 0014](../../decisions/0014-voice-pipeline.md)
  accepts.
- A changed voice, prompt or call setting applies from the next call.
- `models.roles` is a strict object, so an older release refuses a config that sets the `call` role.
  Remove the key before a rollback.

## Configuration

Both places that hold settings are optional.

- Set the `provider`, which is `gpt-live`, and the `credential`, a reference to a deployment secret
  in `connector_credentials`, in the `voice` section of the deployment config. Without the section,
  calls are off. A config whose credential the secrets file lacks starts, logs
  `calls.speech_credential_missing` and wires no adapter. The
  [voice setup guide](../../guides/voice-calls.md) gives the steps.
- Set `ring_seconds`, 45 by default, for how long a ring lasts before it ends as `missed`, and
  `ring_in_quiet_hours`, false by default, to let a ring through `quiet_hours`, in the same section.
  The bound of 3 rings an hour is a constant in
  [`pick-ring-refusal.ts`](../../../modules/calls/src/ring/pick-ring-refusal.ts).
- The `voice/` folder of the [definitions](../core/definitions.md) holds `voice.yaml`, with `voice`,
  `hold_after_ms` and `price_per_minute`, and `lines.yaml`, with the fixed lines `holding`,
  `reconnect`, `couldnt_finish`, `needs_approval` and `budget`. Every key is optional. A missing key
  takes its default from `defaultVoiceDefinitions` in
  [`voice-definitions-schema.ts`](../../../modules/calls/src/voice/voice-definitions-schema.ts),
  except `price_per_minute`, which has none. The sweep's interval and its limits for a `connecting`
  call and a reconnect wait are constants in
  [`modules/calls/src/meter/`](../../../modules/calls/src/meter/); no config sets them.

A voice file that fails to parse never stops the server or the seed. The seed leaves the file
unapplied and logs `definitions.voice_file_skipped` with the file and its fault. Calls then use the
defaults, which hold no price, until the file is fixed. A file that is not UTF-8 text is reported
the same way, whatever the format, and a `price_per_minute` above 1000 dollars counts as a fault,
because its micros no longer add up exactly.

## What the server adds when voice is on

`modules/api` and the core modules name no call. The server fills these from the calls module only
when the config has a `voice` section:

- the calls procedures, through the API's feature procedures; while voice is off, the API answers
  each one with `FEATURE_OFF`;
- the `voice` folder of the definitions, through the definitions module's section list;
- the call kinds of the tasks inbox, through the tasks module's inbox kinds;
- the hang-up of a running call when its session signs out, through the API's session hooks;
- the `call.ring` tool in the conversation's list, and the web push sender of the `channels.push`
  section, which the ring shares with the notifier;
- the call's step hooks and the call rule of the sandbox task runner.
