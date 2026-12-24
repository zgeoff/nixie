# servers

The user connects an outside tool server, and the assistant and its tasks then use its tools beside
nixie's own. The page is `/servers`.

## Sub-features

- servers: each server with its description, its address, how it is connected, its trouble, and its
  tools. Each tool says "only reads" or "changes things".
- connect with a key: "Connect a server" opens a form that takes the name, the address and a key.
  "Connect" takes a passkey, and the tools show within moments.
- change: the same form with all but the key filled in. An empty key keeps the one that nixie has.
- disconnect: removes the server, its tools and its key after a confirmation.
- use: the assistant finds a server's tool by search. A read runs at once, and a change waits for
  the user's approval.
- changed tools: a line in the conversation names the tools that are new, changed or gone.
- sign in: a form with a client ID, the return address to register, and "Sign in". Can't be driven
  past the form: a sign-in site needs https, and the test build has no stand-in for one.

## How a user reaches it

- Open "Servers" in the main navigation.

## How to drive it

`tool-server` gives the address and the key of a stand-in server that the harness runs. Add a
passkey first, as the [sign-in map](feature-sign-in.md) says, because "Connect" takes one:

```wringer
bun verify action tool-server
bun verify browser goto /servers
bun verify browser snapshot --until-text 'Connect a server'
bun verify action script-reply --text Watered. --server-tool '{"server":"greenhouse","tool":"water_bed"}'
bun verify proposals --tool greenhouse.water_bed
bun verify action tool-server --state changed
bun verify action advance-clock --minutes 60
```

Fill in the form by the refs of the snapshot, with the name `greenhouse`, and press "Connect". Then
queue the reply, send a message, and approve the call on its card. After `--state changed`, move the
clock, and read the line in the conversation. After `--state off`, move it again, and read the
trouble and the next try on the page.

## Gotchas

- nixie lists the tools again at most once a minute, and only when work starts or an hour passed. So
  a state of `tool-server` shows nowhere until the clock moves.
- Only the scripted model can call a tool by `script-reply`.
