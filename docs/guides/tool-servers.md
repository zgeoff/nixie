# Connect a tool server

The assistant can use the tools of another program that speaks the Model Context Protocol (MCP),
such as one that runs your greenhouse. Connect each server on the "Servers" page. nixie believes
what a server says about its tools, so connect only one that you trust.

## Check that the server fits

Use a server that answers with MCP's Streamable HTTP transport and runs on a different machine from
nixie. Use an HTTPS address, or an HTTP address on a private network. Someone on that network could
read a key sent over plain HTTP.

Use a server that takes a bearer key or signs you in with OAuth. For OAuth, choose a server that:

- signs you in with OAuth, with an authorization code and PKCE, and names its issuer when it sends
  you back;
- lets you register nixie as a public client, which has an ID and no secret.

Use an HTTPS address for the sign-in site.

## Connect it

1. Open the "Servers" page. When a server is connected already, press "Connect a server".
2. Fill in "Name", a short word that stands in front of each of its tools, such as `garden`.
3. Fill in "Address", such as `https://garden.example/mcp`. For a private host name, enter its range
   in "Private network it is in, if any". If you enter a private IPv4 address directly, nixie can
   use it to set the range.
4. If the server uses a key, paste it in "Key". If it uses OAuth, copy the return address that the
   form shows. At the server, or at the service that signs you in to it, register a client with that
   return address. Fill in "Client ID" and "Scopes, with a space between them".
5. Press "Connect it", and use your passkey.
6. For OAuth, press "Sign in" and approve nixie on the server's page.

Expect "Signed in" for OAuth, or "Connected with a key" for a key. Each connection lists the
server's tools. Each one says whether it only reads or changes things.

## When a server stops working

When nixie can't reach a server for 10 minutes, or a server's sign-in ends, every page shows a line
that opens "Servers", and a browser with [notices](notices.md) on gets one.

## Decide what it may do

nixie asks you each time the assistant uses a tool that changes things. It doesn't ask about a tool
that only reads. To stop the question for one tool, press "Always allow" on its card, which covers
any use of that tool, whatever it is given. You can also write a rule on the "Rules" page for
`garden.*`, or for one tool, such as `garden.water`. Copy the example in
[Example rules](examples/rules.md#let-a-tool-server-work).

For an OAuth connection, after you change the server's address, its client ID or its network, or
take a scope away, press "Sign in" again, because nixie signs out.
