# call-screen

Contents: [Journey](#journey), [End state](#end-state).

The call screen, `/call`, starts a call in the browser. The browser asks for the microphone, starts
the call and connects it to the speech layer over WebRTC. The screen shows the connection state, the
length of the call, a mute button and a hang up button. It also holds the do-not-disturb switch,
whose setting the server keeps. A ring from nixie opens the answer screen at `/call?ring=<callID>`.
On a call the browser started or answered, the screen shows the call's captions, what the user said
and what the speech layer said in its own words, and the card of a proposal that the call's turn
makes. A hang up ends the call with `endedBy: 'you'`.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_CALLS=1 bun verify up` runs a test build of nixie with a scripted model,
  voice settings that price a call at 0.05 dollars a minute, and a fake speech layer in place of the
  provider. The test build gives each page a silent microphone, because the browser that
  `bun verify` drives has none. The `call-step` action plays the speech provider.
- On `preview`, skip this journey, and list the feature as not verified there in your reply. A
  preview has no fake speech layer, because only the local `up` reads `NIXIE_VERIFY_CALLS`.

Before you start:

- Run this journey last, after every other feature's journey, because it needs an `up` with
  `NIXIE_VERIFY_CALLS=1`.
- Run `NIXIE_VERIFY_CALLS=1 bun verify up --restart` and `bun verify doctor`.
- Run this journey once per `up`, because each step expects the first call since that `up`. To run
  it again, run the `up --restart` and `doctor` above first.

## Journey

1. Sign the browser in, queue the replies that the conversation's wakes on the call take, then open
   the call screen.

   ```bash
   bun verify use --feature call-screen
   bun verify sign-in
   bun verify action call-step --step prepare
   bun verify browser goto /call
   bun verify browser snapshot --until-text 'heading "Call"' --until-text 'No call' --until-text 'button "Start a call"'
   ```

2. Turn do not disturb on, reload the page, then turn it off again. The server keeps the setting, so
   the reloaded page shows it on.

   ```bash
   bun verify browser click --role checkbox --name 'Do not disturb'
   bun verify browser snapshot --until-text 'checkbox "Do not disturb" [checked]'
   bun verify browser goto /call
   bun verify browser snapshot --until-text 'checkbox "Do not disturb" [checked]'
   bun verify db query "select is_on from call_do_not_disturb" --expect-data '{"rows":[{"is_on":1}]}'
   bun verify browser click --role checkbox --name 'Do not disturb'
   bun verify browser snapshot --until-no-text '[checked]' --until-text 'button "Start a call"'
   ```

3. Start the call, and wait for it to connect.

   ```bash
   bun verify browser click --role button --name 'Start a call'
   bun verify browser snapshot --until-text 'Connected' --until-text 'button "Mute"' --until-text 'button "Hang up"'
   ```

4. Check that the speech layer holds the call's one session. The `callID` is null because the
   `call-step` action sets it only when it starts a call itself, and here the browser started the
   call.

   ```bash
   bun verify action call-step --step read --expect-data '{"callID":null,"speech":[{"method":"open","text":null}]}'
   ```

5. Have the user ask to remember something and the speech layer say a line of its own, then hand off
   the request, whose reply proposes a memory item. Look at the call screen. The `propose` step
   returns once the speech layer has the turn's answer, which is the fixed line for a turn that
   ended on an open proposal. The captions show both speakers' lines.

   ```bash
   bun verify action call-step --step propose --expect-data "{\"speech\":[{\"method\":\"open\",\"text\":null},{\"method\":\"answer\",\"text\":\"That needs your approval. I've put it on your screen.\"}]}"
   bun verify browser snapshot --until-text 'region "Captions"' --until-text 'Remember my bees' --until-text 'Sure, one moment.' --until-text 'Proposals from this call' --until-text 'The user keeps bees on the allotment.'
   bun verify judge 'The region "Captions" lists "You: Remember my bees", then "nixie: Sure, one moment.".'
   bun verify judge 'The region "Proposals from this call" holds the card of "The user keeps bees on the allotment.".'
   ```

6. Leave the call screen by a link of the app. The call stays live.

   ```bash
   bun verify browser click --role link --name Tasks
   bun verify browser snapshot --until-text 'Call in progress' --until-text 'On a call' --until-text 'button "Mute"' --until-text 'button "Hang up"' --until-text 'link "Back to the call"'
   ```

7. Hang up through the app's API while the other page shows, as the user does. The page hears the
   end over its live stream with no click. Then go back to the call and read how it ended.

   ```bash
   bun verify action call-step --step hang-up
   bun verify browser snapshot --until-no-text 'Call in progress'
   bun verify browser click --role link --name Call
   bun verify browser snapshot --until-text 'You hung up.' --until-text 'button "Start another call"'
   bun verify db query "select json_extract(payload, '$.endedBy') as endedBy from records where kind = 'call.ended'" --expect-data '{"rows":[{"endedBy":"you"}]}'
   ```

8. Have nixie ring you. The `ring` step stores a browser's subscription on the test build's own push
   service, has the conversation's turn call `call.ring`, and fails unless that push service took
   one push, "nixie is calling", with a link to the answer screen. Open the link, answer, and wait
   for the call to connect. The speech layer says the reason first, and the captions show it.

   ```bash
   RING=$(bun verify action call-step --step ring --get callID)
   bun verify browser goto "/call?ring=$RING"
   bun verify browser snapshot --until-text 'nixie is calling you.' --until-text 'button "Answer"' --until-text 'button "Decline"'
   bun verify browser click --role button --name Answer
   bun verify browser snapshot --until-text 'Connected' --until-text 'button "Hang up"'
   bun verify db query "select json_extract(payload, '$.deviceCount') as devices from records where kind = 'call.rang'" --expect-data '{"rows":[{"devices":1}]}'
   bun verify action call-step --step read --get speech | grep -q 'The parcel is out for delivery and needs a signature.'
   bun verify browser snapshot --until-text 'region "Captions"' --until-text 'The parcel is out for delivery and needs a signature.'
   ```

9. Hang up the answered ring.

   ```bash
   bun verify action call-step --step hang-up
   bun verify browser snapshot --until-text 'You hung up.'
   ```

## End state

- After step 2, do not disturb is off, and the log holds 2 `call.do_not_disturb_set` records.
- After step 3, the call is connected, and the speech layer holds one open session.
- After step 5, the call screen captions the user's line and the speech layer's line, the call's
  thread holds the proposal, its card shows on the call screen, and the speech layer holds one
  `answer` call with the `needs_approval` line.
- After step 6, the call is still live, and the call bar shows on the other page.
- After step 7, the call has ended with `endedBy: 'you'`, and the screen offers a new call.
- After step 8, one `call.rang` record names 1 device, the push held no reason, the answered ring is
  connected, the speech layer said the reason, and the call screen captions it.
- After step 9, the ring's call has ended with `endedBy: 'you'`.
