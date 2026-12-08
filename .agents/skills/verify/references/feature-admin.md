# admin

The admin page holds the controls that correct nixie's own state: keys for model profiles, a switch
for each connection, and links to the pages that correct state in place. It also reads the health of
the model gateway, of each ChatGPT plan login and of the backups. Reading asks for no passkey. Each
control that changes something does, so a nixie with no passkey refuses the change and keeps its
state.

## Sub-features

- health: the region "Health" lists "Model gateway", "ChatGPT plan logins" and "Backup", each with
  its state, such as "Answering, and no route is at its limit." and "Off: this nixie keeps no
  backups.".
- model-keys: the region "Model keys" lists each model profile that names a stored key, or "No model
  profile names a stored key.".
- connections: the region "Connections" lists each connected account with its state and the button
  "Turn off <account>", or "No account is connected.".
- correct-in-place: the region "Pages that correct state in place" links "Spending", "Proposals" and
  "Mandates".
- passkey: with no passkey set up, a control shows the alert "No passkey is set up yet, so add the
  first one with a code from nixie passkey-code.", and the state stays.

## How a user reaches it

- Open "Admin" in the main navigation.

## How to drive it

Read the page:

```wringer
bun verify browser goto /admin
```

For a connection switch, connect the fake Google account as the `google-connections` map says, then
press the switch, and check the refusal and that the connection stays on:

```wringer
bun verify browser goto /admin
bun verify browser click --role button --name 'Turn off verify@example.test'
bun verify browser snapshot --until-text 'No passkey is set up yet'
bun verify db query "select binding, status, turned_off_at is null as is_on from connections"
```

## Gotchas

- A change needs a passkey tap, which `bun verify` can't give. Say in `--not-reached` of `done`
  which changes you couldn't drive.
- The local test build has no model gateway and no backup, so the health rows show their idle
  states.
