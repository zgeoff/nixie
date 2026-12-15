# devices

A device is a browser that the assistant can show things on. Every signed-in browser is a client
device from its enrolment, and a browser can also enrol as a device on its own with a device code.
The device page shows the device full screen, and the Device view draws the browser's own device
inside the app. The app shows no pop-up or badge when the assistant puts something on the device, so
the user sees it only the next time they open the device.

## Sub-features

- device-page: `/device` in a signed-in browser shows that browser's device full screen, with no
  name and no code. In a browser with no session, it shows the enrol form of the
  [sign-in map](feature-sign-in.md).
- device-mode: after a device enrolment, the page shows "Device mode", with "Switch on screen" or
  "Switch off screen", "Full screen" and "Sign out". When the screen is off, the user sees a message
  that the assistant can't show anything on the screen.
- show: `device.show` puts a picture on a device whose screen is on, and nixie records what the
  device shows.
- device-view: "Device view" in the main navigation draws the browser's own device at the size of
  the content area. During a call, it shows the call bar too.
- devices: in "Devices", the user can get a code or remove another device, even after its session
  expires. The user sees "This browser" beside the current device, with no button to remove it.
- widgets: the user can expand a widget in "Devices" to check its revision, instance inputs,
  placements and source files. A file opens as plain text.

## How a user reaches it

- Open "Device view" in the main navigation, or open `/device` in a tab.
- Open "Devices" in the main navigation to add or remove a device.
- On a new screen, open `/device`, and enrol it with a code from `nixie enrol-code device` on the
  host.

## How to drive it

Use a signed-in browser whose device is `hallway tablet`. Check the list of devices. Ask the model
to show a photo, then open "Device view".

```wringer
bun verify db query "select name, device_kind, json_extract(capabilities, '$.screen') as screen_on from devices"
bun verify action show-on-device --device 'hallway tablet' --fit whole --text 'The hallway tablet shows the photo.'
bun verify db query "select name, typeof(shown_sequence) = 'integer' as shown from devices"
bun verify browser goto /
bun verify browser click --role link --name 'Device view'
```

Run `up --restart` and enrol from the device page before you sign in.

```wringer
bun verify browser goto /device
bun verify enrol-code --kind device --device 'hall display'
bun verify browser click --role button --name 'Switch on screen'
```

To remove the hall display, reset the browser after enrolment and sign in as another device. Check
that the confirmation warns about saved layouts. After you confirm, check that the hall display is
gone and the other devices remain.

```wringer
bun verify browser reset
bun verify browser goto /
bun verify enrol-code --device 'desk browser'
bun verify browser click --role link --name Devices
bun verify browser click --role button --name 'Remove hall display'
bun verify browser snapshot
bun verify browser click --role button --name 'Confirm removal'
bun verify db query "select name from devices"
```

To check a widget, publish it and then edit a file without publishing again. In "Devices", open the
widget and the file. Choose "View draft" and reopen the file. Compare the two versions and check
that the published revision in the database stayed the same.

```wringer
bun verify browser goto /add-device
bun verify browser snapshot
bun verify db query "select widget_id, draft, published from device_widgets"
```

## Gotchas

- `show-on-device` sends the user's message and queues the turn. Pass `--device` to aim at a device
  other than the first one enrolled with a code.
- Enrolling a device replaces the browser's session. To keep the device while you sign in again,
  reset the browser and enrol with a browser code. Restarting the local app clears the test data.
