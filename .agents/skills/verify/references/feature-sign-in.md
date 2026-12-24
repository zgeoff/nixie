# sign-in

A browser with no session opens nixie on the form "Enrol this browser", except on a preview, which
signs the browser in. The user gets an enrolment code from the host command `nixie enrol-code`,
types it and a device name into the form, and presses Enrol. The page then shows the conversation,
and nixie keeps the browser signed in on later visits.

## Sub-features

- enrol-form: the start page shows the heading "Enrol this browser", the textboxes "Enrolment code"
  and "Device name", and the button "Enrol". A wrong code leaves the form up, with an alert that
  asks for a new code.
- session: after Enrol, the page shows the textbox "Message", and nixie lists a device with the name
  the user typed.
- kept-session: when the user reloads the page or returns later, nixie opens the conversation, also
  after nixie itself stopped and started again.
- passkey: the user adds a passkey right after Enrol, on the Devices page, or at the first press
  that needs one, and nixie asks for it again before later ones.
- sign-out: "Sign out" in the header ends the session, and the form comes back.

## How a user reaches it

- Open `/` in a browser with no session.
- On the host, run `nixie enrol-code` for a code.
- Press "Sign out" on any page.

## How to drive it

Load the start page before the browser signs in, and read the form:

```wringer
bun verify browser goto /
bun verify browser snapshot --until-text 'heading "Enrol this browser"'
```

Fill the form with a code that the host issues. The code never reaches the output or the evidence.
Then find your device name among the devices that nixie lists:

```wringer
bun verify enrol-code --device 'hallway tablet'
bun verify browser snapshot --until-text 'textbox "Message"'
bun verify http request --method POST --path /control/devices
```

- For every other feature, run `bun verify sign-in`. It does the same in one command, and does
  nothing when the browser has a session.
- For the wrong-code path, run `browser reset`, open `/`, type a made-up code into "Enrolment code"
  with `browser type`, press "Enrol" with `browser click`, and read the alert with
  `browser snapshot`.

To check that the session is kept, run `browser goto /` again, and read the textbox "Message". Then
end nixie, and open the page once more. nixie is the `run-fault-nixie.js start` process whose
working directory holds the file in `data.endpoints.db` of `bun verify status`. End it with
`kill -9`, and the harness starts it again on the same data.

To add a passkey, open `/devices` and press "Add a passkey", then press the button of the same name
in the dialog by its ref. Lock the browser and open it again. Read the passkey and each tap in the
log:

```wringer
bun verify browser click --role button --name 'Lock now'
bun verify browser click --role button --name 'Open with your passkey'
bun verify db query "select seq, kind from events_log where kind like 'devices.passkey-%' order by seq"
```

Sign out, and read that the form is back and the device has left the list:

```wringer
bun verify browser click --role button --name 'Sign out'
bun verify browser snapshot --until-text 'heading "Enrol this browser"'
bun verify http request --method POST --path /control/devices
```

## Gotchas

- `sign-in` and `enrol-code` press "Not now" on the offer of a passkey.
- Leave each passkey sheet alone, because the browser holds passkeys in software and accepts each
  sheet by itself. Only the Devices page opens the dialog "Add a passkey" while nixie holds one.
- One tap covers most presses of the next 10 minutes. Run `action advance-clock --minutes 11` to
  make the next press take a tap.
- Each tab holds its own passkeys, and loses them on `browser reset`, on `sign-in --reset` and when
  a command runs past its deadline. nixie still counts them, so the next tap fails. Run
  `up --restart` to start with none.
- You can add a passkey on `preview` too. When the dialog "Add a passkey" never opens there and
  nixie holds no passkey, the preview runs an old build that can't take one. Push a new commit, and
  open its build as [the preview setup](preview-setup.md) says.
- Only a browser with no session shows the form. After `up`, the browser has none until the first
  `sign-in` or `enrol-code`. Run `bun verify browser reset` to drop the session. `sign-in --reset`
  drops it and signs in again, so it never shows the form.
- The harness signs in too, as a device named `verify harness`, so find yours by its device name.
- Check this feature on `local`. A preview signs in each browser that opens a page, so you see the
  form there only between pressing "Sign out" and loading the next page.
