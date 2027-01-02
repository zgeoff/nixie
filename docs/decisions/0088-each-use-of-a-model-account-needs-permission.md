# 0088: Each use of a model account needs permission

- Date: 2027-01-02
- Decided by: the user
- Status: decided

## Decision

Connect a model account once. Give the account separate permission for each use, and choose which
model and account to use for each job. Keep accounts separate on upgrade, even when two have the
same key. [Model choices and spending](../architecture/assistant/models.md) explains what a request
keeps when the user changes a choice or permission.

## Why

- The user can let an account draw a picture without letting it receive a recording. A provider
  adding a capability changes nothing about what the user agreed to send.
- Two accounts at the same provider can have different bills and different limits on where data can
  go. Only the user knows when to move work between them.
- The user can replace a key once for every approved use of that account. Each use still has its own
  limits on [where the key goes](0086-a-release-updates-where-a-key-goes.md).

## Rejected alternatives

| Option                                                 | Why not                                                                       |
| ------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Keep a key in each feature                             | The user has to find every copy to replace a key that stopped working.        |
| Let a model choice grant access                        | Choosing a listener could authorise sending a whole recording without asking. |
| Merge accounts on upgrade by provider or matching keys | Replacing one key later could silently move another job to a different bill.  |
