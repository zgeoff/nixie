# sign-in-enrol

A browser with no session opens nixie on the "Enrol this browser" form. The user gets an enrolment
code from the host command `nixie enrol-code`, types it and a device name into the form, and presses
Enrol. The page then shows the conversation, and nixie lists a session with that device name.

Run this journey first, on the browser that `bun verify up` or `bun verify attach` just started:
once the browser has a session, the form never shows. When step 2 shows the conversation in place of
the form, start a new browser: on `local`, run `bun verify up --restart`; on `preview`, which you
never stop, run `bun verify detach`, then `bun verify attach`.

Run it again after each `up --restart`, which starts a browser with no session. No other journey
needs it, because `bun verify sign-in` keeps a session that is already there.

## Journey

1. Record the next commands under this feature:

   ```bash
   bun verify use --feature sign-in-enrol
   ```

2. Open the app's start page. It shows the heading "Enrol this browser".

   ```bash
   bun verify browser goto /
   bun verify browser snapshot --until-text 'heading "Enrol this browser"'
   ```

3. Get an enrolment code, fill the form, and press Enrol. `browser type` replaces the text a field
   holds. On `local`, the code comes from `nixie enrol-code` in the target's terminal. On `preview`,
   an earlier session can hold the device name, so the journey types `hallway tablet 2`. The page
   then shows the textbox "Message", where the conversation starts, and nixie lists a session with
   that device name.

   ```bash
   DEVICE='hallway tablet'
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify terminal start enrol-code
     CODE=$(bun verify terminal wait --regex '[A-Z0-9]{5}-[A-Z0-9]{5}' --get match.text)
   else
     DEVICE='hallway tablet 2'
     CODE=$(bun verify action enrol-code --get code)
   fi
   bun verify browser type --role textbox --name 'Enrolment code' --value "$CODE"
   bun verify browser type --role textbox --name 'Device name' --value "$DEVICE"
   bun verify browser click --role button --name Enrol
   bun verify browser snapshot --until-text 'textbox "Message"' --until-no-text 'Enrol this browser'
   bun verify sessions --device "$DEVICE"
   ```

## End state

- The snapshot of step 3 shows the textbox "Message", and no "Enrol this browser" heading.
- `bun verify sessions --device` exits 0, and `data.sessions` holds a session whose `deviceName` is
  the device name you typed.
