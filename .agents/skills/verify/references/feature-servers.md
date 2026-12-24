# servers

The user connects an outside tool server, and the assistant and its tasks then use its tools beside
nixie's own. The page is `/servers`.

## Sub-features

- servers: each server with its description, its address, how it is connected, its trouble, and its
  tools. Each tool is marked "only reads" or "changes things".
- connect with a key: "Connect a server" opens a form that takes the name, the address and a key.
  "Connect it" takes a passkey, and the tools show within moments.
- change: the same form with all but the key filled in. An empty key keeps the one that nixie has.
- disconnect: removes the server, its tools and its key after a confirmation.
- use: the assistant finds a server's tool by search. A read runs at once, and a change waits for
  the user's approval.
- changed tools: a line in the conversation names the tools that are new, changed or gone. After 10
  changed lists in a day, the page says that nixie stopped looking and when it looks again. Saving a
  change to the server makes nixie look at once.
- sign in: a form with a client ID, the return address to register, and "Sign in". Can't be driven
  past the form: a sign-in site needs https, and the test build has no stand-in for one.

## How a user reaches it

- Open "Servers" in the main navigation.

## How to drive it

Read the address and the key of the harness's own stand-in server from `tool-server`. Fill in the
form with them by the refs of the snapshot, with the name `greenhouse`. When nixie holds no passkey,
"Connect it" opens a dialog. Press "Add a passkey" in it.

```wringer
bun verify action tool-server
bun verify browser goto /servers
bun verify browser snapshot --until-text 'Connect a server'
bun verify browser click --role button --name 'Connect it'
```

To use a tool, queue a reply that calls it, and send a message. `read_beds` and `draw_plan` only
read, and `draw_plan` answers with a picture. `water_bed` waits for approval. It takes `bed` and
`flood`, and its form allows other arguments, which nixie refuses. Queue another reply for the turn
that the approval starts, then approve the call on "Approvals":

```wringer
bun verify action script-reply --text Watered. --server-tool '{"server":"greenhouse","tool":"water_bed"}'
bun verify proposals --tool greenhouse.water_bed
```

Change the server's tools, and read the line in the conversation. Then make the server refuse every
request with `--state off`, move the clock again, reload `/servers`, and read the trouble and the
next try:

```wringer
bun verify action tool-server --state changed
bun verify action advance-clock --minutes 61
```

To see nixie stop looking, switch between `--state changed` and `--state on` 9 times, and move the
clock 61 minutes after each.

## Gotchas

- Move the clock after each `tool-server --state`, because nixie lists the tools again only when
  work starts or an hour passed.
- Reload the page to see the first 2 failures in a row. An open page shows the third by itself.
- Only the scripted model can call a tool by `script-reply`.
