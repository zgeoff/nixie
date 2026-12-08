# devices

A device is a browser that the assistant can show things on. Every signed-in browser is a client
device from its enrolment, and a browser can also enrol as a device on its own with a device code.
The device page shows the device full screen, and the Device view draws the browser's own device
inside the app. The app shows no pop-up or badge when the assistant puts something on the device, so
the user sees it on the next open.

## Sub-features

- device-page: `/device` in a signed-in browser shows that browser's device full screen, with no
  name and no code. In a browser with no session, it shows "Enrol this browser", with "Enrolment
  code" and "Device name".
- device-mode: after a device enrolment, the page shows "Device mode", with "Switch on screen" or
  "Switch off screen", "Full screen" and "Sign out". With the screen off, it says "The screen of
  this device is off, so the assistant cannot show anything on it."
- show: `device.show` puts a picture on a device whose screen is on, as `img "Picture"`, and nixie
  records what the device shows.
- device-view: "Device view" in the main navigation draws the browser's own device at the size of
  the content area. During a call, it shows the call bar too.

## How a user reaches it

- Open "Device view" in the main navigation, or open `/device` in a tab.
- On a new screen, open `/device`, and enrol it with a code from `nixie enrol-code device` on the
  host.

## How to drive it

From a signed-in browser, whose device is `hallway tablet`, read the devices, have the model show a
photo, and open the Device view:

```wringer
bun verify db query "select name, device_kind, json_extract(capabilities, '$.screen') as screen_on from devices"
bun verify action show-on-device --device 'hallway tablet' --fit whole --text 'The hallway tablet shows the photo.'
bun verify db query "select name, typeof(shown_sequence) = 'integer' as shown from devices"
bun verify browser goto /
bun verify browser click --role link --name 'Device view'
```

For an enrolled device, run `up --restart`, and enrol from the device page before any sign-in:

```wringer
bun verify browser goto /device
bun verify enrol-code --kind device --device 'hall display'
bun verify browser click --role button --name 'Switch on screen'
```

## Gotchas

- `show-on-device` sends the user's message and queues the turn. Pass `--device` to aim at a device
  other than the first one enrolled with a code.
- The harness's own session is a client device, `laptop`, that comes first in the list.
- Enrolling a device replaces the browser's session. Run `up --restart` before any check that needs
  the signed-in browser.
