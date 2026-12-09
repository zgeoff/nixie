# 0010: Deployments use their own OAuth clients for connectors

- Date: 2026-10-08
- Decided by: Not recorded
- Status: decided

## Decision

When you connect a Google account, register your own OAuth client. Use a separate Google Cloud
project for each deployment.

See [Connect a Google account](../guides/google.md).

## Why

- You can connect your accounts without giving the nixie project access to your data.
- In October 2026, we used our unverified production desktop client to access Gmail on day 8, past
  the seven-day testing limit.

## Rejected alternatives

| Option                          | Why not                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A shared nixie OAuth app        | When two deployments share a Google Cloud project and account, you can disconnect both by revoking a grant. |
| Gmail IMAP with an app password | With one password, you grant access to all mail exposed over IMAP.                                          |
