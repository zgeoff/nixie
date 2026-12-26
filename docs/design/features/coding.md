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
// You, once, on the Coding page.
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
// → { codingID: 'cse_3k9a', state: 'running' }
await assistant.act('coding.steer', { codingID, text: 'Add a test for an empty tray.' });
await assistant.act('coding.message', { codingID, text: 'Which file holds the tray sizes?' });
// The answer arrives later, as a message on the thread that asked.
await assistant.act('coding.read', { codingID }); // its state, what it waits for, its last reply
await assistant.act('coding.stop', { codingID });

// A session that nixie didn't start.
await assistant.act('coding.find-sessions', {}); // → each session in reach, with its codingID
await assistant.act('coding.start', {
  session: codingID,
  name: 'Shed door',
  brief: 'Tell me when it is done.',
});
// → the session hears nothing of this. The brief is a note for the assistant and you
```

You connect the service, message a session, and stop, close or forget it. The assistant and a task
may do all but connect, close and forget. A start from a host you know, and work with a session that
nixie follows, never ask you. Joining a session, and a start from any other host, do.

## What changes from v1, and why

- **A session is no longer a task underneath, but you and the assistant still find it among them.**
  It stands on the tasks page and in `tasks.list`, as in v1. In v2 a task is a thread with a brief,
  tools and a model of nixie's own, and a session has none of them, so the feature keeps its own
  records and hands tasks the rows to show.
- **A start is one action with one card.** v1 judges the start and the spawn of the session one by
  one, and each can ask you. This was asked for.
- **You connect the service on a page.** v1 reads its address, key and machines from the config
  file, and needs a restart. In v2 the secrets service holds the key, and the background reads stand
  on the action that connected the service.
- **You forget a whole session.** v1 forgets single records of a task. In v2 you forget a subject,
  and what a session said belongs to the session. You can forget one that has ended or that nixie
  let go.

Everything else stays as in v1. A builder could overlook these:

- One read of the service's event trail stays open for all sessions, with one saved place.
- A session and the assistant stop waking each other after 20 rounds, or the number that you set,
  and later messages wait for the next turn. A round is a wake after the assistant wrote to the
  session, so a session that nobody writes to never reaches the limit. A turn that you, a time or
  another event started begins the count again.
- `coding.read` with `notes` reads saved notes from nixie's store, also when the service is silent
  or the session has ended.
- A list of sessions leaves out a machine that doesn't answer, and fails when none does.
- The tasks page shows the state of a session that nixie started, and none for a joined one.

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
- A message to a session that is still starting is refused with the reason, so whoever sent it knows
  that it didn't arrive.
- When a start lands on a session that nixie already follows, the first stays and the second lets
  go, and says so.
- After a start or a join, the assistant sees memories related to it, through memory's
  `relatedAfter`.

## The detail a builder needs

### The definition and the wiring

```ts
// modules/coding. All of it is NEW, on kernel, threads and secrets as they are today.
const kit = defineFeature<CodingTables>()({
  name: 'coding',
  subjects: {
    // one outside session: started, joined or only found. Only coding.forget erases it
    session: { shortIDPrefix: 'cse', forget: 'never' },
    service: { shortIDPrefix: 'csv', forget: 'never' }, // coding.disconnect ends it
  },
  migrations,
  uses: {
    keys: secrets.use({ type: 'service-key' }), // the key, bound to the service's own origin
    threads: threads.messages.use({ happened }), // the one message a session causes
  },
});

return kit.feature({
  projections: [service, sessions, history, messages, questions, rounds],
  workers: [follow, letGo],
  operations: {
    'coding.connect': connect,
    'coding.disconnect': disconnect, // the service
    'coding.start': start, // or join
    'coding.steer': steer,
    'coding.message': message,
    'coding.stop': stop,
    'coding.close': close,
    'coding.forget': forget, // one session
    'coding.read': read,
    'coding.find-sessions': findSessions, // ask the service
    'coding.list': list,
    'coding.watch': watch, // stay inside nixie
    'coding.read-service': readService,
    'coding.open': open, // what the two pages read
  },
});
```

```ts
// The distribution.
const coding = createCoding({
  service: createCodingServiceAdapter(), // NEW, an adapter package of its own
  settings, // from the settings below
  readRecord: threading.readRecord, // to find what last woke a thread, other than a session
});

createTasks({
  // …existing options
  // NEW, tasks' own: rows that tasks.list shows beside its tasks
  otherWork: [{ label: 'Coding sessions', read: coding.readWork }],
});

createPlaces({
  // …existing options
  hostKinds: ['host', 'repository-host'], // NEW, places' own: the kinds it reads as a host
});

// A repository's host has a kind of its own, because a rule that names a host also has to cover each
// site the action contacts, and here that is the coding service. The rule deny-blocked names this
// kind too, so a session never starts from a host you blocked.

// Who may call what. Until a service is connected, isOffered hides what only threads may call. It
// hides nothing that you may call, so you can connect the first service, and still read and forget
// a session after you disconnect.
const capabilities = {
  'coding.connect': ['you'],
  'coding.disconnect': ['you'],
  'coding.forget': ['you'],
  'coding.close': ['you'],
  'coding.read-service': ['you'],
  'coding.open': ['you'],
  'coding.start': threads, // ['conversation', 'tasks']
  // …and the same for steer, watch and find-sessions
  'coding.message': ['you', ...threads],
  // …and the same for stop, read and list
};

// The starter rules it brings. A join, and a start from any other host, asks you.
const starterRules = [
  {
    name: 'allow-coding-starts',
    ruling: 'allow',
    effects: ['coding.start'],
    impact: { destinations: [{ kind: 'repository-host', in: ['@known', '@owner'] }] },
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

A task that starts later names `repository-host code.example` among its `places`. Your one yes to
[the task](tasks.md#your-one-yes) then covers its starts from that host. In v1 the start rule allows
them by the name `@task`.

The settings of v1 stay yours, in the settings file that [deployment](deployment.md) describes. The
20 rounds are the limit for threads that wake each other, which you change on the [tasks](tasks.md)
page.

```yaml
coding_tool_wait_ms: 5000 # how long a steer or a message waits for its outcome
coding_wake_started: [waiting, idle, blocked, decision, ended, gone]
coding_wake_joined: [waiting, ended, gone] # or [none]
```

### Operations

Every ID below is a `codingID`. Each outside operation has the service's origin in `contacts`.

| Operation              | Input                                                                                                                                                          | Output                                                                                                                                                                                                                                                                                                           | Refused when                                                                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `coding.connect`       | `url`, `key`, `targets` (1 or more), `within?` (a private range), `agent?` (the usual one), `principal` (the name nixie signs in with, for logs and errors)    | `{ serviceID }`                                                                                                                                                                                                                                                                                                  | another service is connected, the key is inside the address, or a target isn't `daemon/target`                                                          |
| `coding.disconnect`    | nothing                                                                                                                                                        | `{ letGo }`, how many sessions                                                                                                                                                                                                                                                                                   | no service is connected                                                                                                                                 |
| `coding.start`         | `name` (80 characters), `brief` (8,000), `watch?`, and either `repo: { url, ref }` with `target?`, `agent?` and `model?`, or `session`, the `codingID` to join | `{ codingID, state }`                                                                                                                                                                                                                                                                                            | the target isn't listed, or the address isn't https, ssh or `user@host:path`. For a join: the session has ended, is out of reach or is followed already |
| `coding.steer`         | `codingID`, `text` (32,000)                                                                                                                                    | `{ codingID }`                                                                                                                                                                                                                                                                                                   | it isn't followed, is still starting, has ended, or waits for an answer                                                                                 |
| `coding.message`       | `codingID`, `text` (32,000)                                                                                                                                    | `{ codingID, messageID }`                                                                                                                                                                                                                                                                                        | it isn't followed, is still starting, or has ended                                                                                                      |
| `coding.stop`          | `codingID`                                                                                                                                                     | `{ codingID, state: 'ended' \| 'let-go' \| 'stopping' }`                                                                                                                                                                                                                                                         | it isn't followed                                                                                                                                       |
| `coding.close`         | `codingID`                                                                                                                                                     | `{ codingID }`                                                                                                                                                                                                                                                                                                   | it is still followed, or is closed already                                                                                                              |
| `coding.forget`        | `codingID`                                                                                                                                                     | `{ codingID }`                                                                                                                                                                                                                                                                                                   | it is still followed, or its start is still out                                                                                                         |
| `coding.read`          | `codingID`, `prompt?`, `turns?` (1 to 5), or `notes: { before? }` alone                                                                                        | state, what it waits for, the end of its last reply, and on request the first prompt and the last turns. For a start still out, `starting`, or `unknown` when nixie can't tell. With `notes`, the saved notes, newest first, 20 or 8,000 characters at a time, and `next`. A longer note comes in numbered parts | it isn't followed, unless the call asks for `notes`                                                                                                     |
| `coding.find-sessions` | nothing                                                                                                                                                        | `sessions` that haven't ended, with ID, name, target, folder, state and who follows it                                                                                                                                                                                                                           | no machine answered                                                                                                                                     |
| `coding.list`          | `ended?`                                                                                                                                                       | each followed session, with name, state, last event, and started or joined                                                                                                                                                                                                                                       |                                                                                                                                                         |
| `coding.watch`         | `codingID`, `events`                                                                                                                                           | `{ codingID, events }`                                                                                                                                                                                                                                                                                           | it isn't followed                                                                                                                                       |

- `coding.connect` takes `key` as secret input, with `secret: { input: ['key'] }`, so no log keeps
  it.
- `coding.connect` on the same origin replaces the key, the targets or the agent. It keeps the
  sessions.
- `coding.read` gives the last 2,000 characters of the reply and of the prompt, and at most 8,000
  characters of turns. It says when it cut something. The prompt comes only on request, because a
  long one fills the assistant's context.
- `coding.find-sessions` gives each session a short ID that lasts, through `recordsUse`. It lists
  only the targets you connected.
- `coding.read` with `notes` names no contact and sends nothing.
- `coding.read-service` gives the Coding page what is connected and why its key was last refused. It
  never gives the key. `coding.open` gives a session's page the brief, the state and the saved
  history, 50 entries at a time, and asks the service nothing. That history also has your own
  messages, in the order nixie saved them, each marked waiting, sent, failed or unsure.

- `tasks.list` shows each session through `coding.readWork`, with its `codingID`, name, state, last
  event, started or joined, and whether nixie still follows it. The assistant then uses the `coding`
  operations on it.
- `coding.list` shows a start as `starting` until it lands. A start that waits for your answer is an
  open question like any other.

### Impact, cards and sends

| Operation                             | Impact                                                                                                      | Retry                                                            | Card                                                                                            |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `coding.connect`                      | widens access, no send                                                                                      |                                                                  | Address, machines                                                                               |
| `coding.start`                        | not undoable. Destination `{ kind: 'repository-host', id }`, or `{ kind: 'coding-session', id }` for a join | `with-key`, 23 hours, because the service forgets a key after 24 | Name, repository, ref, machine, agent, brief. For a join, the session's name, machine and state |
| `coding.steer`                        | not undoable. The session as destination                                                                    | `never`, `whenUnknown: 'ask'`                                    | The session's name, the text                                                                    |
| `coding.message`                      | not undoable. The session as destination                                                                    | `with-key`, 23 hours                                             | The session's name, the text                                                                    |
| `coding.stop`                         | not undoable. The session as destination                                                                    | `repeatable`, `whenUnknown: 'fail'`, `runsWhileHeld: true`       | The session's name                                                                              |
| `coding.read`, `coding.find-sessions` | reads, so `allow-reads` covers them                                                                         | `repeatable`                                                     |                                                                                                 |
| `coding.disconnect`, `coding.forget`  | not undoable, inside nixie                                                                                  |                                                                  | How many sessions keep running                                                                  |
| `coding.list`, `watch`, `close`       | inside nixie                                                                                                |                                                                  |                                                                                                 |

- Every send here gives `price: 0` and `uses`, which is `[]` except below.
- Steer, message and a join name the session in `uses`, so pausing one session is
  `kernel.pause({ only: { type: 'coding.session', id } })`. The feature has no pause of its own.
- The stored state can be a minute old, so `check` refuses only what nixie's own store settles. The
  attempt of a steer reads the live state first, and throws `SendRefusedError` with
  `changed: 'nothing'` when the session waits. A session that begins to wait between that look and
  the typing still gets the text. The attempt of a join does the same when the session has ended, is
  out of reach or runs on a target that isn't listed.
- `coding.stop` is a send only for a started session that has begun. A joined one is let go in
  `apply`. While the start is still out, `apply` marks the stop as wanted and returns `stopping`,
  and `letGo` does the rest.
- A start, a join, a stop, a read and a search wait 30 seconds for their result, and a steer or a
  message waits `coding_tool_wait_ms`. After that the thread hears the outcome as a late result:
  that it landed, that it failed and why, or that nixie has asked you whether it arrived.

### A start, step by step

```ts
apply: async (tx, input) => {
  const session = tx.newSubject('coding.session');
  await tx.append({ kind: 'coding.start-began', subject: session, copies: [], payload: { … } });
  return tx.send({ codingID: session.id, wordsID, … }); // the action's own key is the service's key
},
send: {
  intent,
  retry: { kind: 'with-key', windowMs: 23 * HOUR_MS },
  waitMs: 30_000,
  attempt: async (intent, context) => {
    const line = await readLine(context); // { url, network, key: keys.seal(keyRef) }
    const kept = await context.read((tx) => readStart(tx, intent.codingID));

    if (kept.isStopWanted && kept.cursor === null) {
      throw new SendRefusedError('The session was stopped before it began.', { changed: 'nothing' });
    }

    if (kept.cursor === null) {
      const cursor = await service.readCursor(line); // so no early event is missed
      await context.write((tx) => writeStartCursor(tx, intent.codingID, cursor));
    }

    return await service.start(line, kept.brief, context.key); // the service's own ID
  },
  record, // binds the service's ID, or marks the session as failed to start
},
```

No intent holds words, because a forget of the session leaves the intent of its send in the log. The
words of a start, a join, a steer and a message stay in an event of the session, and the attempt
reads them there.

A kept cursor means that an earlier attempt may have reached the service. The next attempt then goes
out even after a stop, because repeating the key is how nixie learns which session to stop. When the
service refuses a start, the attempt removes the cursor. When `record` finds that nixie already
follows the session, it keeps the first and fails the second.

### Following a session

```ts
follow: {
    everyMs: 1_000, // the next read opens as soon as one ends, and none while nothing is followed
  backOffMs: { first: 1_000, longest: 300_000 },
  runsWhileHeld: 'only-a-pause', // the session works on, so its notes still come in
  wakesOn: { kinds: ['coding.bound'] },
  reaches: (tx) => readServiceReach(tx), // → [{ origin, within, coveredBy: connectedBy }]
  work: async (context) => {
    const line = await readLine(context); // the same, with the worker's own network
        await readNewSessions(line, context); // each new one, from the place that its start took
    // One read for all sessions. The service answers at the first event, or after 25 seconds
    const page = await service.readEvents(line, trail.cursor);
    const states = await readDueStates(line, page);
    await context.write((tx) => writePage(tx, page, states)); // notes, the one place, and states
    await context.write(tellThreads); // what is saved and not told yet
  },
},
```

- A session's events can reach the trail before nixie follows it. So nixie reads each newly followed
  session once from the place that its start took. An event keeps its key, so one that both reads
  bring lands once.
- A session's state is due when the page names the session, on the first round after a start of
  nixie, and after 60 seconds. A quiet trail can hide an end.
- `tellThreads` calls
  `threads.deliver(tx.wired, threadID, 'happened', { key: event.id, value, copies, wake })` and
  marks the event as told in the same commit. So a crash tells nothing twice.
- The commit that records an end, a let-go or a lost session calls `tx.withdrawQuestions` for that
  session, so no card stays up for it. nixie doesn't follow a session that it has only found, so an
  answer to the card for joining meets the attempt's own look at the session.
- Before a wake, `tellThreads` reads the newest message that woke the thread and that no session
  sent: yours, a timer's or another event's. When its ID isn't the one that `coding_rounds` holds,
  or you wrote to the session since, the count starts at 0. A wake raises the count only when the
  assistant has steered or messaged the session since the wake before it. Past the 20 rounds, or the
  number that you set, a message arrives with `wake: false`, and the thread reads it at its next
  turn.

| What happened                                   | Who hears it                                             | Wakes             |
| ----------------------------------------------- | -------------------------------------------------------- | ----------------- |
| a watched event                                 | the thread that started or joined the session            | yes               |
| an event nobody watches                         | nobody. It is in the history                             |                   |
| an answer to a message                          | the thread that sent it. For yours, the session's thread | yes               |
| a message the session ended without answering   | the same                                                 | yes               |
| the end, with the last reply (8,000 characters) | the session's thread                                     | only when watched |
| a started session that is lost                  | the session's thread                                     | yes               |

- The events to watch are `waiting`, `idle`, `blocked`, `decision`, `progress`, `ended` and `gone`.
- A session's thread is the one whose step called `coding.start`.
- When that thread has ended, the message goes to the thread that started it.
- While one session is paused, its events are saved. The thread hears them when you resume it.
- An answer whose message isn't recorded yet waits for the next round.
- Everything a session says is `field.outsideText()`. nixie writes the words around it.

### Events and tables

| Event                                                                                 | Clear                                                                                                   | Sealed                                                       |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `coding.connected`, `coding.disconnected`                                             | origin, targets, agent, `connectedBy`, the key's reference                                              |                                                              |
| `coding.found`                                                                        | the service's ID                                                                                        | name                                                         |
| `coding.start-began`, `coding.start-failed`                                           | target, agent, model, watched events, thread                                                            | name, brief, repository, ref                                 |
| `coding.start-tried`                                                                  | the cursor                                                                                              |                                                              |
| `coding.bound`                                                                        | the service's ID, started or joined, watched events, thread, the place in the trail that its start took | name, brief                                                  |
| `coding.happened`                                                                     | kind, time, the message it answers                                                                      | the words                                                    |
| `coding.told`, `coding.watch-set`                                                     | the event, or the list                                                                                  |                                                              |
| `coding.words-kept`                                                                   |                                                                                                         | the text of a steer, or of a message, or the words of a join |
| `coding.steered`                                                                      | the thread that wrote to the session                                                                    |                                                              |
| `coding.message-failed`                                                               | the action of the message, and whether the message itself arrived                                       |                                                              |
| `coding.key-refused`                                                                  | the service's reason, or null once it takes the key again                                               |                                                              |
| `coding.trail-read`, `coding.caught-up`                                               | the place in the trail, or that nixie read a new session's own events                                   |                                                              |
| `coding.message-sent`, `coding.answer-due`                                            | the service's ID for the message, the thread that asked, the event that seals its text                  |                                                              |
| `coding.stop-wanted`, `coding.ended`, `coding.let-go`, `coding.lost`, `coding.closed` | the reason                                                                                              |                                                              |

| Table              | Holds                                                                                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `coding_service`   | the one service, its key's reference, its place in the trail, and why its key was last refused                                                             |
| `coding_sessions`  | the service's ID (unique while followed), started or joined, state, cursor, watched events, thread, stop wanted                                            |
| `coding_history`   | each saved event by session and time, with whether it was told. The words stay in the log                                                                  |
| `coding_messages`  | each message of yours, by session and time, with whether it arrived. The words stay in the log                                                             |
| `coding_questions` | each message that waits for an answer, with its thread                                                                                                     |
| `coding_rounds`    | for a session and the thread that hears it, the count of rounds, the ID of the message it starts from, and whether the assistant wrote since the last wake |

A round that finds nothing and moves no cursor writes nothing.

### When something arrives in the middle

| What arrives                                                                   | What happens                                                                                                                 |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| a stop while the start is out                                                  | The start ends as above. When a session exists, `letGo` stops it                                                             |
| a stop that the service doesn't answer                                         | It fails, the session stays on the page, and `letGo` tries again                                                             |
| another service, or a machine taken off, while a start waits                   | The start ends and sends nothing. One that may have gone goes out again, to the same service only                            |
| a stop of the thread that started it                                           | The session goes on. You or the thread above can stop it                                                                     |
| the start's action is stopped or forgotten after an attempt that may have gone | The session becomes `lost`. The page says to look for it in the service, because nixie has no ID to stop                     |
| a forget                                                                       | It is refused while nixie follows the session, so stop the session first. Then its name, notes, answers and your messages go |
| a pause of nixie                                                               | New input waits, a stop goes out, and events are saved                                                                       |
| a refused key                                                                  | The page asks for a new key. Sends wait, and nothing is marked as ended                                                      |
| a message in a session's first minute that the service can't take yet          | It is tried again, because the agent may still be loading                                                                    |
| a copy of the store that was put back                                          | Both workers wait until you resume nixie. The state is then read before any event is told                                    |

`letGo` runs at start, every 10 minutes and on a `coding.stop-wanted` or a `coding.bound`. For each
started session with a stop wanted and an ID, it calls
`context.act('coding.stop', { codingID }, { once })`, with a new key for each try.

### The page

On the [tasks page](tasks.md#the-pages), “Coding sessions” lists the sessions that wait for you
first. From `coding.readWork`, you can tell when the last event happened, whether nixie requested
the start or joined the session, and whether it runs outside nixie, ended or may still run.

While nixie waits for the service to confirm a start, the tasks page and the session page show
Starting. If nixie never learns whether the session started, both pages say so. For a session nixie
started, the state updates while the page is open. Once nixie lets go, neither page shows the last
state as current. A session that ended or that nixie let go stays on the tasks page until you close
it. Closing keeps its history.

A session has a page like a task's, with its brief, its history and what it waits for. What you
write there goes to the session as a message. You can also pause, stop or close it, and forget one
that nixie no longer follows. As in v1, only the assistant starts and steers a session and chooses
what it watches. A paused one says that the session keeps running. The question before a stop says
that this also stops the session, or for a joined one that nixie only lets go.

The Coding page, at `/coding`, has the form for `coding.connect` beside the service's state. The
form's other controls and the region show only while a service is connected. Without one,
`coding.readWork` answers null, and the tasks page leaves the region out.

### What the assistant is told

The operations load when the assistant looks for them, through `createToolSurface`, and none starts
loaded. Between turns it hears only the messages in the table above. Each names the session and its
`codingID`, so the next call needs no lookup.

## How it's built

None of it is built. Kernel, threads and secrets hold all it needs. Tasks brings `otherWork` with
its own step, and places brings `hostKinds`.

1. Build the adapter for the coding service on v1's client. Give the client a `fetch` that calls
   `line.network.fetch(url, { ...init, secret: line.key })`. `line.key` stands for the key and holds
   no value, and the network puts the key in. The read of the trail waits up to 25 seconds, as in
   v1, which is under the 60 seconds after which nixie cuts off a silent request.
2. Build the module: the service, then start, follow and stop, then steer, message, joining and the
   reads, then forget.
3. Wire it: the features list, the capabilities table, the two starter rules, `hostKinds` in places,
   and `repository-host` in the starter rule that denies `@blocked`. With `hostKinds`, the card of a
   start also offers to mark its host known. Until places is built, leave `allow-coding-starts` out,
   and every start asks. Add `coding.start` to memory's `relatedAfter`.
4. Build the importer, `migration/v1-coding`. It brings each session as old events, with its name,
   brief, notes, watched events, thread and the service's ID, and whether nixie started or joined
   it. An open one is followed again once you connect the service, from its last place in v1's
   trail. The service, its key and its machines are connected by hand.
5. Build the Coding page with its form, and the session's page. Tasks draws the region.
6. Add a stand-in for the coding service to the verify harness, and a coding page to the verify
   skill's references.

These v1 tests say what must still hold:

- `modules/coding/src/{tool,start,step,source,end,connector}/*.test.ts`
- the tests of v1's adapter for the coding service, with the reply, state, transcript and
  machines-not-answering cases
- `apps/server/src/coding/create-server-coding.heavy.test.ts`
- `apps/server/e2e/runtime-coding-on.test.ts` and `runtime-coding-off.test.ts`
- `apps/web/src/coding/*.test.ts` and `apps/web/src/task/collect-dashboard-groups.test.ts`

Add tests for what is new: one card for each start, a stop that arrives while a start is out, an
answer read before its message is recorded, a start on a blocked host, and a twenty-first round with
and without a timer in between. In one more, a session that nobody writes to wakes the assistant 25
times.

In `bun verify`, drive these journeys against the stand-in:

1. Connect the service, start a session, and see it wait, answer and end, with the assistant told.
   Close it, and see its row go.
2. Start on a host you know and see no card. Start on another, approve the one card, and see one
   session in the service.
3. Join a session, steer it, then stop it, and see it still running in the service.
4. Pause nixie, see new input wait and a note arrive, stop the session, then resume.
5. Restart nixie while a start is out, and see one session.
