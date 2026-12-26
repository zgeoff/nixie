# 0010: Deployments use their own OAuth clients for connectors

- Date: 2026-10-08
- Decided by: the user
- Status: decided
- Not built yet: [Google](../design/features/google.md)

## Decision

When you connect a Google account, register your own OAuth client. Use a separate Google Cloud
project for each deployment.

## Why

- You can connect your accounts without giving the nixie project access to your data.
- In an October 2026 test, an unverified desktop client in production status still reached Gmail on
  day 8, past the seven-day testing limit.

## Rejected alternatives

| Option                          | Why not                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A shared nixie OAuth app        | When two deployments share a Google Cloud project and account, you can disconnect both by revoking a grant. |
| Gmail IMAP with an app password | With one password, you grant access to all mail exposed over IMAP.                                          |
