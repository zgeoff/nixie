# calls

A call is a live voice conversation. The user starts one from the call screen, which asks for the
microphone and connects the browser to the speech layer. The speech layer talks to the user, and
hands each question that needs nixie to a turn on the call's own thread. The turn's reply goes back
as one spoken answer. When no answer starts soon after a hand-off, the speech layer says a holding
line. nixie can also ring the user, who answers on the answer screen. When the call ends, a last
turn writes a summary, and nixie reports it to the conversation.

## Sub-features

- call-screen: `/call` shows the heading "Call", the call's status and the button "Start a call".
  During a call, it shows the call's length and the buttons "Mute" and "Hang up".
- captions: on a call the browser started or answered, the region "Captions" shows what the user
  said and what the speech layer said in its own words.
- do-not-disturb: the call screen holds the checkbox "Do not disturb". The server keeps its setting,
  so a reloaded page still shows it checked, and nixie records each change.
- call-bar: on any other page during a call, the region "Call in progress" shows the state, the
  length, "Mute", "Hang up" and the link "Back to the call".
- hand-off: a question goes to a turn, and its reply is spoken as one answer. A slow reply gets a
  holding line first. A `call.turn_timed` record times the turn, and holds no text.
- proposals: the card of a proposal that the call's turn makes shows on the call screen, in the
  region "Proposals from this call", under "Waiting for you".
- show-on-device: a long answer goes to the call's device. The spoken answer says so, and the
  "Device view" page shows it.
- ring: the conversation's `call.ring` pushes a ring to each of the user's browsers, with no reason
  in the push. Its link opens the answer screen, `/call?ring=<callID>`, with "Answer" and "Decline".
  Once answered, the speech layer says the reason first.
- hang-up: "Hang up" ends the call, the screen says that you hung up, and nixie records who ended
  it.
- summary: after the call ends, the conversation gets a message from the call's task with its
  summary.

## How a user reaches it

- Open "Call" in the main navigation, and press "Start a call".
- Open the ring's push, and press "Answer".
- During a call, open "Device view" from the main navigation, then "Back to the call".

## How to drive it

Run `up --restart` with `NIXIE_VERIFY_CALLS=1`, which turns calls on with a fake speech layer and
gives each page a silent microphone. `action call-step` plays the speech provider; its `--help`
lists the steps. For a call the browser starts, queue its replies first, then start it on the page:

```wringer
bun verify action call-step --step prepare
bun verify browser goto /call
bun verify browser click --role button --name 'Start a call'
bun verify browser snapshot --until-text 'button "Hang up"'
bun verify action call-step --step propose
bun verify action call-step --step show
bun verify browser click --role link --name 'Device view'
```

Each step returns what the speech layer said in `data.speech`. After `propose`, the region
"Captions" shows the user's line and the speech layer's, and the region "Proposals from this call"
shows the memory card. Queue the reply of the call's closing turn, hang up on the page, and read how
the call ended:

```wringer
bun verify action script-reply --text 'The call is over.'
bun verify browser click --role link --name 'Back to the call'
bun verify browser click --role button --name 'Hang up'
bun verify db query "select kind, payload from records where kind like 'call.%' order by sequence desc limit 8"
```

Turn do not disturb on, reload the page, and read the setting the server keeps. Then turn it off
again:

```wringer
bun verify browser click --role checkbox --name 'Do not disturb'
bun verify browser goto /call
bun verify browser snapshot
bun verify db query "select is_on from call_do_not_disturb"
bun verify browser click --role checkbox --name 'Do not disturb'
```

For a hand-off with a holding line, play a call that the speech layer starts: `call-step` with
`--step start`, then `hand-off`, `hold`, `release` and `hang-up`. Read the `call.turn_timed` record
of the hand-off.

For a ring, have nixie ring the browser with `action call-step --step ring --get callID`, and open
the answer screen with `browser goto '/call?ring=<callID>'`, using the call ID that the ring
printed. Answer the call, then read the `call.rang` record and the reason in `data.speech` and in
the captions:

```wringer
bun verify browser click --role button --name Answer
bun verify browser snapshot --until-text 'button "Hang up"'
bun verify action call-step --step read
bun verify action call-step --step hang-up
```

## Gotchas

- A second `ring` step in the same run can name the first ring's call, or fail, because the test
  build's push service keeps the first push. Drive one ring per run, and run `up --restart` for the
  next.
- The browser call's steps act on the first call since `up`. Drive a browser call before any
  `--step start`, or run `up --restart`.
- `--step prepare` queues replies for the conversation's turns alone. Queue the closing turn's reply
  with `action script-reply` before you press "Hang up", or the closing turn waits for one.
- Replies stay queued after a browser call, and a later turn takes what is left. Run `up --restart`
  before a check that queues replies.
- `data.speech` lists every utterance of the call so far, not only the step's own.
- The speech of the `show` step can take a few seconds: read it with `--step read` before you judge
  the device view.
- Leaving `/call` with `goto` drops the browser's call. Use the links of the call bar.
- The fake speech layer and the silent microphone need the test build, so calls run on `local` only.
