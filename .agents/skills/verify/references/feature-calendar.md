# calendar

With a connected Google account, the assistant lists and reads its events with the `calendar` tools,
and makes, changes and cancels them. Each result that holds an event's words counts as outside
content. An invitation, a change or a cancel of an event with guests waits on a card when a guest
has no permission, and Google emails the guests once the user approves. A call for an event with no
guests asks Google to email no one.

## Sub-features

- read: `calendar.list_events` and `calendar.read_event` return the events, marked as outside
  content.
- held-invite: `calendar.create_event_with_guests` waits on the approvals page under "Routine" as
  "Invite <guest> to "<title>" on <day, date>, <time> <zone>". The card has "Send invitations",
  "Trust this place to read", "Trust this place to act", "Defer" and "Decline".
- send: after "Send invitations", nixie writes the event with `sendUpdates` set to `all`.
- no-guests: `calendar.create_event`, for an event with no guests, runs without a card, and Google
  emails no one.

## How a user reaches it

- Connect a Google account on the connections page, as the `google-connections` map says.
- Ask in the conversation to invite someone, then answer the card on "Proposals".

## How to drive it

Connect the fake Google account first, and read the writes the fake Calendar already holds, in
`data.writes`. Queue a reply that invites a guest, send a message as the `chat` map says, and wait
for the card:

```wringer
bun verify calendar written
bun verify action script-reply --text 'The invitation waits for your approval.' --calendar-invite '{"title":"Lunch with Lee","start":"2026-12-02T12:00:00+11:00","end":"2026-12-02T13:00:00+11:00","guest":"lee@example.org"}'
bun verify proposals --tool calendar.create_event_with_guests --waiting pending --wait-ms 10000
```

Run `bun verify calendar written --count <n>`, with n the number of writes the first read listed: a
held invitation writes nothing. Then queue the turn after the approval, expand the entry by its ref
on `/proposals`, and press "Send invitations":

```wringer
bun verify action script-reply --text 'The invitation is sent.'
bun verify browser click --role button --name 'Send invitations'
```

Run `bun verify calendar written --count <n+1> --send-updates all --guest lee@example.org`: one
write came, with the emails and the guest.

## Gotchas

- The card shows the time in the deployment's time zone, which the test build sets to Sydney.
- `calendar written` lists every write since the run started, and checks `--send-updates` and
  `--guest` against the last one. Pass `--count` from a read taken before the message, so a write
  that came before the approval, or no write at all, fails the check.
