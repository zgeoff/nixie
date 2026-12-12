# Spike: which spans of a message you pasted

This spike records, in a text box, which spans of a message you typed and which arrived by paste,
drop or another route, and keeps those spans correct through later edits. The memory write rules of
[0008](../../docs/decisions/0008-memory-write-review.md) once needed the record, because a quote
from a pasted span never counted as your evidence. Memory writes now cite events and quote nothing,
so the web client keeps only the paste and drop labels from `inputType` and counts every other input
as typed. The page runs the span logic that the web client ships, so it no longer reproduces the
`unknown` labels that the findings below record.

## Question

Can a text box in the web client tell typed text from pasted text reliably, keep the spans right
when you edit around and inside a paste, and fail closed when it cannot tell? Does any keyboard path
on an Android phone insert pasted text that the client labels as typed?

## Answer

These findings describe an earlier client, which labelled an input `unknown` when it could not tell.
The client no longer applies that rule.

- Chromium, Firefox and WebKit label a paste right and keep the spans right through every edit.
- The label comes from `inputType`, and every input type outside the typed list, apart from a drop,
  becomes `unknown`.
- On Android, Gboard's clipboard chip and Gboard's own undo insert pasted text as one `insertText`,
  which the first run labelled `typed`.
- A rule that one `insertText` of more than one word counts as `unknown` caught both, and a second
  run confirmed it, once Gboard's split of a run-together word counted as typed.
- Gboard's voice typing inserts each spoken sentence as one composition of several words, which the
  voice typing run labelled `typed`, against the rule in the memory quote check of the time that
  dictated text never counts as evidence. The client applies the multi-word rule to a composition as
  well, and labels it `unknown`.
- React Native's `TextInput` has no paste event, so a multi-character insertion that no native hook
  named counts as `unknown` there.

The web client labels by `inputType`: a paste or a drop is `pasted` or `dropped`, and every other
input is `typed`, since no memory write needs the stronger claim now. A client that needs to trust
`typed` again should fail closed to `unknown` and treat a multi-word `insertText` or
`insertCompositionText` as `unknown`. A dictated single word still lands `typed` under that rule,
because a keyboard marks no dictation.

## Run it

```bash
bun install
docker run --rm --ipc=host -v "$(git rev-parse --show-toplevel)":/repo \
  -v "$(command -v bun)":/usr/local/bin/bun:ro -w /repo/research/paste-spans \
  mcr.microsoft.com/playwright:v1.61.0-noble bun browser.ts
```

The [setup](results.md#setup) gives the versions, the reason for Playwright's image, and the device
run on an Android phone.

## Results

The [results](results.md) hold the spans each browser and each Gboard path printed, the client fix,
the second Android run, the voice typing run and the React Native routes.
[voice-capture.jsonl](voice-capture.jsonl) holds the event log of the voice typing run.

## Untested

Keyboards other than Gboard, and any React Native input on a device. The
[untested list](results.md#untested) gives the rest.
