# device-layout

- [Journey](#journey): enrol a browser as a device and switch its screen on. Have the model lay the
  screen out in 3 regions, update one and let another time out. Have it save the layout, change it
  and restore it. Have it preview the screen, show a page in a region and send the page a message.
  Then install an approved package, and show a page that loads it and reads a declared fetch.
- [End state](#end-state): what the page and the records show.

Run this journey on `local` only. It needs the scripted model and the `layout-on-device` action,
which the harness that runs nixie on `local` serves. On `preview`, list the feature as not verified,
and run no `bun verify done`.

Run this journey last in a pass, after every other journey, `live-updates` included. Enrolling a
device replaces the browser's session, so to run another journey after this one, restart first.

Start from a browser with no session, because the device page shows the enrolment form only to such
a browser. Before step 1, run `bun verify up --restart` and `bun verify doctor`, and run no sign-in
between that restart and step 1, because it signs the browser in. Restart the same way before each
repeat of this journey, even after a failed one, because a restart gives nixie a new, empty
database, which holds no session for the browser.

A layout is a grid of named regions on a device's screen. Each region shows its own content, and the
model updates or times out one region with no change to the others. The model can also save a layout
under a name, lay the screen out again, and restore the saved layout in one call.

## Journey

1. Record the next commands under this feature:

   ```bash
   bun verify use --feature device-layout
   ```

2. Open the device page, enrol, and switch the screen on. `bun verify enrol-code --kind device`
   issues a code with `nixie enrol-code device`, types it and the device name, presses Enrol and
   waits for the button "Switch on screen", so the code never reaches the journey's shell, its log
   or a snapshot. The page hides the buttons "Close", "Switch off screen" and "Sign out" until a
   touch. The screen shows nothing yet, so its page holds no text at all: the snapshot holds none of
   the texts of the page's other states, and only the screenshot tells the black screen from a blank
   page.

   ```bash
   bun verify browser goto /device
   bun verify enrol-code --kind device --device 'hall display'
   bun verify browser click --role button --name 'Switch on screen'
   bun verify browser snapshot --until-no-text 'Switch on screen' --until-no-text 'button "Close"' --until-no-text 'button "Switch off screen"' --until-no-text 'button "Sign out"' --until-no-text 'Starting device mode' --until-no-text 'Device mode' --until-no-text 'Enrol this browser' --until-no-text 'alert'
   bun verify browser screenshot
   bun verify judge 'The screenshot shows a black screen with no text, form or error on it.'
   ```

3. Have the model lay out the screen in 3 regions and fill each one. The region `pond` holds the
   text "Ripples" for 1 minute, `note` holds "Bins go out tonight", and `clock` holds a clock. The
   first snapshot shows a time and no buttons. The click is a touch, and shows the buttons for 4
   seconds, so the last snapshot runs straight after it.

   ```bash
   bun verify action layout-on-device --step set --text 'The screen is laid out.' --expect-data '{"replies":6}'
   bun verify conversation turn --message 'Lay out the screen in the hall.' --reply 'The screen is laid out.'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Ripples' --until-text 'Bins go out tonight' --get snapshot)
   [[ $SNAPSHOT =~ [0-9]{2}:[0-9]{2} ]]
   [[ $SNAPSHOT != *'button "Close"'* && $SNAPSHOT != *'button "Switch off screen"'* && $SNAPSHOT != *'button "Full screen"'* && $SNAPSHOT != *'button "Sign out"'* ]]
   bun verify browser screenshot
   bun verify browser click --text 'Bins go out tonight'
   bun verify browser snapshot --until-text 'button "Close"' --until-text 'button "Switch off screen"' --until-text 'button "Full screen"' --until-text 'button "Sign out"'
   ```

4. Have the model replace the text of `note` with "Dentist at 3", and check that the other two keep
   their content:

   ```bash
   bun verify action layout-on-device --step update --text 'The note changed.' --expect-data '{"replies":3}'
   bun verify conversation turn --message 'Change the note on the screen in the hall.' --reply 'The note changed.'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Dentist at 3' --until-text 'Ripples' --until-no-text 'Bins go out tonight' --get snapshot)
   [[ $SNAPSHOT =~ [0-9]{2}:[0-9]{2} ]]
   ```

5. Move nixie's clock forward 2 minutes, so the 1 minute of `pond` passes with no wait. Then read
   the region pointers. The query lists `clock`, `note` and `pond`, because a timed-out region keeps
   its pointer. nixie checks whether the region's time has passed each time it reads the region.

   ```bash
   bun verify action advance-clock --minutes 2 --expect-data '{"minutes":2}'
   SNAPSHOT=$(bun verify browser snapshot --until-no-text 'Ripples' --until-text 'Dentist at 3' --get snapshot)
   [[ $SNAPSHOT =~ [0-9]{2}:[0-9]{2} ]]
   bun verify browser screenshot
   bun verify db query "select region from device_regions order by region" --expect-data '{"rows":[{"region":"clock"},{"region":"note"},{"region":"pond"}]}'
   ```

6. Have the model save the layout as `evening`, then read the saved names:

   ```bash
   bun verify action layout-on-device --step save --text 'The layout is saved.' --expect-data '{"replies":3}'
   bun verify conversation turn --message 'Save the layout of the screen in the hall as evening.' --reply 'The layout is saved.'
   bun verify db query "select name from device_saved_layouts" --expect-data '{"rows":[{"name":"evening"}]}'
   ```

7. Have the model lay the screen out again in 2 regions, `note` and `garden`, and fill `garden` on a
   teal background. `note` keeps its text because the new grid keeps the name `note`, and `clock`
   goes because the new grid drops it, so no time shows.

   ```bash
   bun verify action layout-on-device --step change --text 'The layout changed.' --expect-data '{"replies":4}'
   bun verify conversation turn --message 'Change the layout of the screen in the hall.' --reply 'The layout changed.'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Water the pots' --until-text 'Dentist at 3' --get snapshot)
   [[ ! $SNAPSHOT =~ [0-9]{2}:[0-9]{2} ]]
   bun verify browser screenshot
   bun verify judge 'The screenshot shows a teal background behind the text Water the pots.'
   bun verify db query "select region from device_regions order by region" --expect-data '{"rows":[{"region":"garden"},{"region":"note"}]}'
   ```

8. Have the model restore `evening`. The screen shows "Dentist at 3" and a time, and neither "Water
   the pots", "Ripples" nor the old note "Bins go out tonight", because the minute of `pond` passed
   before the save. A save stores no content for a blank region, so `pond` comes back blank with no
   pointer.

   ```bash
   bun verify action layout-on-device --step restore --text 'The layout is back.' --expect-data '{"replies":3}'
   bun verify conversation turn --message 'Restore the evening layout of the screen in the hall.' --reply 'The layout is back.'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Dentist at 3' --until-no-text 'Water the pots' --until-no-text 'Ripples' --until-no-text 'Bins go out tonight' --get snapshot)
   [[ $SNAPSHOT =~ [0-9]{2}:[0-9]{2} ]]
   bun verify browser screenshot
   bun verify db query "select region from device_regions order by region" --expect-data '{"rows":[{"region":"clock"},{"region":"note"}]}'
   ```

9. Have the model preview the screen, then read the call's result. A render that failed still gives
   the outcome `result`, with `picture` `unavailable`, so only `model input` shows that the render
   worked.

   ```bash
   bun verify action layout-on-device --step preview --text 'The preview is back.' --expect-data '{"replies":3}'
   bun verify conversation turn --message 'Show me what the screen in the hall looks like.' --reply 'The preview is back.'
   bun verify db query "select json_extract(res.payload, '$.outcome') as outcome from records call join records res on json_extract(res.payload, '$.callID') = json_extract(call.payload, '$.callID') where call.kind = 'tool_called' and res.kind = 'tool_result' and json_extract(call.payload, '$.tool') = 'device.preview'" --expect-data '{"rows":[{"outcome":"result"}]}'
   bun verify model input --contains '\"picture\":\"shown'
   ```

10. Have the model fill `pond` with a page that shows the text of each message it gets and sends the
    message back as an event, then send the page a message. The event the page sent back woke
    nothing. The region query lists `clock`, `note` and `pond`, because the page gave `pond` a
    pointer again.

    ```bash
    bun verify action layout-on-device --step page --text 'The page is up.' --expect-data '{"replies":3}'
    bun verify conversation turn --message 'Put a page in the pond of the screen in the hall.' --reply 'The page is up.'
    bun verify browser snapshot --until-text 'Waiting'
    bun verify action layout-on-device --step message --text 'The message is sent.' --expect-data '{"replies":3}'
    bun verify conversation turn --message 'Send the page in the pond of the screen in the hall a message.' --reply 'The message is sent.'
    bun verify browser snapshot --until-text 'Got hello'
    bun verify db query "select json_extract(payload, '$.name') as name, json_extract(payload, '$.region') as region, json_extract(payload, '$.wake') as wake from records where kind = 'device.page_event'" --expect-data '{"rows":[{"name":"echo","region":"pond","wake":0}]}'
    bun verify db query "select region from device_regions order by region" --expect-data '{"rows":[{"region":"clock"},{"region":"note"},{"region":"pond"}]}'
    ```

11. Have the model ask for the package `ripple-count` 1.0.0, and approve it as the user would. The
    install runs in full: nixie reads the registry's document, the user approves the card, and the
    fetch sandbox downloads the tarball, checks its hash and unpacks it. The registry is a test site
    on a loopback address. The approval takes a passkey, which a journey cannot give, so approve
    with the action `--step approve-install`, which answers as nixie's host command does. It returns
    once the package is stored.

    ```bash
    bun verify action layout-on-device --step install --text 'The package is asked for.' --expect-data '{"replies":2}'
    bun verify conversation turn --message 'Get the ripple counter package approved for the pages.' --reply 'The package is asked for.'
    bun verify proposals --tool device.add_package --waiting pending --wait-ms 10000
    bun verify action layout-on-device --step approve-install --text 'Approved.' --expect-data '{"replies":1}'
    bun verify db query "select name, version from device_packages" --expect-data '{"rows":[{"name":"ripple-count","version":"1.0.0"}]}'
    ```

12. Have the model show a page in `pond` that loads the approved package and reads the declared
    fetch of `https://tides.test/today`, which the test site serves. nixie holds the model's
    `device.region` call, because no rule allows the host `tides.test`. The approvals page refuses
    the browser's device session, so give the user's answer with the action `--step approve`. Before
    the approve action, script the model's text for the turn that the approval starts, with
    `action script-reply`. The page loaded the package's script, which set `ripples` to 7, and read
    the declared fetch from the test site. The page sets no text colour, so its text is black on the
    black screen and the screenshot does not show it; the snapshot lists it. When the page shows
    "Failed" and a code, the fetch was refused or not ready: report the code.

    ```bash
    bun verify action layout-on-device --step package --text 'The tide page is up.' --expect-data '{"replies":3}'
    bun verify conversation turn --message 'Put the tide page in the pond of the screen in the hall.' --reply 'The tide page is up.'
    bun verify proposals --tool device.region --waiting pending --wait-ms 10000
    bun verify action script-reply --text 'Thanks, I have your answer.'
    bun verify action layout-on-device --step approve --text 'Approved.' --expect-data '{"replies":1}'
    bun verify proposals --tool device.region --waiting none --wait-ms 10000
    SNAPSHOT=$(bun verify browser snapshot --until-text 'Tide 14:05 ripples 7' --get snapshot)
    [[ $SNAPSHOT != *'Failed'* ]]
    bun verify browser screenshot
    ```

## End state

- The snapshot of step 8 shows "Dentist at 3" and a time, and no "Ripples", no "Water the pots" and
  no "Bins go out tonight".
- After step 8, `device_regions` holds 2 rows, `clock` and `note`, the regions of the restored
  layout that hold content. After step 10 it holds 3, `clock`, `note` and `pond`.
- `device_saved_layouts` holds the one row, `evening`.
- In step 9, the model's one call of `device.preview` returned a result with `picture` `shown`.
- In step 10, the page in `pond` shows "Got hello", and `records` holds one `device.page_event`
  named `echo`.
- After step 11, `device_packages` holds one row, `ripple-count`. In step 12, the page in `pond`
  shows "Tide 14:05 ripples 7".
- Take the screenshots for the reviewer, and check nothing in them except where a judge line asks.
