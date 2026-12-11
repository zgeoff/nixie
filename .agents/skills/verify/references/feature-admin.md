# admin

The admin page holds the controls that correct nixie's own state: keys for model profiles, a switch
for each connection, and links to the pages that correct state in place. It also reads the health of
the model gateway, of each plan login and of the backups. Reading the page needs no passkey. Storing
a model key and turning a connection on need one, so a nixie with no passkey refuses the change and
keeps its state. Turning a connection off needs none.

## Sub-features

- health: the region "Health" lists "Model gateway", "Plan logins" and "Backup", each with its
  state.
- model-keys: the region "Model keys" lists each model profile that names a stored key, or says
  there is none.
- connections: when the Google feature is on, the region "Connections" lists each connected account
  with its state and the button "Turn off <account>", or "Turn on <account>" for one that is off, or
  says there is none.
- correct-in-place: the region "Pages that correct state in place" links "Proposals" and "Mandates",
  and "Spending" too when the spend feature is on.
- passkey: with no passkey set up, storing a key or turning a connection on shows an alert that asks
  for the first passkey, and the state stays.

## How a user reaches it

- Open "Admin" in the main navigation.

## How to drive it

Read the page:

```wringer
bun verify browser goto /admin
```

For a connection switch, connect the account with `action connect-google`, then press the switch.
Read that the connection is off, which takes no passkey:

```wringer
bun verify action connect-google
bun verify browser goto /admin
bun verify browser click --role button --name 'Turn off verify@example.test'
bun verify browser snapshot
bun verify db query "select binding, status, turned_off_at is null as is_on from connections"
```

Press "Turn on <account>" and read that the connection stays off: the action registered a passkey,
so the page asks for a tap that `bun verify` can't give. Name the step in `--not-reached`. To read
the alert that asks for the first passkey, store a model key after `up --restart`, before you run
`connect-google`.

## Gotchas

- Storing a key and turning a connection on need a passkey tap, which `bun verify` can't give. Say
  in `--not-reached` of `done` which changes you couldn't drive.
- The local test build has no backup, and no model gateway unless the run started with
  `NIXIE_VERIFY_SPEND=1`, so those health rows show their idle states.
- On `local`, the "Spending" link shows only on a run started with `NIXIE_VERIFY_SPEND=1`, and the
  "Connections" region is gone on a run started with `NIXIE_VERIFY_NO_GOOGLE=1`.
