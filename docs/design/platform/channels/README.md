# Channels design

Channels cover how you reach nixie and how nixie reaches you: nixie's own client, the push notifier,
and the trigger sources that start work without you.

- [The client](client.md) — the web client and the Expo app, the typed API, device sessions, sending
  a message with its paste spans, messages into a running task, and deep links
- [The channel adapter](channel-adapter.md) — the interface, the identity record, refusals, and the
  web push notifier with its content-free notice
- [The live view and the dashboard](live-view.md) — the 2 tiers, a task as a conversation, stepping
  in, and how the client stays current
- [The trigger source](trigger-source.md) — the interface, schedules and polls
