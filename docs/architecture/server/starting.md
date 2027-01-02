# Starting and stopping

nixie can answer a browser even when it can't reach a model. It can start without a model at all.
The user can inspect a [restored backup](../platform/backups.md) while work stays on hold.

```mermaid
flowchart LR
    Settings[Check settings] --> Lock[Take exclusive control of the store]
    Lock --> Recovery[Recovery]
    Recovery --> Work[Serving requests]
    Work --> Stop[Stop taking work]
    Stop --> Close[Release the store]
```

The [distribution](features.md) chooses the features that take part in a start.
[Storage](../platform/storage.md) covers the writer lock and migrations.

## Before the first request

A misspelled setting and an invalid value have different consequences. The server warns about a name
it doesn't recognise. It refuses a value it can't read for a setting it does recognise. Silently
using the default in that case would let the server start with a different limit from the one the
user set.

The server takes exclusive control of the store before it changes any saved data. If startup fails,
it releases the store so another attempt can proceed. After a restore the server ends sessions from
the copy. Otherwise a browser the user signed out after the backup could regain access.

## Health while work waits

The server checks its parts in the background. A health request reads the last answers, so a slow
service doesn't hold the request open. Each part starts without a successful check. A success
expires so a check that stopped running can't leave the server looking healthy forever.

If a required part fails, the server reports that it isn't ready to take traffic. A problem with a
service it depends on can leave it able to take requests but unable to finish some of them. An
advisory check can report trouble without changing readiness. A pause stops work without hiding
failures. The user still needs to know whether resuming will help.

## Platform issues

A platform issue is something nixie can't do until it is fixed, such as use a Google account whose
sign-in ended. Each part reports what is wrong with it, and the server keeps each issue that stays
open. It opens an issue at the first check when only the user can fix it. Anything else has to keep
failing for a while first, so a fault that clears by itself never reaches the user. The issue closes
at the first completed check that no longer reports it. A check that fails to finish closes nothing.

The server keeps open issues across a restart, so the user doesn't hear again of one that only they
can fix. The server forgets at a restart a failure that it only remembers while it runs. That closes
the issue, and the user hears of it again if it keeps failing. Every page shows each issue with a
link to the page that fixes it, and [notices](../connections/notifications.md) carry issues to the
user's browsers. An agent that wants to act on issues sets a
[trigger](../assistant/threads.md#which-news-wakes-the-thread), and only a thread with one gets a
message as an issue starts and clears.

## Work in progress at shutdown

The server stops taking on new work and gives work in progress time to finish. When that time runs
out, it interrupts what remains. Some activity, such as renewing a sign-in, can still be waiting on
a network connection when the server closes it.

An interrupted [action](../policy/actions.md) can leave a recorded start without a result. For a
[send](../policy/sends.md), losing the connection says nothing about whether the other side accepted
it. Recovery has to use the evidence the server saved before it lost contact.
