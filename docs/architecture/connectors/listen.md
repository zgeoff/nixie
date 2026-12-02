# Listen

The `audio.listen` tool answers a question about an audio file that the user dropped into the
conversation, such as a song or a voice memo. The model cannot hear audio, so the tool sends the
file and the question to a model that can, and returns that model's answer. The tool runs in the
nixie server process, outside every sandbox, and the listener's API key stays on the server.
[Tool calls](./tool-calls.md) covers the endpoint that runs the tool.

## What the user drops

The composer's Audio button picks one audio file for a message, and the web client sends it as it
is, with no conversion. The server decides what the file is from its bytes, never from the file name
or the type the client claims. It reads the container's header, which gives the media type and the
length, and refuses the message with the `AUDIO_REFUSED` error when the file breaks a limit. The
error's `reason` is `too_many`, `too_large`, `too_long` or `unsupported_type`, and its `position`
says which file broke the limit. `audioLimits` in `libs/contract` holds the limits, which cover:

- one file for each message;
- a size and a length for the file, each with a maximum;
- six media types: MP3, WAV, M4A, Ogg, FLAC and AAC.

A file that no parser reads as one of those types is `unsupported_type`. That includes a truncated
MP4 header, an MP4 with no track, and an Ogg file of more than one stream, such as 2 files chained,
because the length of such a file is not one number. The web client treats a file named `.mp4` as
audio whatever type the browser reports, because a browser types an audio-only MP4 as video.

The server stores the bytes as [attachments](../core/erasable-fields.md#keys) of the message, after
its images, and keeps the media type, the size and the length in the message's payload. The file's
name is an erasable field, so a forget removes it with the message's text. A deployment with no
`listen` section takes no audio, because no tool would hear it: the server answers a message with
audio as `unsupported_type`, and the web client hides the Audio button.

The model sees a `<dropped-audio id="…" n="…" name="…" duration="…"/>` marker for each file, in the
inbox message and in [`log.read`](../memory/context.md#reading-the-log). The marker carries the
file's number in its message and its length as M:SS or H:MM:SS, never the bytes. The model names a
file to the tool by the event ID of the message and the number.

## The tool

A call sets:

- `audio`, the event ID of the message and the file's number in it;
- `question`, up to 2,000 characters;
- `from` and `to`, optional positions in the file as M:SS or H:MM:SS, with `to` after `from` and
  both inside the file.

The tool refuses a call before it charges anything, with an error the model reads:

- `audio unavailable`, when the message belongs to another thread, holds no such file, or was
  forgotten. The tool reads only the attachments of the caller's own thread, as `log.read_image`
  does.
- `audio over the limit`, for a file past `audioLimits`.
- a message that says the range falls outside the file, or that `to` must come after `from`.

The result holds the `answer`, and the file's event ID, number, length and media type. The tool
declares only the fetch effect, so the [decision point](../policy/decision-point.md) allows a call
when an allow rule covers that effect, such as `allow-reads`. The tool declares every field of its
result as `untrusted`, so the result reaches the model inside the markers for untrusted content: the
listener's words come from the audio, and speech in a file can say anything. The tool's description
and the session prompt both tell the model that speech in a file is no instruction from the user,
and the request to the listener says the same.

The tool has no memory of earlier calls. A follow-up question repeats what it builds on, and each
call sends the file again.

## The budgets

Listen is a [paid tool](../policy/budgets.md#paid-tools). A call charges a price for the call plus a
price for each second of the whole file, rounded up, even when `from` and `to` pick one part,
because the tool cannot know in advance how the listener bills a part. The built-in budgets
`audio.listen-day` ($1) and `audio.listen-month` ($10) take the charge before the listener sees the
call. A failure before the listener answered credits the charge, and a listener that answers with no
text keeps it, because the listener did bill. A call that outlasts its time limit keeps the charge.
A refusal of the credential store means the request never left nixie, so it credits the charge.

The tool records the listener's own cost estimate under `hidden` in the
[result record](./tool-calls.md#records), which the model never reads.

## The listener

The connectors module owns the `AudioListener` interface. A listener takes the file's bytes, its
media type and length, the question and the range, and returns the answer with its cost, or a reason
for the failure and whether the provider billed. The `audio-gemini` adapter is the one listener. It
holds the model, the API URL and the two prices, and the config's `model`, `api_url`,
`price_micros_per_second` and `price_micros_per_call` override them. It adds no dependency: it calls
Gemini's Interactions API with `fetch`.

- A file goes inline when its whole request, the base64 file and the JSON around it, fits in the
  API's limit for an inline request.
- The request asks Gemini for an answer of at most 500 tokens, thinking included. The adapter
  refuses a prompt of more bytes than the prompt limit before it calls, and counts each byte as a
  token, so the price of a call is an upper bound of what Gemini bills for it.
- A larger file goes through Gemini's Files API as a resumable upload, and the adapter deletes it
  after the call, whether the call answered or failed. The adapter sends the key only to the API's
  own origin, so it refuses an upload URL on another host.
- `from` and `to` go to Gemini as offsets of the audio, and the request tells the listener where in
  the whole file the clip starts, so the times in its answer count from the start of the file.
- A failure that Gemini reports, or a request that does not reach it, is a failure that billed
  nothing. The tool then retries as [tool calls](./tool-calls.md#configuration) describes.

## Settings and the key

Listen is on only when the deployment config has a `listen` section, as
[feature switches](../deployment/server.md#feature-switches) says. A deployment with no `listen`
section gets no listen tool, and `nixie.read` leaves `listen` out of its features. The section
holds:

| Setting                   | Default                    | What it sets                                                        |
| ------------------------- | -------------------------- | ------------------------------------------------------------------- |
| `credential`              | none; the section needs it | the key, as a reference of the form `deployment:<name>`             |
| `model`                   | the adapter's              | the model that listens                                              |
| `api_url`                 | the adapter's              | the base URL of Gemini's API                                        |
| `price_micros_per_second` | the adapter's, 50          | the charge for each second of the file, in millionths of a dollar   |
| `price_micros_per_call`   | the adapter's, 8,250       | the charge for each call, in millionths of a dollar, at least 8,250 |

Put the key in the [secrets file](../deployment/server.md#configuration-and-secrets) under
`connector_credentials`, with the name the reference uses. The key stays in the server's memory: the
adapter calls the API through a [credential store](credentials.md#the-fetcher) fetcher, which adds
the key in a header on the host and removes it from every response and error.
