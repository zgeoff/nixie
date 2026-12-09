# Images

The assistant draws a picture, looks at it, and asks for a change, pass after pass. `image.draw`
makes a new image from a prompt, or edits a stored image when the call names it in `from`. nixie
stores every image it gets back and sends the stored bytes with each edit, so no pass depends on
state that a provider keeps. The tools run in the nixie server process, outside every sandbox, and
each provider's API key stays there. [Tool calls](./tool-calls.md) covers the endpoint that runs
them.

## The tools

| Tool           | Effects | What it does                                                                              |
| -------------- | ------- | ----------------------------------------------------------------------------------------- |
| `image.draw`   | `fetch` | Draws a new image, or with `from` edits one. The call is paid.                            |
| `image.import` | `note`  | Keeps a code-run file or a photo of the user as an image, as a PNG scaled to 2048 pixels. |
| `image.list`   | `note`  | Lists images, newest first, 20 a page, filtered by `isPinned` or by `from`.               |
| `image.read`   | `note`  | Shows a stored image again with the prompt it was drawn from.                             |
| `image.name`   | `note`  | Names an image, or clears the name with `null`.                                           |
| `image.pin`    | `note`  | Marks an image so `image.list` can filter on it. `image.unpin` clears the mark.           |

All 7 run [direct](./tool-calls.md#a-tool-definition), except a draw that sends a photo of the user,
as [photos of the user](#photos-of-the-user) says.

To turn images on, add an `images` section to the deployment config, as
[feature switches](../deployment/server.md#feature-switches) explains. With no `images` section,
nixie offers no image tool, `nixie.read` leaves `images` out of its features, and each `images`
procedure of the gallery answers `FEATURE_OFF`. The web client then hides the Images page, and shows
each stored image that a note embeds as unavailable. The stored images stay, and once the section is
back, the gallery and the notes show them again.

`image.draw` takes a prompt of 1 to 4,000 characters, and optionally:

- `size`, one of `1024x1024`, `1536x1024` and `1024x1536`, for a new image. An edit takes its size
  from its source, so the tool refuses a call that sets both `from` and `size`.
- `from`, the image to edit.
- `references`, up to 4 image IDs that the provider sees beside the prompt, so a subject stays the
  same.
- `profile`, a key of `images.profiles`. The `images.default` profile answers when it is absent.

When the source of an edit is not one of the 3 sizes, such as an import, nixie scales it to fit the
size nearest its shape and pads it to that size with transparent pixels before it goes to the
provider. The edit comes back at that size, and the price follows that size.

The tool's description lists every configured profile with its model, one line each, and names the
default. A result gives the image's short ID, its `from`, the `profile` and `model` that drew it,
its size, `isShown` and `roomLeft`. `isShown` is true when the picture came back to the model, and
it does not mean the user saw it. `roomLeft` is how many more images at the largest size the
session's caps still take. The picture itself comes beside the result, as with
[web fetch images](./web-fetch-images.md), and counts against the same session caps. `isShown` is
false on `image.read` and `image.import` when the caps leave no room. In the chat, the user sees a
picture only when the model sends it with [`file.send`](./code-tool.md#sending-a-file). The user can
also open a stored picture on the [images page](../channels/client.md#the-images-page).

## Refusals

A refusal of nixie's own check is a result with a `refusalCode`, never a thrown error. The model
reads it and chooses. What the provider says goes by the
[connector error codes](tool-calls.md#a-failed-direct-call): a refusal is `refused`, a 429 is
`rate_limited`, an error answer or a reply that is too big or does not decode is `failed`, and a
draw that passes its time limit or throws is `no_answer`. Each of these 4 is an error whose message
holds the code as JSON. A charge that the provider did not bill is credited, and nixie never retries
a draw by itself.

| Code                               | Cause                                                                      |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `UNKNOWN_IMAGE`, `IMAGE_FORGOTTEN` | A `from` or a reference names no image, or one the user forgot             |
| `UNKNOWN_PROFILE`                  | `profile` names no key of `images.profiles`                                |
| `NO_EDIT`                          | The profile's provider takes no source or no references                    |
| `IMAGE_CAPS_FULL`                  | The session has no room for another image; the result sets `roomLeft` to 0 |

`image.import` also returns `UNKNOWN_FILE`, `FILE_FORGOTTEN`, `UNKNOWN_PHOTO` and `NOT_IMAGE`.
`image.name`, `image.pin`, `image.unpin` and `image.read` return `UNKNOWN_IMAGE` or
`IMAGE_FORGOTTEN`. nixie never tries another profile on its own. The model retries a refused prompt
on another profile by calling `image.draw` again with `profile`.

## The charge

`image.draw` is a [paid tool](../policy/budgets.md#paid-tools) whose price depends on its input. The
profile's `prices` give the micros per image for each size, and the paid call reads the price after
it checks the input. The call runs in this order:

1. `check` refuses an unknown image, an unknown profile, a profile that takes no edit, and a full
   session, before anything is charged. A check that passes holds room for one image at the largest
   size under the call's ID, so draws that run side by side cannot take the same last room. The call
   frees the hold when it reserves its picture, and when it ends without running.
2. The call charges `image.draw-day` ($2) and `image.draw-month` ($20) in the transaction that
   writes its `tool_called` record, then runs.
3. A refusal or a failure other than a timeout credits the charge, in the transaction that writes
   its `tool_result` record, unless the provider billed the call. An unbilled refusal is credited; a
   billed one stands.
4. A timeout keeps the charge, because the image may exist at the provider.

Image calls bypass the model gateway, so the [spending stop](../policy/model-gateway.md) never
counts them. The cost sits under the result's `hidden.costUSD`, which the model never reads.

## Photos of the user

A draw whose `from` or `references` names an image imported from a photo sends that photo to the
provider. For that call, the tool's `prepare` hook reports the provider as the destination and adds
the effect `send` to the tool's `fetch`, so the [decision point](../policy/decision-point.md) treats
the draw as a send: a rule that allows sends to that provider runs it direct, and otherwise it
queues as a proposal for the user. The proposal's input holds the image IDs and its destination is
the provider. The proposal's card shows each photo among them, read from the stored image when the
card is read. When the user approves, the call runs `prepare` again, and a destination that changed
since the proposal makes the call return `changed` and run nothing.

## The provider interface

```ts
// connectors module. Adapters: image-openai, image-gemini.
interface ImageProvider {
  takes: { source: boolean; references: boolean };
  draw(request: DrawRequest): Promise<DrawReply>;
}

type DrawReply =
  | { kind: 'image'; mediaType: string; bytes: Uint8Array }
  | { kind: 'refused'; reason: 'safety' | 'other'; message: string; isBilled: boolean }
  | { kind: 'rate_limited'; reason: string; retryAfterMs: number | null; isBilled: boolean }
  | { kind: 'failed'; reason: string; isBilled: boolean };
```

A request carries the model, the prompt, the size, the source bytes of an edit, the reference bytes
and an abort signal that fires after `drawTimeoutMs`, from `image-limits.ts`. An adapter throws when
the signal aborts, and the tool then returns `no_answer`. An adapter holds no key: it sends each
request through the `ProviderFetch` that the server passes in, which adds the key on the host. The
[tool-result scan](credentials.md#fingerprints-and-own-values) replaces any secret in a reason the
adapter returns with `[secret removed]`. The tool never keeps the text of a thrown error.

| Adapter        | Request                                                                                                                      | Refusal                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `image-openai` | `images/generations` as JSON, or `images/edits` as multipart with each `image[]`                                             | Error code `moderation_blocked`; billed only when the moderation stage is output |
| `image-gemini` | `interactions` with an image `response_format` for JPEG, the one image type the API gives; the aspect ratio follows the size | A reply with no image block, billed; a 400 that names a safety block, not billed |

On a 429, the adapter returns `rate_limited` unbilled, with the retry time that the `Retry-After`
header names, and the tool reports it as `rate_limited`. `image.draw` sets `reachesProvider`, so the
endpoint [retries](tool-calls.md#a-failed-direct-call) a rate limit and any unbilled failure that
can clear. A draw outlasts the endpoint's time budget, so it keeps its own timeout and ignores the
budget's abort signal, which is the one exception to the rule in tool-calls that a tool passes its
call's signal to each request. A billed failure is never retried. On any other HTTP error, or when
the host is unreachable, the adapter returns `failed` unbilled. On a 200 reply that it cannot read,
it returns `failed` billed, because the provider answered.

## The config

```yaml
images:
  default: openai # the profile a draw with no profile uses
  profiles:
    openai:
      provider: openai # the ID of an image adapter: openai or gemini
      model: gpt-image-1
      credential: deployment:openai-images # a connector_credentials entry
      prices: { '1024x1024': 42000, '1536x1024': 63000, '1024x1536': 63000 } # micros per image
    google:
      provider: gemini
      model: gemini-2.5-flash-image
      credential: deployment:gemini-images
      prices: { '1024x1024': 39000, '1536x1024': 39000, '1024x1536': 39000 }
```

`default` names the profile that answers a draw with no `profile`, and the section needs it. The
shipped configs of the Compose recipe, the Kubernetes manifests and the preview set an OpenAI
profile there, and keep a Gemini profile beside it for the model to retry a refused prompt on, so
their secrets file needs an `openai-images` and a `gemini-images` entry under
`connector_credentials`. nixie refuses to start when a profile names a credential that the secrets
file lacks, when `prices` lacks a size, when `default` names no profile, or when `provider` names no
image adapter. Each adapter holds its provider's public API address and where the key goes, and the
model IDs come from the config alone.

## Storage

Each image keeps its bytes in the attachments of the `tool_result` record of the call that made it,
and a row in the `images` table, which the call writes in the same transaction as the record:

| Column                                           | Holds                                                                 |
| ------------------------------------------------ | --------------------------------------------------------------------- |
| `image_id`, `uuid`                               | The short ID the model sees, and the UUID under the result's `hidden` |
| `sequence`, `position`                           | The record and the attachment that hold the bytes                     |
| `parent_id`                                      | The image an edit started from                                        |
| `source`, `source_seq`                           | `draw`, `file` or `photo`; an import's original record                |
| `is_pinned`                                      | The latest `image.pinned` or `image.unpinned` record                  |
| `profile`, `model`                               | The profile and model of a draw; null for an import                   |
| `media_type`, `size`, `byte_count`, `created_at` | The stored PNG                                                        |

nixie stores every image as PNG, converting a provider's reply first, and refuses a reply over
`maxStoredBytes` in `image-limits.ts`. The prompt and the references sit among the call record's
erasable fields, never in the table. An image ID resolves on every thread, and
[`file.send`](./code-tool.md#sending-a-file) takes one to show the image under a reply.

`image.name` writes an `image.named` record, whose name is erasable, and `image.pin` and
`image.unpin` write `image.pinned` and `image.unpinned` records.

A [forget](../core/erasable-fields.md#removing-a-key) of a call's record makes its image unreadable
and leaves the row, so the edit chain keeps its shape. The forget cleanup also removes the key of
each image imported from the forgotten record, so a forgotten photo erases its imports. A source, a
reference and a provider reply never count against the session's image caps; only the picture shown
beside a result does.

The web client's [images page](../channels/client.md#the-images-page) reads the stored images
through [the `images` calls](../channels/api.md#reading-and-forgetting-images). Its forget takes the
call record, the result record, every name record and every tool record that quotes the name or
prompt of one image. Once its `erasure.started` is written, the images page, the image reader and
the image tools treat the image as forgotten, even before its keys go.
