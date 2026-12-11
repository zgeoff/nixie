# calendar

With a connected Google account, the assistant lists and reads its events with the `calendar` tools,
and makes, changes and cancels them. An invitation, or a change or cancel of an event with guests,
waits on a card when a guest has no permission, and Google emails the guests once the user approves.

## Sub-features

- read: `calendar.list_events` returns the events, marked as outside content.
- read-event: `calendar.read_event` returns one event, marked as outside content. Can't be driven:
  no `script-reply` option makes that call.
- held-invite: `calendar.create_event_with_guests` waits on the approvals page as an invitation
  card, with the guest, the title and the time, and writes nothing until the user answers.
- send: "Send invitations" writes the event with its guest, and asks Google to email the guests.
- no-guests: `calendar.create_event`, for an event with no guests, asks Google to email no one.
  Can't be driven: no `script-reply` option makes that call.
- change and cancel with guests: they wait on a card as the invitation does. Can't be driven: no
  `script-reply` option makes those calls.

## How a user reaches it

- Connect a Google account, as the [google-connections map](feature-google-connections.md) says.
- Ask in the conversation to invite someone, then answer the card on "Proposals".

## How to drive it

Connect the account first, with `bun verify action connect-google`. Queue a reply that invites a
guest to an event with a title no earlier check used, send a message as the
[chat map](feature-chat.md) says, and wait for the card:

```wringer
bun verify action script-reply --text 'The invitation waits for your approval.' --calendar-invite '{"title":"Lunch with Lee","start":"2026-12-02T12:00:00+11:00","end":"2026-12-02T13:00:00+11:00","guest":"lee@example.org"}'
bun verify proposals --tool calendar.create_event_with_guests
bun verify calendar written
```

The held call is in `data.proposals`, and `data.writes` holds no event "Lunch with Lee". Queue the
turn after the approval, expand the entry on `/proposals`, press "Send invitations", and read the
writes again:

```wringer
bun verify action script-reply --text 'The invitation is sent.'
bun verify browser click --role button --name 'Send invitations'
bun verify calendar written
```

Now `data.writes` holds "Lunch with Lee", with the guest and the emails it asked Google for.

## Gotchas

- `calendar written` lists every write since the app started, so find your event by its title.
