# Scripts and code

Two things a model writes run as code. A **script** is one way to use nixie: the model gets a single
tool, `execute`, and writes JavaScript against nixie's actions. **Running code** is one action,
`code.run`, which runs a program in a sealed sandbox to calculate, convert or draw. A script can
call `nixie.code.run`, and a program in the sandbox can never call nixie.

A distribution offers the regular tools, scripts or both, as
[decision 0070](../../decisions/0070-a-distribution-chooses-the-model-tools.md) says. No feature
needs a line of its own for either.

## Behaviours

v1 has no scripts, and gives the model regular tools only. Scripts are new, and one distribution
that offers both ways is the test of the whole architecture.

| What v1 does                                                                                    | v2                                    |
| ----------------------------------------------------------------------------------------------- | ------------------------------------- |
| Runs Python, Bun or shell in a new sandbox, with no network and no credentials, and destroys it | kept, built                           |
| Copies chosen files in, and keeps each file the program wrote                                   | kept, built                           |
| Copies in a note, a fetched page, and up to 10 skills' files, read-only                         | kept, not built                       |
| Shows the model up to 4 pictures the program made                                               | kept, not built                       |
| Stops at 60 s, and says which limit was reached with the output so far                          | kept, built                           |
| Shows the first 32 KiB of each stream, with the rest as a file                                  | kept, built                           |
| Runs two programs at once, and refuses a third                                                  | kept, built                           |
| Shows the sandbox, its network and its credentials on the approval card                         | kept, built                           |
| Sends you a file the program made                                                               | kept, built, as `code.send-file`      |
| Forgets one code run with its files                                                             | kept, built                           |
| Destroys sandboxes that a crash left behind                                                     | kept, built, by the sandboxes service |

What a script does:

- It sees each action the thread may use as `nixie.<area>.<action>`, a connected server's included.
- It has no other way out: no network, files, timers or modules. The clock and random values are the
  same at each replay.
- It acts through the same path as a tool, so the rules judge each action, and one approval covers
  one action, never the script.
- When an action waits for you, the actions it didn't depend on still run. The model hears what ran,
  what waits and what is unknown, and hears the end later as a message.
- A crash or a wait replays the script from the top. Each action already heard answers from its
  record.
- Before anything runs, nixie reads the actions from the script's syntax and gives the model the
  skills it hasn't read. It refuses a script that hides an action, with the line.
- A script stops when it no longer asks for something it heard, or when that was forgotten. No
  `catch` gets past that.

## In code

```ts
// what the model writes in execute
const { note } = await nixie.notebook.read({ noteID: 'nte_4f2k' });

if (note.body.includes('dry')) {
  await nixie.garden.water({ bed: 'roses' });
}

return note.title;
// { state: 'returned', result: '"Beds"', actions: [{ operation: 'garden.water', became: 'done', times: 1 }] }
```

```ts
// the distribution
const scripts = createScripts({ process: scriptProcess, sandboxes });

agent.create({
  …
  buildSurface: (host) => scripts.addTo(buildToolSurface(host), { words: host.words }), // NEW: words
});
// scripts.addTo(surface, { words, isAlone: true }) offers execute and no regular tool
```

Scripts are a core package that registers its own tables and operations, under the name `scripts`:

```ts
const kit = defineFeature<ScriptsTables>()({
  name: 'scripts',
  subjects: { script: { shortIDPrefix: 'scr' }, outcome: { shortIDPrefix: 'sco' } },
  migrations,
  uses: {
    threads: threads.messages.use({ start, news }),
    work: threads.runners.use<ScriptsScope>({ slots: 4, runStep }),
    replays: sandboxes.persistent({ name: 'replay', image, limits, answer, carryOver: null }),
  },
});
```

| Operation        | What it does                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `scripts.run`    | checks the syntax, opens a thread for the script with what its starter may do, and begins it |
| `scripts.result` | gives the outcome so far, and from then on the end goes to the starter as a message          |
| `scripts.stop`   | ends the script's run: its questions close and its unstarted sends drop                      |

- **Events:** `scripts.started` (the code), `scripts.opened` (what it may name, and the zone),
  `scripts.heard` (each answer, in the order it arrived), `scripts.waits` and `scripts.ended`.
- **The order of answers is stored.** In a parallel loop it decides which use is the second, so a
  replay in another order would look like a changed path.

One step of a script's thread:

```ts
const next = await replay(script, heard);
// { wants: [{ operation: 'garden.water', count: 1, input }], end } | stuck | changed-path | limit | broke

const key = `${want.operation}#${want.count}`; // the nth use of that operation, never its position
const result = heardKeys.has(key)
  ? await step.findAction(key, want.operation) // looks up, and compares no input
  : await step.act(key, want.operation, input);
```

Every earlier action is looked up before any new one starts, so a script that must stop sends
nothing first. A result that a script returns is marked as outside text, because the mark of where
its words came from is lost inside the script.

A tool's name can hold characters that a script can't write after a dot, so `garden.open-door` reads
`nixie.garden.openDoor`. Of two tools that would read the same, scripts leaves out the later one,
and `nixie.scripts.help` says so. Both still work as regular tools.

**Prompt words.** The tool's text stays under 900 characters. It names the areas it can reach, gives
one short example, and points at `nixie.scripts.help` for an action's exact form.

## What it needs from the core

- **Agent:** the translation of short IDs and times given to scripts as well as the regular tools,
  with a time that `Date` can read.
- **Kernel, actions:** `findAction`, which looks a key up and compares no input, as today.
  [Decision 0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md) still says that
  other input stops the script, so its text changes: a replayed action keeps its first answer.
- **Kernel, actions:** a parked question for each of several actions under one step, which works
  today.
- **Threads:** a script's thread with its own run and its starter's limits, which works today.
- **Sandboxes:** a kept sandbox whose only way out is `answer`, which works today, and a cheap wake.
- **Agent, tools on demand:** `execute` needs only the areas and `help`, so it must not force every
  form into the prompt.
- **Files:** a file's name and type with its ID, so a script can tell a picture from a table.
- **Files:** another feature's words as a file for a program, such as a note, a page or a skill.
- **Agent:** a tool result that shows the model a picture.

## Open choices

- **The name `scripts.run`.** The model sees only `execute`. Rules and the activity page show
  `scripts.run`, and the name isn't settled.
- **Stopping a turn while `execute` runs.** The script stops too, because you meant "stop".
- **How long a turn waits for a script.** 30 seconds, then the turn goes on and hears the end later.
