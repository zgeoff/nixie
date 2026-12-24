# Projects

A project is a small tree of files with a history: each change makes a revision, and any revision
can be read or brought back. The assistant builds a widget for a wall screen in one, previews a
draft, and publishes a revision while it works on the next. You never meet a project by itself. The
wall screens feature is the only one that uses it today.

## Behaviours

| v1                                                                                                                           | v2      | Why                                                           |
| ---------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------- |
| Create a project, and commit a batch of puts, moves and removals as one revision                                             | kept    |                                                               |
| A commit names the revision it expects, and refuses as stale when the project has moved on                                   | kept    |                                                               |
| The same operation twice returns the first revision. With other input it is refused                                          | kept    | The kernel's action key already gives this                    |
| Restore an older revision as a new one                                                                                       | kept    |                                                               |
| List a folder, and read a file by its path or by an ID that survives a move                                                  | kept    |                                                               |
| An unchanged file is stored once, across all revisions                                                                       | kept    |                                                               |
| Refuse a path that leaves the project or holds a backslash, a link, and one path that is both a file and a folder            | kept    |                                                               |
| Pin a revision by a name, such as `published`, read it by that name, and unpin it                                            | kept    |                                                               |
| Scopes keep one user of the module away from another's projects                                                              | changed | Each feature has its own tables, so there is no scope to pass |
| Limits of 256 MiB for each project and 4 GiB for all, counted across revisions. At the limit an edit fails and history stays | changed | The limit for all counts one feature's projects               |
| Forgetting a project erases every revision, and is refused while something refers to it                                      | kept    |                                                               |
| Bytes left by a crash are removed at the next start                                                                          | kept    | The files service does this for staged files                  |
| List projects, and read the history of one                                                                                   | kept    |                                                               |
| Create, commit and restore say so when storage fails, and change nothing                                                     | kept    |                                                               |

## The helper

Projects are a helper package, as versions are. A feature builds its own set, and the tables, events
and subjects are that feature's:

```ts
// A new package, modules/projects
const widgets = createProjects<'screens', 'widget'>({ files: kit.uses.files, limits });

// In prepare, outside any transaction: the new bytes are staged with the files service.
const staged = await widgets.stage(context, {
  expected: { project: 'wdg_5t', revision: 12 },
  changes: [{ put: 'index.html', bytes, mediaType: 'text/html' }, { remove: 'old.css' }],
});

// In apply: one event holds the sealed manifest of the revision.
await widgets.commit(tx, staged);
// => { kind: 'committed', revision: 13 } or { kind: 'stale', current: 13 }

await widgets.pin(tx, { project: 'wdg_5t', revision: 13 }, 'published');
await widgets.readFile(context, { project: 'wdg_5t', revision: 13 }, { path: 'index.html' });
// Also: readPin, unpin, listRevisions, list and discard.
```

- The manifest holds the project's name, and each file's path, ID, size, type and digest. It is
  sealed, because a path can hold your words.
- The digest is `tx.fingerprint` of the bytes' hash, so equal files in one project share stored
  bytes, and the digest tells nothing to someone who reads the store.
- Each stored file is saved with the project in `copies`, so `tx.forget(project)` takes the
  manifests and the bytes together.

## Reading a feature's own files

A file opens for the thread it was made in. A widget is drawn on a wall screen, where no thread
asks, and another thread may edit it later. The feature needs its own files whoever asks:

```ts
await files.readOwn(context, fileID); // → FileRead, and 'missing' for another feature's file
await files.save(tx.wired, staged, { copies: [project], isListed: false });
```

A feature that hands out bytes this way decides who may have them, in its own operation.

## When something arrives in the middle

- **A forget** while a commit is staged: the commit refuses as missing, and the staged bytes go
  within the hour, or at the next start.
- **A crash** between staging and commit leaves staged bytes, which the files service removes.
- **A second commit** against the same revision refuses as stale. The same call sent twice is one
  action, and gives the first revision.
- **A pause** stops nothing here, because a project never leaves nixie.

## Core designs it uses

- [Files](../core/files.md): `stage`, `save` with `isListed`, and `readOwn`.
- [Events and forgetting](../core/events-and-forgetting.md): `copies`, so a forget takes every
  revision.
- [Actions](../../architecture/actions.md): one key acts once.
