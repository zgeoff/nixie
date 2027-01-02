# Get notices on your phone and computer

When you leave nixie, you get one notice with a line for each card that needs your answer and for
each thing nixie can't do until it is fixed, such as use a Google account whose sign-in ended. Even
while you have nixie open, you can get a message from the assistant or a notice that nixie is
calling. Ordinary replies in the conversation don't trigger notices. Your phone shows the text on
the lock screen unless you turn off notification previews.

Turn notices on in each browser where you want them. nixie makes its own keys for them, so you need
no account.

## On a computer or an Android phone

1. Open nixie at its [HTTPS address](connect-services.md#before-you-connect-anything), and sign in.
2. On the first visit, turn on "Notifications". Later, open "This browser" in Tinker.
3. When the browser asks, allow them.

## On an iPhone or iPad

Safari sends notices only to a web app on the Home Screen, from iOS and iPadOS 16.4.

1. Open nixie in Safari. In the share menu, choose "Add to Home Screen".
2. Open nixie from its new icon. When it asks for a code, get one with `nixie enrol-code` on the
   host.
3. On the first visit, turn on "Notifications". Later, open "This browser" in Tinker.
4. When the iPhone or iPad asks, allow them.

## Set quiet hours

In Tinker, open "General". Under "Quiet hours", fill in "From" and "Until" and press "Save". Use
nixie's time zone. The hours apply to every device. Urgent messages, urgent approvals and
[rings](voice-calls.md#let-the-assistant-ring-you) can still reach you.

## When something stops working

Every page shows a line for each thing nixie can't do until it is fixed. Press the line to open the
page that fixes it. The line and its part of the notice go once nixie finds it fixed.

To have an agent act on these too, ask it in a thread to watch for platform issues. It then hears
when one starts and when it clears. To end the watch, open "Triggers" in Yap, open the menu beside
the trigger and choose "Stop trigger". Press "Stop trigger" to confirm.

## When no notice comes

- When the page says that notices are blocked, allow them for nixie in the browser's settings.
- To get an alert for a new card, close or hide every nixie window and wait 2 minutes. If you answer
  a card with a window open, nixie can still update the earlier notice silently.
- Check that nixie's host can reach the internet. Each notice goes through the push service of the
  browser's maker.

To stop notices on this device, open "This browser" in Tinker and turn off "Notifications".
