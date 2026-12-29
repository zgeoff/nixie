# 0016: nixie doesn't ask about a rule change you make yourself

- Date: 2026-11-19
- Updated: 2026-12-29
- Decided by: the user
- Status: decided

## Decision

When you change a rule yourself in the app, nixie applies the change without a question, even when
it widens access. In the standard distribution, a change that widens access needs a passkey tap from
the last ten minutes, as [decision 0066](0066-presence-is-opaque-evidence.md) says. When the
assistant changes a rule, [your rules](0059-the-rules-are-the-consent.md) decide whether nixie asks
first. Widening access requires a question by default.

## Why

- You control your own rules, so a question about your own change would ask you to authorize it
  twice.
- The assistant can propose broader rules after reading untrusted content. Only you can give
  standing permission to skip the question about widening access, by writing the rule or approving
  it.

## Rejected alternatives

| Option                                                            | Why not                                                                                    |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Apply accepted edits from a definitions repo without asking again | Rules moved from files to [versioned items](0063-rules-are-a-feature.md) in December 2026. |
| Ask again in the app for every change that widens access          | You would authorize the same change twice.                                                 |
