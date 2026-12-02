# call-device-show

Contents: [Journey](#journey), [End state](#end-state).

During a call, the assistant keeps its spoken reply short and puts a long answer on the call's
device, then says where it is. The user opens the Device view from the app's menu to read it, goes
back to the call, and the call stays live the whole time.

Run this journey on `local` only, on an `up` of its own, after the other features' journeys, as
[call-screen](feature-call-screen.md) is:

- On `local`, `NIXIE_VERIFY_CALLS=1 bun verify up` runs a test build of nixie with a scripted model,
  voice settings that price a call at 0.05 dollars a minute, and a fake speech layer in place of the
  provider. The test build gives each page a silent microphone. The `call-step` action plays the
  speech provider.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

Before you start:

- Run `NIXIE_VERIFY_CALLS=1 bun verify up --restart` and `bun verify doctor`.
- Run this journey once per `up`, because each step expects the first call since that `up`.

## Journey

1. Sign the browser in, queue the replies that the conversation's wakes on the call take, start the
   call from the call screen, and wait for it to connect.

   ```bash
   bun verify use --feature call-device-show
   bun verify sign-in
   bun verify action call-step --step prepare
   bun verify browser goto /call
   bun verify browser click --role button --name 'Start a call'
   bun verify browser snapshot --until-text 'Connected' --until-text 'button "Mute"' --until-text 'button "Hang up"'
   ```

2. Have the speech layer hand off a request whose reply puts a week of plans on the call's device.
   The speech layer holds the open session and one `answer`, the short reply, and nothing else, so
   no line of the plans reaches speech.

   ```bash
   bun verify action call-step --step show --expect-data "{\"speech\":[{\"method\":\"open\",\"text\":null},{\"method\":\"answer\",\"text\":\"I've put that on your screen.\"}]}"
   ```

3. Open the Device view from the menu, and read it. A snapshot holds clipped text too, so only the
   screenshot shows that the page does not clip.

   ```bash
   bun verify browser click --role link --name 'Device view'
   bun verify browser snapshot --until-text 'Call in progress' --until-text 'On a call' --until-text 'Device view' --until-text 'heading "This week"' --until-text 'Monday: dentist at 9, then the allotment' --until-text 'Friday: tidy the shed'
   bun verify judge 'The snapshot lists each day of the week in order, from Monday to Friday, in the region "Device view".'
   bun verify browser screenshot
   bun verify judge 'The screenshot shows the heading and every line of the plans whole, with the last line above the bottom edge of the window and no line cut off or hidden behind the call bar.'
   ```

4. Go back to the call, check that it stayed live, hang up, and read how the call ended.

   ```bash
   bun verify browser click --role link --name 'Back to the call'
   bun verify browser snapshot --until-text 'Connected' --until-text 'button "Hang up"'
   bun verify browser click --role button --name 'Hang up'
   bun verify browser snapshot --until-text 'You hung up.'
   bun verify db query "select json_extract(payload, '$.endedBy') as endedBy from records where kind = 'call.ended'" --expect-data '{"rows":[{"endedBy":"you"}]}'
   ```

## End state

- After step 2, the speech layer got a short answer, and the plans went to the device.
- After step 3, the Device view drew the plans, and the call bar showed on the page.
- After step 4, the call was live when the user came back to it, and ended with `endedBy: 'you'`.
