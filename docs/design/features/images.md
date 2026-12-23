# Images

You ask for a picture, and the assistant draws it or edits one that nixie keeps. Each picture stays
in a library that the assistant can search and you can browse, so a change starts from the stored
picture and never from the assistant's memory of it. The assistant can also look closely at part of
any picture it may open.

This early sketch checks the core's contracts against a real feature, and a builder needs a full
design before starting.

## Behaviours

| What v1 does                                                                                                                                                                         | In v2                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draws from a prompt, at one of 3 sizes, with the profile the call names or the default                                                                                               | Kept                                                                                                                                                                                                           |
| Edits a stored picture, padding it to the nearest size the provider draws                                                                                                            | Kept                                                                                                                                                                                                           |
| Takes up to 4 stored pictures as references                                                                                                                                          | Kept                                                                                                                                                                                                           |
| Asks before it sends a photo of yours to a provider, unless a rule allows it. Any other draw, an edit of an earlier drawing of your photo too, names no destination and runs unasked | Changed: every draw names its provider, because it goes outside. The starter rules allow `images.draw` anywhere, and a draw from a photo adds `images.send-photo`, which they leave out, so the same draws ask |
| Lists the profiles when it refuses a draw before asking the provider, such as for an unknown profile                                                                                 | Kept                                                                                                                                                                                                           |
| Passes on the provider's own refusal, and leaves the next try to the assistant                                                                                                       | Kept                                                                                                                                                                                                           |
| Tries a rate limit or a failure that cost nothing again within the call, up to 3 attempts in all, and never after a charge                                                           | Kept, inside one attempt of the send                                                                                                                                                                           |
| Allows a draw 2 minutes, and counts one that ran out of time as paid                                                                                                                 | Kept                                                                                                                                                                                                           |
| Reports a draw that got no answer as failed, and never repeats it                                                                                                                    | Kept. nixie never asks you what became of a draw                                                                                                                                                               |
| Starts nothing while you pause nixie                                                                                                                                                 | Kept: the call hears at once that a pause holds it                                                                                                                                                             |
| Stores a PNG of at most 8 MiB, and gives the model a scaled-down copy. A larger reply, or one that does not decode, fails and still costs its price                                  | Kept                                                                                                                                                                                                           |
| Shows a new picture to you only when the assistant sends it                                                                                                                          | Kept                                                                                                                                                                                                           |
| Keeps no picture when a forget ends the session during the draw, and still counts its price                                                                                          | Kept                                                                                                                                                                                                           |
| Keeps a photo you sent, by its message and number, or a file from a code run, as a stored picture of at most 2048 pixels                                                             | Changed: one `file` field takes either, because every photo and output is a file with an ID. An upload keeps enough pixels for this                                                                            |
| Imports or enlarges a photo from any thread                                                                                                                                          | Changed: only a file the thread made or was given, by the rule that files belong to threads                                                                                                                    |
| Names (up to 200 characters), pins and lists pictures from every conversation, 20 to a page and at most 50, and lists the edits made from one                                        | Kept                                                                                                                                                                                                           |
| Shows a stored picture again, whole or one part enlarged to 1568 pixels on its long side                                                                                             | Kept                                                                                                                                                                                                           |
| Enlarges part of a photo in the conversation, and keeps nothing                                                                                                                      | Changed: `files.look` does it for any file the thread may open. The enlarged part is a file that goes when its source is forgotten                                                                             |
| Forgets an import when you forget the photo or the file it came from                                                                                                                 | Kept                                                                                                                                                                                                           |
| Lets the assistant forget a picture it drew, after asking you, and never an import                                                                                                   | Kept                                                                                                                                                                                                           |
| Refuses a forget while a queued action uses the picture                                                                                                                              | Kept                                                                                                                                                                                                           |
| Erases with a picture its call, its result, its names and each list that quotes its prompt. It stays in its chain of edits with no prompt                                            | Kept                                                                                                                                                                                                           |
| Shows you a page of pinned pictures or all of them, with thumbnails and a way to forget each                                                                                         | Kept                                                                                                                                                                                                           |
| Keeps the pictures when you turn images off, and shows them once images are on again                                                                                                 | Kept                                                                                                                                                                                                           |
| Counts a dollar limit a day and a month for drawing                                                                                                                                  | Kept, by [spending](spending.md). The price counts toward a task's own limit too                                                                                                                               |

## The feature in code

A stored picture is an `images.image` that holds one file. The files service keeps the bytes.

```ts
interface ImageProvider {
  readonly host: string;
  readonly takes: { readonly source: boolean; readonly references: boolean };
  readonly draw: (request: DrawRequest, context: DrawContext) => Promise<DrawReply>;
}

type DrawReply =
  | { readonly kind: 'image'; readonly bytes: Uint8Array }
  | { readonly kind: 'rate-limited'; readonly retryAfterMs: number | null }
  | { readonly kind: 'refused' | 'failed'; readonly message: string; readonly isBilled: boolean };

const kit = defineFeature<ImagesTables>()({
  name: 'images',
  subjects: { image: { shortIDPrefix: 'img' } },
  migrations: IMAGES_MIGRATIONS, // images_images: image, file, parent, source, pinned, event IDs
  uses: { files: files.use(), keys: secrets.use({ type: 'provider-key' }) },
});

const draw = kit.operation({
  toolName: 'image_draw',
  description: 'Draws a new picture or edits a stored image, saves it and returns its ID. …',
  input: z.strictObject({
    prompt: z.string().min(1).max(4000),
    size: z.enum(IMAGE_SIZES).exactOptional(), // refused with from, as an edit takes its source's
    from: field.id('images.image').exactOptional(),
    profile: z.string().min(1).exactOptional(),
    references: z.array(field.id('images.image')).max(4).exactOptional(),
  }),
  content: ['prompt'],
  output: z.object({
    image: field.id('images.image'),
    from: field.id('images.image').nullable(),
    profile: z.string(),
    size: z.string(),
    picture: field.file({ types: ['image/png'], isShown: true }),
  }),
  refusal: drawRefused, // { kind, message, profiles? }
  effects: ['images.draw', 'images.send-photo'],
  check: checkSources, // a missing or forgotten image, an unknown profile, an edit it can't do
  impact: async (input, tx) => {
    const plan = await readDrawPlan(tx, input);

    return {
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [{ kind: 'site', id: plan.host }],
      effects: plan.hasPhoto ? ['images.draw', 'images.send-photo'] : ['images.draw'],
      uses: plan.images,
      price: plan.price,
    };
  },
  describe: describeDraw, // shows each picture that goes to the provider
  apply: async (tx, input) => tx.send(await readDrawPlan(tx, input)),
  send: {
    intent: drawIntent,
    retry: { kind: 'never' },
    whenUnknown: 'fail', // NEW
    waitMs: 130_000,
    atOnce: 2, // NEW: a draw holds its place for up to 2 minutes
    attempt: async (intent, context) => {
      const sources = await Promise.all(
        intent.files.map((id) => kit.uses.files.readOwn(context, id)), // NEW
      );

      const reply = await pickProvider(intent).draw(toDrawRequest(intent, sources), {
        fetch: context.fetch, // NEW
        secret: kit.uses.keys.seal(intent.keyRef),
        signal: context.signal,
      });

      return reply.kind === 'image'
        ? { kind: 'drawn', staged: await kit.uses.files.stage(toPNGFile(reply), context) }
        : reply;
    },
    record: async (tx, intent, outcome) => {
      const written = await writeDrawn(tx, intent, outcome);

      // A refusal the provider billed costs its price too.
      return written.isRefused
        ? refuse(written.refusal, { cost: written.cost }) // NEW
        : done(written.result, { cost: written.cost }); // NEW
    },
  },
});
```

`record` appends `images.drawn`, with the prompt in the sealed payload. Its file copies the new
image. The event also refers to the source and each reference, so the list can find a picture's
edits. A forget of the source leaves its edits, as in v1.

The other operations write no send:

| Operation                                   | What it does                                                                                                                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `images.import`                             | Converts a file the thread may open to a PNG in `prepare`, then saves it. The new file copies the source file                                                    |
| `images.read`                               | Shows a stored picture, or the part `region` names, with its prompt                                                                                              |
| `images.list`                               | Pages through the library, newest first, by pin or by parent                                                                                                     |
| `images.name`, `images.pin`, `images.unpin` | Change one stored picture                                                                                                                                        |
| `images.forget`                             | Erases one stored picture, its name and its prompt. Offered to you, and to the assistant for a picture it drew. The starter rules leave it out, so its call asks |
| `images.set-key`                            | Keeps a provider's key. Its impact widens access                                                                                                                 |

A picture in the library may come from another conversation, and a thread opens only the files it
made or was given. The feature that owns a file opens it to the thread that asks:

```ts
apply: async (tx, input) => {
  const image = await readImage(tx, input.image);

  await kit.uses.files.open(tx.wired, image.fileID, tx); // NEW

  return done({ ...image, picture: image.fileID });
},
```

## Looking closely at part of a picture

The files service owns this operation, so it works for a photo, a fetched picture, a code run's
chart and a screen alike. `images.read` uses the same call for a stored picture.

```ts
// files.look, which the model calls log_read_image
input: z.strictObject({
  file: field.file({ types: ['image/*'] }),

  // shares of the picture's width and height, from 0 to 1; left out, the whole picture
  region: z.strictObject({ left, top, width, height }).exactOptional(),
}),

// in prepare
const part = await files.cut(context, { fileID, region, longEdge: 1568 }); // NEW: a StagedFile
```

- A region past the picture's edge stops at the edge.
- Saving the part with `copies` set to its source makes a forget of the source take the part too.
- A picture keeps every byte when its bytes happen to match a stored card code.

## What it needs from the core

- **Kernel, sends:** an unknown outcome that is a failure, for a send that must never repeat too.
- **Kernel, sends:** a limit on attempts out at once, and a `fetch` held to the named places.
- **Kernel, actions:** a cost on a result and on a refusal, because a provider can bill a refusal.
- **Files:** a feature can open a file it owns to the thread that asks, and read one it owns whoever
  asks.
- **Files:** a cut of part of a picture, `files.look`, and a scaled-down copy for the model and for
  thumbnails while the stored file keeps its full size.
- **Agent:** pictures in a model request, from a result and from a late result.
- **Secrets:** the scrub of a reply leaves the bytes of a picture alone.
- **Files:** an uploaded picture keeps at least 2048 pixels on its long side.
- **Web server package:** a file served as a thumbnail to a signed-in client.

## Open choices

- Should a draw that gets no answer end as failed, or ask you? This sketch uses failed, as v1 does,
  which changes [decision 0019](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md).
- May the assistant use a photo from another thread? This sketch says no, unless you send it there.
