# lock

The user locks a browser, or has it lock itself after some minutes without a touch. A locked browser
shows only a cover, in every tab, until the user opens it with a passkey or signs out.

## Sub-features

- lock-now: every page has the button "Lock now". It covers the page with "This browser is locked"
  and the buttons "Open with your passkey" and "Sign out". A reload or another address shows the
  cover too.
- first-passkey: with no passkey in nixie, "Lock now" opens the dialog "Add a passkey". The browser
  locks once the user adds one. "Not now" leaves it open.
- open: "Open with your passkey" brings back the page that the cover hid.
- lock-by-itself: the "Lock" page sets the minutes without a touch after which this browser locks.
  "Never lock by itself" turns that off. Each change takes a fresh passkey tap.
- sign-out: "Sign out" on the cover ends the session, and the enrol form comes back. When a message
  still waits to be sent, the cover asks first.
- closed-sheet: a user who closes the passkey sheet stays locked, and the cover says why.
- offline: when the user presses "Lock now" with nixie out of reach, the cover shows at once, and
  the browser sends the lock to nixie later. Can't be driven: the commands can't take the browser
  offline.
- every-tab: a lock covers the other tabs of the browser, and opening one tab opens them all.

## How a user reaches it

- Press "Lock now" at the top of any page.
- Open "Lock" in the main navigation, to set when the browser locks by itself.

## How to drive it

Lock the browser before nixie holds a passkey, and add one in the dialog. The browser then locks:

```wringer
bun verify browser goto /rules
bun verify browser click --role button --name 'Lock now'
bun verify browser snapshot --until-text 'dialog "Add a passkey"'
bun verify browser click --role button --name 'Add a passkey'
bun verify browser snapshot --until-text 'This browser is locked'
```

Open another address, read that it shows the cover and none of the page, then open the browser:

```wringer
bun verify browser goto /memory
bun verify browser snapshot --until-text 'This browser is locked'
bun verify browser click --role button --name 'Open with your passkey'
bun verify browser snapshot --until-text 'heading "Memory"'
```

Set the browser to lock by itself, then move nixie's clock past the time:

```wringer
bun verify browser goto /lock
bun verify browser type --label 'Minutes without a touch' --value 1
bun verify browser click --role button --name Save
bun verify browser snapshot --until-text 'It locks once nobody has touched it'
bun verify action advance-clock --minutes 2
bun verify browser snapshot --until-text 'This browser is locked'
```

Open it again, and press "Never lock by itself". Then read the locks, the passkey taps and the
setting's changes in the log. When the browser locks by itself, nixie writes no event:

```wringer
bun verify db query "select seq, kind from events_log where kind like 'devices.%' order by seq"
```

To see the cover on a second tab, queue a reply with a link to a page of nixie, send a message as
the [chat map](feature-chat.md) says, and press the link. Lock the first tab, then go to the second:

```wringer
bun verify action script-reply --text 'Here it is: [Open Memory](/memory)'
bun verify browser click --role link --name 'Open Memory'
bun verify browser tab 0
bun verify browser click --role button --name 'Lock now'
bun verify browser tab 1
bun verify browser snapshot --until-text 'This browser is locked'
```

Go back to tab 0 to open the browser, because the passkey is in the tab that added it.

To see a passkey sheet end with no tap, run `bun verify sign-in --reset` once nixie holds a passkey.
The reset leaves the browser with no passkey. Lock it, press "Open with your passkey", and read the
alert on the cover.

## Gotchas

- Press "Never lock by itself" before you check another feature, or the browser can lock in the
  middle of that check.
- The passkey belongs to the browser's tab, as the [sign-in map](feature-sign-in.md) says. After
  `browser reset`, nothing opens a locked browser.
- On `preview`, you can't add a passkey from "Lock now", because the preview's address is plain
  HTTP.
