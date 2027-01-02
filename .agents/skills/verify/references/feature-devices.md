# devices

The user sees every browser that is signed in to nixie and signs any of them out. On a page of its
own, the user sees every passkey, adds one and removes one.

## Sub-features

- browsers: press "Sign out this browser" on the first row. Check the count of unsent messages when
  shown. Press Escape to stay signed in. Before signing out another browser, check which sessions
  might end with it.
- signed-out-page: after the user signs a browser out from another one, the signed-out browser shows
  the enrolment form. Can't be driven: the harness has one browser, which holds one session at a
  time.
- passkeys: check the active passkeys. Expand "Removed passkeys" to see past ones. If a locked item
  needs a passkey, check which item prevents removal.
- second-passkey: the user adds one more passkey. Can't be driven: a tab's virtual authenticator
  refuses to make a second one for nixie.
- replace-the-others: with ten passkeys, or once nixie's address changed, the user is warned in a
  dialog that adding one removes every other one. Can't be driven: a tab's virtual authenticator
  refuses to make a second passkey for nixie.
- automatic-lock: the user sets when the browser in use locks itself. It shows once nixie holds a
  passkey, and the [lock map](feature-lock.md) drives it.
- host-commands: with nobody signed in, the user lists and changes the same things with
  `nixie sessions`, `nixie session-label` and `nixie passkeys`. The user can rename a browser only
  on the host. `nixie enrol-code screen` prints a code that signs in a wall screen.

## How a user reaches it

- In Tinker, open "Devices" or "Passkeys". From "Passkeys", follow "Auto-lock" and check the setting
  on "This browser".
- Run one of the commands on the host.

## How to drive it

To put a second browser on the list, sign in again under another name. The first browser stays
signed in. Then sign out the first browser.

```wringer
bun verify sign-in --reset --device 'garden phone'
bun verify browser goto /devices
bun verify browser click --role button --name 'Sign out hallway tablet'
bun verify browser press Escape
bun verify browser snapshot --until-text 'button "Sign out hallway tablet"'
bun verify browser click --role button --name 'Sign out hallway tablet'
bun verify browser click --role button --name 'Sign it out'
```

- To run a host command, take `cli` and `db` from `data.endpoints` of `bun verify status`, and run
  `bun verify exec -- env NIXIE_DATA_PATH=<db> bun <cli> sessions`. To sign a wall screen in, run
  `enrol-code screen` the same way, and type its code as the [screens map](feature-screens.md) says.
- To add the first passkey, open `/passkeys` and press "Add a passkey". Press "Add a passkey" in the
  dialog. If it asks for a code, get one with `enrol-code` on the host.
- To check a refused code, press "Add a passkey" again once the page lists a passkey. Use
  `browser type` to enter a made-up code in "Code from nixie enrol-code". Press "Add a passkey" in
  the dialog by its ref, and check the error.
- To cancel removal, press "Remove" beside a passkey. Choose "Keep it". Check that the passkey stays
  under "Active".
- To remove the passkey, press "Remove" again. Press "Remove the passkey". The test browser taps for
  you. Open "Removed passkeys" to find the name.

## Gotchas

- On Devices, look for the harness's session under `verify harness`. If you sign out the harness or
  its session expires after a long clock jump, the harness enrols again on the next `UNAUTHORIZED`
  response and retries the request once. A background request can bring the entry back before you
  run `bun verify proposals`.
- After 30 days of inactivity, the browser's session can expire too. If the enrolment form appears,
  run `bun verify sign-in`. Check device names before signing one out. On Devices, you may find
  active sessions for the harness and earlier test browsers.
