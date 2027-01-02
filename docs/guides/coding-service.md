# Connect a coding service

The assistant can start coding sessions on your own machines, follow them and answer their
questions. It does this through a gateway of [atc](https://github.com/zgeoff/atc), which you run.
The sessions run outside nixie, under atc's rules and not nixie's.

## Prepare the gateway

1. Set up atc and its gateway with an HTTPS address, as
   [its gateway guide](https://github.com/zgeoff/atc/blob/main/docs/guides/gateway.md) says.
2. Make a token for nixie: `atcs_`, then at least 32 random letters and digits.

   ```bash
   (umask 077 && echo "atcs_$(openssl rand -hex 32)" > nixie-gateway-token)
   ```

3. Add nixie to the gateway's service token file, with the scopes that nixie uses:

   ```json
   {
     "resource": "https://<gateway_host>/mcp",
     "clients": {
       "nixie": { "scopes": ["read", "message", "spawn", "kill"], "tokens": ["<token>"] }
     }
   }
   ```

4. On each machine that nixie may use, add `service:nixie` to `principals` in atc's config, with the
   targets it may start sessions on:

   ```json
   { "principals": { "service:nixie": { "targets": ["local"] } } }
   ```

5. Restart the gateway and each of those daemons.

## Connect nixie

1. In Tinker, open "Coding service" and paste the token in "Key".
2. Fill in "Address" with the gateway's address, such as `https://coding.example`.
3. In "Machines, the usual one first", write each machine as its daemon and target, such as
   `studio/local`.
4. When the gateway's address is private, write its network in "Private range, if the service is in
   one".
5. Press "Save". Expect: "Current connection", with the address and the machines that nixie may use.

Try it with "Start a coding session" and the address of a repository. nixie asks you before it
starts one. Open "Coding" in Stuff to follow the session. To stop the question for repositories on
one site, add that site as "Known" on the "Places" page.
