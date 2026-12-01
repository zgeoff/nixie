# device-screen

- [Journey](#journey): enrol a browser as a device, switch its screen on, and have the model show a
  photo.
- [End state](#end-state): what the page, the device row and the records show.

Run this journey on `local` only, after every other journey. It needs the scripted model and the
`show-on-device` action, which the harness that runs nixie on `local` serves. On `preview`, list the
feature as not verified, and run no `bun verify done`.

Start from a browser with no session, because the device page shows the enrolment form only to such
a browser. Run `bun verify up --restart` and `bun verify doctor`, and run no sign-in before step 1.
Enrolling replaces the browser's session, so a journey after this one needs a new restart. Restart
the same way before each repeat of this journey, even after a failed one: a restart gives nixie a
new, empty database.

A device is a browser that shows what the model puts on its screen. You enrol it on the page
`/device`, with a code from `nixie enrol-code device`.

## Journey

1. Start the `enrol-device-code` terminal, which runs `nixie enrol-code device`, and wait for the
   code it prints:

   ```bash
   bun verify use --feature device-screen
   bun verify terminal start enrol-device-code
   bun verify terminal wait --regex '[A-Z0-9]{5}-[A-Z0-9]{5}' --get match.text
   ```

2. Open the device page, and enrol:

   ```bash
   CODE=$(bun verify terminal wait --regex '[A-Z0-9]{5}-[A-Z0-9]{5}' --get match.text)
   bun verify browser goto /device
   bun verify browser snapshot --until-text 'heading "Enrol this browser"'
   bun verify browser type --role textbox --name 'Enrolment code' --value "$CODE"
   bun verify browser type --role textbox --name 'Device name' --value 'hall display'
   bun verify browser click --role button --name Enrol
   bun verify browser snapshot --until-text 'button "Switch on screen"' --until-no-text 'Enrol this browser'
   ```

3. Switch the screen on, and read the `devices` table. The page hides the buttons "Close", "Switch
   off screen", "Full screen" and "Sign out" until a touch.

   ```bash
   bun verify browser click --role button --name 'Switch on screen'
   bun verify browser snapshot --until-no-text 'Switch on screen' --until-no-text 'button "Close"' --until-no-text 'button "Switch off screen"' --until-no-text 'button "Full screen"' --until-no-text 'button "Sign out"'
   bun verify db query "select name, json_extract(capabilities, '$.screen') as screen_on from devices where name = 'hall display'" --expect-data '{"rows":[{"name":"hall display","screen_on":1}]}'
   ```

4. Have the model show the photo, once for each `--fit` value. `whole` shows all of the picture and
   `fill` covers the screen. The action sends the user's message with a photo, always with the text
   below, and queues the model turn that shows it. Each `show-on-device` returns `replies` above 0,
   the count of scripted model replies it queued.

   ```bash
   for FIT in whole fill; do
     bun verify action show-on-device --fit "$FIT" --text 'The hall display shows the photo.'
     bun verify conversation turn --message 'Show this photo on the screen in the hall.' --reply 'The hall display shows the photo.'
   done
   ```

5. Read the page and the device row. The click is a touch, which shows the buttons for 4 seconds, so
   the snapshot runs straight after it.

   ```bash
   bun verify browser click --role img --name Picture
   bun verify browser snapshot --until-text 'img "Picture"' --until-text 'button "Close"' --until-text 'button "Full screen"' --until-text 'button "Switch off screen"' --until-text 'button "Sign out"'
   bun verify judge 'The snapshot lists the image named Picture above the buttons Close, Full screen, Switch off screen and Sign out.'
   bun verify browser screenshot
   bun verify db query "select typeof(shown_sequence) = 'integer' as shown from devices where name = 'hall display'" --expect-data '{"rows":[{"shown":1}]}'
   ```

## End state

- The snapshot of step 5 lists an image named "Picture" above the buttons "Close", "Full screen",
  "Switch off screen" and "Sign out".
- `shown_sequence` of the device is a number, never null.
- The screenshot is evidence for the reviewer. Check nothing in it.
