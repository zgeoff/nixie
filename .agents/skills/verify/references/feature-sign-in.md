# sign-in

A browser with no session opens nixie on the form "Enrol this browser". The user gets an enrolment
code from the host command `nixie enrol-code`, types it and a device name into the form, and presses
Enrol. The page then shows the conversation, and nixie keeps the browser signed in on later visits.

## Sub-features

- enrol-form: the start page shows the heading "Enrol this browser", the textboxes "Enrolment code"
  and "Device name", and the button "Enrol". A wrong code leaves the form up, with an alert that
  asks for a new code.
- session: after Enrol, the page shows the textbox "Message", and `nixie sessions` on the host lists
  a session with the device name the user typed.
- kept-session: a reload or a later visit opens the conversation, with no form.

## How a user reaches it

- Open `/` in a browser with no session.
- On the host, run `nixie enrol-code` for a code. A device that shows a screen, such as a tablet on
  the wall, takes a code from `nixie enrol-code device`, as the `devices` map says.

## How to drive it

Load the start page before the browser signs in, and read the form:

```wringer
bun verify browser goto /
bun verify browser snapshot --until-text 'heading "Enrol this browser"'
```

Fill the form with a code that the host issues. The code never reaches the output or the evidence.
Then check the session that the host lists:

```wringer
bun verify enrol-code --device 'hallway tablet'
bun verify browser snapshot --until-text 'textbox "Message"'
bun verify sessions --device 'hallway tablet'
```

- `bun verify sign-in` does the same in one command for every other feature, and does nothing when
  the browser has a session.
- For the wrong-code path, run `browser reset`, open `/`, type a made-up code into "Enrolment code"
  with `browser type`, press "Enrol" with `browser click`, and read the alert with
  `browser snapshot`.

## Gotchas

- Only a browser with no session shows the form. After `up`, the browser has none until the first
  `sign-in` or `enrol-code`. Run `bun verify browser reset` to drop the session. `sign-in --reset`
  drops it and signs in again, so it never shows the form.
- The test build lists a session named `laptop` that it signed in itself. Look for your device name,
  never for the only session.
- On `preview`, an earlier check may have taken the device name `hallway tablet`, so pass another
  one with `--device`.
- The test build's clock starts in 1970, so the session's dates read 1970 on `local`.
