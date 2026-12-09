# The channel adapter

- Decisions: [0002](../../../decisions/0002-approvals.md),
  [0006](../../../decisions/0006-own-client.md)

A channel adapter connects one way of reaching you to nixie. A full channel carries the conversation
and the approvals, and nixie's own client is the only one in the first build. A chat channel carries
the conversation, and each of its approvals opens the client. The push notifier carries only a
content-free notice with a link to the client, as
[Notices](../../../architecture/channels/web-client.md#push-subscriptions-and-notices) describes,
and it is no adapter. Every adapter resolves each inbound event to you through the identity record,
or refuses it.

## The interface

```ts
interface ChannelAdapter {
  id: string; // such as 'client'
  carries: { conversation: boolean; approvals: boolean; voice: boolean };
  start(context: ChannelContext): Promise<void>;
  stop(): Promise<void>;
}

interface ChannelContext {
  resolveIdentity(channelId: string, externalId: string): Identity | null;
  receiveMessage(message: InboundMessage): Promise<MessageReceipt>;
  receiveAction(action: CheckedAction): Promise<ActionResult>;
  refuse(event: RefusedEvent): Promise<void>;
  follow(after: number, signal: AbortSignal): AsyncIterable<LiveUpdate>;
}
```

`receiveMessage` records your message and routes it. `receiveAction` takes every checked action,
such as approve, defer, pause or move, each with its own typed input and record. `follow` streams
the event log. A chat message never reaches `receiveAction`. **Why:** an approval is an action nixie
checks, so no text path can reach it.

## The identity record

nixie keeps one identity record for you, with one row per channel identity: its channel, its
external ID (a device session, or a chat app's user and private chat), a label, when it was paired,
when it was last seen, and when it was revoked. Every message and checked action records the row it
came through, and a revoked row resolves to nobody. **Why:** one record lets a later channel join
the same conversation.

An event that resolves to nobody gets a refusal record with its channel, external ID and time, and
none of its content, at most one per external ID per hour. **Why:** a stranger's text is untrusted
content nobody asked nixie to keep.

The client's adapter is the [typed API](client.md), and the web client and the Expo app are one
channel with one identity row per device.

## Room for later channels

The interface takes later adapters without a change to the core: native push for the Expo app, and a
chat app as a full channel, opt-in under [0006](../../../decisions/0006-own-client.md).
