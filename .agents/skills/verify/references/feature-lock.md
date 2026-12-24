# lock

The user locks a browser. It then shows only a cover, until a passkey opens it.

## Sub-features

- lock-now: the user locks the browser from any page.
- lock-by-itself: the browser locks after some minutes without a touch.
- offline: a lock pressed with nixie out of reach. Can't be driven: no command takes the browser
  offline.

## How a user reaches it

- Press "Lock now" on any page. Open "Lock" in the main navigation to set the minutes.

## How to drive it

```wringer
bun verify browser click --role button --name 'Lock now'
bun verify browser click --role button --name 'Open with your passkey'
```

- While nixie holds no passkey, "Lock now" first opens the dialog "Add a passkey", as the
  [sign-in map](feature-sign-in.md) says.
- To make the browser lock by itself, save 1 in "Minutes without a touch" on `/lock`, then run
  `bun verify action advance-clock --minutes 2`.

## Gotchas

- Press "Never lock by itself" on `/lock` before you check another feature.
