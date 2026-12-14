# Transcript records

Nixie keeps the model's transcript in the [event log](./event-log.md). On each thread the host can
reconstruct the next request from the latest transcript opening and the records after it. A
transcript contains copies of what the model read and wrote, including material that never appears
in chat. The host can erase those copies separately from the original messages.

```mermaid
flowchart LR
    Opening[Latest opening] --> Input[Model input]
    Inbox[Inbox and notices] --> Input
    Answer[Assistant message] --> Round[Message with all its tool results]
    Result[Tool results] --> Round
    Round --> Input
    Input --> Start[Request start]
    Start --> Guest[Loop guest]
    Guest -->|Answer| Answer
    Guest -->|No answer| End[Request end]
```

The [guest](./loop-guest.md) translates the input for one provider. The host uses
[step recovery](./loop-steps.md) to complete an unfinished round before sending the next request.

## Reading the log

A request starts before the host knows whether the guest can send it, so the start alone proves
neither delivery nor spend.

| Record                    | What the host keeps                                                       | What depends on it                                  |
| ------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------- |
| `model.transcript_opened` | System prompt, tool definitions, opening messages and a fresh cache key   | The stable prefix of each request                   |
| `model.input_added`       | Inbox messages, tool results, notices or a change to which images to send | The exact input the model can read next             |
| `model.request_started`   | Purpose, step key and a hash of the input                                 | Matching an answer or recognising a refused input   |
| `model.message`           | The assistant's answer, including calls and reasoning                     | Continuing from the answer without asking again     |
| `model.request_ended`     | How a request ended without a usable message                              | Recovery without inserting an error into the prompt |

A request can end with one message or one end record. The host links either to the start by
sequence. It stores usage when the provider reports it, even for an unsuccessful request.

## Order and identity

The host appends the results of a message's calls immediately after that message, in call order. An
inbox message can arrive between two results in the log. Putting it there in the request would split
a round. The host refuses to build an input while any call lacks its matching result.

The host hashes the input with object keys sorted in a fixed order and arrays left in place. An
image block identifies the media type, digest and byte count. The host substitutes the attachment's
bytes when it prepares the guest frame. The hash identifies the input to the adapter, so it cannot
by itself establish what a provider received.

## Images

The host limits both the number of images and their size in base64 per request. It stops an inbox
batch before the next message would take it over either limit. When one unread or unanswered record
exceeds a limit by itself, the host names it in a step error only on the first refusal. On a later
attempt, the host can omit images from older records and tell the model what it missed.

When a transcript outgrows a request, the host replaces older images with text markers in batches.
The host keeps the most recent images that fit half of both limits, taking whole records at a time.
If the newest record alone exceeds half but fits both full limits, the host keeps it. This leaves
room for later images without changing the cached prefix on every request.

The host writes the cutoff and a notice together. Each cutoff preserves earlier markers by record
and position, so a retry sees the same text. Replacing an image in a request leaves the source
intact. A model that needs a user's photo again can request it with `log.read_image` while the
source remains readable.

## Lifetime of a copy

A [forget](./forgetting.md) can reach another thread through a tool result. Nixie therefore
invalidates live transcripts across threads when a forget other than expiry finishes. The host also
checks the opening's key because key removal can succeed before the transaction that records the
invalidation commits. The host makes both checks
[when it writes a step](./loop-steps.md#interruptions-and-forgetting).

An opening older than the result retention period can still contain a copy of an expired result. The
host replaces that opening even in the middle of a turn. At the start of a turn it also checks for
changes to the system prompt, tool definitions, model or profile. A change to what a search loaded
within the transcript leaves the definitions hash alone.
