# Mail and texts

The assistant can find a message even if its arrival woke nobody. nixie keeps a local mailbox and a
local history of texts to the connected number. A task can wait for a particular reply. When a
message arrives, nixie checks which waits it matches before waking the conversation or a task.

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

The assistant's mailbox is separate from the user's [connected Google accounts](connections.md). A
[thread in nixie](../assistant/threads.md) holds work for the assistant. An email thread groups
messages by which ones they reply to. Two tasks can read the same exchange without sharing their
work.

## What counts as new

nixie checks for new messages by asking each service periodically. The mail service can lose its
place in the inbox and list old mail again. A new text can push a message from one page of results
to the next while nixie reads them.

For both services, nixie ignores messages from before the connection began and counts each provider
ID once. A message the user forgot still counts as received. Otherwise the next check could bring
the words back.

Suppose the user switches mailboxes while nixie downloads an attachment. If the server saved its
place in the new inbox using the old mailbox's answer, it could skip mail. It checks that the same
mailbox is still connected before it saves the mail, the news for waiting threads and its place in
the inbox together.

Forgetting an email removes its private attachments. If the user saved an attachment separately,
that [file](../platform/files.md) stays available even after the email is gone.

## A reply before the send finishes

A recipient can reply before the mail host tells nixie that the original went out. The server
records the outgoing message's place in the mail thread and any requested wait for a reply before it
sends. An incoming reply can then find its task even while the original [send](../policy/sends.md)
still has an unknown outcome.

The mail host can confirm a send by finding its message ID. Failure to find it proves little while
the message could still be on its way. For [texts](../../guides/texts.md), the same words can go to
the same number twice. Even a single match at the provider is ambiguous if another identical send is
unsettled. The server checks for a competing send both before and after asking the provider.
