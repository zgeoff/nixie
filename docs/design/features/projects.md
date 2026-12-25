# Projects

A project is a small folder of files that keeps every revision, so a change can be previewed,
compared and taken back. You never meet one by itself. The assistant writes each widget for a
[wall screen](wall-screens.md) in one, keeps drafting while an older revision stays on the screen,
and can bring any revision back.

This page holds how the files of a widget change and how they are stored. Wall screens holds the
rest: the operations, the manifest, publishing, the limits of one widget and when you may forget
one.

## The whole feature in code

A project has no operation, tool, rule or page of its own. It is a few functions inside wall
screens, on top of versions and files. Everything named here is in `modules/screens`:

```ts
const projectFile = z.object({
  path: z.string(), // 'index.html', 'art/tide.svg'
  fileID: z.string(), // the bytes, in the files service
  mediaType: z.string(),
  bytes: z.int(),
  digest: z.string(), // finds an unchanged file, so its bytes are stored once
  originalID: z.string().nullable(), // the file it was copied from, or null for a text
});

const widgetBody = z.object({
  name: z.string(),
  manifest: widgetManifest,
  files: z.array(projectFile),
  images: z.array(keptImage), // nixie's copy of each picture that the manifest declares, by its original
  needs: pageNeeds.nullable(), // what a page lacks, and the package files that it loads
});

// In prepare: applies the changes to one revision, and stages only the new bytes.
const staged = await stageEdit(context, files, {
  widgetID,
  base: 7,
  changes: [
    { put: { path: 'index.html', text: '<h1>Tides</h1>' } },
    { replace: { path: 'style.css', find: 'navy', replace: 'teal' } },
    { move: { path: 'tide.svg', to: 'art/tide.svg' } },
    { remove: { path: 'old.css' } },
  ],
});

// In apply: one new revision, with its files, or a refusal and nothing.
await writeEdit(tx, staged, options.limits); // => { widgetID, revision: 8 }

await readProjectFile(context, files, { widgetID, revision: 3, path: 'index.html' });
```

The versions helpers do the rest: `history` lists the revisions, and an edit with the body of
revision 3 brings it back as the newest one.

## What changes from v1, and why

- **It is no longer a module of its own.** v1 built one for any feature to use, and widgets are its
  only user. Give it a package once a second feature needs a folder of files with a history. The
  scopes that kept one user of the module from another's projects go with it.
- **Named pins are gone.** The only names in use were the newest revision and the published one.
  Wall screens keeps the number of the published revision.
- **The manifest is part of the body.** v1 keeps it as a file, `widget.json`, whose path no edit may
  touch. A revision in v2 is one body, so what belongs to it sits there.
- **A file has no ID that survives a move.** v1 gives each file one, and widgets use it only within
  a single read.
- **An edit that changes nothing adds no revision,** and returns the current one. v1 saves another.
  In v2, [versions](../../architecture/settings-and-versions.md) keep only a real change.
- **Forgetting an original takes its copy in a widget too.** v1 keeps the copy. In v2 a forget takes
  what copies the thing it erases.

Everything else stays. Three parts are easy to miss: an unchanged file is stored once across all
revisions, both limits count every revision that is kept, and at a limit the edit is refused while
the history stays.

## The detail a builder needs

### Changes

```ts
type ProjectChange =
  // Adds the file or replaces it. With no media type, the path's ending gives it, or else text/plain.
  | { put: { path: string; text: string; mediaType?: string } }

  // Copies in a file that the asker may open, such as a picture. It keeps its own media type.
  | { put: { path: string; fileID: string; mediaType?: string } }

  // find has to be in the file exactly once. libs/text-edit, shared with the notebook, does it.
  | { replace: { path: string; find: string; replace: string } }
  | { move: { path: string; to: string } }
  | { remove: { path: string } }
  | { manifest: Partial<Manifest> } // the new fields; the others stay
  | { name: string }; // renames the widget

type EditRefusal =
  | { kind: 'stale'; revision: number } // the current revision
  | { kind: 'missing' } // no such widget, or it was forgotten
  | { kind: 'no-original'; fileID: string } // a file to copy in that the asker can't open
  | { kind: 'invalid-path'; path: string }
  | { kind: 'no-file'; path: string } // a change to a path that isn't there
  | { kind: 'no-match'; path: string } // the text is missing, or there more than once
  | { kind: 'path-taken'; path: string } // by a file, or by a folder of the same name
  | { kind: 'too-large'; limit: 'project' | 'total' };
```

- The changes apply in order, and all of them or none.
- A path uses `/`, and is refused when it starts with `/` or a drive letter, or holds a backslash, a
  null character, or an empty, `.` or `..` part. One path is never both a file and a folder.
- `buildEditedFiles(files, changes)` holds the path rules. It is a pure function from a file list to
  a new list or a refusal. A `replace` that the text edit finds `too-long` is refused as
  `too-large`. `stageEdit` reads the bytes that a `replace` needs and turns it into a `put`.

### Storing a file once

- The digest is `tx.fingerprint` of the SHA-256 of the bytes. It is keyed, so it tells nothing to
  someone who reads the store.
- `screens_widget_files` holds `widget_id`, `digest`, `file_id`, `bytes` and `is_photo`, one row for
  each stored file. `writeEdit` puts those facts in the clear part of the version's event as
  `added`, and the projection fills the table from there. The body stays sealed.
- `stageEdit` looks each new file up there, and stages only the bytes that the project doesn't hold.
- Each new file is saved with `isListed: false` and the widget in `copies`. A file copied in by
  `fileID` also has its original there. When a picture of the images library holds the original,
  that picture is there too, with what it was imported from. So is the message that you sent the
  original in. The copy is always stored on its own, so a forget of any of them takes that copy and
  leaves the project's other files. Its digest covers the original's ID too, so it never stands in
  for a text with the same bytes.
- `is_photo` says whether a file was copied from a photo of yours. `writeEdit` asks
  `library.isPhoto` of [images](images.md) about the original. It is false for text, and in an app
  without images.
- The two limits are sums over the same table: 256 MiB for each project and 4 GiB for all.
  `projects_project_bytes` and `projects_total_bytes` change them, in the settings file that
  [deployment](deployment.md) describes.
- The staged file's ID is the saved file's ID, so the body can name it before the save.

### When something arrives in the middle

| What happens                                      | What nixie does                                                      |
| ------------------------------------------------- | -------------------------------------------------------------------- |
| Two edits from the same revision                  | The first wins and the second is `stale`                             |
| The same action sent twice                        | It is one action, and returns the first revision                     |
| The widget is forgotten while an edit is staged   | The edit is refused as `missing`                                     |
| A crash, or a refusal, after the bytes are staged | The files service removes them within the hour or at the next start  |
| The file storage fails                            | The edit fails in `prepare`, and the project stays as it was         |
| The original of a copied file is forgotten        | The copy goes too, and that path reads as `missing`                  |
| The bytes of one file are gone or damaged         | That file reads as `missing` or `damaged`, and the others still open |

## How it's built

The feature is built, as a part of wall screens. Find what it must do in these v1 tests:

- `modules/projects/src/edit/build-tree.test.ts`, for the path rules.
- `modules/projects/src/start-projects.test.ts`, except its tests of scopes, pins by name, file IDs
  that survive a move, and changing the storage adapter.

Check it with the `feature-widgets` journey of wall screens in `bun verify`.
