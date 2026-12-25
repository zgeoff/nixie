# servers

The user connects an outside tool server, and the assistant and its tasks then use its tools beside
nixie's own. The page is `/servers`.

## Sub-features

- servers: each server with its description, its address, how it is connected, its trouble, and its
  tools. Each tool is marked "only reads" or "changes things".
- connect: "Connect a server" opens a form that takes the name, the address, a client ID and scopes,
  and shows the return address to register. "Connect it" takes a passkey, and the server then needs
  you to sign in. A name that a disconnected server had at another address is refused.
- change: the same form filled in. A new address, range or client ends the sign-in, and so does
  taking a scope away.
- disconnect: removes the server, its tools and its sign-in after a confirmation.
- use: the assistant finds a server's tool by search. A read runs at once, and a change waits for
  the user's approval.
- changed tools: a line in the conversation names the tools that are new, changed or gone. After 10
  changed lists in a day, the page says that nixie stopped looking and when it looks again. Saving a
  change to the server makes nixie look at once.
- sign in: "Sign in", or "Sign in again", opens the server's sign-in site. Drive it only as far as
  the button, because the browser trusts no sign-in site of the test build.

## How a user reaches it

- Open "Servers" in the main navigation.

## How to drive it

On a fresh start, nixie is already signed in to the harness's own stand-in server, under the name
`greenhouse`. `tool-server` gives its address.

```wringer
bun verify browser goto /servers
bun verify browser snapshot --until-text water_bed
```

To connect another server, press "Connect a server", and fill in the form by the refs of the
snapshot with any https address. When nixie holds no passkey, "Connect it" opens a dialog. Press
"Add a passkey" in it. The new row says "Needs you to sign in", and lists no tools.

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
