# Scripts and code

Two things that the assistant writes run as code. With a **script**, it combines many of nixie's
actions in one program, such as reading ten notes and watering only the dry beds. With a **code
run**, it works out a number, converts a file or draws a chart, in a sealed sandbox that knows
nothing of nixie. You see each action of a script and each code run on the activity page, and your
rules decide each one.

Nothing of scripts is left to port, because v1 has none. [Scripts](../../architecture/scripts.md)
says how they work. Code runs come from v1 and are built, apart from a few parts that this page
adds:

- A program takes a note, a fetched page or a skill as its input, beside files.
- The assistant sees the pictures that a program drew, and the folder of each file.
- A task or the conversation can send you a file in a nixie that has no code image.

## The feature in code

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
//   seconds: 2.4, // NEW
//   stdout: { text: '41 rows', bytes: 7, isCut: false, fileID: null }, // NEW: more than the text
//   stderr: { text: '', bytes: 0, isCut: false, fileID: null },
//   files: [{ fileID: 'fle_9c2e', path: 'out/charts/harvest.png' }], // NEW: the path
//   pictures: ['fle_9c2e'], // NEW: the assistant sees these
//   isPrivate: false, // NEW
// }

code.sendFile({ fileID: 'fle_9c2e', caption: 'The harvest so far' });
```

```ts
// The app
const coding = code({
  image, // null in a nixie with no code image: every code run then refuses, and files still send
  clock,
  threadID: CONVERSATION_THREAD_ID, // shows you each file that is sent
  onFailure,
  readNote: notes.readText, // NEW, from the notebook
  readSkill: skilling.readFolder, // NEW, from skills
  readPage: web.readPageText, // NEW, from web search and fetch
});

// Who may ask
'code.run': ['you', ...coders], // the conversation and tasks, when there is a code image
'code.send-file': ['you', 'conversation', 'tasks'], // NEW: with or without a code image
'code.forget': ['you'],
```

No starter rule names this feature. `allow-undoable-changes` lets a code run and a sent file go
without asking, because both stay inside nixie and you can forget them. v1 has a rule for each.

The execute tool set is a separate line of the app, which step 40c of the
[build issue](https://github.com/zgeoff/nixie/issues/2338) brings:

```ts
const execute = createExecuteSurface({ process, words, ownerName, readZone, clock, … });

agent.create({ surfaces: [createToolSurface({ startsLoaded }), execute.surface], … });

const features = [execute.feature, coding, …];

'scripts.run': ['conversation', 'tasks'], // execute. execute_result and execute_stop come with it
'scripts.result': ['you'],
'scripts.stop': ['you'],
```

## What changes from v1, and why

- **A picture is a file.** v1 has an input for a file and another for a picture. nixie keeps both in
  one place, so `fileID` names either.
- **The card shows the program,** in a part that you open. v1's card leaves the program out, so you
  approve code that you can't read. Built.
- **What a program printed from a private note stays private.** The activity page keeps the output
  of such a code run closed until you open it, as it does for a read of that note.
- **A forget during a code run lets the program end, and then keeps nothing of it,** when the
  forgotten thing was an input. v1 destroys the sandbox when you forget the conversation. nixie
  still does that when you forget or stop the thread that asked.

Everything else stays as in v1. A builder could overlook these:

- The program runs as a user with no rights over `/skills`, so it can't change a skill's files.
- An input is refused before a sandbox opens. The refusal names the first input that failed.
- A program past a limit still returns the output it had, with a sentence that names the limit.
- A stream past 32 KiB is kept as a file, apart from the files that the program wrote. It counts
  toward neither files limit, the Files page leaves it out, and `code.send-file` refuses it.
- A task that may not read notes hears that, and not that the note is missing.
- The result tells how long the program took and how much each stream held.
- A file that a task made opens in the conversation only after the task sends it.

## The inputs that belong to other features

The code feature declares one port for each kind of input and imports none of the features behind
them. The feature that owns the words decides whether this action may read them.

```ts
// NEW, in the code module
interface CodeOptions {
  // …image, clock, threadID, onFailure
  readonly readNote?: ReadCodeText; // 'not-allowed' without notebook.read
  readonly readPage?: ReadCodeText;
  readonly readSkill?: WiredReadPort<[action: ActionOrigin, name: string], CodeSkill | null>;
}

// null when it is unknown or forgotten, or a page that another thread fetched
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

| Port        | Who may read, as its own feature decides                                       | What the program gets                         |
| ----------- | ------------------------------------------------------------------------------ | --------------------------------------------- |
| `readNote`  | an action for which `action.holds('notebook.read', [note])` is true            | the body of the current version, as Markdown  |
| `readPage`  | the thread that fetched the page, while the page is stored                     | the stored text of the page, all parts joined |
| `readSkill` | a thread that has the skill on its own list. A task has only what it was given | every file of the skill, at its path          |

- When the app leaves a port out, the input's schema leaves out its field, so the assistant never
  reads of it.
- `check` reads each input through its port and refuses there, so no card shows for a code run that
  can't work. `prepare` reads them again, because a card can wait for days.
- The program and all inputs together hold at most 64 MiB, skills included.
- A call names each skill once, and at most 10. A skill that a feature brings keeps the colon of its
  name in the folder, such as `/skills/screens:widgets/`. `code.ran` quotes nothing for it.

## Operations

| Operation        | Tool         | Changes  | Refuses when                                                                                                           |
| ---------------- | ------------ | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `code.run`       | `code_run`   | to build | an input can't be read, the inputs pass 64 MiB, two code runs are under way, or the sandbox can't open or passes 120 s |
| `code.send-file` | `files_send` | to build | the file is damaged, gone, a kept stream or not the asker's to open, or the conversation has ended                     |
| `code.forget`    | none         | built    | no code run has the ID, or nothing of it is left                                                                       |

`code.run` and `code.send-file` change data, can be undone and contact nobody. `code.forget` can't
be undone.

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
  seconds: z.number(), // from the program's start to its end, to a tenth
  files: z.array(z.object({ fileID: field.file(), path: field.outsideText() })),
  pictures: z.array(field.file({ isShown: true })).max(4),
  isPrivate: z.boolean(),
});

isPrivate: (_input, output) => output.isPrivate,
```

- `path` starts at the work folder, because the files service keeps only the bare name, and a
  program can write `out/north/beds.csv` and `out/south/beds.csv`.
- `pictures` holds the first 4 files, in the order of their paths, that are a PNG, JPEG, GIF or WebP
  by their bytes. It is a field of its own because the agent shows the first 4 files of a field
  marked `isShown`, whatever their type, so 4 tables would hide a chart.
- Inside a script the result is data. The script calls `nixie.scripts.show` to put a picture in
  front of the assistant.
- `isPrivate` is true when any note among the inputs is private.

### The card

The card is built, and gains a line for each new input. It names the kind of input and its path, and
never the title of a note. With no input files or no skills, the line says "none":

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

| Event      | In clear                                                  | Sealed                   | References                                       |
| ---------- | --------------------------------------------------------- | ------------------------ | ------------------------------------------------ |
| `code.ran` | the IDs of the files it wrote, and which are kept streams | what the program printed | `quotes` each file, note, page and skill it read |

The files service keeps each file as a copy of the code run. The tables `code_runs` and
`code_outputs` hold IDs alone. The feature needs no new table and no new kind of event.

There is no page for code runs. The activity page shows the program and its output, the
[Files page](files.md) lists what it wrote, and a sent file shows in the conversation. Forgetting a
file that a code run wrote forgets the whole code run, and the page says so first.

## When something goes wrong

| What happens                                      | What you and the assistant get                                                                |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| You forget an input while the program works       | The action fails, says that a forget came, and keeps nothing                                  |
| You forget an input later                         | What the program printed goes. The files it wrote stay, and may still hold the words          |
| You pause nixie                                   | A program under way finishes, because nothing leaves nixie                                    |
| nixie crashes                                     | The action fails and never runs again by itself. The next start destroys the sandbox          |
| The same request comes twice                      | The second gets the result of the first                                                       |
| The sandbox is slow to go after the program ended | The result still comes. Waiting for the sandbox never uses up the 120 s of the call. To build |
| The program names a file in a broken encoding     | That file is left out, and `limit` says so. The output and the other files stay. To build     |

The last two are faults today: each loses the whole output of a program that did its work.

## What a script finds of the conversation

A script runs on a thread of its own, but works for the thread that started it. When a script asks
for "this conversation" or for the proposals that wait, nixie answers for that thread. A script of
the conversation therefore finds what you said, the conversation's own proposals and those of its
tasks. Step 40c brings this for every operation that asks, through `findAskingThread` of the threads
module, so no feature handles scripts by itself.

## How it's built

Built: the sandbox, its limits and its clean-up, files in and out, sending, forgetting, the card and
the import of v1's code runs. Step 40c finishes scripts. What is left needs no change to the core:

1. **The result and the sending.** Give the result the fields above, refuse to send a kept stream,
   fix the two faults above, and let threads send files without a code image. This waits for
   nothing.
2. **Notes and skills.** Add `readNote`, `readSkill`, `isPrivate` and the card's lines, once the
   notebook and skills ports give their halves.
3. **Pages.** Add `readPage` with web search and fetch.

Bring these v1 tests across, from `modules/connectors/src/code/`:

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

Write new tests for a private note, for 4 tables beside a chart, for a forget of a note during and
after a code run, for each of the two faults, and for a sent file in a nixie with no code image.

Extend the `code` map of `bun verify` with these journeys:

- Ask for a chart of a note. The assistant describes the chart, sends it, and you open it.
- Put a rule on code runs, ask again with a skill, and read the note and the skill on the card.
- Forget the note, and find the code run on the activity page without its output, and the chart
  still on the Files page.
- Ask for the same chart through `execute`.
