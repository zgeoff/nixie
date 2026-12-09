# Connect an MCP server

Register nixie as an OAuth client, then add the server to your deployment config. Open **MCP
servers** from **Menu** to approve the server and sign in. Check the server's card or ask the
assistant to run `mcp.list_servers`.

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

## Add and approve the server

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

2. Restart nixie and open **MCP servers** from **Menu**. Look for **Held** on the new server's card.
3. While the proposal is open, select **Review the proposal to add this server** on the card.
4. Check the URL, client ID and scopes on the proposal. If you configured a private network range,
   check the range on the proposal too.
5. Select **Add the server** and complete any passkey check. If the approved server has no grant,
   check for **Added** and **Not signed in** on **MCP servers**.

## Sign in to the MCP server

1. Select **Connect** on the server's card to start sign-in.
2. Sign in and grant the requested scopes. When you return to **MCP servers**, check for **Signed
   in** on the card.
3. On the card, look for tools marked **Available**.

If the card shows **Needs sign-in**, select **Sign in again** and complete sign-in. If sign-in fails
to start, check the message under the button.

Read the [MCP architecture](../architecture/connectors/mcp.md) for how nixie decides which tool
calls can run and what happens when a tool changes.
