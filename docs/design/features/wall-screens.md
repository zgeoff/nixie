# Wall screens

A tablet on a wall signs in as a screen of its own. The assistant lays it out, fills it with widgets
it writes, and hears when somebody taps one.

## Behaviours

| Behaviour in v1                                                                                                                                                                                                | In v2                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A screen signs in with a code and gets a narrow session that can only show, report and tap                                                                                                                     | Kept                                                                                                 |
| The assistant sets a grid of named regions, shows one thing over the whole screen for a time, and sets an idle scene                                                                                           | Kept                                                                                                 |
| A layout is saved by name and restored with each widget's current version. Forgotten or expired content comes back blank                                                                                       | Kept                                                                                                 |
| A widget is a small page with a manifest. It is drafted, previewed, published at once everywhere, placed as instances with saved inputs, and retired                                                           | Kept                                                                                                 |
| Publishing checks every active instance, and changes no screen when one input no longer fits                                                                                                                   | Kept                                                                                                 |
| A widget runs in a frame. It can't call the API or read the page around it                                                                                                                                     | Kept                                                                                                 |
| A page declares what it fetches. nixie fetches it while the screen is online and on, and the page reads the answer                                                                                             | Kept                                                                                                 |
| The approval of a placement covers its fetches. When a rule decided the placement, nixie asks the rules again before each fetch                                                                                | Kept                                                                                                 |
| A page sends at most 1 event a second and 30 a minute. An event wakes the assistant only when the manifest says so, at most 6 times an hour for each screen. Otherwise the assistant reads it on its next turn | Kept                                                                                                 |
| A tap reads as text from a page                                                                                                                                                                                | Kept. The tap is the screen's own act and never your word                                            |
| The assistant can watch a screen, and hears when it goes online or offline                                                                                                                                     | Kept                                                                                                 |
| A preview draws a screen in a sandbox with no network, at the screen's own size, and lists recent page errors                                                                                                  | Kept                                                                                                 |
| A page can use one exact version of an npm package, checked against its hash                                                                                                                                   | Kept                                                                                                 |
| The assistant learns how many views got new inputs, and how many listen for them. It can also message the mounted views, up to 16 KiB, which never waits for an absent one                                     | Kept                                                                                                 |
| Widget files live in a private project                                                                                                                                                                         | Changed: the feature keeps its files and versions itself, because a feature never depends on another |
| Removing a device ends its screen                                                                                                                                                                              | Kept                                                                                                 |
| A show for a screen that is offline waits, and its minutes start when the screen is back. A layout change is refused while the screen is offline or off                                                        | Kept                                                                                                 |
| Only the screen turns itself on or off                                                                                                                                                                         | Kept                                                                                                 |
| Only you forget a widget, once it is retired and shown nowhere                                                                                                                                                 | Kept                                                                                                 |
| A page fetches over https only. Its address is scanned for secrets, it backs off when a site is busy, and a ruling that asks counts as a no, because nobody is there to answer                                 | Kept                                                                                                 |

## The feature in code

```ts
await act('screens.set-layout', { screen: 's1', columns: ['2fr', '1fr'], rows: ['1fr'], regions });
await act('screens.publish', { widget: 'w4', revision: 3 }); // refused: { kind: 'inputs-do-not-fit', instances }
await act('screens.place', { screen: 's1', region: 'side', instance: 'i7' });
await act('screens.preview', { screen: 's1' }); // { picture, errors: [] }
```

```ts
createScreens({
  threadID: CONVERSATION,
  pickSessionID, // the session in an action's cause, so this names no sign-in feature
});

// The distribution joins them. The options are NEW.
createDevices({
  sessionKinds: ['app', 'screen'], // NEW each kind is a column of the capabilities table
  onSessionEnd: [screens.handleSessionEnd], // NEW runs in the transaction that ends the session
});

const view: LiveConnection = {
  // NEW opens as 'screens.view', then carries layout, inputs and reports
  operation: 'screens.view',
  open: (value, socket) => followScreen(parseView(value), socket),
};

const page: FramePage = {
  // NEW no session: the one-time ticket in the path decides
  name: 'screens',
  answer: (path) => answerWidget(path),
};
```

```ts
const tapped = threads.messages.type({
  value: z.object({
    screen: field.id('screens.screen'),
    widget: z.string(),
    said: field.outsideText(),
  }),
  pickShownAs: () => 'screen',
  formatWords: (shown) => `Somebody tapped ${shown.widget} on ${shown.screen}: ${shown.said}`,
});

// The frame can't act. It tells the web page around it, which acts with the screen's own session.
const tap = kit.operation({
  description: 'Says that somebody used a widget on this screen.',
  input: z.object({ shown: z.string(), data: z.json() }),
  output: z.null(),
  refusal: z.object({ kind: z.enum(['no-screen', 'not-shown-now', 'too-many']) }),
  impact: () => INSIDE,
  describe: () => ({ sentence: 'Pass on a tap', fields: [] }),
  apply: async (tx, input) => {
    const seen = await readShown(tx, pickSessionID(tx.action.cause), input.shown);

    if (seen.kind === 'refused') {
      return refuse(seen.refusal);
    }

    const event = await appendTap(tx, seen, input.data);

    await kit.uses.messages.deliver(tx.wired, threadID, 'tapped', {
      key: event.id,
      value: seen.toValue(input.data),
      copies: [event.subject],
      wake: seen.wakes, // the manifest says so, and this screen has a wake left this hour
      from: { action: tx.action }, // the screen's actor, so it never reads as you
    });
    await kit.uses.triggers.fire(tx.wired, 'tapped', toFiring(event));

    return done(null);
  },
});

// Fetches what a page declared, again and again, with no action for each time.
kit.worker({
  name: 'page-data',
  everyMs: 60_000,
  work: async (context) => {
    for (const due of await context.read(readDueFetches)) {
      const place = { kind: 'host', id: due.host };
      const ruling = await context.checkDestination(place, { coveredBy: due.placedBy }); // NEW

      if (ruling.kind === 'allow') {
        keepBody(due, await ruling.fetch(due.url, { signal: context.signal })); // NEW
      }
    }

    return { nextAtMs: await context.read(readNextFetchAtMs) };
  },
});
```

- **Triggers.** `screens.tapped` matches a widget instance, and `screens.changed` matches a screen
  going online or offline. A task can wait for either.
- **Stored.** Layouts, shown content, taps and widget files, through the versions and files
  services. Fetched bodies, tickets and reports from mounted pages stay in memory.
- **Sandbox.** `draw` is a disposable kind with no network, for previews. A package is downloaded by
  a send, and unpacked in a disposable sandbox.
- **What the assistant reads.** A tap says which screen and widget it came from, and that anybody in
  the room may have made it.

## What it needs from the core

- **Web server:** kinds of session, the handler for an ended session, live connections and frame
  pages.
- **Sends and the network:** a worker's repeated read, judged by the rules each time, with no action
  and no send record for each. The approval of the placement covers its hosts until the content
  changes. A deny always wins.
- **Agent:** pictures in results, and tools on demand.
- **Threads:** as built. A message from another actor never reads as yours. Every session acts as
  you today, so a screen's session needs an actor of its own.
- **Web client:** the screen page loads without the conversation, and the session's live events
  carry only what the screen may read.

## Out of scope

The camera, the speaker and the microphone of a screen, and a notebook page shown on one, are new
behaviour.
