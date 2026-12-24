# Scripts and code

Two things a model writes run as code. A **script** is one way to use nixie: the model gets
`execute`, writes JavaScript in it against nixie's actions, and has one tool to look at a script and
one to stop it. **Running code** is one action, `code.run`, which runs a program in a sealed sandbox
to calculate, convert or draw. A script can call `nixie.code.run`, and a program in the sandbox can
never call nixie.

A distribution offers the regular tools, scripts or both
([decision 0070](../../decisions/0070-a-distribution-chooses-the-model-tools.md)). No feature needs
a line of its own for either. [Scripts](../../architecture/scripts.md) are part of the core. Below
is how a distribution offers them, with a sketch of what `code.run` still lacks.

## Behaviours

v1 has no scripts, and gives the model regular tools only. Scripts are new. The standard
distribution offers both ways, and the small one offers scripts alone.

| What v1 does                                                                                    | v2                                                                                          |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Runs Python, Bun or shell in a new sandbox, with no network and no credentials, and destroys it | kept, built                                                                                 |
| Copies chosen files in, and keeps each file the program wrote                                   | kept, built                                                                                 |
| Copies in a note, a fetched page, and up to 10 skills' files, read-only                         | kept, through a port of this feature                                                        |
| Shows the model up to 4 pictures the program made                                               | kept, as pictures in the result                                                             |
| Stops at 60 s, and says which limit was reached with the output so far                          | kept, built                                                                                 |
| Shows the first 32 KiB of each stream, with the rest as a file                                  | kept, built                                                                                 |
| Saves a stream kept as a file with `isListed: false`, and `code.send-file` refuses it           | kept                                                                                        |
| Runs two programs at once, and refuses a third                                                  | kept, built                                                                                 |
| Shows the sandbox, its network and its credentials on the approval card                         | kept, built                                                                                 |
| Sends you a file the program made                                                               | kept, built, as `code.send-file`                                                            |
| Forgets one code run with its files                                                             | kept, built                                                                                 |
| Destroys sandboxes that a crash left behind                                                     | kept, built, by the sandboxes service                                                       |
| Tells a task nothing about naming a file that it sends you                                      | changed, built: the task also names the file in its report, so the conversation can open it |

## Scripts

```ts
// what the model writes in execute
const { note } = await nixie.notebook.read({ noteID: 'nte_4f2k' });

if (note.body.includes('dry')) {
  await nixie.garden.water({ bed: 'roses' });
}

const chart = await nixie.code.run({ language: 'python', program, files: [{ note: 'nte_4f2k' }] });
await nixie.scripts.show({ file: chart.files[0] });

return note.title;
```

```ts
// the distribution
const execute = createExecuteSurface({
  process: createScriptProcess({ image, guestScript, clock }),
  words,
  ownerName: config.ownerName,
  readZone: threading.readZone,
  clock,
  listHiddenOperations: () => contextOperations,
  triggers: threading.readTriggers,
  log,
});

agent.create({
  …
  startsLoaded, // what execute lists as functions. A script's help gives the rest
  surfaces: [createToolSurface(), execute.surface], // [execute.surface] alone is enough
});

const features = [execute.feature, …];
```

No feature adds anything for this. A connected server's tool is there as soon as the thread may use
it, and each action meets the same rules as a tool call. When 2 names read the same after a dot, a
script gets neither, and the regular tools offer both. In the descriptions of nixie's own tools, the
[list in `execute`](../../architecture/scripts.md#what-the-model-can-call) and the help that a
script asks for call you by `ownerName`, and name each tool that the script can call by its
function, such as `nixie.tasks.create`.

## Running code

`code.run` takes notes, fetched pages and skills beside files. Each belongs to another feature, so
`code` declares a port, and the distribution fits it from what it has:

```ts
// the code module
interface CodeOptions {
  // …existing: image, clock, threadID, onFailure
  readSources: readonly CodeSource[]; // the distribution passes one for notes, one for pages, one for skills
}

interface CodeSource {
  name: 'note' | 'page' | 'skill'; // the key of the input: { note: 'nte_4f2k' }
  operation: string; // 'notebook.read'. What the caller must hold to copy it in
  read: (
    wired: WiredRead,
    id: string,
  ) => Promise<{ files: readonly CodeFile[]; subject: SubjectRef } | null>;
}

// In prepare, before the sandbox opens.
const isHeld = tx.action.holds(source.operation, [found.subject]);
// false → "this thread may not read that note"
```

```ts
output: z.object({
  code: z.string(),
  text: field.outsideText(),
  files: z.array(z.object({ file: field.file({ isShown: true }), name: field.outsideText() })),
}),
```

The model sees at most 4 of the pictures, and reads the ID of every file. Inside a script the same
result is data, and `nixie.scripts.show` puts a picture in front of the model.

The [files page](files.md#forgetting-from-the-page) says when a code run wrote a file. When you
forget the file there, everything else the program made goes with it.

## A program over a note, interrupted

A script asks `code.run` for a chart of a note. The sandbox is open when something arrives:

| Arrives                | What happens                                                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| a forget of the note   | `prepare` read the note, so the action is cut off and its sandbox destroyed. The script heard the note, so it stops too |
| a pause                | The program finishes, because nothing leaves nixie. The script's next send waits                                        |
| a crash                | The action ends as failed and never runs again. The replay hears that, and the script can catch it                      |
| a silent sandbox host  | The program ends at its limit, or the action fails with the host's own reason                                           |
| the same request twice | Each replay asks for the first `code.run` again under the same key, and hears the record                                |

## The core designs it uses

- [Scripts](../../architecture/scripts.md): the replay, the waits and what the model hears.
- The `tool-surface` design: what a tool set is, and what the agent does for each.
- [Kernel actions](../../architecture/actions.md): `holds`, and an action cut off in `prepare`.
- [Files](../core/files.md) and [pictures](../core/agent-pictures.md): staged files, and pictures in
  a result.
- [Sandboxes](../../architecture/sandboxes.md) and
  [sandbox network](../../architecture/sandbox-network.md): the sealed sandbox.
- [The web client](../core/web-client.md): `describeFile` and `describeForget`.
