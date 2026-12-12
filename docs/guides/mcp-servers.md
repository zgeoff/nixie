# Connect an MCP server

Register nixie as an OAuth client, then add the server to your deployment config. Open **MCP
servers** from **Menu** to sign in. Check the server's card or ask the assistant to run
`mcp.list_servers`.

## HTTPS and OAuth requirements

- In production, use a Streamable HTTP endpoint over HTTPS. Use an authorization server that
  supports authorization code sign-in with PKCE using `S256` and returns its issuer in the
  callback's `iss` parameter.
- Sign in to nixie at the HTTPS origin for your redirect URI.

## Register nixie on the server

1. In the server's OAuth client registration, create a public client for nixie.
2. Set the redirect URI to your nixie origin followed by `/connections/google/return`, as in
   `https://nixie.example.org/connections/google/return`.
3. Copy the client ID from the registration.

## Add the server

1. Add an entry under `mcp.servers` in your deployment config. Replace the example server ID, MCP
   endpoint and client ID with yours. List the scopes to request in `scope`. Separate them with
   spaces.

   ```yaml
   mcp:
     servers:
       archive:
         url: https://archive.example.org/mcp
         clientID: <client_id>
         scope: documents.read
   ```

2. Restart nixie and open **MCP servers** from **Menu**. The config entry is your approval, so the
   new server's card shows **Added** and **Not signed in**. The same holds when you widen an entry
   with a new URL or client ID, more scopes or a wider private network range. A server that an
   earlier release held after you declined it stays **Held** until you change its entry.

## Sign in to the MCP server

1. Select **Connect** on the server's card to start sign-in.
2. Sign in and grant the requested scopes. When you return to **MCP servers**, check for **Signed
   in** on the card.
3. On the card, look for tools marked **Available**.

If the card shows **Needs sign-in**, select **Sign in again** and complete sign-in. If sign-in fails
to start, check the message under the button.

Read the [MCP architecture](../architecture/connectors/mcp.md) for how nixie decides which tool
calls can run and what happens when a tool changes.
