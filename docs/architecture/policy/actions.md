# Actions

Sending a message is one kind of work nixie can do, called an operation. Asking nixie to send a
particular message is an action. Agents and the user's browser can both request actions. The same
part of the server, the kernel, checks who is asking and keeps track of what happened.

```mermaid
flowchart TD
    Request[Request] --> Check{Can this caller make this request?}
    Check -->|No| Refuse[Refuse]
    Check -->|Yes| Rules{What do the rules say?}
    Rules -->|Deny| Refuse
    Rules -->|Ask| Card[Approval card]
    Rules -->|Allow| Work[Prepare the action]
    Card -->|Approve| Work
    Card -->|Reject| Refuse
    Work --> Again{Still allowed?}
    Again -->|Yes| Commit[Save the changes and result together]
    Again -->|No| Stop[Stop or ask again]
    Commit -->|Outside work| Send[Queued send]
```

The [features](../server/features.md) tell the kernel what each operation would do. The
[rules](rules.md) judge the particular action. A [card](cards-and-answers.md) can wait for an answer
while the assistant carries on with other work.

## Who can ask

An agent can have access to one tool on a connected server. Even a rule that allows all reads can't
give the agent the other tools on that server. The rules can still refuse a particular use of the
tool the agent has.

The kernel keeps the caller's limits with a waiting action or a queued [send](sends.md). A later
change to the thread that asked can't give the action more power while it waits. If the operation
itself is gone, the kernel can't run it.

Hiding a tool from the assistant doesn't revoke access. The assistant might already have seen the
tool, for example just before the user disconnected a mailbox. The server still has to check that
the request makes sense before it can ask the user to approve it.

## What can change before the result

Saving an attachment from a message can take time. The server reads the attachment and sets aside
the bytes without holding up other changes to the database. If the user forgets the message in the
meantime, the action keeps running. But saving an attachment requires the original message to exist.
nixie checks again just before it saves the [file](../platform/files.md) and refuses if the message
has gone.

[Forgetting an item](../../decisions/0072-forget-is-narrow.md) doesn't cancel an independent action
that used it. Forgetting the action itself interrupts its preparation. A tool result or a notice
that already quoted the action keeps its own words.

The kernel also checks the rules again before saving the changes. A new restriction can stop an
action that was allowed when it began. Even a read has limits on what it can record. For instance, a
paid search can record its cost without gaining permission to edit the user's data.

The server saves the local changes, the result and any instruction to send something outside nixie
together. If the change fails, the server discards the instruction too. If it succeeds, activity can
show that the action has queued a [send that still awaits delivery](sends.md).

## One request or two

Suppose the browser loses its connection after asking nixie to send a message. The user might also
mean to send those exact words twice. The text can't tell the server which happened.

A caller that might need to try again gives the request a key, a label it reuses for that one
action. While nixie holds the key for that operation, a repeat with the same input gets the current
outcome. A question might now have an answer. A repeat with different input fails. A new key means a
new request, even when the words match. A [script](../assistant/scripts.md) can also look up a
previous result without repeating the input.

One actor can do work for different people. When a distribution gives that work a requester and an
audience, the kernel checks the caller, actor, requester and audience before it returns a result by
key or tells the caller that the input changed. A caller can't restart the action with a key used
for someone else.

A refusal normally keeps the key too. If all that was missing was
[proof of the user's presence](devices.md), the rules can let the caller use the key again with
better proof. Once preparation has begun, even that refusal keeps the key because the work might
already have had an effect.

### Secrets in a repeat

The action record leaves out fields marked secret, even from the fingerprint the server uses to
compare requests. A fingerprint that included a short card code could let someone with the key used
to make it try each possible code. Changing only a secret therefore still looks like the same
request. To submit a correction, the caller needs a new key.

The assistant sees a mark in place of every result field declared secret. A tool can still be
available to the assistant when its result includes such a field. For example, the assistant can see
whether vault locks are set up and how many entries are locked. It sees a mark for the lock details.

A repeat can return a kept result even after the user forgets an item the action read. The assistant
receives the marked result when secret fields were omitted. If a caller needs the original secret
value, or the kept result is gone, the repeat fails without running the operation again.

While a card waits for an answer, nixie keeps an encrypted copy of a supplied secret, such as a
pasted API key, apart from the action record. The copy survives a restart. nixie omits it from the
card, activity and log exports. The copy stays while the card holds an approval during a pause.
nixie erases the copy once it settles the card. A card can also wait with a
[reference to a secret in the vault](secrets.md). A key the user typed in chat stays in the message.

## A pause, a stop or a crash

A pause can hold an approval and delay a queued send. It lets preparation already under way
continue. See
[what happens when the user stops a turn](../assistant/conversation.md#when-the-user-cuts-in).

For a request with a key or an approval, the kernel records the start before preparation. If the
server crashes during that work, the record tells the next process it may be too late to try again.
The action fails with a warning that part of the work might have happened.

After a [restore](../platform/backups.md), even an absent key proves little. The copy could predate
a successful action. For example, a [script](../assistant/scripts.md) can't safely repeat a call
just because it finds no record of sending the message.
