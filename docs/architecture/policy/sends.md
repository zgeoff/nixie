# Sends and lost replies

A mail host can accept a message just before nixie loses its connection. The user still wants one
message delivered. The kernel keeps what the [action](actions.md) committed to send separately from
what it knows about delivery, so losing a reply doesn't turn into permission to send again.

```mermaid
flowchart TD
    Commit[Action commits the intent] --> Queue[Queued send]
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

A probe asks the service what happened without repeating the original request. The feature knows
what would prove delivery. The kernel owns the decision to try again, including after a restart. The
[network](outside-access.md) limits where each attempt can go.

## The gap between two commits

The server commits the intent with the action so an action that rolls back can't reach the service.
It records the start of an attempt before making the request outside the transaction. A crash after
that record can leave exactly the same evidence whether the request reached the service or never
left the server.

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

A caller's key lets nixie recognise a repeated request for the same action. The service outside
nixie can use a separate key for the send. After a definite refusal the next attempt can use a new
key, because the service might otherwise replay the refusal. An attempt that might have succeeded
keeps its key.

Some requests are harmless to repeat. For others without a probe, the only protection against
duplication is the service's promise to recognise the key for a limited time. The kernel checks that
time again when the attempt starts. Waiting for an answer or restarting the server can use up the
window. After a [restore](../../runbooks/backup-and-restore.md), the copy can predate the last key
the service saw, so the key alone no longer justifies a retry.

## When nobody can tell

The feature chooses whether to report failure with delivery still possible or to ask the user. The
[question](cards-and-answers.md) lets the user record that it happened, drop the send or request
another attempt. Dropping it ends the work in nixie. It says nothing about what the service did.
