# Starting and stopping

A server can open the database before it can safely take a message. A server can start without a
model. The conversation still needs a destination for work that wakes it before the user writes. On
shutdown the server has to leave enough evidence for the next process to tell what happened.

```mermaid
flowchart LR
    Settings[Deployment settings] --> Plan[Distribution]
    Plan --> Lock[Exclusive writer]
    Lock --> Recovery[Recovery]
    Recovery --> Work[Serving requests]
    Work --> Stop[Stop taking work]
    Stop --> Close[Release the store]
```

The [distribution](features.md) chooses the features that take part in a start.
[Storage](../platform/storage.md) covers the writer lock and migrations. A
[restored copy](../platform/backups.md) can open for inspection while work stays on hold.

## Before the first request

A misspelled setting and an invalid value have different consequences. The server warns about a name
it doesn't recognise. It refuses a value it can't read for a setting it does recognise. Silently
using the default in that case would let the server start with a different limit from the one the
user set.

The server resolves the installation against the store it locked. A refusal has to release that lock
even when the server never opened a listening port. After a restore the server ends sessions from
the copy. Otherwise a browser the user signed out after the backup could regain access.

## Health while work waits

The server checks its parts in the background. A health request reads the last answers, so a slow
service doesn't hold the request open. Each part starts without a successful check. A success
expires so a check that stopped running can't leave the server looking healthy forever.

Failure of a required part makes the server unready. A failed dependency degrades it, and an
advisory check can report trouble without changing readiness. A pause stops work without hiding
failures. The user still needs to know whether resuming will help.

## The last commit

The host stops starting steps, worker rounds and sends. It gives work in progress a chance to
commit, then aborts work that outlasts the grace period. Closing the network also ends requests such
as a credential renewal that the host doesn't wait for.

An interrupted [action](../policy/actions.md) can leave a recorded start without a result. For a
[send](../policy/sends.md), losing the connection says nothing about whether the other side accepted
it. Recovery has to use the evidence the previous process committed before it lost contact.
