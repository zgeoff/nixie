# devices

The user sees every browser that is signed in to nixie, and every passkey, and changes them.

## Sub-features

- browsers: each browser with its name, when it was last used, whether it is locked, and which
  browser signed it in. The user renames any of them, and signs out any but the one in use.
- code: the user makes a code that signs one more browser in.
- passkeys: the user adds a passkey, and removes one with a tap.
- second-passkey: the user adds one more passkey. Can't be driven: a tab's virtual authenticator
  refuses to make a second one for nixie.
- automatic-lock: the user sets when the browser in use locks itself.
- host-commands: `nixie sessions`, `nixie session-label` and `nixie passkeys` list and change the
  same things with nobody signed in.

## How a user reaches it

- Open "Devices" in the main navigation.
- Run one of the commands on the host.

## How to drive it

The harness holds a session of its own, which the page lists as `verify harness`. Sign it out to see
the page name what ended:

```wringer
bun verify browser goto /devices
bun verify browser click --role button --name 'Sign out verify harness'
bun verify browser click --role button --name 'Sign it out'
```

- To sign one more browser in, press "Sign in another browser", and read the code in the page. Run
  `browser reset`, open `/`, and type the code into the form. The browser you reset stays in the
  list, because it never signed out.
- To add a passkey, press "Add a passkey". The dialog has a button with the same name, so press that
  one by its ref. When the dialog has a field for a code, type one from `nixie enrol-code`.
- To run a host command, take `cli` and `db` from `data.endpoints` of `bun verify status`, and run
  `bun verify exec -- env NIXIE_DATA_PATH=<db> bun <cli> sessions`.

## Gotchas

- The snapshot after "Sign in another browser" holds the code in clear text. On `preview`, use the
  code before you publish.
- The control API and `proposals` stop working once you sign out `verify harness`. Run
  `up --restart` before you check another feature.
