# servers

The user connects an outside tool server, and the assistant then uses its tools beside nixie's own.
The page is `/servers`.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- servers: read each server's address, connection method and any trouble. For OAuth, check the
  requested scopes. If the tool list is closed, press the tool count. Check which tools only read,
  which can make changes and which are unavailable.
- connect: enter a name and address. Choose "Use a key" for a bearer key. Switching to "Sign in with
  OAuth" clears the key. For OAuth, register the return address shown in the form. Enter the client
  ID and scopes. Sign in after tapping your passkey. Plain HTTP works on a private network. nixie
  refuses addresses on its own machine, even those listed in `NIXIE_LOCAL_ORIGINS`.
- change: open the three dots beside the server and choose "Change". For a key connection, paste the
  key again before saving. If another tab changes the connection, press "Cancel". Reopen the form
  for the new settings. If the user changes the address, range or client or removes a scope, nixie
  signs the user out. If the user had signed in before, look for a notice in the row that the
  sign-in ended.
- disconnect: in the same menu, choose "Disconnect". Check the name and address. If another tab
  changes the connection, check that only "Keep" works. With the same connection, press "Keep" to
  cancel or "Disconnect it" to remove the server, its tools and the saved key or sign-in.
- use: the assistant finds a server's tool by search. A read runs at once, and a change waits for
  the user's approval.
- changed tools: look for new tools on "Servers". Expect no message in the conversation. If a tool
  changes while a call waits, approve the call and check that a second card asks you again with the
  new description.
- answer with mismatched data: if a tool's structured data fails its output schema, the assistant
  still gets any usable text. An unusable reply from a tool that changes things can raise a "Did it
  happen?" card.
- sign in: look for "Sign in" or, if the user has signed in before, "Sign in again". Stop at the
  button because it opens the server's sign-in site and the browser trusts none of the test build's
  sign-in sites.

## How a user reaches it

- Open "Tinker", then "Servers" under "Connections". Press "Connect a server" to open the dialog,
  even for the first server.

## How to drive it

On a fresh local build, nixie is signed in to the test server `greenhouse`. Run
`bun verify action tool-server` to get its address.

```wringer
bun verify browser goto /servers
bun verify browser snapshot --until-text greenhouse
```

Open the tool count if needed to find `water_bed`. Open "Actions for greenhouse", choose "Change",
then "Cancel". Reopen the menu, choose "Disconnect" and press "Keep". Check that the tools are still
available.

To connect another server, press "Connect a server". Choose "Sign in with OAuth". Enter an HTTPS
address on another host, a server name and the client details. When nixie holds no passkey, "Connect
it" opens a dialog. Press "Add a passkey" in it. Check for "Needs you to sign in" and no tools in
the new row.

On `local`, start with `NIXIE_VERIFY_CODE=1` to run the disposable private HTTP server in Docker.
Run `bun verify action tool-server`. Enter a different server name. Paste `privateURL` in "Address".
Press "Use a key". Enter `a-made-up-token` in "Key". Press "Connect it".

To test approval instead, call `mcp_connect` from chat with the name, address and key. Approve the
card. nixie can set the range from the private IP address in the URL. On "Servers", check the tools
and the connection method.

To use a tool, queue a reply that calls it, and send a message. `read_beds` and `draw_plan` only
read, and `draw_plan` answers with a picture. `water_bed` waits for approval. It takes `bed` and
`flood`, and its form allows other arguments, which the card shows too. Queue another reply for the
turn that the approval starts. On "Approvals", press "Run water_bed on greenhouse" to open the card,
then "Approve".

```wringer
bun verify action script-reply --text Watered. --server-tool '{"server":"greenhouse","tool":"water_bed"}'
bun verify proposals --tool greenhouse.water_bed
```

Call `water_bed` on the private server and approve it. This server sends usable text and structured
data that fails the tool's output schema. In `bun verify model input`, check that nixie kept the
text and dropped the structured data. In "Approvals", check that the call has no "Did it happen?"
card.

Change the server's tools and move the clock. Queue a reply, send a message and read the tools on
`/servers`.

```wringer
bun verify action tool-server --state changed
bun verify action advance-clock --minutes 2
```

To see the second card of a changed tool, leave a `water_bed` call waiting before you change the
tools, and approve it after `/servers` lists the new tools.

To see a server's trouble, use `--state off` in the same way. Then move the clock 2 minutes more,
reload `/servers`, and read the reason and the next try. After 10 minutes of failed checks, every
page shows a line that opens "Servers", as the [health map](feature-health.md) says.

## Gotchas

- Send a message after each `tool-server --state`, because nixie lists the tools again when work
  starts, and only when the last list is more than a minute old. The clock alone brings the next try
  of a list that failed.
- Reload the page to see the first 2 failures in a row. An open page shows the third by itself.
- Only the scripted model can call a tool by `script-reply`.
