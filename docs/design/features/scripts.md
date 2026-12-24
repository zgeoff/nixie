# Code runs and scripts

Two things that the assistant writes run as code. With a **code run**, it works out a number,
converts a file or draws a chart, in a sealed sandbox that knows nothing of nixie. With a
**script**, it combines many of nixie's actions in one program, such as reading ten notes and
watering only the dry beds. You see each code run and each action of a script on the activity page,
and your rules decide each one.

This page is mostly about code runs, which are the feature `code`. They come from v1 and are built.
The app gives a program no note, page or skill yet, because the features that own them can't hand
one over yet. The `NEW` marks below show what this page added to code runs.

Scripts are built, and nothing of them is left to port, because v1 has none.
[Scripts](../../architecture/scripts.md) says how they work.

## The whole feature in code

```ts
// What the assistant asks for: a regular tool, or nixie.code.run inside a script.
code.run({
  language: 'python',
  program: "import pandas as pd\n…\nplt.savefig('out/charts/harvest.png')",
  files: [
    { path: 'harvest.csv', fileID: 'fle_3k9a' },
    { path: 'plan.md', noteID: 'nte_4f2k' }, // NEW
    { path: 'frost.txt', pageID: 'pag_8d1c' }, // NEW
  ],
  skills: ['garden-charts'], // NEW. Read-only at /skills/garden-charts/
});
// => {
//   kind: 'ran', run: 'exe_22af', exitCode: 0, signal: null, limit: null,
//   filesLeftOut: 0, // NEW: files whose names nixie can't read
//   seconds: 2.4, // NEW
//   stdout: { text: '41 rows', bytes: 7, isCut: false, fileID: null }, // NEW: more than the text
//   stderr: { text: '', bytes: 0, isCut: false, fileID: null },
//   files: [{ fileID: 'fle_9c2e', path: 'out/charts/harvest.png' }], // NEW: the path
//   pictures: ['fle_9c2e'], // NEW: the assistant sees these
//   isPrivate: false, // NEW
// }

code.sendFile({ fileID: 'fle_9c2e', caption: 'The harvest so far' });

// NEW. The Files page asks which files were sent to you, and marks them.
await act('code.read-sent', { fileIDs: ['fle_9c2e', 'fle_3k9a'] }); // => { sent: ['fle_9c2e'] }

// NEW. The confirmation of a forget asks whether any code run came from v1.
await act('code.read-imported', {}); // => { hasImported: true }
```

## What changes from v1, and why

- **A picture is a file.** v1 has an input for a file and another for a picture. nixie keeps both in
  one place, so `fileID` names either.
- **A forgotten file gets the same answer as an unknown one.** The assistant hears that the file
  isn't open to it and may have been forgotten. The files service gives one answer for an unknown
  file, a forgotten one and one that isn't the asker's. A short ID that names nothing nixie knows,
  or something other than a file, gets a different answer before that. So a thread that guesses one
  can learn that it exists, and never what it names or whose it is.
- **A forget during a code run lets the program end, and then keeps nothing of it,** when the
  forgotten thing was an input. v1 destroys the sandbox when you forget the conversation. nixie
  still does that when you forget or stop the thread that asked.
- **One starter rule covers code runs, sent files and scripts.** `allow-undoable-changes` lets each
  go without asking, because all of them stay inside nixie and can be undone. v1 has a rule for a
  code run and one for a sent file. Your own rule on any of them still wins, and each change that a
  script makes meets your rules by itself.

- **In an app with notes, you press once to read why a code run was refused or failed.** The
  activity page keeps the reason closed, and the words of a card that waits, even when no note was
  involved. A program that ran and ended with an error isn't one of these, so its output stays open.

Scripts are an addition, which v1 doesn't have. The assistant writes one program in place of many
single actions.

Everything else stays as in v1. A builder could overlook these:

- The program runs as a user with no rights over `/skills`, so it can't change a skill's files.
- An input is refused before a sandbox opens. The refusal names the first input that failed.
- A program past a limit still returns the output it had, with a sentence that names the limit.
- A stream past 32 KiB is kept as a file, apart from the files that the program wrote. It counts
  toward neither files limit, the Files page leaves it out, and `code.send-file` refuses it.
- A task that may not read notes hears that, and not that the note is missing.
- The result tells how long the program took and how much each stream held.
- A file that a task made opens in the conversation only after the task sends it.

## How the app wires it

```ts
// The app
const codeRuns = code({
  image, // null in a nixie with no code image: every code run then refuses, and files still send
  clock,
  threadID: CONVERSATION_THREAD_ID, // shows you each file that is sent
  onFailure,
  notes: { subjectType: 'notebook.note', read: notes.readText }, // NEW, from the notebook
  readSkill: skilling.readFolder, // NEW, from skills
  pages: { subjectType: 'web.page', read: web.readPageText }, // NEW, from web search and fetch
});

// NEW: code() returns { feature, isCodeFile }
createImages({ isCodeFile: codeRuns.isCodeFile, … });

// Who may ask
'code.run': ['you', ...coders], // the conversation and tasks, when there is a code image
'code.send-file': ['you', 'conversation', 'tasks'], // NEW: with or without a code image
'code.read-sent': ['you'], // NEW
'code.read-imported': ['you'], // NEW
'code.forget': ['you'],
```

The execute tool set is a separate line of the app. It holds three tools: `execute` runs a script,
`execute_result` reads one, and `execute_stop` stops one. The standard app offers these beside the
regular tools, and the small app offers these alone:

```ts
const execute = createExecuteSurface({ process, words, ownerName, readZone, clock, … });

// startsLoaded says what execute lists as functions. A script's help gives the rest
agent.create({ startsLoaded, surfaces: [createToolSurface(), execute.surface], … });

const features = [execute.feature, codeRuns.feature, …];

// When scripts have a place to run
'scripts.run': ['conversation', 'tasks'],
'scripts.result': ['you', 'conversation', 'tasks'],
'scripts.stop': ['you', 'conversation', 'tasks'],
```

## The inputs that belong to other features

The code feature declares one port for each kind of input and imports none of the features behind
them. The feature that owns the words decides whether this action may read them.

```ts
// NEW, in the code module
interface CodeOptions {
  // …image, clock, threadID, onFailure
  readonly notes?: CodeTextPort; // 'not-allowed' without notebook.read
  readonly pages?: CodeTextPort;
  readonly readSkill?: WiredReadPort<[action: ActionOrigin, name: string], CodeSkill | null>;
}

interface CodeTextPort {
  readonly subjectType: string; // whose short IDs the input takes, such as notebook.note
  readonly read: ReadCodeText;
}

// null when it is unknown, forgotten or damaged, when it is a page that another transcript fetched,
// and when you yourself ask for a private note
type ReadCodeText = WiredReadPort<
  [action: ActionOrigin, id: string],
  CodeText | 'not-allowed' | null
>;

interface CodeText {
  readonly subject: SubjectRef; // the note or the page
  readonly text: string;
  readonly isPrivate: boolean;
}

interface CodeSkill {
  readonly subject: SubjectRef | null; // null for one that a feature brings, which has no record
  readonly files: ReadonlyMap<string, string>; // each path inside the skill's folder, SKILL.md too
}
```

| Port        | Who may read, as its own feature decides                                                           | What the program gets                         |
| ----------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `notes`     | an action for which `action.holds('notebook.read', [note])` is true, except you for a private note | the body of the current version, as Markdown  |
| `pages`     | the transcript that fetched the page, while the page is stored                                     | the stored text of the page, all parts joined |
| `readSkill` | a thread that has the skill on its own list, and you for every skill in force                      | every file of the skill, at its path          |

- The app passes the subject type of a note and of a page beside the port. The assistant writes a
  short ID such as `nte_4f2k`, and nixie turns it into the full ID only when the input's field names
  the subject type. The code feature can't name another feature's type itself.
- When the app leaves a port out, the input's schema leaves out its field, so the assistant never
  reads of it.
- `check` reads each input through its port and refuses there, so no card shows for a code run that
  can't work. `prepare` reads them again, because a card can wait for days.
- The program and all inputs together hold at most 64 MiB, skills included.
- A call names each skill once, and at most 10. A skill that a feature brings keeps the colon of its
  name in the folder, such as `/skills/screens:widgets/`. `code.ran` quotes nothing for it.

## Operations

| Operation            | Tool         | Changes | Refuses when                                                                                                           |
| -------------------- | ------------ | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| `code.run`           | `code_run`   | built   | an input can't be read, the inputs pass 64 MiB, two code runs are under way, or the sandbox can't open or passes 120 s |
| `code.send-file`     | `files_send` | built   | the file is damaged, gone, a kept stream or not the asker's to open, or the conversation has ended                     |
| `code.read-sent`     | none         | built   | never. A file that was not sent is left out of the answer                                                              |
| `code.read-imported` | none         | built   | never                                                                                                                  |
| `code.forget`        | none         | built   | no code run has the ID, or nothing of it is left                                                                       |

`code.run` and `code.send-file` change data, can be undone and contact nobody. `code.read-sent` and
`code.read-imported` are reads. `code.forget` can't be undone.

### The result of a code run

```ts
const stream = z.object({
  text: field.outsideText(), // the first 32 KiB
  bytes: z.int(), // all that the program wrote to it
  isCut: z.boolean(), // true past 1 MiB, where the kept file ends too
  fileID: field.file().nullable(), // the kept stream, once it passes 32 KiB
});

const codeRunOutput = z.object({
  // …kind, run, exitCode and signal, as built
  stdout: stream,
  stderr: stream,
  limit: z
    .object({
      kind: z.enum(['wall_time', 'memory', 'killed', 'output', 'files']),
      sentence: z.string(),
    })
    .nullable(),
  filesLeftOut: z.int(), // files under out/ whose names are in a broken encoding
  seconds: z.number(), // from the program's start to its end, to a tenth
  files: z.array(z.object({ fileID: field.file(), path: field.outsideText() })),
  pictures: z.array(field.file({ isShown: true })).max(4),
  isPrivate: z.boolean(),
});

// Only when the app wires notes
isPrivate: (_input, output) => output.isPrivate,
```

- `path` starts at the work folder, because the files service keeps only the bare name, and a
  program can write `out/north/beds.csv` and `out/south/beds.csv`.
- `pictures` holds the first 4 files, in the order of their paths, that are a PNG, JPEG, GIF or WebP
  by their bytes. It is a field of its own because the agent shows the first 4 files of a field
  marked `isShown`, whatever their type, so 4 tables would hide a chart.
- Inside a script the result is data. The script calls `nixie.scripts.show` to put a picture in
  front of the assistant.
- `isPrivate` is true when any note among the inputs is private. The activity page then keeps the
  output closed until you open it, as it does for a read of that note. This doesn't cover the files
  that the program wrote, or a later code run that reads them.
- `code.run` declares `isPrivate` only when the app wires `notes`. The kernel can't tell whether a
  refused, failed or waiting call would have been private. It therefore closes every one of them on
  the activity page for an operation that declares it.

### The card

The card is built, with the program in a part that you open. It gains a line for each new input. It
names the kind of input and its path, and never the title of a note. With no input files or no
skills, the line says "none":

```text
Run a python program in a sandbox with no network
  Runs in                 a new code sandbox … that nixie destroys when the call returns
  Network                 none
  Credentials             none
  Input file harvest.csv  harvest.csv
  Input file plan.md      a note
  Input file frost.txt    a page it fetched
  Skills                  garden-charts, read-only
  ▸ What nixie will run
                                                     [ Run program ]
```

## What is stored

| Event                 | In clear                                                   | Sealed  | References                                                                           |
| --------------------- | ---------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------ |
| `code.ran`            | `files`, the IDs of the files it wrote, and `streams`, NEW | nothing | `quotes` each file, note, page and skill it read                                     |
| `code.file-sent`, NEW | the file's ID                                              | nothing | `copies` what the message copies: the code run that wrote the file, or else the file |

The result of the action holds what the program printed, and `code.ran` keeps no copy of it. No page
shows that event, so a copy there would stay after a forget of the action alone.

The files service keeps each file as a copy of the code run. It keeps a stream as a copy of each
input too, because a forget of an input takes the code run's output and not the files that copy the
code run. Without that, the words would stay in a file that no page lists. A forget follows a copy
one step only, so when an input is a file that an earlier code run wrote, the stream is a copy of
that earlier code run as well. `code.run` finds the earlier code run in `code_outputs`, as
`code.send-file` does, and the import does the same for v1's code runs.

In a chain, the forget stops at the next code run. When a third program read a file that the second
one wrote, a forget of the first code run leaves the third one's output and its kept stream, as it
leaves the file.

A message leaves a kept stream behind too. A program reads a file that came with a message, and you
then forget the message. The file goes, and so does what the program printed, but the kept stream
stays, because the files service doesn't tell a feature which message brought a file. To remove the
stream too, forget the file on the Files page before you forget the message. Afterwards, only a
forget of the code run removes it, and the Files page can start that only when the code run wrote a
file that the page lists. Its row on the activity page can't, because the result that names the code
run is gone.

The tables `code_runs` and `code_outputs` hold IDs alone, apart from two new columns.

**Kept streams.** `code.ran` gains the clear field `streams`, the IDs from `files` that are kept
streams. `code_outputs` gains the column `is_stream`, which `code.send-file` reads to refuse one.
Every `code.ran` and `code.run-imported` event holds the field, and it is empty for no kept stream.
The import marks v1's kept streams too, and leaves them off the Files page. It makes each one a copy
of the files and notes that v1's record of the call names. It brings no page or stored image of v1,
so there is nothing to forget there. The record names a skill by its name alone, so a forget of a
skill leaves an imported stream. An imported code run with no kept stream has no link to what it
read, so a forget of an input leaves what the program printed in v1's own record of the call. When
v1's record of the call is gone or damaged, a kept stream has no such link either. The import counts
those streams in its report, as `streamsWithoutInputs`.

**Sent files.** `code.send-file` appends `code.file-sent` in the same transaction as the message.
Its subject is a new one, `code.send`. The new table `code_sends` holds the event's ID and the
file's ID, and `code.read-sent` reads it. When a forget erases the event, its row goes, and so does
the mark. The import writes the same event for each file that v1 sent, so an old file keeps its
mark. That event copies the code run and names no record of v1, so a forget of the code run keeps
v1's own record of the send.

**Imported code runs.** `code_runs` gains the column `is_imported`, which `code.read-imported`
reads. It stays after a forget, as the row does.

These need two migrations at the end of the feature's list, one for sent files and one for the two
columns, and share a new version of the projection.

**The order of saving.** The Files page puts the last saved file first, so `code.run` saves its
files from last to first, and the import does the same with v1's. The result keeps them in the order
of their paths.

**Whether a code run wrote a file.** `isCodeFile` is a `WiredReadPort<[fileID: string], boolean>`,
made with `kit.readPort`. It is true when `code_outputs` has a row for the file, so it covers kept
streams and the files of v1's code runs, and stays true after a forget. [Images](images.md) asks it
to tell a photo of yours from a picture that a program drew.

There is no page for code runs. The activity page shows the program and its output, under the plain
names "stdout" and "stderr", the [Files page](files.md) lists what it wrote, and a sent file shows
in the conversation. Forgetting a file that a code run wrote forgets the whole code run, and the
page says so first. So does forgetting the code run where [its row](activity.md) shows, on the
activity page or in the conversation.

Such a forget takes the files, what the program printed, and each message that sent one of the
files. The confirmation is the same wherever you start the forget, and its own lines come before the
general one, which says that replies and memories can still repeat the text:

| When                                              | What the confirmation says                                                                                                                                                                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| You forget a code run                             | "The program stays in nixie's own record, and the caption of each file it sent stays too."                                                                                                                                                 |
| Another code run may have read its files          | "If another code run read one of them, what that run printed goes too, with the full copy of a long output. The files that run wrote stay until you forget it, and may still hold the words."                                              |
| It wrote no file that the Files page lists        | "nixie forgets the whole code run: its output, with the full copy of a long output." The second line then says "read that copy" in place of "read one of them".                                                                            |
| Its result is private, and you have not opened it | "The result of this run is private, so nixie forgets only its record of the run. Any file the run wrote stays, and so does the full copy of a long output. To take those too, choose Keep, press Show private, and then forget it."        |
| You forget a message with files                   | "If a code run read one of them, what that run printed goes too. The files it wrote stay, and so does the full copy of a long output. They may still hold the words. To take the full copy too, forget the file first, on the Files page." |
| You brought code runs over from v1                | "A code run from version 1 that read one of them may keep what it printed."                                                                                                                                                                |

Once you open a private result, the page shows which code run it was, so the forget takes the whole
code run. The page never opens the result by itself, because nixie notes each time you do.

For a single file, the second line opens with "If a code run read it," and the last one says "that
read it". The page asks `code.read-imported` whether to show the last line, and shows it when that
read fails. Two things stay, because [a forget is narrow](../../decisions/0072-forget-is-narrow.md):

- the caption of a sent file, in the input and the card of the action that sent it;
- the program and the caption as the model wrote them, in its transcript, with any words of a file
  that the program spells out.

For a file that v1 sent, v1's own record of that call keeps the caption too.

## When something goes wrong

| What happens                                      | What you and the assistant get                                                                          |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| You forget an input while the program works       | The action fails, says that a forget came, and keeps nothing                                            |
| You forget an input later                         | What the program printed goes, a kept stream too. The files it wrote stay, and may still hold the words |
| You pause nixie                                   | A program under way finishes, because nothing leaves nixie                                              |
| nixie crashes                                     | The action fails and never runs again by itself. The next start destroys the sandbox                    |
| The same request comes twice                      | The second gets the result of the first                                                                 |
| The sandbox is slow to go after the program ended | The result still comes. Waiting for the sandbox never uses up the 120 s of the call                     |
| The program names a file in a broken encoding     | That file is left out, and `filesLeftOut` counts it. The output and the other files stay                |

## What a script finds of the conversation

A script runs on a thread of its own, but works for the thread that started it. When a script asks
for "this conversation" or for the proposals that wait, nixie answers for that thread. A script of
the conversation therefore finds what you said, the conversation's own proposals and those of its
tasks. Every operation that asks gets this through `findAskingThread` of the threads module, so no
feature handles scripts by itself.

## How it's built

These parts of code runs are built: the sandbox, its limits and its clean-up, files in and out, the
result, sending and its mark, forgetting, the card, the import of v1's code runs, and the three
ports, with a stand-in feature in the tests. Scripts are built too. The
[build issue](https://github.com/zgeoff/nixie/issues/2338) still has two steps for them: what
`execute` shows the model of the actions it can call, and a check with models from other providers.
Three lines of the app are left, and each waits for the feature that owns the words:

- Pass `notes`, once the notebook has `readText`. Refused and failed code runs then close on the
  activity page.
- Pass `readSkill`, once skills has `readFolder`.
- Pass `pages`, once web search and fetch has `readPageText`.

These v1 tests came across, from `modules/connectors/src/code/`:

- From `run-code-run.test.ts`:
  - `it previews the first four image files and stores all five`
  - `it copies each input file to the work folder and each skill to /skills`
  - `it copies the current body of a note into the work folder as markdown`
  - `it refuses a note file for a caller that does not hold notebook.read`
  - `it refuses an unknown or forgotten note, before it creates a sandbox`
  - `it refuses a skill that the calling task has not pinned, before it creates a sandbox`
  - `it copies the stored text of a page of the session into the work folder`
  - `it refuses a page that the session does not hold, before it creates a sandbox`
  - `it returns a stream past 32 KiB as a file that counts toward neither files limit`
- From `build-file-send-tool.test.ts`: `it refuses a kept stream of a code run`.
- From `build-code-run-body-fields.test.ts`, the skills by name on the card.

New tests cover a private note, 4 tables beside a chart, a forget of a note during and after a code
run, a slow sandbox, a file name that isn't valid text, a sent file in a nixie with no code image,
the mark of a sent file before and after a forget, a kept stream that the import brings, and
`isCodeFile` on a file that a code run wrote, an imported one and one that you uploaded.

Two more cover a kept stream. In one, you forget a note that a code run printed past 32 KiB. In the
other, you forget an earlier code run whose file a later one printed past 32 KiB, once live and once
after an import. Each time the kept stream goes, and a file that the later program wrote stays.

Once the notebook and skills can hand over a note and a skill, extend the `code` map of `bun verify`
with these journeys:

- Ask for a chart of a note. The assistant describes the chart, sends it, and you open it.
- Put a rule on code runs, ask again with a skill, and read the note and the skill on the card.
- Forget the note, and find the code run on the activity page without its output, and the chart
  still on the Files page.
- Ask for the same chart through `execute`.
