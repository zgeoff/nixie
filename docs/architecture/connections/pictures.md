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

The assistant can draw only with an [account](../assistant/models.md) that permits pictures. The
request ties that permission, the model, size and price, when known, to the pictures the assistant
wants to send. If any of those pictures counts as a user photo, the request carries that fact. A
rule that lets the assistant draw from words alone can't grant access to those photos.

Suppose the assistant asks to edit a photo and the user switches to a cheaper model before
answering. The [card](../policy/cards-and-answers.md) can be out of date because it describes the
previous choice. Once nixie has accepted the request and queued the drawing, it keeps the agreed
model and price. A later change of settings can't change what the user bought.

A rate limit or a failure known to cost nothing can leave room for another attempt. A lost answer
doesn't establish that the provider charged nothing, so nixie doesn't repeat the drawing on that
evidence.

## The picture and its source

The library decodes and re-encodes a picture before keeping it. That strips metadata such as the
location in a photo. It doesn't hide anything visible in the pixels.

Importing a photo from a message gives the library its own copy. The user can forget the message or
its [file](../platform/files.md) and keep the picture. Forgetting the picture removes the library's
private file and leaves the original message alone.
