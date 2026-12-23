# 0016: nixie doesn't ask about a rule change you make yourself

- Date: 2026-11-19
- Updated: 2026-12-23
- Decided by: the user
- Status: decided
- Not built yet: the passkey tap, in [Devices and taps](../design/core/devices-and-taps.md)

## Decision

When you change a rule yourself in the app, nixie applies the change without a question, even when
it widens access. In the standard distribution, a change that widens access needs a passkey tap from
the last ten minutes, as [decision 0066](0066-presence-is-opaque-evidence.md) says. A rule change
the assistant proposes is a question, and it takes effect only when you approve it.

## Why

- You control your own rules, so a question about your own change would ask you to authorize it
  twice.
- The assistant can propose broader rules after reading untrusted content, so its proposals wait for
  you.

## Rejected alternatives

| Option                                                            | Why not                                                                                                    |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Apply accepted edits from a definitions repo without asking again | Rules no longer live in files. They change only in the app or through the assistant's proposals (2026-12). |
| Ask again in the app for every change that widens access          | You would authorize the same change twice.                                                                 |
