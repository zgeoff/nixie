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
| Asks before a join, or a start on a host you don't know. Input to a bound session, and a stop of one nixie started, need no question                            | kept, in the starter rules that come with this feature                                                               |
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
| Leaves its tools out when no coding service is set                                                                                                              | changed: you connect the service in the app, and `isOffered` leaves the tools out until then                         |
| Is a kind of task, in `task.list`, with the task's pause and stop                                                                                               | changed: features don't know each other, so it has its own list, pause and stop. The web page can show both together |

## The feature in code

```ts
await act('coding.connect', { origin: 'https://coding.example', key: '…' }); // yours only
await act('coding.start', { name: 'Seed calculator', brief: '…', repo: { url, ref: 'main' } });
// { kind: 'done', value: { coding: 'cod_3k9a', state: 'starting' } }
await act('coding.steer', { coding: 'cod_3k9a', text: 'Add a test for an empty tray.' });
// { kind: 'sent', outcome: { kind: 'done', … } }
```

```ts
// The coding module. An adapter fits it. Each call takes the network and key of the work it is for.
interface CodingService {
  start: (way: Way, brief: SessionBrief, key: string) => Promise<StartedSession>;
  findStarted: (way: Way, key: string) => Promise<StartedSession | null>;
  list: (way: Way) => Promise<SessionList>; // with the machines that didn't answer
  read: (way: Way, session: string, options: ReadOptions) => Promise<SessionRead>;
  steer: (way: Way, session: string, text: string) => Promise<void>;
  ask: (way: Way, session: string, text: string, key: string) => Promise<{ messageRef: string }>;
  stop: (way: Way, session: string) => Promise<void>;
  readEvents: (way: Way, cursor: string | null) => Promise<EventPage>;
}

type Way = { network: FeatureNetwork; origin: string; secret: SealedSecret };

const kit = defineFeature<CodingTables>()({
  name: 'coding',
  subjects: {
    coding: { shortIDPrefix: 'cod' }, // one piece of work, and its thread
    session: { shortIDPrefix: 'cse', neverForgotten: true }, // one outside session. It must be ended
  },
  migrations,
  uses: {
    keys: secrets.use({ type: 'service-key' }),
    threads: threads.messages.use({ opened, happened, answered, ended }),
    work: threads.runners.use<CodingScope>({ slots: 4, runStep }),
  },
});
```

| Operation                                     | Impact and send                                                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `coding.connect`                              | widens access, with the service's origin as its contact and no send                                                             |
| `coding.start`                                | stays inside nixie: it opens the work and its thread, so the ID exists at once                                                  |
| `coding.spawn`                                | the thread's first step. Its destination is the target, or the session it joins. `with-key` for 23 hours, with a probe          |
| `coding.steer`                                | reaches the session. `never` repeated, so nixie asks you about an unknown outcome                                               |
| `coding.ask`                                  | reaches the session. `with-key`                                                                                                 |
| `coding.stop`                                 | stays inside nixie: it ends the work, lifts its pause and marks the session to be released                                      |
| `coding.release`                              | stops a session nixie started, or unbinds one it joined. Its send sets `runsWhileHeld: true`, so it goes out during a pause too |
| `coding.pause`, `coding.resume`               | hold and release the session's subject, so new input waits                                                                      |
| `coding.sessions`, `coding.read`              | reads that reach the service. `recordsUse` lets them give each session its short ID                                             |
| `coding.notes`, `coding.list`, `coding.watch` | stay inside nixie                                                                                                               |

Each send names the service's origin in `contacts`, and names the session in `uses`, so a hold on
the session holds it. The rule for reads covers `coding.read` and `coding.sessions`. Input to a
bound session, and `coding.release`, each need a starter rule of their own.

- **Events:** `coding.connected`, `coding.opened`, `coding.start-began`, `coding.bound`,
  `coding.happened`, `coding.watch-set`, `coding.release-due`, `coding.released`, `coding.lost` and
  `coding.trail-read` with the cursor.
- **Tables:** each piece of work with its thread, session and watch set; each session with the
  service's ID for it, its start key, and whether it was started or joined; the saved notes; the
  trail's cursor.

The runner relays, and calls no model:

```ts
const runStep = async (step: Step<CodingScope>) => {
  const unread = await step.unread();
  const { session } = await readBinding(step);

  for (const message of unread) {
    if (opened.is(message)) {
      await step.act('spawn', 'coding.spawn', { coding: step.thread.id });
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

One worker follows the trail for every bound session, and keeps the cursor in the commit that
delivers what it read:

```ts
followTrail: {
  reaches: (tx) => readService(tx), // → [{ origin, within, coveredBy: connectedBy }]
  runsWhileHeld: true, // the session works through a pause, and its notes still come in
  work: async (context) => {
    const page = await service.readEvents(buildWay(context.network), cursor);

    await context.write(async (tx) => {
      // each event becomes a note. A watched one, an answer or the end goes to the starter too
      await kit.uses.threads.deliver(tx.wired, starterThreadID, 'happened', {
        key: event.id,
        value: { coding, state: 'waiting', words }, // words marked field.outsideText()
        copies: [codingSubject],
        wake: watched.includes(event.kind),
      });
      …
    });
  },
},
```

`starterThreadID` is the thread in the cause of `coding.start`. An answer goes to the thread that
asked the question, which the send's own row names, and an answer to your own message goes to the
starter as well.

### Letting a session go

A second worker, `release`, ends sessions. It wakes on `coding.release-due` and on any forget, runs
every 10 minutes while one is due, and goes on during a pause:

```ts
// started by nixie, and its work was stopped, closed, failed or forgotten
for (const session of await context.read(readDueSessions)) {
  await context.act('coding.release', { session: session.id }, { once: toTryKey(session) });
}
```

It gives no cause, because an action whose cause was stopped is refused. A failed try makes the next
one due under a new key.

The question before a stop reads `kernel.activity({ about, state: 'open' })`. It says which sends
the stop cancels, and which run to their end. On a session's page, an unsent message names the
`operation` that posts it, and is `about` that piece of work.

**Prompt words.** `coding.steer` says to use it to change course or to answer a session that waits,
and `coding.ask` to ask something without changing the work, with the answer to come as an event.
Everything a session says is outside text.

## A start, interrupted

Before `coding.spawn` calls the service, its attempt keeps the send's key and the trail's place with
`context.write`. After the call it keeps the service's ID the same way. Both are in clear, because
neither holds words of yours.

| Arrives while the start is out | What happens                                                                                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a forget of the work           | The attempt runs to its end and keeps the session's ID. The session's subject isn't forgotten with the work, so `release` finds a session with no work, and stops it |
| a stop                         | The same. `release` acts once the session's ID is there                                                                                                              |
| a pause                        | The attempt runs to its end. New input waits                                                                                                                         |
| a crash                        | The probe looks the key up with `findStarted`, and binds what it finds. When the work was forgotten too, no probe follows, so `release` looks the key up itself      |
| a silent service               | The attempt ends after 60 seconds, and the probe looks. The start goes again under the same key                                                                      |
| the same request twice         | One action and one key, so the service starts one session                                                                                                            |

## The core designs it uses

- [Sends](../core/sends.md): keys, probes, a pause, and a read that gets no answer.
- [Outside access](../core/outside-access.md) and
  [background network](../core/background-network.md): contacts, and the trail that asks the rules.
- [Kernel actions](../../architecture/actions.md): `isOffered`, `recordsUse` and a worker's `once`.
- [Thread steps](../core/thread-steps.md): a runner with no model.
- [Events and forgetting](../core/events-and-forgetting.md): `neverForgotten`, and the wake on a
  forget.
- [Secrets](../core/secrets.md) and [rules](../core/rules.md): the service's key, and the starter
  rules.
- [The web client](../core/web-client.md): the module that shows one thread, so you can write to a
  session.

## Open choices

- **A session that nixie started when you forget the work.** nixie stops it, because nobody could
  find it again.
