# 0086: A release updates where a key goes

- Date: 2027-01-01
- Decided by: the user
- Status: decided

## Decision

When the user connects a key, nixie saves its limits: the hosts, paths and methods it is used for,
and how nixie sends it, such as in a header. A later release may change the paths and methods
without asking the user, when the hosts and the way nixie sends the key stay the same. A new host
still needs the user's approval. A release never moves a saved key to another way of sending it,
such as from a header to the URL.

[Where a secret can go](../architecture/policy/secrets.md) covers how nixie checks a key's limits.

## Why

- A release that needs a new path at the same host is otherwise refused until the user connects the
  key again, and the user never manages nixie.
- The user trusts the release with the key already, because the release's code sends it.
- The user approved the key for one host. A key sent to another host can't be taken back.
- A key in a URL can end up in the logs of each server that handles the request.

## Rejected alternatives

| Option                                          | Why not                                                      |
| ----------------------------------------------- | ------------------------------------------------------------ |
| keep the limits as saved                        | The user connects each key again after such a release.       |
| rewrite the saved limits at each start of nixie | Each feature needs a write and a worker to do the rewriting. |
