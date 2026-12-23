# Coding sessions

Ask the assistant to have a coding agent work on a repository, or to follow a session that is
already running. nixie relays messages to it, passes on what it says, and tells the conversation
when it waits, gets stuck or ends. The coding agent runs in an outside service that keeps its
workspace and transcript. No model of nixie's own runs the thread.

## Behaviours

| What v1 does                                                                                                                                                    | v2                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Starts a session from a repository, a ref and a brief, on a target the operator listed                                                                          | kept                                                                                                                 |
| Joins a running session by its short ID, one binding at a time, and refuses a target, agent or model beside it                                                  | kept                                                                                                                 |
| Lists sessions in reach, and says so when only some machines answered                                                                                           | kept                                                                                                                 |
| Gives the assistant an ID before the session exists, and shows `starting` or `awaiting approval`                                                                | kept                                                                                                                 |
| Checks for another binding again when the start lands                                                                                                           | kept                                                                                                                 |
| Asks before a join, or a start on a host you don't know. Input to a bound session, and a stop of one nixie started, need no question                            | kept, in the distribution's starter rules                                                                            |
| Steers with typed input of up to 32,000 characters, and refuses when the session is waiting for something else                                                  | kept                                                                                                                 |
| Says so when a message comes before the session has started                                                                                                     | kept                                                                                                                 |
| Asks a side question without interrupting the work, and routes the answer to whoever asked. The answer to a message of yours goes to the conversation too       | kept                                                                                                                 |
| Repeats a start or a question under its key for up to 23 hours, and never a steer, which takes none                                                             | kept                                                                                                                 |
| Reads state, last reply, waiting input and the last 1 to 5 turns, within set lengths                                                                            | kept                                                                                                                 |
| Pages through saved notes, newest first, even offline or after the end                                                                                          | kept                                                                                                                 |
| Sends the conversation only the events it watches, answers and the end. The rest stay as notes on the work, and an end it doesn't watch waits for the next turn | kept                                                                                                                 |
| Watches waiting, idle, blocked, decision, ended and gone for a session it started, and waiting, ended and gone for one it joined                                | kept, as the distribution's options                                                                                  |
| Keeps the work open when it only loses reach of the session, and ends it when the service says the session is gone                                              | kept                                                                                                                 |
| Delivers each event once across a restart, and misses none from before the first attempt                                                                        | kept                                                                                                                 |
| Asks for a session's state now and then, because a quiet trail may hide an end                                                                                  | kept                                                                                                                 |
| On a stop, a close or a failure, stops a session it started and leaves one it joined                                                                            | kept                                                                                                                 |
| Retries an unfinished stop at start and every 10 minutes, and says when a started session is lost                                                               | kept                                                                                                                 |
| Keeps the session working through a pause of nixie or of this work alone, and holds new input                                                                   | kept                                                                                                                 |
| Leaves its tools out when no coding service is set                                                                                                              | kept: the distribution leaves the feature out                                                                        |
| Is a kind of task, in `task.list`, with the task's pause and stop                                                                                               | changed: features don't know each other, so it has its own list, pause and stop. The web page can show both together |

## The feature in code

```ts
await act('coding.start', { name: 'Seed calculator', brief: '…', repo: { url, ref: 'main' } });
// { kind: 'done', value: { coding: 'cod_3k9a', state: 'starting' } }
await act('coding.steer', { coding: 'cod_3k9a', text: 'Add a test for an empty tray.' });
// { kind: 'sent', outcome: { kind: 'done', … } }
```

```ts
interface CodingService { // an adapter
  readonly start: (brief: SessionBrief, key: string) => Promise<StartedSession>;
  readonly findStarted: (key: string) => Promise<StartedSession | null>;
  readonly list: () => Promise<SessionList>; // with the machines that didn't answer
  readonly read: (session: string, options: ReadOptions) => Promise<SessionRead>;
  readonly steer: (session: string, text: string) => Promise<void>;
  readonly ask: (session: string, text: string, key: string) => Promise<{ messageRef: string }>;
  readonly stop: (session: string) => Promise<void>;
  readonly readEvents: (fetch: BoundFetch, cursor: string | null) => Promise<EventPage>;
}

export function coding(options: { service: CodingService; targets: readonly string[] }) {
  const kit = defineFeature<CodingTables>()({
    name: 'coding',
    subjects: {
      coding: { shortIDPrefix: 'cod' }, // one piece of work, and its thread
      session: { shortIDPrefix: 'cse' }, // one outside session
    },
    migrations,
    uses: {
      threads: threads.messages.use({ happened, answered, ended }),
      work: threads.runners.use<CodingScope>({ slots: 4, runStep }),
    },
  });
  …
}
```

| Operation                                     | Impact and send                                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `coding.start`                                | stays inside nixie: it opens the work and its thread, so the ID exists at once                            |
| `coding.spawn`                                | the thread's first step. Reaches the repository's host, or the session it joins. `with-key`, with a probe |
| `coding.steer`                                | reaches the session. `never` repeated, so nixie asks you about an unknown outcome                         |
| `coding.ask`                                  | reaches the session. `with-key`                                                                           |
| `coding.stop`                                 | ends the work                                                                                             |
| `coding.release`                              | the step after a stop: stops a session nixie started, or unbinds one it joined                            |
| `coding.pause`, `coding.resume`               | hold and release new input for this work                                                                  |
| `coding.sessions`, `coding.read`              | reach the service and change nothing. `record` gives each session its short ID                            |
| `coding.notes`, `coding.list`, `coding.watch` | stay inside nixie                                                                                         |

- **Events:** `coding.opened`, `coding.bound`, `coding.happened`, `coding.watch-set`,
  `coding.released`, `coding.lost` and `coding.trail-read` with the cursor.
- **Tables:** one row for each piece of work, with its thread, its session, whether it was started
  or joined, and its watch set; the saved notes; the trail's cursor and each start's own first
  cursor.

The runner relays, and calls no model:

```ts
const runStep = async (step: Step<CodingScope>) => {
  const unread = await step.unread();
  const { session } = await readBinding(step);

  for (const message of unread) {
    if (opened.is(message)) {
      await step.act('spawn', 'coding.spawn', { coding: step.thread.id });
    } else if (runStopped.is(message)) {
      await step.act('release', 'coding.release', { coding: step.thread.id }); // a stop leaves one step
    } else if (text.is(message) && session === null) {
      await step.commit((tx) => sayNotStarted(tx, message)); // "it did not get your message"
    } else if (text.is(message) && message.value !== null) {
      await step.act(message.id, 'coding.ask', {
        coding: step.thread.id,
        text: message.value.text,
      });
    }
  }

  await step.commit((tx) => tx.take(unread));
};
```

A worker follows the trail for every bound session at once. It asks the rules about the service
first, and keeps the cursor in the commit that delivers what it read:

```ts
work: async (context) => {
  const page = await context.reach( // NEW: the same call as an MCP poll
    { destinations: [{ kind: 'service', id: options.service.id }], cause: [] },
    (fetch) => options.service.readEvents(fetch, cursor),
  );
  …
  await context.write(async (tx) => {
    // each event becomes a note. A watched one, an answer or the end goes to the starter too
    await kit.uses.threads.deliver(tx.wired, starterThreadID, 'happened', {
      key: `${event.id}`,
      value: { coding, state: 'waiting', words }, // words marked field.outsideText()
      copies: [session],
      wake: watched.includes(event.kind),
    });
    …
  });
};
```

`starterThreadID` is the thread in the cause of `coding.start`. An answer goes to the thread that
asked the question, which the send's own row names, and an answer to your own message goes to the
starter as well.

**Prompt words.** `coding.steer` says to use it to change course or to answer a session that waits,
and `coding.ask` to ask something without changing the work, with the answer to come as an event.
Everything a session says is outside text.

## What it needs from the core

- **Kernel, workers:** the checked way out for a poll, used by one worker for many threads' work.
- **Kernel, sends:** a read that gets no answer ends as failed. `coding.read` would otherwise ask
  you whether a read happened.
- **Rules:** `coding.read` and `coding.sessions` run unasked under the standard rules.
- **Threads:** a runner with no model, and the one step after a stop. Both are built, and this would
  be their first real user.
- **Network and secrets:** a sealed deployment key on every way out, a worker's included.
- **Web server:** a page for one thread of any feature, so you can write to a session.

## Open choices

- **A session that nixie started when you forget the work.** nixie stops it first, then forgets,
  because nobody could find it again.
