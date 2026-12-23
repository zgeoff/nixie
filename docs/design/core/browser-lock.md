# The browser lock

- **Decision records:** [0066](../../decisions/0066-presence-is-opaque-evidence.md)
- **Read with:** [devices and taps](devices-and-taps.md), the rest of the same service, and
  [the web server](web-server.md), which closes what a lock closes

You can lock a browser by hand, or let it lock itself when nobody has touched it for a while.
Opening it takes a passkey. While it is locked, nixie answers that browser almost nothing, and the
page shows a cover. The devices service holds the lock, so a crash or a closed tab can't lose it.
The page holds the cover and follows the deadline that devices gives it.

## Shape

```mermaid
flowchart LR
  input[key, pointer or touch] --> page
  page -->|recordInput| devices
  devices -->|the deadline| page
  devices -->|waitForClose| server[web server]
  server -->|SESSION_LOCKED| page
  page -->|unlock with a passkey| devices
```

## Behaviours

| What v1 does                                                                      | v2   | v1 test to carry across                                                                                                                                                   |
| --------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Locking by hand covers one session and all its tabs, and needs a passkey          | kept | `it refuses private reads on the locked session and leaves another session open`                                                                                          |
| A browser locks itself after 1 minute to 24 hours without a key, pointer or touch | kept | `it closes a private stream at the idle deadline`, `it covers the page once the idle time passes on the clock it is given`                                                |
| A later lock cancels an unlock on its way                                         | kept | `it refuses an unlock after a newer manual lock`                                                                                                                          |
| Input that is late or names an older lock changes nothing                         | kept | `it refuses a stale activity update after a fresh unlock`, `it refuses activity at expiry after a passive read and an earlier keyboard input`                             |
| A locked browser can sign out                                                     | kept | `it lets a locked client sign out and refuses a pending unlock`                                                                                                           |
| Changing the idle time takes a fresh tap for that time                            | kept | `it refuses a passkey confirmation for a different idle duration`                                                                                                         |
| A page covers itself when you leave it, and checks before it shows anything again | kept | `it covers the page when it comes back online after the idle time passes on the clock it is given`, `it keeps form input when the user switches back before the deadline` |
| A lock you press reaches nixie when the browser's storage is full                 | kept | `it locks the session when the browser has no storage left`                                                                                                               |
| A lock that can't be timed counts as locked                                       | kept | None found. The builder writes one                                                                                                                                        |
| "Lock now" asks first when it would end a call                                    | kept | None found. The builder writes one                                                                                                                                        |
| A call ends when you lock by hand, and goes on after an idle lock                 | kept | It comes with calls                                                                                                                                                       |

## Contracts

```ts
await act('devices.read-lock', {}); // → { isLocked, lockNumber, afterMinutes: 10, locksAtMs, nowMs }
await act('devices.lock', {}); // → done, or refused { kind: 'no-passkey' } or { kind: 'wrong-session' }
await act('devices.set-auto-lock', { afterMinutes: 10 }); // 1 to 1440, or null to turn it off

// The devices module. Each of these two opens a write of its own.
await signedIn.recordInput(sessionID, 3); // → { locksAtMs } or null when that lock isn't current
await signedIn.unlock({ sessionID, lockNumber, evidence });
// → { kind: 'open', lock }, { kind: 'refused', why: TapRefusal },
//   or { kind: 'refused', why: 'newer-lock', lock }. lock is what devices.read-lock answers

// The same view with no action, for session.current. null for a session that has ended.
await signedIn.sessions.readLock(sessionID);

// These open none.
await signedIn.waitForClose({ sessionID, until: 'locked', signal }); // → 'locked' | 'ended'
signedIn.findClose(sessionID); // the same for a session waited on, at once, or null while it is open
signedIn.canRunLocked('calls.hang-up', 'idle'); // → true

type LockedBy = 'open' | 'by-user' | 'idle'; // the lock of a checked session
```

```ts
// Added to the events of devices, on the session.
type LockEvents = {
  'devices.locked': Record<string, never>; // by hand; an idle lock writes nothing
  'devices.unlocked': { passkeyID: string };
  'devices.auto-lock-set': { afterMinutes: number | null };
  'devices.input-seen': { atMs: number }; // at most once a minute
};
```

## Constraints

### In nixie

- An idle lock falls when the time passes, with no write, so a crash can't miss it. The exact
  deadline lives in memory. A restart may lock up to one minute early and never late.
- Input that names an older lock, or that comes after the deadline, changes nothing.
- `canRunLocked` is always true for `devices.read-lock`, `devices.lock` and `devices.sign-out`, and
  otherwise reads the `whileLocked` option. The web server and the guard both ask it.
- A locked browser can lock again, so a lock that you pressed offline still cancels an unlock on its
  way.
- The lock number goes up by one at each lock you press, each unlock and each change of the idle
  time. An idle lock leaves it as it is.
- Only a session of the first kind locks. Any other gets `wrong-session`.
- `waitForClose` with `until: 'locked'` answers at a lock or an end, and at once when either has
  happened. With `until: 'ended'` a lock doesn't answer it.
- `onLockByHand` runs in the write of a lock you press, and never for an idle lock.
- An unlock takes a tap that was asked for after that lock fell, and opens no tap window.
- An idle lock that nixie saw fall stays when the clock is set back.
- The result of an action that was running when the lock fell waits until the browser is open.
- Health checks never depend on a lock.

### In the page

- All tabs share one lock. A tab covers itself, clears what it has read and its title, and neither
  shows nor sends an unsent message until the lock is open.
- A page covers itself on `pagehide`. When it returns, wakes or comes online, it checks the lock. It
  stays covered until the answer when the deadline it knew has passed. Before the deadline, what you
  typed in a form is still there.
- When the page can't time the deadline, it locks.
- A lock you press offline covers at once and is sent on reconnect. It is kept in memory too, so
  full or refused storage never stops it.
- "Lock now" asks first when a call in any tab of this browser would end. Each module says so with
  `describeLock`.
- The page sends your input at most every 10 seconds.
- The cover offers the passkey and "Sign out". It also shows the `OnCover` part of each module, such
  as a call's "Hang up".
- After a lock, the page drops everything below the cover. What must go on after an idle lock, such
  as the sound of a call, lives in its module and not in a component.

### What arrives in the middle

| Arrives                         | What happens                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------- |
| a forget                        | Nothing to erase                                                                  |
| a pause                         | The lock works as before                                                          |
| a crash or restart              | It stays locked, or locks at most a minute early                                  |
| the authenticator never answers | It stays locked, and you can sign out                                             |
| the same unlock twice           | The second names an old lock number, and gets `newer-lock` with the lock as it is |
| an older store                  | No lock is set                                                                    |
| a restore                       | Every session has ended, and its lock with it                                     |

## Shared with other pieces

| Contract                                                | Owner                                              | Who relies on it                                                      |
| ------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------- |
| `waitForClose`, `canRunLocked`, `unlock`, `recordInput` | devices                                            | [the web server](web-server.md) and [connections](web-connections.md) |
| `onLockByHand`                                          | devices                                            | calls                                                                 |
| The cover                                               | the system half of [the web client](web-client.md) | every page                                                            |

## Designer's calls and assumptions

- **The guard refuses a locked session as the web server does.** The server stops a new request, and
  the guard stops one that was on its way when the lock fell.

## Accepted risks

- **A stolen session can send input and put off the idle lock.** Signing it out ends it.
- **A disconnected tab follows the last deadline it knew.** Another tab can be locked before it.
- **A clock set back can put off an idle lock that nixie didn't see fall**, because no page was open
  or nixie restarted meanwhile. A clock set back past your last input locks the browser.
- **An upload whose bytes came before the lock can still be stored.** Nothing can use the file until
  the browser opens, and nixie removes one that you never send.
- **A lock you press keeps the page under its cover for up to 2 seconds**, until nixie answers, so a
  lock that nixie refuses loses nothing you typed. Somebody at the browser could read it there.
- **Unsent messages stay in the browser's own storage while it is locked.** Somebody who can read
  that storage can read them.

## Build order

1. Build the lock, its deadline and `until: 'locked'` of `waitForClose` in devices, after passkeys.
2. Close feeds, connections and private calls in the web server.
3. Build the cover and the shared deadline in the page.

**Write these tests first:**

- A lock pressed while an unlock is on its way stays locked.
- A restart one second before the deadline still locks on time.
- Going back to a page after the deadline shows the cover and none of the page.

## Done when

- [ ] An idle lock closes the feed on time in a real browser, and survives a restart.
- [ ] After an idle lock you can hang up a call and do nothing else. A lock you press ends the call,
      after the page asks.
- [ ] An action that was on its way when the lock fell writes nothing while the browser is locked.
- [ ] A laptop that slept past its deadline wakes covered.
- [ ] Two tabs lock and open together.
- [ ] Each v1 test named above passes in its v2 form.

## Builder decides

- How the tabs tell each other about the lock.
- The look and the words of the cover.
