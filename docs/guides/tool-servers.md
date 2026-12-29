# Connect a tool server

The assistant can use the tools of another program that speaks the Model Context Protocol (MCP),
such as one that runs your greenhouse. Connect each server on the "Servers" page. nixie believes
what a server says about its tools, so connect only one that you trust.

## Check that the server fits

nixie needs a server that:

- answers over HTTPS with MCP's Streamable HTTP transport;
- signs you in with OAuth, with an authorization code and PKCE, and names its issuer when it sends
  you back;
- lets you register nixie as a public client, which has an ID and no secret;
- isn't on nixie's own host. A server on another machine of your network is fine.

A server that only takes an API key, or that runs as a local command, doesn't fit.

## Connect it

1. Open the "Servers" page. When a server is connected already, press "Connect a server". Copy the
   return address that the form shows.
2. At the server, or at the service that signs you in to it, register a client with that return
   address. Copy the client ID and the names of the scopes that nixie needs.
3. In nixie's form, fill in:
   - "Name", a short word that stands in front of each of its tools, such as `garden`;
   - "Address", such as `https://garden.example/mcp`;
   - "Private network it is in, if any", for a server on your own network, such as `192.0.2.0/24`;
   - "Client ID" and "Scopes, with a space between them".
4. Press "Connect it", and use your passkey.
5. Press "Sign in", and approve nixie on the server's page.

Expect: "Signed in", and a list of the server's tools. Each one says whether it only reads or
changes things.

## Decide what it may do

nixie asks you each time the assistant uses a tool that changes things. It doesn't ask about a tool
that only reads. To stop the question for one tool, press "Always allow" on its card, which covers
any use of that tool, whatever it is given. You can also write a rule on the "Rules" page for
`garden.*`, or for one tool, such as `garden.water`. Copy the example in
[Example rules](examples/rules.md#let-a-tool-server-work).

After you change the server's address, its client ID or its network, or take a scope away, press
"Sign in" again, because nixie signs out.
