# Projects

A project is a small folder of files that keeps every revision, so a change can be previewed,
compared and taken back. You never meet one by itself. The assistant writes each widget for a wall
screen in one, keeps drafting while an older revision stays on the screen, and can bring any
revision back.

## The whole feature in code

A project is not a feature of its own here. It is a few functions inside
[wall screens](wall-screens.md), on top of versions and files, which exist:

```ts
// modules/screens. NEW, as is the package. A widget is a versioned item whose body lists its files.
const WIDGETS = versioned<ScreensTables>()({
  owner: 'screens',
  type: 'widget',
  body: z.object({ name: z.string(), files: z.array(projectFile) }),
  undo: false,
});

const projectFile = z.object({
  path: z.string(), // 'index.html', 'art/tide.svg'
  fileID: z.string(), // the bytes, in the files service
  mediaType: z.string(),
  bytes: z.int(),
  digest: z.string(), // finds an unchanged file, so its bytes are stored once
});
```

```ts
// The operation that edits a widget. Wall screens owns its name, input and description.
prepare: (input, context) =>
  // Applies the changes to the file list of the version named, and stages only the new bytes.
  stageEdit(context, files, {
    widgetID: input.widgetID,
    base: input.version,
    changes: [
      { put: 'index.html', text: '<h1>Tides</h1>' },
      { move: 'tide.svg', to: 'art/tide.svg' },
      { remove: 'old.css' },
    ],
  }),

apply: async (tx, input, staged) => {
  if (staged.kind === 'refused') return refuse(staged.refusal);

  const over = await findPassedLimit(tx, input.widgetID, staged, options.limits);

  if (over !== null) return refuse(over);

  const widget = { type: 'screens.widget', id: input.widgetID } as const;

  const edited = await WIDGETS.edit(
    tx,
    widget,
    { base: input.version, body: staged.body },
    { clear: { added: staged.added } }, // [{ fileID, digest, bytes }], for the table below
  );

  if (edited.kind !== 'applied') return refuse(toEditRefusal(edited)); // stale, missing, unchanged

  for (const file of staged.toSave) {
    await files.save(tx.wired, file, { copies: [widget], isListed: false });
  }

  return done({ kind: 'edited', version: edited.item.version });
},
```

```ts
// The rest is what versions and files already do.
await WIDGETS.write(tx, body); // a new project
await WIDGETS.history(tx, widget); // its revisions
await WIDGETS.edit(tx, widget, { base: 7, body: revision3.body }); // brings revision 3 back as 8
await readProjectFile(context, files, { widget, version: 3, path: 'index.html' }); // calls readOwn
await tx.forget(widget); // every revision, and the bytes of each
```

It has no operation, no tool, no rule, no page and no row in the capabilities table. The
distribution passes wall screens two limits, `{ projectBytes: 256 MiB, totalBytes: 4 GiB }`.

## What changes from v1, and why

- **It is no longer a module of its own.** v1 built one for any feature to use, and widgets are its
  only user.
- **A published revision is a field of the widget.** v1 has named pins, and the only names in use
  are `working`, which is always the newest revision, and `published`.
- **A file has no ID that survives a move.** v1 gives each file one, and widgets use it only within
  a single read.
- **Scopes are gone.** They kept one user of the module away from another's projects.

Everything else stays. Three parts are easy to miss: an unchanged file is stored once across all
revisions, both limits count every revision that is kept, and at a limit the edit is refused while
the history stays.

## Choices only you can make

**Should projects get a package of their own now?** My pick is no: keep them inside wall screens,
and move them out when a second feature needs a folder of files with a history. A feature can't
import another feature, so sharing them now means a new package in the core, for one user. The cost
of waiting is a move of the code later. The stored events would stay where they are.

## The detail a builder needs

### Changes

```ts
type ProjectChange =
  // Adds the file or replaces it. The path's ending gives the media type when none is passed.
  | { put: string; text: string; mediaType?: string }

  // Copies in a file that the asker may open, such as a picture.
  | { put: string; fileID: string; mediaType?: string }
  | { move: string; to: string }
  | { remove: string };

type EditRefusal =
  | { kind: 'stale'; version: number } // the current version
  | { kind: 'missing' } // no such widget, or it was forgotten
  | { kind: 'unchanged' }
  | { kind: 'invalid-path'; path: string }
  | { kind: 'no-file'; path: string } // a move or a removal of a path that isn't there
  | { kind: 'path-taken'; path: string } // by a file, or by a folder of the same name
  | { kind: 'too-large'; limit: 'project' | 'total' };
```

- The changes apply in order, and all of them or none.
- A path uses `/`, and is refused when it starts with `/` or a drive letter, or holds a backslash, a
  null character, or an empty, `.` or `..` part. A project holds no links, because a body has no way
  to say one.
- One path is never both a file and a folder.
- `buildEditedFiles(files, changes)` holds all of these rules. It is a pure function from a file
  list to a new list or a refusal.

### Storing a file once

- The digest is `tx.fingerprint` of the SHA-256 of the bytes. It is keyed, so it tells nothing to
  someone who reads the store.
- `screens_widget_files` holds `widget_id`, `digest`, `file_id` and `bytes`, one row for each stored
  file. The projection fills it from `added` in the clear part of each version's event.
- `stageEdit` looks each new file up there, and stages only the bytes that the project doesn't hold.
- The two limits are sums over the same table. Forgetting a widget removes its rows.
- The staged file's ID is the saved file's ID, so the body can name it before the save.

### What is sealed

The body is sealed, because a name and a path can hold your words. The IDs, sizes and digests of the
added files are in clear.

### When something arrives in the middle

| What happens                                      | What nixie does                                                      |
| ------------------------------------------------- | -------------------------------------------------------------------- |
| Two edits from the same version                   | The first wins and the second is `stale`                             |
| The same action sent twice                        | It is one action, and returns the first version                      |
| The widget is forgotten while an edit is staged   | The edit is refused as `missing`                                     |
| A crash, or a refusal, after the bytes are staged | The files service removes them within the hour or at the next start  |
| The file storage fails                            | The edit fails in `prepare`, and the project stays as it was         |
| The bytes of one file are gone or damaged         | That file reads as `missing` or `damaged`, and the others still open |

Wall screens decides when a widget may be forgotten: once it is retired and no screen shows it.

## How it's built

Versions, and the files service with `isListed: false` and `readOwn`, are built. What is left is
part of building wall screens, and comes first there:

1. `buildEditedFiles`, with its path rules.
2. `stageEdit`, the table, the limits and `readProjectFile`.
3. The widget operations that call them, which wall screens describes.

These v1 tests say what it must do:

- `modules/projects/src/edit/build-tree.test.ts`, for the path rules.
- `modules/projects/src/start-projects.test.ts`, except what it says of scopes, pins by name, file
  IDs that survive a move, and changing the storage adapter.

With `bun verify`, let the scripted model write a widget, publish it, edit it, and see the screen
keep the published revision. Bring the first revision back, then retire and forget the widget.
