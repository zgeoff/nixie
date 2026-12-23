# Wall screens

A tablet on a wall signs in as a screen of its own. The assistant lays it out, fills it with widgets
it writes, and hears when somebody taps one.

## Behaviours

| Behaviour in v1                                                                                                                                                                                                                                                                       | In v2                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A screen signs in with a code and gets a narrow session that can only show, report and tap                                                                                                                                                                                            | Kept                                                                                                 |
| The assistant sets a grid of named regions, shows one thing over the whole screen for a time, and sets an idle scene                                                                                                                                                                  | Kept                                                                                                 |
| A layout is saved by name and restored with each widget's current version. Forgotten or expired content comes back blank                                                                                                                                                              | Kept                                                                                                 |
| A widget is a small page with a manifest. It is drafted, previewed, published at once everywhere, placed as instances with saved inputs, and retired                                                                                                                                  | Kept                                                                                                 |
| Publishing checks every active instance, and changes no screen when one input no longer fits                                                                                                                                                                                          | Kept                                                                                                 |
| A widget runs in a frame. It can't call the API or read the page around it                                                                                                                                                                                                            | Kept                                                                                                 |
| A page declares what it fetches. nixie fetches it while the screen is online and on, and the page reads the answer                                                                                                                                                                    | Kept                                                                                                 |
| The approval of a placement covers its fetches. When a rule decided the placement, nixie asks the rules again before each fetch                                                                                                                                                       | Kept                                                                                                 |
| A page sends at most 1 event a second and 30 a minute. An event wakes the assistant only when the manifest says so, at most 6 times an hour for each screen. Otherwise the assistant reads it on its next turn                                                                        | Kept                                                                                                 |
| A tap reads as text from a page                                                                                                                                                                                                                                                       | Kept. The tap is the screen's own act and never your word                                            |
| The assistant can watch a screen, and hears when it goes online or offline                                                                                                                                                                                                            | Kept                                                                                                 |
| A preview draws a screen in a sandbox with no network, at the screen's own size, and lists recent page errors                                                                                                                                                                         | Kept                                                                                                 |
| A page can use one exact version of an npm package, checked against its hash                                                                                                                                                                                                          | Kept                                                                                                 |
| The assistant learns how many views got new inputs, and how many listen for them. It can also message the mounted views, up to 16 KiB, which never waits for an absent one                                                                                                            | Kept                                                                                                 |
| Widget files live in a private project                                                                                                                                                                                                                                                | Changed: the feature keeps its files and versions itself, because a feature never depends on another |
| Removing a device ends its screen                                                                                                                                                                                                                                                     | Kept                                                                                                 |
| A screen whose session lapsed stays in the list, with its layouts, until you remove it                                                                                                                                                                                                | Kept. `handleSessionEnd` drops them for `signed-out` alone                                           |
| The screen's own page loads nixie's files alone and talks to nixie alone                                                                                                                                                                                                              | Kept                                                                                                 |
| A screen counts as online for 60 seconds after its connection drops. A page keeps its address while it is shown, so a reconnect reloads nothing. A screen reads only the pictures it shows now. The tabs of one browser share one view, and a screen that shows something stays awake | Kept                                                                                                 |
| A show for a screen that is offline waits, and its minutes start when the screen is back. A layout change is refused while the screen is offline or off                                                                                                                               | Kept                                                                                                 |
| Only the screen turns itself on or off                                                                                                                                                                                                                                                | Kept                                                                                                 |
| Only you forget a widget, once it is retired and shown nowhere                                                                                                                                                                                                                        | Kept                                                                                                 |
| A page fetches over https only. Its address is scanned for secrets, it backs off when a site is busy, and a ruling that asks counts as a no, because nobody is there to answer                                                                                                        | Kept                                                                                                 |

## The feature in code

```ts
await act('screens.set-layout', { screen: 's1', columns: ['2fr', '1fr'], rows: ['1fr'], regions });
await act('screens.publish', { widget: 'w4', revision: 3 }); // refused: { kind: 'inputs-do-not-fit', instances }
await act('screens.place', { screen: 's1', region: 'side', instance: 'i7' });
await act('screens.preview', { screen: 's1' }); // { picture, errors: [] }
```

```ts
// The distribution joins the parts.
createDevices({
  sessionKinds: [
    { name: 'app', actor: actors.owner, hasFeed: true },
    { name: 'screen', actor: actors.screen, staysWhileOpen: true }, // no feed of the log
  ],
  onSessionEnd: [screens.handleSessionEnd], // (wired, sessionID, how). Only 'signed-out' drops layouts
  // …
});

createScreens({
  threadID: CONVERSATION,
  pickSessionID, // the session in an action's cause, so this names no sign-in feature
  isSessionLive: signedIn.isSessionLive,
});

// Runs 'screens.view' as the screen, then carries layout, inputs and reports.
const view: LiveConnection = {
  operation: 'screens.view',
  open: (value, socket) => followScreen(parseView(value), socket),
};

// A frame has no session. The ticket in the path decides, for as long as the page is shown.
const page: FramePage = {
  name: 'screens',
  answer: (path, { origin }) => answerWidget(path, origin), // → { body, mediaType, policy } or null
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

    if (seen.kind === 'refused') return refuse(seen.refusal);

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
  // → [{ origin: 'https://tides.example', coveredBy: placedBy }], for pages on a screen that is on
  reaches: (tx) => readDuePages(tx),
  work: async (context) => {
    for (const due of await context.read(readDueFetches)) {
      keepBody(due, await fetchDue(context.network, due)); // a refusal or a failure is that page's own
    }

    return { nextAtMs: await context.read(readNextFetchAtMs) }; // each site has its own wait
  },
});
```

- **Placing a page.** `set-layout`, `show`, `place` and `publish` name in `contacts` the origin of
  each address that the pages fetch, all `https`, and scan each address. New content is a new
  action, so an old approval never covers it. That action covers the page's fetches only when you
  placed the page or approved it. When a rule placed it, the rules judge each fetch, and an ask
  counts as a no.
- **Telling a page.** New inputs and messages go out by a send to the open connections, with
  `contacts: []`. Its answer counts the views that got them.
- **Triggers.** `screens.tapped` matches a widget instance, and `screens.changed` matches a screen
  going online or offline. A task can wait for either.
- **Stored.** Layouts, shown content, taps and widget files. A widget's file is saved with
  `isListed: false`, and `readOwn` reads it to draw a page. Fetched bodies, tickets and reports from
  mounted pages stay in memory.
- **Sandbox.** `draw` is a disposable kind with no network, for previews. A send downloads a
  package, checks its hash and unpacks it in a disposable sandbox.
- **What the assistant reads.** A tap says which screen and widget it came from, and that anybody in
  the room may have made it.
- **What the distribution sets.** The `screen` column of the capabilities table holds
  `screens.view`, `screens.tap`, `screens.report` and `screens.switch`, and a starter rule allows
  them for that actor.

## The core designs it uses

- [Devices and taps](../core/devices-and-taps.md): the screen's kind of session, its actor and the
  end of a session.
- [Connections and frames](../core/web-connections.md): `LiveConnection` and `FramePage`.
- [Background network](../core/background-network.md): the fetches of a page, judged by the rules
  each time.
- [Outside access](../core/outside-access.md): `contacts` of the action that places a page.
- [Threads and triggers](../core/threads-and-triggers.md): the tap's message and both triggers.
- [Files](../core/files.md) and
  [settings and versions](../../architecture/settings-and-versions.md): widget files, versions and
  the preview's sandbox.
- [Pictures for the model](../core/agent-pictures.md): the preview.

## Out of scope

The camera, the speaker and the microphone of a screen, and a notebook page shown on one, are new
behaviour.
