# Sends and lost replies

A mail host can accept a message just before nixie loses its connection. The user still wants one
message delivered. The server records what the [action](actions.md) asked it to send. It tracks the
evidence of delivery separately so a lost reply doesn't trigger a second message.

```mermaid
flowchart TD
    Commit[Server saves the request] --> Queue[Queued send]
    Queue --> Check{Can it still go?}
    Check -->|Yes| Attempt[Recorded attempt]
    Check -->|Needs approval| Card[Question]
    Card -->|Approved| Queue
    Attempt -->|Confirmed| Outcome[Recorded outcome]
    Attempt -->|Temporary refusal and tries left| Queue
    Attempt -->|Reply lost| Unknown[Uncertain delivery]
    Unknown -->|Service can check| Probe[Probe]
    Probe -->|Found| Outcome
    Probe -->|Proven absent and tries left| Queue
    Probe -->|Inconclusive| Decision[Retry decision]
    Unknown -->|No probe| Decision
    Decision -->|Safe to repeat| Queue
    Decision -->|Still uncertain| End[Ask the user or record failure]
```

A probe asks the service what happened without repeating the original request. What counts as proof
depends on the service. The server decides whether to try again, including after a restart. The
[network](outside-access.md) limits where each attempt can go.

## A crash just before delivery

The server queues the message when it saves the action. If saving fails, the message can't go out.
When the time comes to send it, the server records that an attempt is starting before it contacts
the mail host.

A crash just before the message leaves looks exactly like a crash just after the mail host accepted
it. In either case, the server knows someone began the attempt. Finding no receipt after a restart
is never enough to start over.

The server checks the [rules](rules.md) again before an attempt. An additional destination can
require a new answer even when the rules allow the action. The user who approved the first
destination hasn't seen the second. Stopping an attempt can prevent future work, but it can't recall
a request already on the wire.

## Evidence of delivery

The [mail and text services](../connections/mail.md) can offer different evidence even for the same
words sent to the same person. A probe can confirm a message by its ID in the sending mailbox. If
the user has changed mailboxes, an empty search of the new one can't settle what happened in the old
one.

When a service reports that it's still working, the kernel can check again without starting the work
over. A service that can prove the request is missing allows another attempt within the retry limit.
An inconclusive check can't serve as that proof.

## Action keys and send keys

The caller gives nixie an action key to distinguish a retry from a new request. The service outside
nixie can use a separate key for the send. After a definite refusal the next attempt can use a new
key, because the service might otherwise replay the refusal. An attempt that might have succeeded
keeps its key.

Some requests are harmless to repeat. For others without a probe, the only protection against
duplication is the service's promise to recognise the key for a limited time. The server checks that
time again when the attempt starts. Waiting for an answer or restarting the server can use up the
window. After a [restore](../../runbooks/backup-and-restore.md), the copy can predate the last key
the service saw, so the key alone no longer justifies a retry.

## When nobody can tell

Depending on the kind of work, nixie reports failure with delivery still possible or asks the user.
The user can [answer the question](cards-and-answers.md) by confirming delivery, dropping the send
or requesting another attempt. Dropping the send ends the work in nixie without settling whether the
service received it.

Forgetting a note that the assistant quoted in a queued message leaves the message in the queue.
Forgetting the sending action itself cancels its pending sends. Neither can recall a message the
service already received.
