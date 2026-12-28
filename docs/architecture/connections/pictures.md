# Sending a picture to draw from

The assistant can ask for a drawing using words alone or send a picture to edit. The second request
can disclose a photo even when the prompt reveals nothing. The user's permission to draw therefore
has to distinguish the two, including when the photo comes from the picture library.

```mermaid
flowchart LR
    Source[Source picture] --> Plan[Drawing request]
    Profile[Model and price] --> Plan
    Plan --> Rules[Rules]
    Rules -->|Ask| Card[Approval card]
    Card -->|Check again| Plan
    Rules -->|Allow| Queue[Queued drawing]
    Queue --> Provider[Provider]
    Provider --> Library[Picture library]
```

The [rules](../policy/rules.md) judge what would leave nixie. The [send](../policy/sends.md) records
the outcome, including when the provider might have charged for a drawing that never came back.

## Before and after approval

The drawing request ties the provider, size and price, when known, to the pictures the assistant
wants to send. If any of those pictures counts as a user photo, the request carries that fact. A
rule that lets the assistant draw from words alone can't grant access to those photos.

Changing the selected profile can make a waiting [card](../policy/cards-and-answers.md) stale. Once
the action commits, the queued drawing keeps the agreed model and price. Looking up the current
profile at dispatch would let a later edit change what the user bought.

A rate limit or a failure known to cost nothing can leave room for another attempt. A lost answer
doesn't establish that the provider charged nothing, so nixie doesn't repeat the drawing on that
evidence.

## The picture and its source

The library decodes and re-encodes a picture before keeping it. That strips metadata such as the
location in a photo. It doesn't hide anything visible in the pixels.

The user can forget the source [file](../platform/files.md), message or code run and keep an
imported picture. When the user forgets the picture, nixie removes the library's private file.
