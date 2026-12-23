# Images

You ask for a picture, and the assistant draws it or edits one that nixie keeps. Each picture stays
in a library that the assistant can search and you can browse, so a change starts from the stored
picture and never from the assistant's memory of it. The assistant can also look closely at part of
any picture it may open.

This early sketch checks the core's contracts against a real feature, and a builder needs a full
design before starting.

## Behaviours

| What v1 does                                                                                                                                                                         | In v2                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draws from a prompt, at one of 3 sizes, with the profile the call names or the default                                                                                               | Kept                                                                                                                                                                                                                                         |
| Edits a stored picture, padding it to the nearest size the provider draws                                                                                                            | Kept                                                                                                                                                                                                                                         |
| Takes up to 4 stored pictures as references                                                                                                                                          | Kept                                                                                                                                                                                                                                         |
| Asks before it sends a photo of yours to a provider, unless a rule allows it. Any other draw, an edit of an earlier drawing of your photo too, names no destination and runs unasked | Changed: every draw names its provider, because it goes outside. The starter rules allow `images.draw` anywhere, and a draw from a photo adds `images.send-photo`, which they leave out, so the same draws ask                               |
| Lists the profiles when it refuses a draw before asking the provider, such as for an unknown profile                                                                                 | Kept                                                                                                                                                                                                                                         |
| Passes on the provider's own refusal, and leaves the next try to the assistant                                                                                                       | Kept                                                                                                                                                                                                                                         |
| Tries a rate limit or a failure that cost nothing again within the call, up to 3 attempts in all, and never after a charge                                                           | Kept, inside one attempt of the send                                                                                                                                                                                                         |
| Allows a draw 2 minutes, and counts one that ran out of time as paid                                                                                                                 | Kept                                                                                                                                                                                                                                         |
| Reports a draw that got no answer as failed, and never repeats it                                                                                                                    | Kept: the send declares that no answer is a failure                                                                                                                                                                                          |
| Starts nothing while you pause nixie                                                                                                                                                 | Kept: the call hears at once that a pause holds it, and the picture comes once you resume                                                                                                                                                    |
| Stores a PNG of at most 8 MiB, and gives the model a scaled-down copy. A larger reply, or one that does not decode, fails and still costs its price                                  | Kept                                                                                                                                                                                                                                         |
| Shows a new picture to you only when the assistant sends it                                                                                                                          | Kept                                                                                                                                                                                                                                         |
| Keeps no picture when a forget ends the session during the draw, and still counts its price                                                                                          | Kept                                                                                                                                                                                                                                         |
| Keeps a photo you sent, by its message and number, or a file from a code run, as a stored picture of at most 2048 pixels                                                             | Changed: one `file` field takes either, because every photo and output is a file with an ID. A photo you uploaded already has 1568 pixels at most, and a code run's file is fitted to 2048                                                   |
| Imports or enlarges a photo from any thread                                                                                                                                          | Changed: the conversation takes any file you uploaded. A task takes only a file it made or was given                                                                                                                                         |
| Names (up to 200 characters), pins and lists pictures from every conversation, 20 to a page and at most 50, and lists the edits made from one                                        | Kept                                                                                                                                                                                                                                         |
| Shows a stored picture again, whole or one part enlarged to 1568 pixels on its long side                                                                                             | Kept                                                                                                                                                                                                                                         |
| Enlarges part of a photo in the conversation, and keeps nothing                                                                                                                      | Kept: `files.look` does it for any file the thread may open                                                                                                                                                                                  |
| Forgets an import when you forget the photo or the file it came from                                                                                                                 | Kept: the import, its names and its file each copy the source file                                                                                                                                                                           |
| Lets the assistant forget a picture it drew, after asking you, and never an import                                                                                                   | Kept                                                                                                                                                                                                                                         |
| Refuses a forget while a queued action uses the picture                                                                                                                              | Changed: the forget withdraws the action's question and drops its send, as for any item, so you needn't cancel first                                                                                                                         |
| Erases with a picture its call, its result, its names and each list that quotes its prompt. It stays in its chain of edits with no prompt                                            | Changed: it erases the result, the names and each list that quotes the prompt. The words of the call that drew it stay, by [decision 0072](../../decisions/0072-forget-is-narrow.md). The picture stays in its chain of edits with no prompt |
| Shows you a page of pinned pictures or all of them, with thumbnails and a way to forget each                                                                                         | Kept                                                                                                                                                                                                                                         |
| Keeps the pictures when you turn images off, and shows them once images are on again                                                                                                 | Kept                                                                                                                                                                                                                                         |
| Counts a dollar limit a day and a month for drawing                                                                                                                                  | Kept, by [spending](spending.md). The price counts toward a task's own limit too                                                                                                                                                             |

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

// The port the feature declares, which the distribution fits to spending.
interface ImagesPorts {
  paid: PaidPort;
}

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
  // a missing or forgotten image, an unknown profile, an edit it can't do, and paid.readRoom
  check: checkDraw,
  impact: async (input, tx) => {
    const plan = await readDrawPlan(tx, input);

    return {
      changesData: true,
      undoable: true,
      widensAccess: false,
      destinations: [{ kind: 'host', id: plan.host }],
      effects: plan.hasPhoto ? ['images.draw', 'images.send-photo'] : ['images.draw'],
      uses: plan.images,
      price: plan.price,
    };
  },
  describe: describeDraw, // shows each picture that goes to the provider
  apply: writeDrawQueued, // charges the price under the action's ID, then sends the plan
  send: {
    intent: drawIntent,
    retry: { kind: 'never' },
    whenUnknown: 'fail', // a second draw costs money, and you couldn't say whether the first arrived
    waitMs: 130_000,
    timeLimitMs: 120_000,
    lane: () => ({ name: 'draws', atOnce: 2 }),
    attempt: async (intent, context) => {
      const sources = await Promise.all(
        intent.files.map((id) => kit.uses.files.readOwn(context, id)),
      );

      const reply = await pickProvider(intent).draw(toDrawRequest(intent, sources), {
        network: context.network,
        secret: kit.uses.keys.seal(intent.keyRef),
        signal: context.signal,
      });

      return reply.kind === 'image'
        ? { kind: 'drawn', staged: await kit.uses.files.stage(toPNGFile(reply), context) }
        : reply;
    },
    record: async (tx, intent, outcome) => {
      // A refusal the provider billed keeps its charge, and so does a draw that may have gone.
      await ports.paid.settle(tx.wired, intent.chargeKey, toBilled(outcome));

      return writeDrawn(tx, intent, outcome);
    },
  },
});
```

`record` appends `images.drawn`, with the prompt in the sealed payload. It saves the file with
`{ copies: [image], isShared: true }`, so every thread may show a picture of the library. The event
also refers to the source and each reference, so the list can find a picture's edits. A forget of
the source leaves its edits, as in v1.

The other operations write no send:

| Operation                                   | What it does                                                                                                                                                                                               |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `images.import`                             | Reads a file the thread may open and fits it with `fitPicture` in `prepare`, then saves it. The event, each later name and the new file copy the source file too, so a forget of the source takes them all |
| `images.read`                               | Shows a stored picture, or the part `region` names, with its prompt                                                                                                                                        |
| `images.list`                               | Pages through the library, newest first, by pin or by parent                                                                                                                                               |
| `images.name`, `images.pin`, `images.unpin` | Change one stored picture                                                                                                                                                                                  |
| `images.forget`                             | Erases one stored picture, its name and its prompt. Offered to you, and to the assistant for a picture it drew. The starter rules leave it out, so its call asks                                           |
| `images.set-key`                            | Keeps a provider's key. Its impact widens access                                                                                                                                                           |

## Looking closely at part of a picture

The files service owns `files.look`, so it works for a photo, a fetched picture, a code run's chart
and a screen alike. `images.read` shows a stored picture the same way:

```ts
await act('images.read', {
  image: 'img_4d2s',
  region: { left: 0.5, top: 0.1, width: 0.2, height: 0.3 },
});
// → { image, prompt, picture: { file: 'fle_3k9a', region: { left: 0.5, … } } }
```

The result holds four numbers and no second picture. The agent cuts the part out for each request
that shows it.

## The core designs it uses

- [Sends](../core/sends.md) and [outside access](../core/outside-access.md): the attempt, its lane,
  its network and its time limit, and a send that fails when nobody answers.
- [Files](../core/files.md): `readOwn`, `fitPicture`, `isShared`, `files.look` and the thumbnail.
- [Pictures for the model](../core/agent-pictures.md): the scaled copy and the part.
- [Events and forgetting](../core/events-and-forgetting.md): what a forget of a picture reaches.
- [Secrets](../core/secrets.md): the provider's key, and a scrub that leaves a card's code in a
  picture alone.
- [Rules](../core/rules.md): a starter rule that allows `images.draw` by name, because a draw
  changes data.
- [The web server](../core/web-server.md): the thumbnail's route.

## Open choices

- Should a draw that gets no answer end as failed, or ask you? This sketch uses failed, as v1 does,
  which changes [decision 0019](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md).
