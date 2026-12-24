# Wall screens

## What you get

You leave a tablet on the wall, or a second monitor on nixie's page, and the assistant uses it. It
splits the screen into regions and fills each with a small page it writes itself, called a widget,
such as a tide table, a list with buttons or a photo. It can cover the whole screen with one thing
for ten minutes, then bring back what was there.

You can tap a widget, and the assistant hears what was tapped and on which screen. A tap never reads
as your word, because anybody in the room can tap.

A screen signs in with a code. It can show, tap, switch itself on and off and sign out, and nothing
else in nixie. Every browser you are signed in to is a screen too. The assistant can put something
on it, and you see it when you open the Screen page. Nothing pops up.

## The whole feature in code

What the assistant does with it:

```ts
await act('screens.list', {});
// → [{ screenID: 'scn_4k', name: 'Hallway tablet', kind: 'screen', isOn: true, isOnline: true, … }]

// Write a widget, publish it, and place one instance of it with its own inputs.
await act('screens.write-widget', { name: 'Tides', manifest, put: [{ path: 'index.html', text }] });
await act('screens.publish-widget', { widgetID: 'wdg_7c', revision: 1 });
await act('screens.add-instance', {
  widgetID: 'wdg_7c',
  name: 'Harbour',
  inputs: { port: 'North' },
});

await act('screens.set-layout', {
  screenID: 'scn_4k',
  columns: ['2fr', '1fr'],
  rows: ['1fr'],
  regions,
});
await act('screens.place', { screenID: 'scn_4k', region: 'side', instanceID: 'wdi_2p' });
await act('screens.set-inputs', { instanceID: 'wdi_2p', merge: { port: 'South' } }); // at once
await act('screens.preview', { screenID: 'scn_4k' }); // → a picture, and the pages' last errors

await act('screens.show', { screenID: 'scn_4k', fileID: 'fle_9t', minutes: 10 }); // covers it all
```

The feature:

```ts
// modules/screens. NEW
const kit = defineFeature<ScreensTables>()({
  name: 'screens',
  subjects: {
    screen: { shortIDPrefix: 'scn', neverForgotten: true }, // you remove it
    layout: { shortIDPrefix: 'lay' }, // a saved one
    widget: { shortIDPrefix: 'wdg' },
    instance: { shortIDPrefix: 'wdi' },
    package: { shortIDPrefix: 'pkg' },
  },
  migrations: SCREENS_MIGRATIONS,
  uses: {
    files: files.use(),
    messages: threads.messages.use({ tapped, changed }),
    triggers: threads.triggers.offer({ offers: SCREENS_OFFERS }), // tapped, changed
    draw: sandboxes.disposable({ name: 'draw', image: options.image, limits, slots: 1 }), // no network
  },
});

// NEW, from the projects design. It keeps a widget's files, drafts and published revision.
const widgets = createProjects<'screens', 'widget'>({ files: kit.uses.files, limits });

kit.feature({
  operations, // the tables below
  projections,
  workers: [pageData], // fetches what the pages on a screen declared
});
```

The app wires it:

```ts
const screens = createScreens({
  threadID: CONVERSATION_THREAD_ID, // hears each tap
  image: settings.renderImage, // NEW setting. null: no previews and no packages
  pickSessionID, // the session in an action's cause
  screenActorID: actors.screen.id, // tells a wall screen from your own browser
  isSessionLive: signedIn.isSessionLive,
  readDeviceName: signedIn.readDeviceName,
  readLastWriter, // NEW port over the conversation: the browser that sent your last message
  readCallSession, // NEW, from calls. Left out until calls lands
  scanText: vault.scanText, // refuses an address that holds a secret
});

createDevices({
  sessionKinds: [
    { name: 'app', actor: actors.owner, hasFeed: true },
    { name: 'screen', actor: actors.screen, staysWhileOpen: true }, // NEW kind and role, no feed
  ],
  onSessionEnd: [screens.handleSessionEnd],
  // …
});

const { view, page } = screens.serve({ read: host.readPorts, write: host.writePorts });

createHTTPTransport({ connections: [view], framePages: [page], origin /* null today */ });
createSkills({ included: [screens.widgetSkill] }); // NEW option, from the skills design
```

Who may call what:

```ts
// The capabilities table. The new column, 'screen', is the actor of a wall screen's session.
'screens.view': ['you', 'screen'],
'screens.tap': ['you', 'screen'],
'screens.switch': ['you', 'screen'],
'devices.sign-out': ['you', 'screen'],
'screens.remove': ['you'],
'screens.forget-widget': ['you'],
'screens.tapped': threads, // the two triggers
'screens.changed': threads,
// every other operation of screens: ['you', ...threads]

// The starter rules
{ name: 'allow-screens', ruling: 'allow', effects: [...SCREEN_CHANGES],
  impact: { destinations: 'none' }, note: 'Changing what your screens show never asks.' },
{ name: 'allow-screen-taps', ruling: 'allow', actors: [actors.screen.id],
  effects: ['screens.view', 'screens.tap', 'screens.switch', 'devices.sign-out'],
  note: 'A wall screen never waits for a question that nobody is there to answer.' },
```

So the assistant asks you in two cases: when it adds a package, and when it publishes, places or
restores a widget that fetches from a site no rule allows.

## What changes from v1, and why

- **One feature called screens.** v1 has `device.*` and `widget.*` tools, and calls every session a
  device. In v2 devices are your signed-in sessions, so what they show has a name of its own.
- **The assistant hears about a screen through the shared triggers.** v1 has a tool that lists the
  screens to watch. In v2 the conversation or a task waits for `screens.changed` or
  `screens.tapped`, as it waits for a time.
- **Adding a package takes two steps.** `find-package` reads the registry, and `add-package` shows
  you the publisher, the size and the hash that it found. A v2 card shows only what nixie already
  holds.
- **Each open tab has its own connection, and the server joins those of one session.** v1's tabs
  elect a leader that relays to the others.
- **The screen reports over its connection.** Its size, its open pages, their errors and their reads
  of fetched data are not actions, so they stay out of the activity log.
- **A preview's picture is a file.** The assistant can send it without saving it first. `save` still
  puts it among your files.
- **`screens.list` holds more.** It has the saved layouts and the instance in each region, which
  take two more tools in v1.

Everything else stays as in v1. A builder could overlook these behaviours:

- A page asks for the wake itself, with `nixie.send(name, data, { wake: true })`. Without it, the
  assistant reads the tap on its next turn.
- Publishing changes every screen at once, or none. One instance whose inputs no longer fit refuses
  it.
- A show for an offline screen waits, and its minutes start when the screen is back. `set-layout`,
  `place` and `restore-layout` refuse while the screen is offline or off.
- A screen counts as online for 60 seconds after its last connection closes.
- Only the screen switches itself on or off. A wall screen starts off, and your own browser starts
  on.
- A browser on the Screen page doesn't count as you being there, so notifications still come.
- A page keeps its address while it is shown, so a reconnect reloads nothing.
- The first touch on a page in a frame also brings up the screen's own buttons.
- A page may hold pictures and fonts as `data:` addresses. Packages often do in their styles.

### What shouldn't come along

- **Region contents that no tool can place:** text, a picture, a clock and a countdown. v1 still
  holds the code that draws them, and its tools place only widgets.
- **The camera, speaker and microphone switches.** v1 stores them and nothing reads them. A switch
  comes with the feature that looks or listens.

## Choices only you can make

**Can a layout saved on one screen be restored on another?** In v1 it can't. In v2 restoring a
backup ends every session. Each screen then signs in again as a new screen, and its saved layouts
stay behind on the old one.

- **Yes (my pick).** `restore-layout` takes any screen and any saved layout. A saved layout has an
  ID of its own, so this needs nothing extra.
- **No.** After a backup is restored, the assistant sets each layout again from what `screens.list`
  still says about the old screen.

The rest of this page follows my pick.

## The detail a builder needs

### Screens and layouts

Each change here has the impact `changesData: true, undoable: false, widensAccess: false` and no
destinations, unless the last column says otherwise. Each one that takes a `screenID` can refuse
`no-screen`, and all but `set-idle` refuse `screen-off`.

| Operation                | Input                                                                                      | Output                                             | Also refuses, and notes                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------ | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `screens.list`           | none                                                                                       | each screen, as below                              | A read                                                                                                         |
| `screens.show`           | `screenID`, `markdown` (20,000 characters) or `fileID` with `fit`, `minutes?` (1–1440)     | `isWaiting`, true when offline                     | `no-picture`. `fit` is `whole` or `fill`                                                                       |
| `screens.set-idle`       | `screenID`, `blocks`: up to 8 of markdown or `fileID`, 20,000 characters in all            | `null`                                             | `no-picture`. Works offline and off. No blocks is a black screen                                               |
| `screens.set-layout`     | `screenID`, `columns` and `rows` (12 each, `1fr`–`12fr`), `regions` (36). Or `clear: true` | the regions it emptied                             | `offline`, `bad-grid`. A region whose name stays keeps its content                                             |
| `screens.place`          | `screenID`, `region`, `instanceID` or `null`, `minutes?`, `then?`: `blank` or `previous`   | `null`                                             | `offline`, `no-region`, `no-instance`, `retired`, `has-secret`. Its `contacts` name each site the page fetches |
| `screens.save-layout`    | `screenID`, `name` (64)                                                                    | `layoutID`                                         | `no-layout`. The same name on the same screen replaces                                                         |
| `screens.restore-layout` | `screenID`, `layoutID`                                                                     | `emptied`, the regions that came back blank        | `offline`, `missing`. Its `contacts` name each site the pages fetch                                            |
| `screens.remove-layout`  | `layoutID`                                                                                 | `null`                                             | `missing`                                                                                                      |
| `screens.preview`        | `screenID`, `save?`                                                                        | `picture`, or `null` with a reason. `errors`, size | Offline, it has the errors and no picture. `errors` holds the last 20 of each region                           |
| `screens.remove`         | `screenID`                                                                                 | `null`                                             | `signed-in`, for a session that still lives. You alone may call it                                             |

```ts
interface ListedScreen {
  screenID: string;
  name: string; // the session's
  kind: 'screen' | 'browser';
  isSignedIn: boolean; // false once its session lapsed. Its layouts stay until you remove it
  isOn: boolean;
  isOnline: boolean;
  offlineSince: string | null;
  sentLastMessage: boolean;
  isOnCall: boolean; // the browser that carries your call, so "show me" can find it
  size: { width: number; height: number; pixelRatio: number } | null; // null while offline
  showing:
    | { kind: 'show'; fileID?: string; until: string | null }
    | { kind: 'layout' | 'idle' }
    | null;
  layout: { columns: string[]; rows: string[]; regions: ListedRegion[] } | null;
  savedLayouts: { layoutID: string; name: string; savedAt: string }[];
}

interface ListedRegion extends Region {
  instanceID: string | null;
  until: string | null;
  packages: string[];
  fetches: string[]; // addresses
}

interface Region {
  region: string; // [a-z0-9-], 1–32 characters
  column: number;
  row: number;
  columnSpan?: number;
  rowSpan?: number; // no two regions overlap
  background?: string; // one of v1's 13 colour names, or #rrggbb
}
```

- No operation has a default screen. The assistant picks one from the list.
- A show covers the layout, and the layout covers the idle scene. A covered layout stays mounted. A
  layout shows once a region has content or a background.
- `show` and `set-idle` read the picture as the thread that asked. They save a copy with
  `isListed: false` and the original in `copies`. The screen draws that copy, and forgetting the
  original blanks it.
- A saved layout holds the ID of each region's instance and no copy of the widget. A restore uses
  the inputs and the code of today.

### Widgets

Writing, editing, publishing, retiring and restoring say `undoable: true`, because every revision
stays. `set-inputs` and `send-to-page` say `undoable: false`.

| Operation                | Input                                                                                             | Output                                                                 | Refuses, and notes                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `screens.write-widget`   | `name`, `manifest`, `put`. To replace, `widgetID` and `revision`. `from` copies an older revision | `widgetID`, `revision`                                                 | `stale`, `name-taken`, `bad-widget` with each problem                                                                            |
| `screens.edit-widget`    | `widgetID`, `revision`, `changes`: put, remove, move, find and replace, manifest                  | `revision`                                                             | The same, and `no-match` unless the text is there exactly once                                                                   |
| `screens.publish-widget` | `widgetID`, `revision`                                                                            | the instances and screens it changed                                   | `inputs-do-not-fit` with the instances, `bad-widget`, `has-secret`. Its `contacts` name each site it fetches                     |
| `screens.add-instance`   | `widgetID`, `name`, `inputs` (16 KiB)                                                             | `instanceID`                                                           | `not-published`, `name-taken`, `inputs-do-not-fit`                                                                               |
| `screens.set-inputs`     | `instanceID`, `merge` (top-level fields) or `replace`                                             | `mounted` and `listening`, counts of open views                        | `inputs-do-not-fit`, `retired`                                                                                                   |
| `screens.send-to-page`   | `instanceID`, `data` (16 KiB)                                                                     | `sent`, a count of open views                                          | `no-instance`. Never kept for a page that isn't open                                                                             |
| `screens.list-widgets`   | `includeRetired?`                                                                                 | each widget and its instances                                          | A read                                                                                                                           |
| `screens.read-widget`    | `widgetID` with `revision?`, and `path` or `history`. Or an `instanceID`                          | files and manifest, one file, the revisions, or live views with errors | `missing`. A read                                                                                                                |
| `screens.preview-widget` | `widgetID`, `revision?`, `inputs`, `width` and `height` (up to 3840), `theme?`                    | as `screens.preview`                                                   | `missing`, `inputs-do-not-fit`                                                                                                   |
| `screens.retire`         | a `widgetID` or an `instanceID`                                                                   | `null`                                                                 | `in-use` with where. A saved layout and a covered `previous` count as use                                                        |
| `screens.restore`        | a `widgetID` or an `instanceID`                                                                   | `null`                                                                 | `missing`, `name-taken`                                                                                                          |
| `screens.forget-widget`  | `widgetID`, and the `name` and `instanceIDs` that you saw                                         | `null`                                                                 | `in-use` unless the widget and each instance are retired and shown nowhere. `stale` when the list changed. You alone may call it |
| `screens.find-package`   | `name`, an exact `version`                                                                        | `packageID`, publisher, description, size                              | `not-exact`, `missing`, `too-big` past 5 MiB unpacked, `registry-unavailable`. A send that reads                                 |
| `screens.add-package`    | `packageID`                                                                                       | up to 200 file paths, and the count                                    | `already-added`, `hash-changed`, `bad-package`, `registry-unavailable`. A send, with `undoable: false`                           |

```ts
interface Manifest {
  description: string;
  entry?: string; // index.html
  inputs?: JSONSchema; // up to 12 deep, with type, description, properties, required,
  events?: Record<string, JSONSchema>; // additionalProperties, items and enum alone
  packages?: string[]; // up to 20, such as chart.js@4.4.6
  images?: string[]; // up to 20 file IDs, for nixie.image
  sources?: { url: string; refreshMinutes: number }[]; // up to 8, https alone, 5–1440 minutes
}
```

- A widget has up to 128 files and 8 MiB, a manifest of 32 KiB and HTML of 200,000 characters.
- `put` takes `{ path, text }` or `{ path, fileID }`. nixie copies that file, and each one in
  `images`, into the widget, with the original in `copies`.
- `bad-widget` covers HTML with a link, iframe, frame, object or embed tag, a file or a package that
  the page names and the widget lacks, and any limit above. nixie wraps each page in a script that
  strips those tags at run time too, because a browser can open a connection for one that the
  frame's policy doesn't stop.
- nixie drops an event that a manifest with `events` doesn't declare, or whose data doesn't fit.
- The assistant reads the included skill `screens:widgets` before its first `write-widget` or
  `edit-widget`. It shows the page's API, which is v1's:

```js
draw(nixie.inputs);
nixie.onInputsChanged(draw);
nixie.onMessage((data) => flash(data.color)); // from send-to-page
nixie.send('refresh', { day: 'today' }, { wake: true });
nixie.data(url).then(show); // a declared source
nixie.onData((url) => nixie.data(url).then(show));
nixie.size(); // { width, height }
img.src = nixie.image(fileID); // a declared picture
```

### The cards

- **Publish, place and restore** say what goes on which screen, and list each site that the pages
  fetch and how often.
- **Add a package** shows the name, the exact version, the publisher, the size and the hash, and
  says that its code runs only inside a widget's frame. nixie keeps the download only when it
  matches that hash.

### The screen's side

```ts
const view: LiveConnection = {
  operation: 'screens.view', // a read. A session's first open makes its screen
  open: (value, socket) => followScreen(parseView(value), socket),
};
// to the screen:   { kind: 'scene' }, with a ticket for each page, 'inputs', 'message', 'data'
// from the screen: { kind: 'size' | 'views' | 'error' | 'read-data' }

// /rpc/pages/screens/<ticket>/index.html, with the widget's other files beside it
// /rpc/pages/screens/<ticket>/packages/chart.js@4.4.6/dist/chart.js
const page: FramePage = { name: 'screens', answer: (path, asked) => answerPage(path, asked) };
// its policy: scripts, styles, images and fonts from asked.origin, and no connects.
// Images and fonts also take data:, which the web server's FramePolicy can't say yet

await act('screens.tap', {
  shownID,
  region,
  name: 'refresh',
  data: { day: 'today' },
  wantsWake: true,
});
// refused: 'not-shown-now' | 'too-many' | 'not-declared'. A name has up to 64 characters, and data 2 KiB
await act('screens.switch', { isOn: true });
```

- The frame has no session and can't call nixie. It tells the web page around it, which taps with
  the session's own right.
- A ticket is random, opens the content of one region, and lasts while that content is shown. When a
  browser locks, its connection closes and its tickets stop.
- A fetched body has up to 2 MiB, and a connection takes messages up to 1 MiB, so nixie sends a
  larger body in parts.
- Each open view reports itself every 40 seconds, and nixie forgets one it hasn't heard from in 120.
  It keeps up to 16 views and 20 errors for a page, in memory.
- The screen reports its size, its theme and its time zone when it connects and after each resize.
  nixie holds them in memory, and a preview draws with them.

### Taps

```ts
await kit.uses.messages.deliver(tx.wired, threadID, 'tapped', {
  key: event.id,
  value: { screenID, region, instanceID, revision, name, data }, // name, data: field.outsideText()
  copies: [instance],
  wake: input.wantsWake && hasWakeLeft, // 6 an hour for each screen, counted from the stored taps
  ...(isWallScreen ? { from: { action: tx.action } } : {}),
});
await kit.uses.triggers.fire(tx.wired, 'tapped', toFiring(event));
```

- A tap in your own browser runs as you, because the session is yours. Its message leaves `from`
  out, and reads as the page's text.
- A region sends up to 1 tap a second and 30 a minute. nixie refuses more as `too-many` and stores
  none of them.
- `screens.tapped` matches a screen, an instance and an event's name, each optional.
  `screens.changed` matches a screen, and going online or offline. A firing counts while the task's
  last run still works.
- After a restart, `screens.changed` stays quiet for a screen that is back within 60 seconds.

### What the pages fetch

```ts
kit.worker({
  name: 'page-data',
  everyMs: 60_000,
  wakesOn: { kinds: [PLACED, RESTORED, PUBLISHED, SWITCHED, CONNECTED] },
  reaches: (tx) => readDueSources(tx), // [{ origin, coveredBy }], for screens that are online and on
  work: fetchDueSources,
});
```

- `coveredBy` is the later of the action that placed the instance and the one that published its
  revision. When you did or approved that action, it covers the fetches. When a rule allowed it, the
  rules judge each fetch again, and an ask counts as a no.
- A source that is refused or fails tells its own page and the preview's errors, and the others go
  on. A refused source stops until its widget is placed or published again. A failed one tries again
  after 30 seconds, and a 429 or 503 pauses its site.
- A redirect goes on only to the same host over https, once its address is scanned for secrets.
- Fetched bodies stay in memory, so after a restart a page waits for its first fetch.

### What nixie keeps

| Events of `screens`                                    | Clear                                                | Sealed                                                  |
| ------------------------------------------------------ | ---------------------------------------------------- | ------------------------------------------------------- |
| `connected`, `disconnected`, `switched`, `removed`     | the session, on or off                               | nothing                                                 |
| `shown`, `idle-set`                                    | the file, the start and the end                      | the markdown                                            |
| `layout-set`, `layout-saved`, `layout-removed`         | the instance in each region                          | the grid, and the names of the regions and the layout   |
| `placed`, `tapped`                                     | the instance, the revision, the end, whether it woke | the region, the event's name and its data               |
| `instance-changed`, `published`, `retired`, `restored` | the widget and the revision                          | the name, the inputs, and the addresses that it fetches |
| `package-found`, `package-added`                       | the hash, the size and the files                     | the name, the version and the publisher                 |

- The tables are `screens_screens`, `screens_regions`, `screens_layouts`, `screens_instances`,
  `screens_packages` and those of `createProjects`. They hold IDs, times and states, and no words.
- An instance copies its widget, and a tap copies its instance. Forgetting a widget erases its
  revisions, its instances and their taps.
- `handleSessionEnd` removes the screen and its layouts for `signed-out` alone. After `lapsed` or
  `restored`, the screen stays on the list until you remove it.

### The pages

- **`/screen`** fills the window, for either kind of session. It shows "Close", "Full screen",
  "Switch off screen" and "Sign out" for 4 seconds after a touch or a pointer move. A screen that is
  off shows "Switch on screen". Signed out, the page is the enrolment form. It keeps the display
  awake while it is connected. A call goes on when you open or leave it, and its bar shows here too.
- **Screen**, in the menu, draws this browser's own screen inside the app, and leaves room for the
  call bar. No badge says that something is new on it.
- **Screens**, in the menu, lists each screen with what it shows. Yours says "This browser", and the
  others have "Remove", which names the saved layouts that go. It calls `devices.revoke` for a
  session that still lives, and `screens.remove` for one that doesn't. "Add a screen" shows a code
  from `devices.issue-code` with `sessionKind: 'screen'`.
- On the same page, each widget opens to its published and draft files as plain text, its instances,
  their inputs and where they show. A retired widget has "Forget", which names its instances and
  runs `screens.forget-widget`.

### When something fails or arrives in the middle

- **nixie is paused.** Screens keep what they show, nixie stores taps, and no page fetches.
- **nixie crashes during a publish.** The old revision stays everywhere, because one commit changes
  every screen.
- **The renderer is missing or fails.** The preview answers with no picture, the reason and the
  errors.
- **You forget a widget while a preview draws it.** The preview refuses as `missing` when it saves.
- **The registry's file changes after you approve.** `add-package` answers `hash-changed` and keeps
  nothing.
- **The same tap arrives twice.** It is one action, under the key that the page made for it.

## How it's built

Sessions, live connections, frame pages, triggers, disposable sandboxes and files are built. These
steps are left:

1. Add the `screen` kind, role, column and rules, `view`, `switch`, `show` and `set-idle`, `/screen`
   and the Screen page. This is the web client's first connection of a feature, so give the web
   server nixie's real address in the same change.
2. Add the projects helper, then widgets, layouts, the frame and its wrapper, taps and both
   triggers.
3. Add the `page-data` worker.
4. Add the render image, both previews and packages. Unpack a package in a `draw` sandbox.
5. Add the Screens page and the included skill.

Port what these v1 tests prove:

- In `modules/devices/src`, each with `.test.ts`: `page/record-page-event`, `page/read-page-frame`,
  `fetch/run-fetch-pass`, `fetch/start-page-fetches`, `stream/follow-device`,
  `stream/create-device-streams`, `stream/start-waiting-shows`, `tool/build-placement-tool`,
  `tool/build-device-layout-restore-tool`, `tool/build-device-add-package-tool` and
  `widget/build-widget-tools`.
- `modules/devices/src/api/answer-page-request.browser.test.ts`, which loads pages in a real
  browser.
- In `apps/web/src/routes`: `device.browser.test.ts` and `device-view.browser.test.ts`.
- In `apps/web/src/device`, each with `.test.tsx`: `layout-view`, `page-region` and
  `widget-inspector`.

Add tests for two tabs of one browser that count as one screen, a tap in your own browser that
doesn't read as your message, and a layout restored on another screen.

Add two journeys to `bun verify`, from v1's `feature-devices` and `feature-device-layout` maps:

- **`feature-screens`**: sign a screen in with a code, switch it on, show a picture, then remove it.
- **`feature-widgets`**: write and publish a widget, place three instances, change one, save the
  layout, replace it and restore it. Tap a widget and see the assistant wake. Approve a site from
  the card of a publish.

The core pages own the rest: [connections and frames](../core/web-connections.md),
[background network](../core/background-network.md),
[devices and taps](../core/devices-and-taps.md),
[threads and triggers](../core/threads-and-triggers.md) and [files](../core/files.md). The
[projects design](projects.md) covers widget files, and the [skills design](skills.md) covers the
included skill.
