# calls

The user can talk directly to the assistant or answer an incoming call. The server runs tools on the
call thread and sends a written report to the conversation after hang-up.

## Sub-features

- call-screen: `/call` shows the heading "Call", the call's status and the button "Start a call".
  During a call, it shows the call's length and the buttons "Mute" and "Hang up".
- captions: on a call the browser started or answered, the region "Captions" shows what the user
  said and what the speech layer said in its own words.
- do-not-disturb: the call screen holds the checkbox "Do not disturb". The server keeps its setting,
  so a reloaded page still shows it checked, and nixie records each change.
- call-bar: on any other page during a call, the region "Call in progress" shows the state, the
  length, "Mute", "Hang up" and the link "Back to the call".
- speech: the assistant answers on the call thread. The caller sees each reply in the captions.
- proposals: the card of a proposal that the call's turn makes shows on the call screen, in the
  region "Proposals from this call", under "Waiting for you".
- device-view: the call stays connected when the user opens "Device view".
- ring: the conversation's `call.ring` pushes a ring to each of the user's browsers, with no reason
  in the push. Its link opens the answer screen, `/call?ring=<callID>`, with "Answer" and "Decline".
  When the call connects, nixie asks the provider to say the reason if it is still readable.
- hang-up: "Hang up" ends the call, the screen says that you hung up, and nixie records who ended
  it.
- summary: after a connected call ends, the conversation gets a report. If the task stops or the
  summary fails, check for a report without a summary.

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
bun verify browser click --role link --name 'Device view'
```

After `propose`, check both captions and the memory tool's `applied` result in `data.speech`. The
starter rules allow the memory write. Check that the call bar stays connected in Device view. Queue
the closing reply, return to the call and hang up.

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

For a direct reply without a browser, use `action call-step --step start`, then `--step speak` and
`--step hang-up`. Check for `call.spoke` and `call.ended` in the log.

For a ring, have nixie ring the browser with `action call-step --step ring --get callID`, and open
the answer screen with `browser goto '/call?ring=<callID>'`, using the call ID that the ring
printed. Answer the call, then read the `call.rang` record and the opening notice in `data.speech`.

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
  with `action script-reply` before you press "Hang up", or the closing turn fails.
- Replies stay queued after a browser call, and a later turn takes what is left. Run `up --restart`
  before a check that queues replies.
- `data.speech` lists the provider requests and tool results. Check spoken lines in the captions.
- Leaving `/call` with `goto` drops the browser's call. Use the links of the call bar.
- The fake speech layer and the silent microphone need the test build, so calls run on `local` only.
