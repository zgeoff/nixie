# Connect a Google account

Connect a Google account through your own OAuth client, so nixie can use Gmail, Google Calendar and
Google Drive for you. To learn how consent, refresh and Forget work, read
[connections](../architecture/connectors/connections.md).

## Before you start

- A Google account that can create a Google Cloud project.
- A web address for nixie that starts with `https://` and has a domain name, such as
  `https://nixie.example.org`. Google checks it against the OAuth client exactly.
- A home page and a privacy policy page on a domain you control. Google asks for both when you
  publish the app.
- A `google: {}` section in nixie's config. Without it, Settings → Connections says Google is off.

## Connect

Open Settings → Connections in nixie, on the address above, and follow its steps. They fill in your
nixie address and link each Google Cloud page you need.
