# Voice calls

A voice call is a live spoken conversation between the user and the assistant, held in the web
client. The user starts a call from the call screen, or the assistant rings the user's devices with
the `call.ring` tool and a device answers. An outside speech service hears the user and speaks back.
Its prompt tells it to answer small talk itself and to hand each request to a turn of nixie's own
model, on a thread of its own for the call, and it then says that turn's answer in its own words. So
the speech service gets a fixed prompt, the call's audio and the text the server sends, which holds
no more of the conversation or memory than a turn's answer quotes, while the call's turns hold the
conversation's context, tools and rules.

```mermaid
stateDiagram-v2
    [*] --> ringing: the assistant rings
    [*] --> connecting: the user starts a call
    ringing --> connecting: a device answers
    ringing --> ended: missed or declined
    connecting --> live: first minute charged
    connecting --> ended: the user, dropped, budget
    live --> ended: the user, nixie, budget, dropped
```

The calls module runs only when the config has a `voice` section, as
[feature switches](../platform/feature-switches.md) describes. A call also needs the speech
service's adapter, which a production server builds from the voice credential, and a price per
minute in `voice/voice.yaml` of definitions at format 5 or later. Without either, the server refuses
every new start, ring and connect. At most one call is open at a time, because the start and the
ring each check for an open call in the write transaction that opens the new one.

- The speech layer is the outside service that hears and speaks a call, OpenAI's GPT-Live.
  [Decision 0014](../../decisions/0014-voice-pipeline.md) says why, and why the user's audio leaves
  the host.
- The carrying session is the signed-in device session that started or answered the call.
- A hand-off is the speech layer passing one of the user's requests to nixie, in the user's words.
- The call's thread is the task that holds the call's records and runs its turns.

[Conversation turns](../core/conversation-turns.md) owns how a turn runs,
[spending](../policy/spending.md) owns budgets, [approvals](../policy/approvals.md) owns proposals,
and [the web client](web-client.md) owns push notifications.

## Ringing the user

The assistant rings through the `call.ring` tool, with a short reason that the call tries to say
first when it connects. The tool passes through [the decision point](../policy/decision-point.md)
like any other tool call, so a deny rule that names `call.ring` with no condition stops every ring.
A call's own thread never holds the tool, so a call can't ring from inside itself.

A ring is refused, and writes no call records, when do not disturb is on, when a call is open, when
no device holds a push subscription, or in the quiet hours unless the voice config sets
`ring_in_quiet_hours`. The model reads each of these 4 as a result, which the tool's description
tells it to follow with a message. Every other reason that a call can't start, and a ring past the
hourly cap, reaches the model as a tool error. The hourly cap counts every call the assistant
opened, a ring that no push reached included, so a thread that rings again after each missed ring
stops.

A ring that passes opens the call, its task and its records in one write transaction, and the web
push goes out after the commit. The push reads do not disturb again just before it sends, so the
user turning it on meanwhile still stops the push. The push never holds the ring's reason, and a
push service keeps it only for the time the ring has left, rounded up to a whole second. A push that
no push service took ends the call as missed at once, unless a device answered first, and the tool's
result says `no_device`, or `do_not_disturb` when do not disturb held the push back.

The ring's reason, the user's words, the speech layer's lines and each hand-off's request are
erasable fields, which the user can forget as [forgetting](../core/forgetting.md) describes, so a
call whose ring reason was forgotten connects without saying it.

Do not disturb is a record on no thread, which a projection folds into one row, so a rebuild of the
log brings the setting back. It holds only rings, and the user can still start a call with it on.

The thread that rang learns the ring's outcome at most once, from the tool's own result or from a
record that wakes it. An answer always wakes it, and a ring that nobody answered wakes it only when
the tool's result did not already report the outcome. The start and ring records wake no thread. The
end of a call the user started wakes the conversation. When a started task rang, the conversation
still reads the start and the end, and only the call's summary wakes it.

## Answering and the carrying device

A device answers a ringing call through the API, and the check and the answer record share one write
transaction, so of 2 devices that answer at once, the first carries the call and the second is
refused. A new answer after `ring_seconds` is refused, even before the sweep ends the ring as
missed, so the ring's own time decides when it is over. The carrying session repeating its own
answer while the call connects gets the same success.

With voice on, every calls procedure in the API refuses a caller without a full-scope session,
because a call spends the deployment's money and speaks as the assistant. With voice off, each one
checks only that the session exists and answers `FEATURE_OFF`. Only the carrying session may connect
the call, and any full-scope session may hang it up, decline a ring, read it, or set do not disturb.
When the carrying session signs out, the call ends as if the user hung up, so a lost hang-up can't
leave a call open that blocks the next one. A revocation through the sessions API skips that hook,
so the call stays open until it ends another way.

While a call is live, the notifier holds push notices. The `device.list` tool marks the carrying
device, and the call's turns are told they may put long material, such as a plan, there and say
where it is.

## The speech layer

The server creates each speech session from the device's WebRTC offer, with the deployment's key,
and the audio then flows between the device and the speech layer, never through the server. The
server joins each session on a sideband connection, which carries the speech layer's events to nixie
and nixie's answers back. The session's data channel to the device carries no events either way, so
the device can't read the speech layer's instructions or send it a command.

The speech layer's instructions are the fixed voice prompt alone: answer small talk, hand every
request to the assistant, and claim no result while the assistant works. They hold no memory and
none of the conversation. Keep them that way, because the speech layer reaches no tool, no rule and
no memory check, and it can say aloud anything it is given.

The server holds the speech layer's small talk in memory until the next hand-off, then writes the
lines and the hand-off to the call's thread in one transaction, so the turn that the hand-off starts
reads the small talk ahead of the request, marked as words that promise nothing for the assistant.
Small talk after the last hand-off is never written. The adapter writes the user's speech to the
call's thread as dictated messages, which wake no turn, so of the user's speech only a hand-off
starts a turn and the speech layer's turn-taking decides when the assistant answers.

The server runs one connect attempt for a call at a time, and a reconnect opens the new speech
session before it closes the old one. Each connect checks the caller's session again in the
transaction that moves the call to live or swaps its session, so a session revoked mid-connect never
connects. On the first connect, a provider that refuses the voice credential ends the call as
dropped, and a budget with no room for the first minute ends it as budget. Any other failure to open
leaves the call connecting until the sweep ends it as dropped, and the web client hangs up rather
than trying again. A sideband that fails to join leaves the provider's session open.

A live call outlives its speech session. When the provider's session limit nears, when a sideband
ends with no close asked for, or after a server restart, the call waits a short time for a new offer
from the carrying device. The new session replaces the old one with no new charge and says the fixed
reconnect line. A reconnect that fails, the provider's refusal included, leaves the call as it was,
so the device may offer again until the wait runs out. A second loss within one wait doesn't extend
it.

## Hand-offs and answers

Only the speech session that made a hand-off gets its answer, because a new session never heard the
request. After a session is replaced, the turn that took a hand-off still runs, and its reply stays
on the call's thread unspoken.

A turn that ends normally takes the hand-offs it acknowledged, from its starting inbox and from
those that landed while it ran. A turn that stopped at a limit answers every hand-off it started
with, and a turn that threw answers those and every one that landed after. The server tries to send
the whole text of the replies to each hand-off, one at a time, oldest first, and a hand-off gets at
most one answer. The speech layer says the answer in its own words, so the reply record holds what
the assistant wrote and not what the user heard.

A turn that failed or stopped at a limit sends the fixed line that it couldn't finish, and a limit
wins over an open proposal. A turn that otherwise ended on an open proposal sends the line that it
needs the user's approval, even with no text, and any other turn that wrote no text sends the
couldn't-finish line. Neither line claims an outcome in its default words, so unless the voice files
change a line, the text the speech layer gets never makes one up, though the server can't control
the words it says. While the speech session is in place and no answer has started a short wait after
a hand-off, the server tries to have the speech layer say the fixed holding line, which is no part
of the answer.

The user talking over a sent answer while it plays is a cut. The cut writes a marker of how much of
the sent answer the user heard, which the adapter estimates from the transcript. The next turn
splits the turn's last reply at that point into the part the user heard and the part they did not,
so the split is right only when the answer held one reply, and it makes no split when the user
forgot that reply. A cut over a fixed line does nothing, because a fixed line holds none of the
turn's reply.

A spoken "yes" never approves a proposal. It reaches nixie as the user's words, and the proposal
still waits for the user's approval on a device.

## The call's thread

Each call gets its own task, created in the transaction that opens the call. The conversation starts
it, and it reports to no one, because the calls module posts the call's summary itself. Its session
opens with the conversation's latest summary and its recent turns up to the log position stored when
the call opened, then the call's own records. That position bounds the conversation's thread
records, but not its model replies or sent task messages, so the opening is no snapshot.

A call's turns run the conversation's turn code under the voice-call prompt, with the `call` model
role, or the conversation's profile when the role is unset. They read memory as the conversation
does, and the decision point decides their tool calls in the conversation's context. They hold the
conversation's tools, less `task.start`, `worker.run`, the task report and `call.ring`, plus
`call.hang_up`.

A call's thread never compacts, because a call speaks each answer as its turn ends and can't wait on
a summary.

The conversation may brief the call with `task.message`, as the start notice suggests, and the brief
alone gets no spoken answer, because a turn speaks only for the hand-offs it took.

A ring that no device has answered runs no turn, starts no sandbox and charges no minute.

## Minutes and budgets

A call pays the price per minute for each minute it has started, against both built-in call budgets,
the day's and the month's. Each minute charges both or neither in one transaction, and the calls
projection counts it once. A start and a ring are refused unless both budgets have room for one
minute.

The first minute's charge is what moves a connecting call to live, so no record names the connection
itself. While the server holds the call's speech session, a sweep charges each started minute not
yet paid, so the minutes of a reconnect wait are charged by the first sweep after the reconnect, or
at the end. The end charges each minute still owed, unless a budget ended the call or the price is
gone, and stops at the first minute a budget has no room for. That budget then ends the call as
budget, even when the user or a timeout started the end, and the server tries to send the fixed
budget line when it still holds a session.

## How a call ends

A call commits at most one end, because each end reads the call in its write transaction and does
nothing to a call that has ended. An end as missed also does nothing to a call a device has
answered, so a sweep or a push that read the call while it rang never ends an answered call. The
speech session closes after the commit, so a crash between the two can leave the provider's session
open. A hang-up that loses the race gets back the reason the call ended with. The end record holds
that reason, which can differ from the end asked for: the user's hang-up of a ringing call records
`declined`, and a final charge that a budget refuses records `budget`.

`call.hang_up` ends the call only after the server has tried to send the turn's answers, even when
none got through, and a turn the user cut drops its hang-up and leaves the call open. The adapter
then waits, up to a deadline, for the line it is speaking to finish, and the browser closes its side
once it sees the end, so the goodbye can still be cut short. The user hanging up first drops the
request.

A ring that nobody answered closes its task in the ending transaction and writes no summary. Every
other end gives the call at most one report to the conversation. When the call's task can still run
turns, the end writes a closing marker on the call's thread, which wakes one last turn. That turn's
unspoken reply goes to the conversation as the call's summary, in a task report that requests a
wake, which task messaging may hold, and a closing turn that wrote nothing or failed sends a report
with no summary that names the call's thread. A task that has failed, stopped, finished or closed
gets that report in the ending transaction instead, when task messaging accepts it, and the sweep
writes it for a call that ended in the last day whose task reached one of those states before its
closing turn ran.

## What a restart loses

The server keeps each call's speech session, where each hand-off should be answered, unwritten small
talk, a pending hang-up and the reconnect wait in memory, so a restart loses them, while the call's
row and records survive. A turn that the restart cut runs again only when its task is still eligible
to run, and its answer then goes nowhere.
