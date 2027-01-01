# screens

The assistant can put a text or a picture on a screen, such as a tablet on the wall. A wall screen
signs in with a code from the Screens page, and it can show, tap, switch itself on or off and sign
out. Each browser the user is signed in to is a screen too.

## Sub-features

- screens-page: on `/screens`, the user can check whether each display is connected and what it
  shows. The user can refresh the list after a display changes size. Before removing another
  display, the user can check which saved layouts they'll lose.
- add: "Get a code" shows a code that signs a wall screen in, once.
- wall: `/screen` in a browser signed in with that code fills the window. It starts off, with
  "Switch on screen". Every other address shows the same page there.
- buttons: on an active display, the user can tap, move the pointer or press Tab to reach "Switch
  off screen" and "Sign out". If the browser allows full screen, "Full screen" appears too. The
  controls stay visible while they have keyboard focus. The user's own browser also has "Close".
- own-screen: on `/my-screen`, the user can check what the browser displays. If the screen is empty,
  nixie suggests what to ask for.
- show: a text or a picture covers the screen for its minutes, then what was there comes back.
- offline: when an enabled screen reconnects, nixie shows its pending layout changes and starts the
  timer for a timed placement.
- preview: the assistant gets a picture of a screen, with the errors that its pages reported. With
  `save`, the picture goes to the Images page too.

## How a user reaches it

- In Tinker, open "Screens". Press "Get a code" to add a wall display.
- To see the user's screen, press "Open my screen". To fill the window, press "Full window".

## How to drive it

On `/screens`, press "Full window". On an active screen, press Tab to reveal the controls. Press
"Close" to return to the conversation. Return to `/screens` to add a wall display.

The browser holds one session at a time, so use it as the user first, and then as the wall screen.
Get a code and read it:

```wringer
bun verify browser goto /screens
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
bun verify browser click --role link --name 'Open <short_id>'
bun verify browser screenshot
```

Replace `<short_id>` with the ID in the snapshot, such as `img_7s1m`, because a picture with no name
shows its short ID on its tile. The tile says "Imported file" too. To see "Imported photo", send a
photo as the [images map](feature-images.md) says, show it with `screens_show` and its short ID as
`fileID`, and save a second preview.

To remove the wall screen, run `sign-in --reset`, open `/screens`, press the button named
`Remove Kitchen wall`, then "Remove it".

## Gotchas

- nixie answers its live connections at `localhost` alone, so another name for the test build shows
  "Connecting to nixie…" for good.
- nixie refuses to show anything on a screen that is off, and only a press on the screen itself
  switches it on.
- The buttons of `/screen` go after 4 seconds, so hover over the page just before you press one.
  When a widget covers the page, hover by the ref of something inside the widget, because no other
  locator looks inside it.
- A screen counts as online for 60 seconds after its last tab closes.
