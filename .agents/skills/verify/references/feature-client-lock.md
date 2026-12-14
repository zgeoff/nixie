# client-lock

The user can lock a signed-in browser without signing out. The user can choose how long the browser
waits for input before it locks.

## Sub-features

- manual: After registering a passkey, the user can press "Lock now" from any page. Check the lock
  after a reload and on Device view.
- idle: On Passkeys, the user can set the idle interval or turn off automatic locking. Can't be
  driven: the test browser cannot confirm the change with a passkey.
- recovery: The user can sign out and enrol again. Can't be driven: the test browser cannot unlock
  with a passkey.

## How a user reaches it

Open Passkeys in a [signed-in browser](feature-sign-in.md). The user can press "Lock now" in the top
bar or change automatic locking under "Lock this browser".

## How to drive it

On the local target, [connect the fake Google account](feature-google-connections.md) with
`action connect-google` to register a test passkey. Check the default interval. Try to enable
automatic locking. After the passkey check fails, confirm that the setting stays unchanged.

```wringer
bun verify browser goto /passkeys
bun verify browser snapshot
bun verify browser click --role button --name 'Enable with a passkey'
bun verify browser snapshot
```

Compare the lock before and after pressing "Lock now". Open Device view, try to unlock and check
that the browser still covers the page. Sign out to return to enrolment.

```wringer
bun verify db query "select generation, is_manual, idle_ms from client_locks"
bun verify browser click --role button --name 'Lock now'
bun verify db query "select generation, is_manual, idle_ms from client_locks"
bun verify browser goto /device-view
bun verify browser click --role button --name 'Unlock with a passkey'
bun verify browser snapshot
bun verify browser click --role button --name 'Sign out'
```

## Gotchas

Before locking during a [call](feature-calls.md), the user must confirm that locking ends the call.
The test browser dismisses the warning. Check that the call continues.
