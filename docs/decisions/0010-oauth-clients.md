# 0010: Deployments use their own OAuth clients for connectors

- Date: 2026-10-08
- Decided by: Not recorded
- Status: decided

## Decision

You register OAuth clients for each deployment's built-in data connectors. Each deployment uses its
own Google Cloud project for the Google connector.

## Why

- You can connect your accounts without giving the nixie project access to your data.
- We kept Gmail access past the seven-day testing limit with an unverified production client
  (measured 2026-10).

## Rejected alternatives

| Option                          | Why not                                                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| A shared nixie OAuth app        | Revoking a Google grant could disconnect another deployment on the same account (Google policy checked 2026-12). |
| Gmail IMAP with an app password | You have to grant access to the whole mailbox.                                                                   |
