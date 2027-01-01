# servers

The user connects an outside tool server, and the assistant then uses its tools beside nixie's own.
The page is `/servers`.

## Sub-features

- servers: read each server's address, connection method, requested scopes and any trouble. Expand
  the tool count to see which tools only read, which can make changes and which are unavailable.
- connect: enter a name and address. Choose "Use a key" for a bearer key. Switching to "Sign in with
  OAuth" clears the key. For OAuth, register the return address shown in the form and enter the
  client ID and scopes. Sign in after tapping your passkey. Plain HTTP works on a private network.
  nixie refuses addresses on its own machine, even those listed in `NIXIE_LOCAL_ORIGINS`.
- change: the same form filled in. A new address, range or client ends the sign-in, and so does
  taking a scope away. When the user had signed in before, the row then says that the sign-in ended.
- disconnect: removes the server, its tools and its sign-in after a confirmation.
- use: the assistant finds a server's tool by search. A read runs at once, and a change waits for
  the user's approval.
- changed tools: a line in the conversation names the tools that are new, changed or gone. When a
  tool changes while a call of it waits, nixie asks once more after the user approves the call, and
  the second card says what the tool does now.
- answer with mismatched data: if a tool's structured data fails its output schema, the assistant
  still gets any usable text. An unusable reply from a tool that changes things can raise a "Did it
  happen?" card.
- sign in: "Sign in", or "Sign in again" once the user has signed in to that server before, opens
  the server's sign-in site. Drive it only as far as the button, because the browser trusts no
  sign-in site of the test build.

## How a user reaches it

- Open "Tinker", then "Servers" under "Connections". The form opens when the list is empty.

## How to drive it

On a fresh local build, nixie is already signed in to the test server `greenhouse`. `tool-server`
gives its address.

```wringer
bun verify browser goto /servers
bun verify browser snapshot --until-text water_bed
```

To connect another server, press "Connect a server", and fill in the form by the refs of the
snapshot with an https address on another host. When nixie holds no passkey, "Connect it" opens a
dialog. Press "Add a passkey" in it. The new row says "Needs you to sign in", and lists no tools.

On `local`, start with `NIXIE_VERIFY_CODE=1` to run the disposable private HTTP server in Docker.
Run `bun verify action tool-server` and copy `privateURL`. Choose a different server name, press
"Use a key" and enter `a-made-up-token`. To test the approval, call `mcp_connect` from chat with the
name, address and key, then approve the card. nixie can set the range from the private IP address in
the URL. On "Servers", check that nixie lists the server's tools and shows that it connects with a
key.

To use a tool, queue a reply that calls it, and send a message. `read_beds` and `draw_plan` only
read, and `draw_plan` answers with a picture. `water_bed` waits for approval. It takes `bed` and
`flood`, and its form allows other arguments, which the card shows too. Queue another reply for the
turn that the approval starts. On "Approvals", press "Run water_bed on greenhouse" to open the card,
then "Approve":

```wringer
bun verify action script-reply --text Watered. --server-tool '{"server":"greenhouse","tool":"water_bed"}'
bun verify proposals --tool greenhouse.water_bed
```

Call `water_bed` on the private server and approve it. This server sends usable text and structured
data that fails the tool's output schema. In `bun verify model input`, check that nixie kept the
text and dropped the structured data. In "Approvals", check that the call has no "Did it happen?"
card.

Change the server's tools, and move the clock. Queue a reply, send a message, and read the line in
the conversation:

```wringer
bun verify action tool-server --state changed
bun verify action advance-clock --minutes 2
```

To see the second card of a changed tool, leave a `water_bed` call waiting before you change the
tools, and approve it after the line shows.

To see a server's trouble, use `--state off` in the same way. Then move the clock 2 minutes more,
reload `/servers`, and read the reason and the next try.

## Gotchas

- Send a message after each `tool-server --state`, because nixie lists the tools again when work
  starts, and only when the last list is more than a minute old. The clock alone brings the next try
  of a list that failed.
- Reload the page to see the first 2 failures in a row. An open page shows the third by itself.
- Only the scripted model can call a tool by `script-reply`.
