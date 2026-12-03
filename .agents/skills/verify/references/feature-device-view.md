# device-view

- [Journey](#journey): from a signed-in browser, open the Device view from the menu, have the model
  show a photo while the chat shows, then open the Device view again.
- [End state](#end-state): what the Device view, the chat and the device row show.

The Device view is a page of the app, opened by hand from the menu as the Computer page is. It draws
the browser's own device at the size of the page's content area. The app shows no pop-up, badge or
notice when the assistant puts something on the device, so the photo appears only when the user
opens the page.

Run this journey on `local` only, after [device-in-browser](feature-device-in-browser.md). It needs
the scripted model and the `show-on-device` action, which the harness that runs nixie on `local`
serves. On `preview`, list the feature as not verified, and run no `bun verify done`.

When device-in-browser ran before, run `bun verify up --restart` and `bun verify doctor` first. The
journey signs in as `hallway tablet`.

## Journey

1. Sign the browser in, and open the Device view from the menu. The page holds the region "Device
   view", and no image, no alert and no dialog.

   ```bash
   bun verify use --feature device-view
   bun verify sign-in --device 'hallway tablet'
   bun verify browser goto /
   bun verify browser click --role link --name 'Device view'
   bun verify browser snapshot --until-text 'region "Device view"' --until-no-text 'img' --until-no-text 'alert' --until-no-text 'dialog'
   ```

2. Go back to the chat, and have the model show a photo. The page shows no notice of the photo, so
   the snapshot holds the reply and no dialog, no alert and no region "Device view".

   ```bash
   bun verify browser click --role link --name Conversation
   REPLIES=$(bun verify action show-on-device --device 'hallway tablet' --fit whole --text 'The hallway tablet shows the photo.' --get replies)
   [[ $REPLIES -gt 0 ]]
   bun verify conversation turn --message 'Show this photo on the screen in the hall.' --reply 'The hallway tablet shows the photo.'
   bun verify browser snapshot --until-text 'The hallway tablet shows the photo.' --until-no-text 'dialog' --until-no-text 'alert' --until-no-text 'region "Device view"'
   ```

3. Open the Device view again. The region "Device view" holds an image named "Picture", and the
   device row holds a number in `shown_sequence`.

   ```bash
   bun verify browser click --role link --name 'Device view'
   bun verify browser snapshot --until-text 'region "Device view"' --until-text 'img "Picture"'
   bun verify judge 'The image named Picture sits inside the region Device view.'
   bun verify db query "select name, device_kind, typeof(shown_sequence) = 'integer' as shown from devices where name = 'hallway tablet'" --expect-data '{"rows":[{"name":"hallway tablet","device_kind":"client","shown":1}]}'
   ```

## End state

- The Device view opened from the menu, and showed the photo only after the user opened it again.
- The chat showed no notice of the photo while the photo arrived.
- One `devices` row, "hallway tablet", of kind `client`, holds the photo as what it shows.
