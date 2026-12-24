# Images

You ask for a picture, and the assistant draws one or edits one that nixie keeps. Every picture goes
into one library that all your conversations share, so an edit always starts from the stored
picture. The Images page shows the pictures that the assistant pinned, or all of them.

## The whole feature in code

`modules/images` doesn't exist yet, so every name below that starts with `images` is new. A comment
marks what is new in another package.

```ts
// What the assistant calls.
await act('images.draw', { prompt: 'A heron in a pond at dawn, watercolour' });
// → { imageID: 'img_4d2s', fromImageID: null, profile: 'openai', model: 'gpt-image-1',
//     size: '1024x1024', fileID: 'fle_3k9a' } and the model sees the picture

await act('images.draw', { prompt: 'Make the sky stormy', fromImageID: 'img_4d2s' });
await act('images.import', { fileID: 'fle_8k2m' }); // your photo, or a code run's picture
await act('code.send-file', { file: 'fle_3k9a' }); // built: shows it to you in the chat
```

```ts
// modules/images
export function images(options: ImagesOptions) {
  const kit = defineFeature<ImagesTables>()({
    name: 'images',
    subjects: { image: { shortIDPrefix: 'img' } },
    migrations: IMAGES_MIGRATIONS,
    uses: { files: files.use(), keys: secrets.use({ type: 'provider-key' }) },
  });

  return kit.feature({
    about: 'draw a picture, or change one that nixie keeps.',
    operations: {
      'images.draw': buildDraw(kit, options), // the only one that leaves nixie
      'images.import': buildImport(kit),
      'images.list': buildList(kit),
      'images.read': buildRead(kit),
      'images.name': buildName(kit),
      'images.pin': buildPin(kit),
      'images.unpin': buildUnpin(kit),
      'images.forget': buildForget(kit, options),
      'images.providers': buildProviders(kit, options), // which providers have a key
      'images.set-key': buildSetKey(kit, options),
    },
    projections: [buildImagesProjection(kit)],
  });
}

interface ImagesOptions {
  readonly profiles: Readonly<Record<string, ImageProfile>>;
  readonly defaultProfile: string;
  readonly assistantActorID: string;

  // Whether a file is a picture that the assistant made, so an edit of its import never asks.
  readonly isMadeByCode: (madeWith: SubjectRef | null) => boolean;
  readonly paid: PaidPort; // the port that spending fills
}

interface ImageProfile {
  readonly provider: ImageProvider;
  readonly model: string;
  readonly dollars: Readonly<Record<ImageSize, number>>;
}

// One adapter package fills this for each provider.
interface ImageProvider {
  readonly id: string;
  readonly name: string;
  readonly host: string;
  readonly keySites: Sites; // where its key may go, and in which header
  readonly takes: { readonly source: boolean; readonly references: boolean };
  readonly draw: (request: DrawRequest, context: DrawContext) => Promise<DrawReply>;
}

type DrawReply =
  | { readonly kind: 'image'; readonly bytes: Uint8Array }
  | {
      readonly kind: 'rate-limited';
      readonly retryAfterMs: number | null;
      readonly message: string;
    }
  | { readonly kind: 'refused' | 'failed'; readonly message: string; readonly isBilled: boolean };
```

```ts
// apps/nixie/src/start/build-nixie-features.ts
const drawing = images({
  profiles: {
    openai: { provider: openAIImages, model: 'gpt-image-1', dollars: OPENAI_PRICES },
    google: { provider: geminiImages, model: 'gemini-2.5-flash-image', dollars: GEMINI_PRICES },
  },
  defaultProfile: 'openai',
  assistantActorID: actors.assistant.id,
  isMadeByCode: (madeWith) => madeWith?.type === RUN_SUBJECT_TYPE, // from @heynixie/code
  paid: spending.paid,
});

// apps/nixie/src/start/build-nixie-capabilities.ts. threads: the conversation and tasks
'images.draw': threads,
'images.import': threads,
'images.name': threads,
'images.pin': threads,
'images.unpin': threads,
'images.list': ['you', ...threads],
'images.read': ['you', ...threads],
'images.forget': ['you', ...threads],
'images.providers': ['you'],
'images.set-key': ['you'],

// apps/nixie/src/rules/build-nixie-starter-rules.ts
{
  name: 'allow-images',
  ruling: 'allow',
  effects: ['images.draw', 'images.forget'],
  note: 'Drawing never asks, and neither does forgetting a drawing. Sending a photo of yours to a provider does.',
},
```

The starter rules for reads and for undoable changes already cover the other operations of the
assistant.

## What changes from v1, and why

- **You add a provider's key on the Images page.** v1 read it from the deployment's files. nixie
  keeps [secrets in the app](../../decisions/0076-settings-and-secrets-are-two-stores.md), so you
  can change one with no restart.
- **An import names one file ID.** v1 took a code run's file, or a message and the photo's number in
  it. Every photo is a file with an ID in v2.
- **A forget leaves the words of the request that drew the picture,** by the
  [decision on forgetting](../../decisions/0072-forget-is-narrow.md). It still takes the picture,
  its prompt in the library, its name and each result that showed them.
- **You can forget a picture that a waiting action uses.** v1 refused until you cancelled the
  action. In v2 the forget withdraws the question itself, as it does for every other item, and a
  draw that hasn't left fails with no charge.

Everything else stays as in v1. These behaviours are easy to miss:

- The assistant sees a new picture at once, and you see it once the assistant sends it.
- An edit takes the size nearest its source's and pads the source to fit.
- nixie never draws again after a draw that may have cost money.
- A rate limit, or a failure that cost nothing, is tried again within seconds, inside the same call.
- The library stores every picture as a PNG, so a chain of edits loses no quality.
- A forgotten picture keeps its place in the chain of edits, with no prompt and no name. The
  assistant's list still shows it, marked as forgotten, and your page leaves it out.
- The assistant forgets only what it drew, and you can forget any picture.

## A choice only you can make

- **May a task import a photo that you sent in the conversation?** v1 let any thread take any photo.
  In v2 each thread opens only the files that it made or was given. My pick is to keep that: the
  conversation gives the task the file, or imports the photo and gives the task the picture's ID,
  which every thread can use. The cost is that a task can't fetch an old photo by itself.

## The detail a builder needs

### Drawing

```ts
const draw = kit.operation({
  input: drawInput, // prompt, size, fromImageID, profile, referenceImageIDs
  content: ['prompt'],
  output: drawOutput, // fileID is field.file({ types: ['image/png'], isShown: true })
  refusal: drawRefusal,
  effects: ['images.draw', 'images.send-photo'],
  isOffered: (tx) => readHasAnyKey(tx),
  check: checkDraw, // each refusal below, then paid.readRoom
  impact: async (input, tx) => {
    const plan = await readDrawPlan(tx, input);

    return {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [{ kind: 'host', id: plan.host }],
      effects: plan.hasPhoto ? ['images.draw', 'images.send-photo'] : ['images.draw'],
      price: plan.dollars,
    };
  },
  // "Always allow" then holds to the provider and the price, and not to one picture.
  pins: { size: 'any', profile: 'any', fromImageID: 'any', referenceImageIDs: 'any' },
  describe: describeDraw,
  apply: writeDrawQueued, // paid.charge under the action's ID, then tx.send, in one commit
  send: {
    intent: drawIntent,
    retry: { kind: 'never' }, // after no answer
    whenUnknown: 'fail',
    timeLimitMs: 120_000,
    waitMs: 130_000,
    lane: () => ({ name: 'draws', atOnce: 2 }),
    attempt: async (intent, context) => {
      const pictures = await readSources(kit.uses.files, intent, context); // readOwn, then padPicture

      // Up to 3 tries. One that still fails with no charge throws SendRefusedError.
      const reply = await drawWithRetries(
        pickProvider(options, intent),
        toDrawRequest(intent, pictures),
        {
          network: context.network,
          secret: kit.uses.keys.seal(intent.keyRef),
          signal: context.signal,
        },
      );

      return reply.kind === 'image' ? stageDrawn(kit.uses.files, reply, context) : reply;
    },
    record: async (tx, intent, outcome) => {
      await options.paid.settle(tx.wired, intent.chargeKey, toBilled(intent, outcome));

      return writeDrawn(tx, intent, outcome); // images.drawn and the file, or the provider's refusal
    },
  },
});
```

| Field               | Rule                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `prompt`            | 1 to 4,000 characters                                                                      |
| `size`              | `1024x1024`, `1536x1024` or `1024x1536`. Left out, the first. Refused beside `fromImageID` |
| `fromImageID`       | The picture to edit                                                                        |
| `profile`           | One of the profiles that the app sets. The tool's schema names them. Left out, the default |
| `referenceImageIDs` | Up to 4 pictures that the provider sees beside the prompt                                  |

- **Refused before any charge:** a picture that is unknown or forgotten, by its ID; a profile that
  is unknown, or whose provider has no key; an edit or a reference that the provider doesn't take;
  an allowance with no room. The second and third also list the profiles, with their models.
- **Tried again:** a rate limit, or a failure that cost nothing, up to 3 tries in all. nixie waits
  the time that the provider names, or else 1 second and then 2, and starts no wait that would end
  more than 15 seconds after the call began. nixie never tries again after a charge or a refusal.
- **The card** shows the provider, the prompt, the size and each picture that would go. "Always
  allow" on it lets later draws from any photo go to that provider, at up to the same price.
- **A picture counts as your photo** when it was imported from any file that a code run didn't make,
  and when it was drawn from one or with one as a reference. `has_photo` stores this with each
  picture, so a long chain of edits needs no walk.
- **An edit's size** is its source's own when the provider draws that size. Otherwise it is the size
  with the nearest ratio, and the source is centred on transparent pixels.
- **What the provider returns** is stored as a PNG in its own size. One that doesn't decode, or that
  passes 8 MiB, fails, and its charge stands.
- **When a provider refuses the prompt,** the result gives its words and lists the profiles. The
  assistant decides whether to try another.
- **No result shows a price.**

### The charge

`settle` gets the price for a picture and for a refusal that the provider billed. It gets `nothing`
for a refusal that wasn't billed and for a draw that never went. It gets `unknown` when the outcome
says `mayHaveGone`, which keeps the charge. The port and its allowances belong to
[spending](spending.md).

### The other operations

| Operation                    | Input                                                           | Result, and what it refuses                                                                                                                                                               | Impact                     |
| ---------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `images.import`              | `fileID`                                                        | `{ imageID, size, fileID }` with the picture shown. Refuses a file that the thread can't open, and one that isn't a picture                                                               | changes data, undoable     |
| `images.list`                | `isPinned?`, `isForgotten?`, `fromImageID?`, `limit?`, `after?` | Newest first, 20 a page and at most 50. Each has its ID, file ID, name, prompt, pin, source picture, origin, time and `isForgotten`. The page passes `isForgotten: false`                 | read                       |
| `images.read`                | `imageID`, `region?`                                            | The same facts for one picture, and the picture shown, whole or the part that `region` names, enlarged. A forgotten one has `isForgotten: true`, its source picture's ID and nothing else | read                       |
| `images.name`                | `imageID`, `name` up to 200 characters, or null                 | Refuses an unknown or forgotten picture                                                                                                                                                   | changes data, undoable     |
| `images.pin`, `images.unpin` | `imageID`                                                       | The same                                                                                                                                                                                  | changes data, undoable     |
| `images.forget`              | `imageID`                                                       | The same. When the assistant asks, it also refuses an import                                                                                                                              | changes data, not undoable |
| `images.providers`           | none                                                            | Each provider's ID, name and `hasKey`                                                                                                                                                     | read                       |
| `images.set-key`             | `provider`, `key` as a secret input                             | Replaces an older key. A wrong key shows at the first draw                                                                                                                                | widens access              |

`images.import` makes a PNG of at most 2,048 pixels and 8 MiB in `prepare`, and shrinks it further
until it fits. It then saves its own copy.

### What is stored

| Event                              | Clear                                                                        | Sealed     |
| ---------------------------------- | ---------------------------------------------------------------------------- | ---------- |
| `images.drawn`                     | file, source, references, profile, model, size, whether it counts as a photo | the prompt |
| `images.imported`                  | file, size, whether it counts as a photo                                     | none       |
| `images.named`                     | none                                                                         | the name   |
| `images.pinned`, `images.unpinned` | none                                                                         | none       |
| `images.key-set`                   | provider, the secret's ref                                                   | none       |

`images_images` holds the clear facts, the pin, and the IDs of the events that hold the prompt and
the name. `images_keys` holds each provider's ref. Neither table holds your words.

nixie saves each picture's file with `{ copies: [image], isShared: true, isListed: false }`. Every
thread can then show it, and the [Files page](files.md) leaves it out.

### Forgetting what an import came from

As in v1, an import goes when you forget the photo, the message that brought it or the code run that
wrote it. A forget follows a copy one step, so the import names both the file and what made the
file. The files service doesn't tell a feature what made a file yet:

```ts
interface FileInfo {
  // …existing fields
  readonly madeWith: SubjectRef | null; // NEW, modules/files: the fact that files.list already shows
}

// Each event of the import, and its file, copies all of them.
const copies = [image, { type: 'files.file', id: input.fileID }, ...(madeWith ? [madeWith] : [])];
```

Without that field, an import goes only with the file itself, the forget of a message or a code run
has to say that the import stays, and an edit of a code run's picture asks you. A drawing made from
a forgotten picture always stays.

### The page

- `/images` shows a grid of the pinned pictures, 30 at a time, with more on scroll. "Show all" sets
  `?all=true`.
- A tile shows the thumbnail, the name, and "Pinned", "Edit", "Imported file" or "Imported photo".
- `?image=<id>` opens the picture in full size with its name, its prompt, when it was made, and
  "Edited from" as a link, or "Imported from a file" or "Imported from a photo". The link follows
  the chain through a forgotten picture, which shows "Forgotten".
- Forget asks once: "Forget this picture? It leaves the images page and the assistant's image tools.
  A photo or file you sent stays in the conversation." When the picture goes, the tile goes.
- With nothing pinned: "No image is pinned. The assistant pins an image when you ask it to. Tick
  Show all to see every image." With no pictures: "No images yet. Images appear here when the
  assistant draws or imports one."
- A closed part lists the providers, each with a field for its key. It is open while no provider has
  one.

### What the assistant is told

nixie adds nothing to a turn for images. With no key at all, the assistant isn't offered
`images_draw`, and the library's other tools still work.

### When something arrives in the middle

- **nixie restarts during a draw.** The send fails and says that the picture may have been drawn.
  The charge stands, and nothing draws again until the assistant asks.
- **The provider goes silent.** After 2 minutes the draw ends the same way.
- **You forget the conversation or the request during a draw.** nixie keeps no picture and settles
  the charge.
- **You forget the source while the draw waits.** A card that shows the source is withdrawn. A
  queued draw finds no file, fails before it reaches the provider, and gets its charge back. When
  the draw is already out, its picture stays, as any edit does.
- **You pause nixie.** The assistant hears that the draw waits. The picture comes once you resume.
- **The same request arrives twice.** It is one action, one charge and one picture.
- **You replace a key while a draw waits.** The draw uses the new one, because `images.set-key`
  keeps the ref.

## How it's built

Nothing of the feature is built. The files service, sends, secrets and the thumbnail route are.

1. In `modules/files`: return `madeWith` from `readInfo`, and export
   `padPicture(bytes, { width, height })` beside `fitPicture`. Both are new. The PNG code that
   padding needs is private to that package today.
2. The library, with v1's `convert-to-png.ts`: import, list, read, name, pin, unpin and forget, with
   its tables.
3. The two adapters, `adapters/image-openai` and `adapters/image-gemini`, then draw, the keys and
   the starter rule. This step needs `paid` from [spending](spending.md).
4. The page, with the `Thumbnail` that the [Files page](files.md) also uses.

Carry these v1 tests across:

- `modules/connectors/src/image/`: `build-image-draw-tool.test.ts`,
  `build-image-import-tool.test.ts`, `build-image-list-tool.test.ts`,
  `build-image-name-tool.test.ts`, `build-image-pin-tool.test.ts`, `build-image-read-tool.test.ts`,
  `convert-to-png.test.ts`, `image-size.test.ts` and `pad-png.test.ts`.
- `adapters/image-openai/src/build-openai-images.test.ts` and
  `adapters/image-gemini/src/build-gemini-images.test.ts`.
- `apps/server/src/forget/build-image-forget-tool.heavy.test.ts`,
  `modules/api/src/image/write-image-forget.heavy.test.ts` and
  `apps/server/e2e/runtime-images-off.test.ts`.
- `apps/web/src/routes/images.test.tsx`.

Write one more test for each part of the rule on photos: a draw from a photo asks, a draw that has
one as a reference asks, and so does a draw from the picture that either made. A draw from a code
run's picture doesn't ask.

`bun verify` proves it on the local build, with a stub provider and v1's `script-reply --draw`
brought over:

1. Draw a heron, then edit it. Open `/images`, tick "Show all", open the edit, and follow "Edited
   from" to the first picture. Forget it, and see the edit stay.
2. Send a photo, once the conversation takes uploads, then import it and edit it. See the card with
   the photo on it, approve it, and see the edit arrive.
3. Import a code run's picture and edit it, with no card. Then forget the code run, and see the
   import go and the edit stay.
4. Start with no key. See that the page asks for one, add it, and draw.
