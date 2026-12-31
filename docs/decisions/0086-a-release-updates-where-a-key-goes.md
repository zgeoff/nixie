# 0086: A release updates where a key goes

- Date: 2027-01-01
- Decided by: the user
- Status: decided

## Decision

A release may change the paths and methods that a saved key is used for, without asking the user,
when the host stays the same and nixie sends the key there the same way, such as in the same header.
A new host still needs the user's approval. A release never moves a saved key to another way of
sending it, such as from a header to the URL.

## Why

- A release that needs a new path at the same host is otherwise refused until the user connects the
  key again, and the user never manages nixie.
- The user trusts the release with the key already, because the release's code sends it.

## Rejected alternatives

| Option                                       | Why not                                                      |
| -------------------------------------------- | ------------------------------------------------------------ |
| keep the limits as saved                     | The user connects each key again after such a release.       |
| rewrite the saved limits each time it starts | Each feature needs a write and a worker to do the rewriting. |
