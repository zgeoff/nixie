# device-in-browser

- [Journey](#journey): from a signed-in browser, open the device page in a second tab, see the
  browser's own device full screen with no registration, and have the model show a photo.
- [End state](#end-state): what the second tab, the chat tab, the device row and the session show.

Every signed-in browser is a client device from its enrolment, so the device page, `/device`, asks
for no name and no code. It shows that device full screen, with the screen on.

Run this journey on `local` only, before `device-screen`. It needs the scripted model and the
`show-on-device` action, which the harness that runs nixie on `local` serves. On `preview`, list the
feature as not verified, and run no `bun verify done`.

This journey leaves the browser with a session, so run `bun verify up --restart` before
`device-screen`, which needs a browser with no session.

## Journey

1. Sign the browser in as `hallway tablet`. Queue a model reply with a link to the device page, then
   send the message that gets it. A link in a reply opens in a new tab:

   ```bash
   bun verify use --feature device-in-browser
   bun verify sign-in --device 'hallway tablet'
   bun verify action script-reply --text 'Open [the device page](/device) in a new tab.'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Where is the device page?'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Where is the device page?' --reply 'Open [the device page](/device) in a new tab.'
   ```

2. Open the link, which makes the second tab, and read the page. `browser tabs` lists 2 tabs, and
   tab 1 is the page `/device`. The screen is on and shows nothing yet, so its page holds no text at
   all: the snapshot holds none of the texts of the page's other states, such as the heading "Use
   this browser as a device", the enrol form, "Starting device mode", the heading "Device mode" with
   its "Switch on screen" button, or an alert. It holds no "Switch off screen" or "Full screen"
   button either, because the page hides them until a touch. Only the screenshot tells the black
   screen from a blank page.

   ```bash
   bun verify browser click --role link --name 'the device page'
   TAB_URL=$(bun verify browser tabs --expect-data '{"tabs":[{"index":0,"active":true},{"index":1,"active":false}]}' --get 'tabs[1].url')
   [[ $TAB_URL == */device ]]
   bun verify browser tab 1
   bun verify browser snapshot --until-url '/device' --until-no-text 'Use this browser as a device' --until-no-text 'Enrol this browser' --until-no-text 'Device mode' --until-no-text 'Enrolment code' --until-no-text 'Switch on screen' --until-no-text 'Switch off screen' --until-no-text 'Full screen' --until-no-text 'alert'
   bun verify browser screenshot
   bun verify judge 'The screenshot shows a black screen with no text, form or error on it.'
   ```

3. Read the `devices` table and the sessions. One `devices` row, "hallway tablet", is of kind
   `client` and has the screen on.

   ```bash
   bun verify db query "select name, device_kind, json_extract(capabilities, '$.screen') as screen_on from devices where name = 'hallway tablet'" --expect-data '{"rows":[{"name":"hallway tablet","device_kind":"client","screen_on":1}]}'
   bun verify sessions --device 'hallway tablet'
   ```

4. Have the model show a photo on the browser's device, as `device-screen` does for a device that
   enrolled with a code. The harness's own session is a client device too, so name the device. A
   shown photo proves the device is online, because the model reaches a device only while a page of
   its browser holds a stream:

   ```bash
   REPLIES=$(bun verify action show-on-device --device 'hallway tablet' --fit whole --text 'The hallway tablet shows the photo.' --get replies)
   [[ $REPLIES -gt 0 ]]
   bun verify conversation turn --message 'Show this photo on the screen in the hall.' --reply 'The hallway tablet shows the photo.'
   bun verify browser snapshot --until-text 'img "Picture"'
   bun verify db query "select typeof(shown_sequence) = 'integer' as shown from devices where name = 'hallway tablet'" --expect-data '{"rows":[{"shown":1}]}'
   ```

5. Go back to the chat tab, which is tab 0 in `browser tabs`, and send another message:

   ```bash
   bun verify action script-reply --text 'The chat tab still works.'
   bun verify browser tab 0
   bun verify browser type --role textbox --name Message --value 'Still there?'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Still there?' --reply 'The chat tab still works.'
   bun verify browser snapshot --until-text 'The chat tab still works.'
   ```

## End state

- The second tab never showed a registration or an enrolment form, and then showed the screen with
  the photo.
- One `devices` row, "hallway tablet", of kind `client`, has the screen on and a number in
  `shown_sequence`.
- The session `hallway tablet` is still listed, and the chat tab sent a message after the device
  page opened.
