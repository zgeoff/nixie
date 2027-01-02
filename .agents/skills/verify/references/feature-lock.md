# lock

The user locks a browser. It then shows only a cover, until the user opens it with a passkey.

## Sub-features

- lock-now: the user locks the browser from any page.
- lock-by-itself: the browser locks after some minutes without a touch.
- offline: a lock pressed with nixie out of reach. Can't be driven: no command takes the browser
  offline.

## How a user reaches it

- Once you add a passkey, open "Session controls" on any page and press "Lock now". During a call in
  this browser, press "Keep it open" to stay on the call or "Lock it anyway" to end it and lock.
- In Tinker, open "This browser" to set the minutes under "Auto-lock this browser".

## How to drive it

Follow the [sign-in map](feature-sign-in.md) to add a passkey first. Then lock the browser. Open it
with the passkey.

```wringer
bun verify browser click --role button --name 'Session controls'
bun verify browser click --role button --name 'Lock now'
bun verify browser click --role button --name 'Open with your passkey'
```

To make the browser lock by itself, save 1 in "Minutes of inactivity" on `/this-browser`. Then run
`bun verify action advance-clock --minutes 2`.

## Gotchas

- Press "Never lock by itself" on `/this-browser` before you check another feature, or the browser
  can lock in the middle of that check.
