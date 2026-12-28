# Mail and texts

The assistant can find a message even if its arrival woke nobody. nixie keeps a local mailbox and a
local history of texts to the connected number. A trigger decides which arrivals deserve the
attention of the conversation or a task.

```mermaid
flowchart LR
    Host[Mail host or text service] -->|Poll| New[New arrivals]
    New --> Local[Local messages]
    New --> Match[Trigger match]
    Match -->|Wake| Thread[Conversation or task]
    Thread -->|Look up earlier messages| Local
    Thread -->|Send or reply| Send[Outgoing message]
    Send --> Host
```

The assistant's mailbox is separate from the user's [connected Google accounts](connections.md). The
[thread](../assistant/threads.md) that receives a wake can do other work between replies. A mail
thread groups related messages by their references, regardless of which task reads them.

## What counts as new

A mail host can lose the place it gave nixie in the inbox and list old mail again. A text arriving
during a poll can push another text onto a second page of results. For both services, nixie ignores
messages from before the connection began and counts each provider ID once. For texts, even an ID
whose words the user forgot still counts as received. Otherwise the next poll could bring the words
back.

Mail attachments can take time to prepare. The server checks that the same mailbox is still
connected before it commits the incoming mail, its triggers and the new position in the inbox
together. A poll that finishes after a change of mailbox can't advance the replacement's position.

## A reply before the send finishes

A recipient can reply before the mail host tells nixie that the original went out. The server
records the outgoing message's place in the mail thread and any requested wait for a reply before it
sends. An incoming reply can then find its task even while the original [send](../policy/sends.md)
still has an unknown outcome.

The mail host can confirm a send by finding its message ID. Failure to find it proves little while
the message could still be on its way. For [texts](../../guides/texts.md), the same words can go to
the same number twice. Even a single match at the provider is ambiguous if another identical send is
unsettled. The server checks for a competing send both before and after asking the provider.
