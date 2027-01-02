# screens

The assistant can put a text or a picture on a screen, such as a tablet on the wall. A wall screen
signs in with a code from the "All screens" page, and it can show, tap, switch itself on or off and
sign out. Each browser the user is signed in to is a screen too.

## Sub-features

- screens-page: on `/screens`, check whether each display is connected and what it shows. After a
  display changes size, refresh the list. Before removing another display, check which saved layouts
  the user will lose.
- add: "Get a code", behind "Add a screen", shows a code that signs a wall screen in, once.
- wall: `/screen` in a browser signed in with that code fills the window. It starts off, with
  "Switch on screen". Every other address shows the same page there.
- buttons: on an active display, tap, move the pointer or press Tab to reach "Switch off screen" and
  "Sign out". If the browser allows full screen, "Full screen" appears too. The controls stay
  visible while they have keyboard focus. The user's own browser also has "Close".
- own-screen: on `/my-screen`, check what the browser displays. If the screen is empty, look for
  nixie's suggestions about what to ask for.
- show: a text or a picture covers the screen for its minutes, then what was there comes back.
- offline: when an enabled screen reconnects, nixie shows its pending layout changes and starts the
  timer for a timed placement.
- preview: the assistant gets a picture of a screen, with the errors that its pages reported. With
  `save`, the picture goes to the Images page too.

## How a user reaches it

- In Tinker, open "All screens". Press "Add a screen", then "Get a code", to add a wall display.
- In Tinker, open "This browser's screen" for the current browser or "Widgets" to
  [inspect a widget](feature-widgets.md).

## How to drive it

On `/screens`, find the display marked "This browser". Press "This browser's screen" and check the
name on `/my-screen`. Press "Full window". On an active screen, press Tab to reveal the controls.
Press "Close" to return to `/my-screen`, then "All screens" to add a wall display.

The browser holds one session at a time, so use it as the user first, and then as the wall screen.
Get a code and read it:

```wringer
bun verify browser goto /screens
bun verify browser click --role button --name 'Add a screen'
bun verify browser click --role button --name 'Get a code'
bun verify browser snapshot --until-text 'It works once'
```

Run `browser reset`, open `/screen`, type the code into "Enrolment code" and a name such as
`Kitchen wall` into "Device name", and press "Enrol". Then switch the screen on, queue a call that
shows a text on it, and start the turn with a message that needs no page:

```wringer
bun verify browser click --role button --name 'Switch on screen'
bun verify action script-reply --text 'Shown.' --tool-calls '{"calls":[{"name":"screens_list","input":{}},{"name":"screens_show","input":{"screenID":{"from":"screens_list","where":{"name":"Kitchen wall"},"field":"screenID"},"markdown":"# Tea is ready","minutes":5}}]}'
bun verify action post-message --text 'Tell the kitchen that tea is ready.'
bun verify browser snapshot --until-text 'Tea is ready'
bun verify action advance-clock --minutes 6
```

Open a screen with a widget as the [widgets map](feature-widgets.md) describes. Leave the screen
page and wait for nixie to mark the screen offline. Call the layout change tool and call
`screens_place` with `minutes`. Read both results in `bun verify model input`. With the screen
offline, move the clock forward by more than the placement's duration. Reopen the screen and look
for the widget in the new layout. Move the clock forward by more than the placement's duration again
and check that the placement ends.

To see a preview, start the test build with `NIXIE_VERIFY_DRAW=1`, which needs Docker, and sign in.
Put a widget on the user's own screen, as the [widgets map](feature-widgets.md) says, and leave
`/my-screen` open, because nixie draws no picture of a screen that is offline. Then queue a preview
that the assistant saves, and look at the picture on the Images page:

```wringer
bun verify action script-reply --text 'The picture is on your page.' --tool-calls '{"calls":[{"name":"screens_list","input":{}},{"name":"screens_preview","input":{"screenID":{"from":"screens_list","where":{"name":"hallway tablet"},"field":"screenID"},"save":true}}]}'
bun verify action post-message --text 'Keep a picture of my screen.'
bun verify browser goto '/images?all=true'
bun verify browser snapshot --until-text 'Imported file'
```

Find the short ID on the unnamed picture marked "Imported file". Open it by its link, such as
`Open img_7s1m`, and run `bun verify browser screenshot`. To see "Imported photo", send a photo as
the [images map](feature-images.md) says, show it with `screens_show` and its short ID as `fileID`,
and save a second preview.

To remove the wall screen, run `sign-in --reset` and open `/screens`. Under "Actions for Kitchen
wall", choose "Remove". Check the saved layouts, cancel with Escape, then reopen the dialog and
press "Remove it".

## Gotchas

- nixie answers its live connections at `localhost` alone, so another name for the test build shows
  "Connecting to nixie…" for good.
- nixie refuses to show anything on a screen that is off, and only a press on the screen itself
  switches it on.
- The buttons of `/screen` go after 4 seconds, so hover over the page just before you press one.
  When a widget covers the page, hover by the ref of something inside the widget, because no other
  locator looks inside it.
- A screen counts as online for 60 seconds after its last tab closes.
