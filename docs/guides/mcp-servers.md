# Connect an MCP server

Register nixie as an OAuth client on the server, then add the server to your deployment config. In
Settings, open **MCP servers** to approve the server and sign in. Check the server's card or ask the
assistant to run `mcp.list_servers`.

## HTTPS and OAuth requirements

- Have the server's Streamable HTTP endpoint over HTTPS. Its authorization server needs to support
  OAuth authorization code sign-in with PKCE using `S256` and return its issuer in `iss`.
- Sign in to nixie in your browser at the HTTPS address you will use for the redirect URI.

## Register nixie on the server

1. In the server's OAuth client registration, create a public client for nixie.
2. Set the redirect URI to your nixie address with `/connections/google/return` appended. For
   example, use `https://nixie.example.org/connections/google/return`.
3. Choose the scopes you want nixie to request.
4. Copy the client ID from the registration.

## Add and approve the server

1. Add an entry under `mcp.servers` in your deployment config. Replace the example server ID, MCP
   endpoint, client ID and space-separated scopes with yours.

   ```yaml
   mcp:
     servers:
       archive:
         url: https://archive.example.org/mcp
         clientID: <client_id>
         scope: documents.read
   ```

2. Restart nixie and open **MCP servers** in Settings. The new server shows **Held**.
3. Select **Review the proposal to add this server** on the card. Nixie opens the server's proposal.
4. Check the URL, client ID and scopes on the proposal. If you configured a private network range,
   check that too.
5. Select **Add the server**. Back on **MCP servers**, the card shows **Added** and **Not signed
   in**.

## Sign in to the MCP server

1. Select **Connect** on the server's card. Your browser opens the authorization server's sign-in
   page.
2. Sign in and grant the requested scopes. Your browser returns to **MCP servers**, where the card
   shows **Signed in**.
3. Check the tool list on the card. Tools that nixie makes available show **Available**.

If the card shows **Needs sign-in**, select **Sign in again** and repeat the sign-in. If sign-in
fails to start, check the message under the button.

Read the [MCP architecture](../architecture/connectors/mcp.md) for how nixie decides which tool
calls can run and what happens when a tool changes.
