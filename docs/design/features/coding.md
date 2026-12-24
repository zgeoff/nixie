# Coding sessions

## What you get

Ask the assistant to have a coding agent work on a repository, and it starts a session in an outside
coding service. Or point it at a session that already runs. nixie follows the session, tells the
assistant when it waits, gets stuck or ends, and passes on what you or the assistant want to say.
You see each session beside your tasks, with its state and its history, and you can stop it there.

The agent, its workspace and its transcript stay in the coding service. nixie runs no model for a
session, and any agent that the service offers will do.

## The whole feature in code

```ts
// You, once, in the settings.
await you.act('coding.connect', {
  url: 'https://coding.example',
  key: '…',
  targets: ['studio/default', 'cloud/default'], // the machines nixie may use, the usual one first
});

// The assistant.
await assistant.act('coding.start', {
  name: 'Seed calculator',
  brief: 'Add a calculator that says how many seeds a tray needs.',
  repo: { url: 'https://code.example/garden/tools.git', ref: 'main' },
});
// → { sessionID: 'cse_3k9a', state: 'running' }
await assistant.act('coding.steer', { sessionID, text: 'Add a test for an empty tray.' });
await assistant.act('coding.message', { sessionID, text: 'Which file holds the tray sizes?' });
// The answer arrives later, as a message on the thread that asked.
await assistant.act('coding.read', { sessionID }); // its state, what it waits for, its last reply
await assistant.act('coding.stop', { sessionID });

// A session that nixie didn't start.
await assistant.act('coding.find-sessions', {}); // → each session in reach, with its sessionID
await assistant.act('coding.join', {
  sessionID,
  name: 'Shed door',
  brief: 'Tell me when it is done.',
});
// → the session hears nothing of this. The brief is a note for the assistant and you
```

```ts
// modules/coding. All of it is NEW, on kernel, threads and secrets as they are today.
const kit = defineFeature<CodingTables>()({
  name: 'coding',
  subjects: {
    session: { shortIDPrefix: 'cse' }, // one outside session: started, joined or only found
    service: { shortIDPrefix: 'csv', neverForgotten: true }, // coding.disconnect ends it
  },
  migrations,
  uses: {
    keys: secrets.use({ type: 'service-key' }), // the key, bound to the service's own origin
    threads: threads.messages.use({ happened }), // the one message a session causes
  },
});

return kit.feature({
  projections: [service, sessions, history, questions],
  workers: [follow, letGo],
  operations: {
    connect,
    disconnect, // the service
    start,
    join,
    steer,
    message,
    stop,
    forget, // one session
    read,
    'find-sessions': findSessions, // ask the service
    list,
    history,
    watch, // stay inside nixie
  },
});
```

```ts
// The distribution.
const coding = createCoding({
  service: createCodingServiceAdapter(), // NEW, an adapter package of its own
  inputWaitMs: 5_000, // how long a steer or a message waits for its outcome
  watches: {
    started: ['waiting', 'idle', 'blocked', 'decision', 'ended', 'gone'],
    joined: ['waiting', 'ended', 'gone'],
  },
});

createTasks({
  // …existing options
  otherWork: [coding.readWork], // NEW, tasks' own: rows that tasks.list shows beside its tasks
});

// Who may call what. isOffered hides all but coding.connect until a service is connected.
const capabilities = {
  'coding.connect': ['you'],
  'coding.disconnect': ['you'],
  'coding.forget': ['you'],
  'coding.start': ['you', ...threads], // threads is ['conversation', 'tasks']
  // …and the same for join, steer, message, stop, read, find-sessions, list, history and watch
};

// The starter rules it brings. A join, and a start from any other host, asks you.
const starterRules = [
  {
    name: 'allow-coding-starts',
    ruling: 'allow',
    effects: ['coding.start'],
    destinations: ['@known', '@owner'], // the host of the repository. NEW lists, from places
    note: 'Starting a coding session never asks when you know the host of its repository.',
  },
  {
    name: 'allow-coding-sessions',
    ruling: 'allow',
    effects: ['coding.steer', 'coding.message', 'coding.stop'],
    note: 'Working with a session that nixie follows never asks.',
  },
];
```

## What changes from v1, and why

- **A session is no longer a task underneath, but you and the assistant still find it among them.**
  It stands on the tasks page and in `tasks.list`, as in v1. A task has a budget, tools and a model
  of nixie's own, and a session has none of them, so the feature keeps its own records and hands
  tasks the rows to show.
- **A start is one action with one card.** v1 judges `coding.start` and then a hidden
  `coding.spawn`, so one start can ask you twice.
- **A join is an operation of its own.** v1 takes either a repository or a session in
  `coding.start`, and refuses half of the fields beside the other. A join also sends the session
  nothing, so its card has something else to say.
- **You connect the service on a page.** v1 reads its address, key, machines and usual events to
  watch from the config file, and needs a restart. A connected service is a contact you allowed, so
  the background reads are covered by that one action.
- **Each session has its own place in the service's event trail.** v1 keeps one place for all of
  them, and needs extra records for a session it met late and for an answer that came before its
  question was recorded.
- **Saved notes have their own operation.** They come from nixie's store and work when the service
  is silent, while `coding.read` asks the service.

Everything else stays as in v1. A builder could overlook these:

- The brief is the session's first input, and a steer is typed into the session, with no words of
  nixie's own around either. An agent follows only what arrives as input. A message goes beside the
  input, so it asks something without changing the work.
- An idle session isn't done, because an agent often stops to wait for a command. The assistant
  decides when the work is done.
- A steer never goes to a session that waits for an answer, because the text could pick an option in
  a menu. nixie never repeats a steer, because the text would be typed twice.
- A session that is out of reach stays followed. Only the service's word that a session has ended
  ends it.
- Stopping a joined session only lets go of it. Stopping a started one ends it in the service.
- A session keeps working while nixie is paused. New input waits.
- A list says which machines didn't answer, and fails when none did.
- A session and the assistant stop waking each other after 20 wakes in a row with no word from you.
  The message still arrives, and waits for the next turn.
- A message to a session that is still starting is refused with the reason, so whoever sent it knows
  that it didn't arrive.
- When a start lands on a session that nixie already follows, the first stays and the second lets
  go, and says so.
- After a start or a join, the assistant sees memories related to it, through memory's
  `relatedAfter`.

### What shouldn't come along

- **The setting for the name nixie signs in with** (`principal`). It only appears in one line of the
  machine's log, and the key already says who nixie is.
- **The `adapter` field of the list of sessions.** It takes one value, and its own description says
  to leave it out.

## The detail a builder needs

### Operations

Every ID below is a `sessionID`. Each outside operation has the service's origin in `contacts`.

| Operation              | Input                                                                                                                                                        | Output                                                                                                                                                                         | Refused when                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `coding.connect`       | `url`, `key`, `targets` (1 or more), `within?` (a private range), `agent?` (the usual one), `watches?` (the usual events for a started and a joined session) | `{ serviceID }`                                                                                                                                                                | another service is connected, or the key is inside the address                            |
| `coding.disconnect`    | nothing                                                                                                                                                      | `{ letGo }`, how many sessions                                                                                                                                                 | no service is connected                                                                   |
| `coding.start`         | `name` (80 characters), `brief` (8,000), `repo: { url, ref }`, `target?`, `agent?`, `model?`, `watch?`                                                       | `{ sessionID, state }`                                                                                                                                                         | the target isn't listed, or the address isn't https, ssh or `user@host:path`              |
| `coding.join`          | `sessionID`, `name` (80 characters), `brief` (8,000), `watch?`                                                                                               | `{ sessionID, name, state }`                                                                                                                                                   | it has ended, is out of reach, runs on a target that isn't listed, or is followed already |
| `coding.steer`         | `sessionID`, `text` (32,000)                                                                                                                                 | `{ sessionID }`                                                                                                                                                                | it isn't followed, is still starting, has ended, or waits for an answer                   |
| `coding.message`       | `sessionID`, `text` (32,000)                                                                                                                                 | `{ sessionID, messageID }`                                                                                                                                                     | it isn't followed, is still starting, or has ended                                        |
| `coding.stop`          | `sessionID`                                                                                                                                                  | `{ sessionID, state: 'ended' \| 'let-go' }`                                                                                                                                    | it isn't followed                                                                         |
| `coding.forget`        | `sessionID`                                                                                                                                                  | `{ sessionID }`                                                                                                                                                                | its start is still out                                                                    |
| `coding.read`          | `sessionID`, `prompt?`, `turns?` (1 to 5)                                                                                                                    | state, what it waits for, the end of its last reply, and on request the first prompt and the last turns. For a start still out, `starting`, or `unknown` when nixie can't tell | it isn't followed                                                                         |
| `coding.find-sessions` | nothing                                                                                                                                                      | `sessions` that haven't ended, with ID, name, target, folder, state and who follows it, and `notAnswering`                                                                     | no machine answered                                                                       |
| `coding.list`          | `ended?`                                                                                                                                                     | each followed session, with name, state, last event, and started or joined                                                                                                     |                                                                                           |
| `coding.history`       | `sessionID`, `before?`                                                                                                                                       | saved notes, states and answers, newest first, 20 or 8,000 characters at a time. A longer note comes in numbered parts                                                         |                                                                                           |
| `coding.watch`         | `sessionID`, `events`                                                                                                                                        | `{ sessionID, events }`                                                                                                                                                        | it isn't followed                                                                         |

- `coding.connect` on the same origin replaces the key, the targets or the agent. It keeps the
  sessions.
- `coding.read` gives the last 2,000 characters of the reply and of the prompt, and at most 8,000
  characters of turns. It says when it cut something. The prompt comes only on request, because a
  long one fills the assistant's context.
- `coding.find-sessions` gives each session a short ID that lasts, through `recordsUse`. It lists
  only the targets you connected.
- `watches` in `coding.connect` replaces the usual events that the distribution gives.
- `tasks.list` shows each session through `coding.readWork`, with its `sessionID`, name, state, last
  event, and started or joined. The assistant then uses the `coding` operations on it.
- `coding.list` shows a start as `starting` until it lands. A start that waits for your answer is an
  open question like any other.

### Impact, cards and sends

| Operation                             | Impact                                                             | Retry                                                            | Card                                         |
| ------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------- | -------------------------------------------- |
| `coding.connect`                      | widens access, no send                                             |                                                                  | Address, machines                            |
| `coding.start`                        | not undoable. Destination `{ kind: 'host', id }` of the repository | `with-key`, 23 hours, because the service forgets a key after 24 | Name, repository, ref, machine, agent, brief |
| `coding.join`                         | changes data. Destination `{ kind: 'coding.session', id }`         | `repeatable`, because it only reads the session                  | The session's name, machine and state        |
| `coding.steer`                        | not undoable. The session as destination                           | `never`, `whenUnknown: 'ask'`                                    | The session's name, the text                 |
| `coding.message`                      | not undoable. The session as destination                           | `with-key`, 23 hours                                             | The session's name, the text                 |
| `coding.stop`                         | not undoable. The session as destination                           | `repeatable`, `whenUnknown: 'fail'`, `runsWhileHeld: true`       | The session's name                           |
| `coding.read`, `coding.find-sessions` | reads, so `allow-reads` covers them                                | `repeatable`                                                     |                                              |
| `coding.disconnect`, `coding.forget`  | not undoable, inside nixie                                         |                                                                  | How many sessions keep running               |
| `coding.list`, `history`, `watch`     | inside nixie                                                       |                                                                  |                                              |

- Steer, message and join name the session in `uses`, so pausing one session is
  `kernel.pause({ only: { type: 'coding.session', id } })`. The feature has no pause of its own.
- `coding.stop` is a send only for a started session. A joined one is let go in `apply`.
- A start waits 30 seconds for its result, and a steer or a message waits `inputWaitMs`. After that
  the thread hears the outcome as a late result: that it landed, that it failed and why, or that
  nixie has asked you whether it arrived.

### A start, step by step

```ts
apply: async (tx, input) => {
  const session = tx.newSubject('coding.session');
  await tx.append({ kind: 'coding.start-began', subject: session, payload: { … } });
  return tx.send({ sessionID: session.id, ...input }); // the action's own key is the service's key
},
send: {
  intent,
  retry: { kind: 'with-key', windowMs: 23 * HOUR_MS },
  waitMs: 30_000,
  attempt: async (intent, context) => {
    const kept = await context.read((tx) => readStart(tx, intent.sessionID));

    if (kept.isStopWanted && kept.cursor === null) {
      throw new SendRefusedError('The session was stopped before it began.');
    }

    if (kept.cursor === null) {
      const cursor = await service.readCursor(context.network); // so no early event is missed
      await context.write((tx) => writeStartCursor(tx, intent.sessionID, cursor));
    }

    return await service.start(context.network, intent, context.key); // the service's own ID
  },
  record, // binds the service's ID, or marks the session as failed to start
},
```

A kept cursor means that an earlier attempt may have reached the service. The next attempt then goes
out even after a stop, because repeating the key is how nixie learns which session to stop. When the
service refuses a start, the attempt removes the cursor. When `record` finds that nixie already
follows the session, it keeps the first and fails the second.

### Following a session

```ts
follow: {
  everyMs: 5_000, // and no request while nothing is followed
  backOffMs: { first: 5_000, longest: 300_000 },
  runsWhileHeld: 'paused', // the session works on, so its notes still come in
  wakesOn: { kinds: ['coding.bound', 'coding.answer-due'] },
  reaches: (tx) => readServiceReach(tx), // → [{ origin, within, coveredBy: connectedBy }]
  work: async (context) => {
    for (const session of await context.read(readFollowed)) {
      const page = await service.readEvents(context.network, session.outsideID, session.cursor);
      const state = isStateDue(session, page) ? await service.readState(…) : null;
      await context.write((tx) => writePage(tx, session, page, state)); // history, cursor, state
    }
    await context.write(tellThreads); // what is saved and not told yet
  },
},
```

- The state is due when the page names the session, on the first round after a start of nixie, and
  after 60 seconds. A quiet trail can hide an end.
- `tellThreads` calls
  `threads.deliver(tx.wired, threadID, 'happened', { key: event.id, value, copies, wake })` and
  marks the event as told in the same commit. So a crash tells nothing twice.
- One session's failure leaves the others alone. The worker returns it in `failures`.

| What happened                                   | Who hears it                                             | Wakes             |
| ----------------------------------------------- | -------------------------------------------------------- | ----------------- |
| a watched event                                 | the thread that started or joined the session            | yes               |
| an event nobody watches                         | nobody. It is in the history                             |                   |
| an answer to a message                          | the thread that sent it. For yours, the session's thread | yes               |
| a message the session ended without answering   | the same                                                 | yes               |
| the end, with the last reply (8,000 characters) | the session's thread                                     | only when watched |
| a started session that is lost                  | the session's thread                                     | yes               |

- The events to watch are `waiting`, `idle`, `blocked`, `decision`, `progress`, `ended` and `gone`.
- A session's thread is the one whose step called `coding.start` or `coding.join`. For a session you
  started on the page, it is the conversation.
- When that thread has ended, the message goes to the thread that started it.
- While one session is paused, its events are saved. The thread hears them when you resume it.
- An answer whose message isn't recorded yet waits for the next round.
- Everything a session says is `field.outsideText()`. nixie writes the words around it.

### Events and tables

| Event                                                                | Clear                                                               | Sealed                       |
| -------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------- |
| `coding.connected`, `coding.disconnected`                            | origin, targets, agent, `connectedBy`, the key's reference          |                              |
| `coding.found`                                                       | the service's ID                                                    | name                         |
| `coding.start-began`, `coding.start-failed`                          | target, agent, model, watched events, thread                        | name, brief, repository, ref |
| `coding.start-tried`                                                 | the cursor                                                          |                              |
| `coding.bound`                                                       | the service's ID, started or joined, watched events, thread, cursor | name, brief                  |
| `coding.happened`                                                    | kind, time, the message it answers, the new cursor                  | the words                    |
| `coding.told`, `coding.watch-set`                                    | the event, or the list                                              |                              |
| `coding.message-sent`, `coding.answer-due`                           | the service's ID for the message, the thread that asked             |                              |
| `coding.stop-wanted`, `coding.ended`, `coding.let-go`, `coding.lost` | the reason                                                          |                              |

| Table              | Holds                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| `coding_service`   | the one service, its key's reference, and why its key was last refused                                          |
| `coding_sessions`  | the service's ID (unique while followed), started or joined, state, cursor, watched events, thread, stop wanted |
| `coding_history`   | each saved event by session and time, with whether it was told. The words stay in the log                       |
| `coding_questions` | each message that waits for an answer, with its thread                                                          |

A round that finds nothing and moves no cursor writes nothing.

### When something arrives in the middle

| What arrives                                                                   | What happens                                                                                                                         |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| a stop while the start is out                                                  | The start ends as above. When a session exists, `letGo` stops it                                                                     |
| a stop that the service doesn't answer                                         | It fails, the session stays on the page, and `letGo` tries again                                                                     |
| a stop of the thread that started it                                           | The session goes on. You or the thread above can stop it                                                                             |
| the start's action is stopped or forgotten after an attempt that may have gone | The session becomes `lost`. The page says to look for it in the service, because nixie has no ID to stop                             |
| a forget                                                                       | A started session is stopped first. Then its name, notes and answers go. The service's ID stays in clear, so a late stop still works |
| a pause of nixie                                                               | New input waits, a stop goes out, and events are saved                                                                               |
| a refused key                                                                  | The page asks for a new key. Sends wait, and nothing is marked as ended                                                              |
| a message in a session's first minute that the service can't take yet          | It is tried again, because the agent may still be loading                                                                            |
| a copy of the store that was put back                                          | Both workers wait until you resume nixie. The state is then read before any event is told                                            |

`letGo` runs at start, every 10 minutes and on a `coding.stop-wanted`, a `coding.bound` or a forget.
For each started session with a stop wanted and an ID, it calls
`context.act('coding.stop', { sessionID }, { once })`, with a new key for each try.

### The page

The tasks page has a region called "Coding sessions", the ones that wait for you first. Each row
says that the session runs outside nixie, whether nixie started or joined it, its state (Starting,
Running, Waiting for you, Idle, Ended or Out of reach) and the time of its last event. The state
changes on the open page. An ended session keeps its last state, and stands with the ended tasks.

A session has a page like a task's, with its brief, its history and what it waits for. What you
write there goes to the session as a message. You can also steer it, change what it watches, and
pause, stop or forget it. A paused one says that the session keeps running. The question before a
stop says that this also stops the session, or for a joined one that nixie only lets go.

The form for `coding.connect` is in the settings, beside the service's state. The region and the
form's other controls show only while a service is connected.

### What the assistant is told

The operations load when the assistant looks for them, through `createToolSurface`, and none starts
loaded. Between turns it hears only the messages in the table above. Each names the session and its
`sessionID`, so the next call needs no lookup.

## How it's built

None of it is built. Kernel, threads and secrets hold all it needs, except two things: tasks takes
no rows from another feature yet, and threads counts no wakes in a row for a session.

1. Build the adapter for the coding service on v1's client. Give the client the network's own
   `fetch`, so the key never reaches the adapter. Prove that the event trail can be read for one
   session.
2. Build the module: the service, then start, follow and stop, then steer, message, join and the
   reads, then forget.
3. Wire it: the features list, the capabilities table, the two starter rules. Until places gives
   `@known` and `@owner`, leave `allow-coding-starts` out, and every start asks.
4. Build the region on the tasks page, the session's page and the settings form.
5. Add a stand-in for the coding service to the verify harness, and a coding page to the verify
   skill's references.

These v1 tests say what must still hold:

- `modules/coding/src/{tool,start,step,source,end,connector}/*.test.ts`
- `adapters/coding-atc/src/**/*.test.ts`, with the reply, state, transcript and
  machines-not-answering cases
- `apps/server/src/coding/create-server-coding.heavy.test.ts`
- `apps/server/e2e/runtime-coding-on.test.ts` and `runtime-coding-off.test.ts`
- `apps/web/src/coding/*.test.ts` and `apps/web/src/task/collect-dashboard-groups.test.ts`

Add tests for what is new: one card for each start, a stop that arrives while a start is out, an
answer read before its message is recorded, and two sessions of which one fails.

In `bun verify`, drive these journeys against the stand-in:

1. Connect the service, start a session, and see it wait, answer and end, with the assistant told.
2. Start from a host you don't know, approve the one card, and see one session in the service.
3. Join a session, steer it, then stop it, and see it still running in the service.
4. Pause nixie, see new input wait and a note arrive, stop the session, then resume.
5. Restart nixie while a start is out, and see one session.
