# Connect a Google account

Connect a Google account through your own OAuth client, so nixie can use Gmail, Google Calendar and
Google Drive for you. To learn how consent, refresh and Forget work, read
[connections](../architecture/connectors/connections.md).

## Before you start

- Use a Google account with permission to create a Google Cloud project.
- Use an `https://` address with a domain name for nixie, such as `https://nixie.example.org`.
- Have a home page and a privacy policy page on a domain you control because Google asks for both
  when you publish the app.
- Add a `google: {}` section to nixie's config. Without that section, Google appears as off under
  Settings → Connections.

## Connect

Open nixie at your `https://` address. Go to Settings → Connections and follow the steps. Copy the
JavaScript origin and redirect URI that nixie shows into your OAuth client. Follow the links to the
Google Cloud pages.

Adding a new account takes a passkey tap, so add a passkey on the Passkeys page first. When Google
sends you back to nixie, nixie adds the account if you tapped a passkey in the last 10 minutes.
Otherwise it shows **Finish connecting**. Select it and tap your passkey. Expect: the connection's
page opens.
