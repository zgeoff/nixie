# Images

You ask for a picture, and the assistant draws one or edits one that nixie keeps. Every picture goes
into one library that all your conversations share, so an edit always starts from the stored
picture. The Images page shows the pictures that the assistant pinned, or all of them.

## The whole feature in code

```ts
// What the assistant calls.
await act('images.draw', { prompt: 'A heron in a pond at dawn, watercolour' });
// → { imageID: 'img_4d2s', fromImageID: null, profile: 'openai', model: 'gpt-image-2.6-flare',
//     size: '1024x1024', fileID: 'fle_3k9a' } and the model sees the picture

await act('images.draw', { prompt: 'Make the sky stormy', fromImageID: 'img_4d2s' });
await act('images.import', { fileID: 'fle_8k2m' }); // your photo, or a code run's picture
await act('code.send-file', { fileID: 'fle_3k9a' }); // built: shows it to you in the chat

// What you do on the Images page.
await you.act('images.connect', { provider: 'openai', key }); // again with another key, to replace it
await you.act('images.list', { isPinned: true, isForgotten: false });
await you.act('images.forget', { imageID: 'img_4d2s' });
await you.act('images.disconnect', { provider: 'openai' });
```

[The package and its wiring](#the-package-and-its-wiring) shows the rest.

## What changes from v1, and why

- **You connect the providers, and choose the profiles and the default, on the Images page.** v1
  reads them from the deployment's files. nixie keeps
  [settings and secrets in the app](../../decisions/0076-settings-and-secrets-are-two-stores.md), so
  you can change one with no restart.
- **You turn drawing off by disconnecting every provider.** v1 also hides the library when images
  are off, because one section of its settings holds the whole feature. In v2 only the key goes, so
  you can still look at your pictures and forget them.
- **The assistant reads the profiles and their models with `images.profiles`.** v1 lists them with
  the models for tasks, in one tool. In v2 neither feature knows the other.
- **An import names one file ID.** v1 takes a code run's file, or a message and the photo's number
  in it. Every photo is a file with an ID in v2, and so is a picture from a mail or from the
  computer. [Drawing](#drawing) says which pictures count as your photo.
- **An import goes a moment after what it came from,** when you forget the message or the code run
  that brought the file. In v1 both go at once. In v2 each feature follows a forget by itself.
- **A forget leaves the words of the request that drew the picture,** by the
  [decision on forgetting](../../decisions/0072-forget-is-narrow.md). It still takes the picture,
  its prompt in the library, its name and each result that showed them.
- **The short ID of a forgotten picture reads as "not found",** by the
  [decision on short IDs](../../decisions/0074-short-ids-are-global.md). v1 says that the picture
  was forgotten.
- **You can forget a picture that a waiting action uses.** v1 refuses until you cancel the action.
  In v2 the forget withdraws the question itself, as it does for every other item, and a draw that
  hasn't left fails with no charge.
- **A task opens only a photo or a recording that it was given.** The
  [files service](../core/files.md) opens a file to the thread that it belongs to. So the
  conversation gives the task the file, or imports the photo and gives the task the picture's ID,
  which every thread can use. The same holds for [moments](moments.md).

Everything else stays as in v1. These behaviours are easy to miss:

- The assistant sees a new picture at once, and you see it once the assistant sends it.
- An edit takes the size nearest its source's and pads the source to fit.
- nixie never draws again after a draw that may have cost money.
- A rate limit, or a failure that cost nothing, is tried again within seconds, inside the same call.
- The library stores every picture as a PNG, so a chain of edits loses no quality.
- A forgotten picture keeps its place in the chain of edits, with no prompt and no name. The
  assistant's list still shows it, marked as forgotten, and your page leaves it out.
- The assistant forgets only what it drew, and you can forget any picture.

## The detail a builder needs

### The package and its wiring

```ts
// modules/images
export function createImages(options: ImagesOptions) {
  const kit = defineFeature<ImagesTables>()({
    name: 'images',
    subjects: {
      image: { shortIDPrefix: 'img', forget: 'plain' },
      // A setting and a connection hold no words of yours, and a forget would leave a key behind.
      settings: { shortIDPrefix: 'ims', forget: 'never' },
      connection: { shortIDPrefix: 'imc', forget: 'never' },
    },
    migrations: [...imagesSettings.migrations, ...IMAGES_MIGRATIONS],
    uses: { files: files.use(), keys: secrets.use({ type: 'provider-key' }) },
  });

  const feature = kit.feature({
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
      'images.profiles': buildProfiles(kit, options), // for the assistant: each profile and its model
      'images.read-settings': buildReadSettings(kit, options),
      'images.change-settings': buildChangeSettings(kit, options),
      'images.connect': buildConnect(kit, options),
      'images.disconnect': buildDisconnect(kit, options),
    },
    projections: [buildImagesProjection(kit), imagesSettings.projection],
    workers: [buildSourcesWorker(kit)], // forgets an import whose source is gone
  });

  // For another feature that keeps a picture in the library, such as a wall screen's preview.
  const library = {
    subjectType: 'images.image',
    stage: makeStage(kit),
    save: kit.port(writeKept),
    isPhoto: makeIsPhoto(kit),
    readLineage: kit.readPort(readLineage), // the picture that holds a file, and its sources
  };

  return { feature, library };
}

interface ImagesOptions {
  readonly providers: readonly ImageProvider[];
  readonly defaults: ImagesSettings; // what holds until you change it
  readonly isOwner: (actor: Actor) => boolean; // whether you act, as memory takes it

  // Whether a code run wrote the file, so it is no photo of yours. The code feature fills it. Left
  // out, every imported picture counts as a photo.
  readonly isCodeFile?: WiredReadPort<[fileID: string], boolean>;
  readonly paid: PaidPort; // the port that spending fills

  // The ID that the assistant reads for a picture, and what such an ID names. The kernel's short IDs
  // answer both.
  readonly readShortID: WiredReadPort<[subject: SubjectRef], string | null>;
  readonly resolveShortID: WiredReadPort<[shortID: string], SubjectRef | null>;
  readonly clock: Clock; // times the waits between the tries of one draw
}

// Kept with settingsFor, and changed on the page.
interface ImagesSettings {
  readonly defaultProfile: string; // the name of one of the profiles
  readonly profiles: Readonly<Record<string, ImageProfile>>;
}

interface ImageProfile {
  readonly editReferences?: number; // for an unlisted editor, besides the source
  readonly provider: string; // a provider's ID
  readonly model: string;
  readonly dollars?: Readonly<Record<ImageSize, number | null>>; // fallback for older profiles
}

// One adapter package fills this for each provider. An adapter imports no feature, so it writes the
// types it needs itself, and the wiring in apps/nixie fails the type check when they differ.
interface ImageProvider {
  readonly id: string;
  readonly name: string;
  readonly host: string;
  readonly keySites: Sites; // where its key may go, and in which header
  readonly models?: readonly ImageModel[];
  readonly listModels?: (context: DrawContext) => Promise<readonly unknown[]>;
  readonly takes: { readonly source: boolean; readonly references: boolean };
  readonly draw: (request: DrawRequest, context: DrawContext) => Promise<DrawReply>;
}

type DrawReply =
  | { readonly kind: 'image'; readonly bytes: Uint8Array; readonly reportedDollars?: number }
  | {
      readonly kind: 'rate-limited';
      readonly retryAfterMs: number | null;
      readonly message: string;
    }
  | { readonly kind: 'refused' | 'failed'; readonly message: string; readonly isBilled: boolean };
```

```ts
// apps/nixie/src/start/build-nixie-features.ts
const images = createImages({
  providers: [createOpenAIImages(), createGeminiImages(), createVeniceImages()],
  defaults: {
    defaultProfile: 'openai',
    profiles: {
      openai: { provider: 'openai', model: 'gpt-image-2.6-flare' },
      google: { provider: 'gemini', model: 'gemini-nano-banana-3' },
    },
  },
  isOwner,
  isCodeFile: codeRuns.isCodeFile,
  paid: spending.paidFor('images.draw'),
  readShortID: assistant.readShortID,
  resolveShortID: assistant.resolveShortID,
  clock: parts.clock,
});

// The screens feature gets images.library, so a saved preview goes into the library.

// apps/nixie/src/start/build-nixie-capabilities.ts. threads: the conversation and tasks
'images.draw': threads,
'images.import': threads,
'images.name': threads,
'images.pin': threads,
'images.unpin': threads,
'images.list': ['you', ...threads],
'images.read': ['you', ...threads],
'images.forget': ['you', ...threads],
'images.profiles': threads,
'images.read-settings': ['you'],
'images.change-settings': ['you'],
'images.connect': ['you'],
'images.disconnect': ['you'],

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

### Drawing

```ts
const draw = kit.operation({
  input: drawInput, // prompt, size, fromImageID, profile, referenceImageIDs
  content: ['prompt'],
  output: drawOutput, // fileID is field.file({ types: ['image/png'], isShown: true })
  refusal: drawRefusal,
  effects: ['images.draw', 'images.send-photo'],
  isOffered: (tx) => readHasConnection(tx),
  check: checkDraw, // each refusal below
  impact: async (input, tx) => {
    const plan = await readDrawPlan(tx, input);

    return {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [{ kind: 'host', id: plan.host }],
      effects: plan.hasPhoto ? ['images.draw', 'images.send-photo'] : ['images.draw'],
      uses: [],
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
    attempt: async (intent, context) => {
      const pictures = await readSources(kit.uses.files, intent, context); // readOwn, then pad

      // Up to 3 tries. One that still fails with no charge throws SendRefusedError
      // with changed: 'nothing'.
      const reply = await drawWithRetries(
        pickProvider(options.providers, intent),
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
      await options.paid.settle(tx.wired, intent.chargeKey, mayBeBilled(outcome));

      return writeDrawn(tx, intent, outcome); // images.drawn and the file, or the provider's refusal
    },
  },
});
```

| Field               | Rule                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------- |
| `prompt`            | 1 to 4,000 characters                                                                        |
| `size`              | A standard canvas for a new picture. Leave it out with an aspect ratio, resolution or source |
| `aspectRatio`       | A shape the model lists, such as `16:9`                                                      |
| `resolution`        | A resolution the model lists, such as `2K`                                                   |
| `fromImageID`       | The picture to edit                                                                          |
| `profile`           | A profile from `images.profiles`. Left out, the default                                      |
| `referenceImageIDs` | Up to 4 pictures that the provider sees beside the prompt                                    |

- **Refused before any charge,** by `kind`: `no-image`, with the picture's ID; and `no-profile`,
  `not-connected`, `unsupported-input` and `takes-no-picture`, each with the profiles and their
  models. For those four, the refusal's sentence lists the profiles and their models too, because
  the assistant reads only that sentence.
- **Refused by the provider or its reply:** `provider-refused`, with the provider's words, and
  `failed`, for a failure that was billed and for a picture that can't be kept. Both list the
  profiles, and the assistant decides whether to try another.
- **Tried again:** a rate limit, or a failure that cost nothing, up to 3 tries in all. nixie waits
  the time that the provider names, or else 1 second and then 2, and starts no wait that would end
  more than 15 seconds after the call began. nixie never tries again after a charge or a refusal. A
  server error counts as unbilled, as in v1. A draw leaves nothing at the provider but its charge,
  so a failure that cost nothing counts as one that changed nothing.
- **The card** shows the provider, the prompt, the size and each picture that would go. "Always
  allow" on it lets later draws from any photo go to that provider, at up to the same price. When
  the price is unknown, it lets them go at any price.
- **A picture counts as your photo** when it was imported from a file that no code run wrote, and
  when another feature kept it and said that it shows one. An import of a file that the library
  itself holds keeps the mark of that picture. A picture from a mail or from the computer counts
  too, because each picture arrives as a file, and only the mark of a code run says that no photo is
  in it. `has_photo` keeps the answer with the import.
- **A drawn picture never counts as your photo.** So an edit of an edit doesn't ask.
- For an edit, the assistant can choose a supported shape or let nixie pick the closest one. When
  the provider gives no shapes, nixie fits the source to the nearest standard canvas.
- You keep a PNG at the returned dimensions when it fits. For larger pictures, nixie scales the PNG
  down to fit 8 MiB. An unreadable picture can still cost money.
- **The assistant can compare price estimates in the profile list.** Before drawing, nixie checks
  the shape and resolution and includes any extra reference charges in the estimate it gives the
  rules. The queued request keeps those choices even if you change your settings.
- When OpenAI or Google returns enough usage data for a model with known rates, nixie calculates the
  cost from that usage. Otherwise you see the estimate in [spending](spending.md), or an unknown
  price when neither the catalogue nor an older profile gives one.

### The charge

`settle` gets `true`, which keeps the charge or replaces the estimate with the cost from usage, for
a picture, for a refusal or a failure that the provider billed, and for an outcome that says
`mayHaveGone`. It gets `false`, which gives the money back, for everything else, such as a draw that
never went. The port belongs to [spending](spending.md).

### The other operations

Naming, pinning, reading, editing or forgetting a forgotten picture is refused. By its short ID the
refusal is `no-image`, because that ID resolves to "not found". By its full ID, which your page
uses, the refusal is `forgotten`, and `images.read` adds the source picture's ID, if it has one, for
the page's link.

| Operation                    | Input                                                           | Result, and what it refuses                                                                                                                                                                                                                        | Impact                     |
| ---------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `images.import`              | `fileID`                                                        | `{ imageID, size, fileID }` with the picture shown. Refuses a file that the thread can't open, and one that isn't a picture                                                                                                                        | changes data, undoable     |
| `images.list`                | `isPinned?`, `isForgotten?`, `fromImageID?`, `limit?`, `after?` | Newest first, 20 a page and at most 50. Each has its ID, short ID, file ID, name, prompt, pin, source picture, origin, time and `isForgotten`. The page passes `isForgotten: false`                                                                | read                       |
| `images.read`                | `imageID`, `region?`                                            | The same facts for one picture, and the picture shown, whole or the part that `region` names, enlarged. Refuses an unknown picture                                                                                                                 | read                       |
| `images.name`                | `imageID`, `name` up to 200 characters, or null                 | Refuses an unknown picture                                                                                                                                                                                                                         | changes data, undoable     |
| `images.pin`, `images.unpin` | `imageID`                                                       | The same                                                                                                                                                                                                                                           | changes data, undoable     |
| `images.forget`              | `imageID`                                                       | The same. When `isOwner` is false, it also refuses an import                                                                                                                                                                                       | changes data, not undoable |
| `images.profiles`            | none                                                            | Each profile, its model, strengths, supported inputs, estimated prices, connection and default                                                                                                                                                     | read                       |
| `images.read-settings`       | none                                                            | The settings with their prices and each provider’s connection and model catalogue                                                                                                                                                                  | read                       |
| `images.change-settings`     | `defaultProfile?`, `profiles?`, which replaces them all         | Refuses a provider that the app doesn't have, a default that names no profile, and a price that isn't above 0. A queued draw keeps the model and the price it was asked with, and a draw that waits for your answer shows them again on a new card | changes data, undoable     |
| `images.connect`             | `provider`, `key` as a secret input                             | Replaces an older key. A wrong key shows at the first draw                                                                                                                                                                                         | widens access              |
| `images.disconnect`          | `provider`                                                      | A draw that waits for that provider fails with no charge                                                                                                                                                                                           | changes data, not undoable |

`images.import` makes a PNG of at most 2,048 pixels and 8 MiB in `prepare`, and shrinks it further
until it fits. It then saves its own copy.

`images.library` does the same work for another feature. The feature calls `stage` with the
picture's bytes in its own `prepare`, then `save(tx.wired, staged, { hasPhoto, copies })` in
`apply`, and gets the image ID and the file ID. A wall screen's saved preview comes in this way, and
can be named, pinned and edited at once.

`library.isPhoto(tx, fileID)` says whether a picture must be treated as a photo of yours. For a file
that the library holds, it gives that picture's mark. For any other image it gives `true`, unless
`isCodeFile` says that a code run wrote it. It gives `false` for a file that is no image, and for
one that the thread asking can't open. An import takes its mark from the same function. It takes the
transaction of the caller's own check or `apply`, which says who asks. A feature that copies a file
asks as it copies, and keeps the answer with the copy, so the answer still stands once the original
is forgotten.

`library.readLineage(tx, fileID)` gives the picture that holds a file and what that picture was
imported from, or an empty list when no picture holds it. A feature that copies a file names them
all in the copy's `copies` beside the file, so forgetting the picture, or the photo it came from,
takes the copy too.

`isCodeFile` is a read port that `modules/code` returns beside its feature, over its built table
`code_outputs`. The table has a row for each file that a code run wrote, the imported ones included.
`isPhoto` calls the port with `tx.wired`, so it reads in the caller's own transaction.

### What is stored

| Event                              | Clear                                          | Sealed     |
| ---------------------------------- | ---------------------------------------------- | ---------- |
| `images.drawn`                     | file, source, references, profile, model, size | the prompt |
| `images.imported`                  | file, size, whether it counts as a photo       | none       |
| `images.named`                     | none                                           | the name   |
| `images.pinned`, `images.unpinned` | none                                           | none       |
| `images.catalogue`                 | provider, models and rates                     | none       |
| `images.connected`                 | provider, the secret's ref                     | none       |
| `images.disconnected`              | provider                                       | none       |

`images_images` holds the clear facts, the pin, and the IDs of the events that hold the prompt and
the name. `images_sources` holds the source of each import, usually a file, and the sources of a
picture that another feature kept. `images_keys` holds each provider's ref. None of them holds your
words. You keep profiles and a default with `settingsFor`.

When you connect a provider and once a day, nixie checks for models. You can still browse the last
successful list in `images_catalogues` while offline. Disconnecting or replacing the key removes
that copy. Until the first successful refresh, you can choose from the models that ship with nixie.

nixie saves each picture's file with `isShared: true` and `isListed: false`, and names the picture
in `copies`. Every thread can then show it, and the [Files page](files.md) leaves it out.

### Forgetting what an import came from

An import goes when you forget the photo, the message that brought it or the code run that wrote it.
An import of a library picture's own file goes in the same moment as that picture. The library finds
this out with what is built:

```ts
// Each event of the import, and its file, copies them all. Forgetting the file takes them at once. A
// forget follows one step, so the file of a library picture brings that picture and its sources too.
const file = { type: 'files.file', id: input.fileID };
const copies = [image, file, ...(await readLineage(tx, input.fileID))];

// Forgetting the message or the code run takes the file, and this takes the import after it.
kit.worker({
  name: 'follow-sources',
  everyMs: HOUR_MS,
  runsWhileHeld: true,
  wakesOn: { forgets: true },
  work: forgetOrphans, // each row of images_sources whose source reads as erased: tx.forget(image)
});
```

The worker reads `tx.readIsErased` for each source in `images_sources`. It works through what is
left after a restart, and a picture that has already gone is skipped. A drawing made from a
forgotten picture always stays.

### The page

- `/images` shows a grid of the pinned pictures, 30 at a time, with more on scroll. "Show all" sets
  `?all=true`.
- A tile shows the thumbnail and the name, or the short ID when there is no name. It also shows
  "Pinned", "Edit", "Imported file" or "Imported photo". "Imported photo" means an import that
  counts as your photo.
- `?image=<id>` opens the picture in full size with its name or its short ID, its prompt, when it
  was made, and "Edited from" as a link, or "Imported from a file" or "Imported from a photo". The
  link follows the chain through a forgotten picture, which shows "Forgotten". You can also put the
  short ID that the assistant reads in the address, which then changes to the full ID.
- Forget asks once: "Forget this picture? It leaves the images page and the assistant's image tools.
  A photo or file you sent stays in the conversation." When the picture goes, the tile goes.
- With nothing pinned: "No image is pinned. The assistant pins an image when you ask it to. Tick
  Show all to see every image." With no pictures: "No images yet. Images appear here when the
  assistant draws or imports one."
- A closed part holds the settings: each provider with a field for its key, **Save** and
  **Disconnect**, and each profile with its provider, its model, its estimated cost and whether it
  is the default. It opens by itself while no provider is connected, and your first key leaves it
  open for a second one.
- Under **Add model**, search the catalogue, or enter a model by hand. For an unlisted editor,
  choose its reference limit under **Picture inputs**. Star a profile to make it the default. Choose
  another default before you remove that profile.
- Venice lists separate models for drawing and editing. For an edit, supply the source and at most
  the listed number of references.
- A picture that the assistant draws, names or pins shows by itself. The web module, `imagesModule`,
  has the entry Images in the navigation, needs `images.list` and `images.read`, and watches
  `images.` and `events.erased`.

### What the assistant is told

nixie adds nothing to a turn for images. With no provider connected, the assistant isn't offered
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
- **You replace a key or disconnect while a draw waits.** The draw uses the new key, because
  `images.connect` keeps the ref. After a disconnect, it fails and its charge goes back.
- **You forget the source of an import as nixie stops.** The import goes once nixie is back.

## How it's built

The feature is built. It uses the web client's [thumbnails](../core/web-client.md#thumbnails),
`paid` from [spending](spending.md), and `isCodeFile` from [code runs](scripts.md). Its parts are:

1. The library, with v1's `convert-to-png.ts` and its few lines for padding: `pad-png.ts`,
   `encode-png.ts` and `read-png-pixels.ts`. Import, list, read, name, pin, unpin and forget, with
   the tables and the `follow-sources` worker.
2. The two adapters, `adapters/image-openai` and `adapters/image-gemini`, then draw, the settings,
   connecting and the starter rule.
3. The page.

Carry these v1 tests across:

- `modules/connectors/src/image/`: `build-image-draw-tool.test.ts`,
  `build-image-import-tool.test.ts`, `build-image-list-tool.test.ts`,
  `build-image-name-tool.test.ts`, `build-image-pin-tool.test.ts`, `build-image-read-tool.test.ts`,
  `convert-to-png.test.ts`, `encode-png.test.ts`, `image-size.test.ts` and `pad-png.test.ts`.
- `adapters/image-openai/src/build-openai-images.test.ts` and
  `adapters/image-gemini/src/build-gemini-images.test.ts`.
- `apps/server/src/forget/build-image-forget-tool.heavy.test.ts`,
  `modules/api/src/image/write-image-forget.heavy.test.ts` and
  `apps/server/e2e/runtime-images-off.test.ts`.
- `apps/web/src/routes/images.test.tsx`.

In `runtime-images-off.test.ts`, disconnecting the last provider stands for a start with no images
section: `images_draw` goes, and the library stays. In the draw tool's tests, `images.profiles`
takes the place of `model.list`.

The tests cover the rule on photos. A draw that sends a picture which counts as your photo asks,
whether the picture is the source or a reference. A draw from words alone doesn't ask, and neither
does an edit of a picture that nixie drew, even from your photo, or that a code run wrote. The test
of `follow-sources` forgets a message and a code run, and sees each import go and the edits stay.

`bun verify` proves it on the local build, with a stub provider and v1's `script-reply --draw`
brought over:

1. Draw a heron, then edit it. Open `/images`, tick "Show all", open the edit, and follow "Edited
   from" to the first picture. Forget it, and see the edit stay.
2. Send a photo, once the conversation takes uploads, then import it and edit it. See the card with
   the photo on it, approve it, and see the edit arrive.
3. Import a code run's picture and edit it, with no card. Then forget the code run, and see the
   import go and the edit stay.
4. Start with no provider connected. See that the page asks for a key, connect one, and draw. Change
   the default profile and draw again, then disconnect and see the pictures stay.
