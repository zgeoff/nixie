# Put nixie on a wall screen

The assistant can show things on a tablet or a monitor that stays on, such as a list, a photo or a
small page that it writes. The browser there signs in as a screen. It shows what the assistant puts
on it and passes on a tap, and it never opens your other pages.

## Prepare the tablet

1. Set the tablet so that its display never turns off, and keep it on power.
2. Lock it to one app, with the kiosk mode or the pinned app that its system has. Anybody in the
   room can touch it.
3. Check that its browser opens nixie's address.

## Add the screen

1. On your own device, open nixie's "Screens" page and press "Get a code". The code works once, for
   15 minutes.
2. On the tablet, open nixie.
3. Type the code in "Enrolment code".
4. In "Device name", type a name such as `Kitchen wall`. Then press "Enrol".
5. Press "Switch on screen".
6. Tap the screen or press Tab. If "Full screen" appears, press it. The controls stay visible while
   they have keyboard focus.
7. Ask the assistant to show something, such as "Put 'Tea is ready' on the kitchen wall for 10
   minutes."

If the tablet loses its connection, you'll see pending changes when it reconnects. If you ask to
place a page in a region for a set time while the tablet is offline, the timer starts when it
reconnects. If you switched the screen off, switch it back on before asking the assistant to show
something there. When the tablet has been away for 30 days, sign it in again.

To check a display, open "Screens" in Tinker. After rotating the tablet, press "Refresh" under "Your
displays". Under "Widgets", search by widget or instance name. Open the matching widget to see where
each instance appears.

Removing a screen signs it out and permanently deletes its saved layouts. Press "Remove" beside the
screen. Check which layouts you'll lose before you press "Remove it".

Ask the assistant to write a page for the screen with the example in
[Things to ask for](examples/requests.md). The skill `screens:widgets` starts on, and the assistant
reads it before writing its first widget. If you switched the skill off, turn it back on in "Skills"
to use the included instructions.

To make a widget that reads from a device on your private network, give the assistant its address.
For a host name, give the private network range too. By default, approve one card to publish the
widget and another to place it on a screen. Each card shows the source.
