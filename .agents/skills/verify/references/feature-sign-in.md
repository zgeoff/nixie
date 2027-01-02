# sign-in

A browser with no session opens nixie on the form "Enrol this browser", except on a preview, which
signs the browser in. The user gets an enrolment code from the host command `nixie enrol-code`,
types it and a device name into the form, and presses Enrol. On the first visit, the user chooses
whether to allow notifications and microphone access, then presses "Continue" to open the
conversation.

- [Sub-features](#sub-features)
- [How a user reaches it](#how-a-user-reaches-it)
- [How to drive it](#how-to-drive-it)
- [Gotchas](#gotchas)

## Sub-features

- enrol-form: the start page shows the heading "Enrol this browser", the textboxes "Enrolment code"
  and "Device name", and the button "Enrol". A wrong code leaves the form up, with an alert that
  asks for a new code.
- After "Continue", the user can type in "Message" and find the device by name on the Devices page.
- kept-session: when the user reloads the page or returns later, nixie opens the conversation, also
  after nixie itself stopped and started again.
- If the browser can't reach nixie to check its session, the browser keeps trying. Press "Try now"
  to retry sooner. The preview can't simulate a lost connection.
- When you return from signing in to a service, nixie finishes the sign-in and opens the page you
  came from. If nixie couldn't reach the service, press "Try again".
- passkey: after enrolment or when an action needs a passkey, press "Add a passkey" or "Not now".
  The user can also add one on the Passkeys page. If "Passkey added" offers a next step, follow it
  or press "Later".
- sign-out: press "Sign out" and confirm with "Sign out now". If messages might still be waiting,
  check how many copies you would remove. The button then reads "Sign out and remove them", or "it"
  for one copy. Press "Stay signed in" or Escape to keep them.

## How a user reaches it

- Open `/` in a browser with no session.
- On the host, run `nixie enrol-code` for a code.
- Open "Session controls" on any page and press "Sign out".
- After you sign in to a service, the browser returns to `/sign-in/finish`.

## How to drive it

On a preview, the browser signs in automatically. Open `/sign-in/finish` without a service return.
Check that nixie takes you straight to the conversation. Use the local test build to check the
enrolment form.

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

On a fresh local install, the harness adds, uses and revokes a passkey to connect a tool server. The
Passkeys page can list that removed key beside "You have no active passkeys." You can test what
happens when no live key remains. You can't test an install that never had a passkey.

Before adding a passkey, record the last event sequence number.

```wringer
bun verify db query "select coalesce(max(seq), 0) as baseline from events_log"
```

On `/passkeys`, [add a passkey](feature-devices.md) with a code from the host. Lock the browser and
open it again. Replace `<baseline>` with the number you recorded.

```wringer
bun verify browser click --role button --name 'Session controls'
bun verify browser click --role button --name 'Lock now'
bun verify browser click --role button --name 'Open with your passkey'
bun verify browser snapshot --until-text 'button "Session controls"'
bun verify db query "select seq, kind, subject_id from events_log where seq > <baseline> and kind like 'devices.passkey-%' order by seq"
```

Expect `devices.passkey-added` followed by `devices.passkey-used` for the same `subject_id`.

Sign out and check that you see the form again and the device has left the list.

```wringer
bun verify browser click --role button --name 'Session controls'
bun verify browser click --role button --name 'Sign out'
bun verify browser click --role button --name 'Sign out now'
bun verify browser snapshot --until-text 'heading "Enrol this browser"'
bun verify http request --method POST --path /control/devices
```

## Gotchas

- `sign-in` and `enrol-code` press "Not now" on the offer of a passkey and "Continue" on the
  permissions page without changing either switch.
- Leave each passkey sheet alone, because the browser holds passkeys in software and accepts each
  sheet by itself.
- One tap covers most presses of the next 10 minutes. Run `action advance-clock --minutes 11` to
  make the next press take a tap.
- Each tab holds its own passkeys, and loses them on `browser reset`, on `sign-in --reset` and when
  a command runs past its deadline. nixie still counts them, so the next tap fails. Run
  `up --restart` to start with no live passkeys.
- Use `local` to [add the first live passkey](feature-devices.md) with a code from the host. On
  `preview`, nixie signs in the browser before the page loads, which skips the enrol form and its
  automatic passkey offer.
- Only a browser with no session shows the form. After `up`, the browser has none until the first
  `sign-in` or `enrol-code`. Run `bun verify browser reset` to drop the session. `sign-in --reset`
  drops it and signs in again, so it never shows the form.
- The harness signs in too, as a device named `verify harness`, so find yours by its device name.
- Check the enrolment form on `local`. A preview signs in each browser that opens a page. On a
  preview, the form appears only between confirming sign-out and loading the next page.
