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

So the assistant asks you in three cases: when it deletes a saved layout, when it adds a package,
and when it publishes, places or restores a widget that fetches from a site no rule allows. All
three ask in v1 too.

## What changes from v1, and why

- **One feature called screens.** v1 has `device.*` and `widget.*` tools, and calls every session a
  device. In v2 devices are your signed-in sessions, so what they show has a name of its own.
- **The assistant hears about a screen through the shared triggers.** v1 has a tool that lists the
  screens to watch. In v2 the conversation or a task waits for `screens.changed`, as it waits for a
  time.
- **A wall screen acts as an actor of its own, with its own rules,** as you asked. You can then let
  a screen do more without giving it your own rights.
- **A screen whose sign-in ended by itself stays on the list until you remove it.** v1 removes it
  with its session. v2 keeps a screen apart from its session.
- **A show or an idle scene takes any picture file.** v1 takes only a picture of the image library.
  In v2 every picture is a file.
- **A card for a package shows less.** It has the name, the version and the registry. The publisher,
  the size and the hash come with the result, because a v2 card shows only what nixie already holds.
- **Each open tab has its own connection, and the server joins those of one session.** v1's tabs
  elect a leader that relays to the others.
- **The screen reports over its connection.** Its size, its open pages, their errors and their reads
  of fetched data are not actions, so they stay out of the activity log.
- **An open page counts as soon as it connects again.** v1 leaves out a page that comes back with
  older inputs until it takes the newer ones. v2 lists it, with `null` for its revision and its
  inputs, because nixie doesn't know them yet.
- **A preview lists a fault that only its drawing shows, for a page that no tab has open in its
  published revision.** v1 lists only what the screen reported. When a tab has that revision open,
  v2 does the same, so one fault is listed once. A fault that a page reported before it closed, and
  that the drawing shows again, has the time of the drawing.
- **A preview's picture is a file.** The assistant can send it without saving it first. `save` still
  puts it in your images, where it can be named, pinned and edited.

Everything else stays as in v1. A builder could overlook these behaviours:

- A page asks for the wake itself, with `nixie.send(name, data, { wake: true })`. Without it, the
  assistant reads the tap on its next turn.
- Publishing changes every screen at once, or none. One instance whose inputs no longer fit refuses
  it.
- A show for an offline screen waits, and its minutes start when the screen is back. `set-layout`,
  `place` and `restore-layout` refuse while the screen is offline or off.
- Every signed-in page keeps a screen connection open, whatever it shows, so your browser is online
  while any tab of nixie is.
- A saved layout goes back only on the screen that it was saved on.
- The conversation alone hears a tap. A task can't wait for one.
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
- **The camera, speaker and microphone switches.** v1 has no way to turn one on, so its list says
  "camera off" for every screen. A switch comes with the feature that looks or listens.

## The detail a builder needs

### The feature, its wiring and who may call it

The feature:

```ts
// modules/screens
const kit = defineFeature<ScreensTables>()({
  name: 'screens',
  subjects: {
    screen: { shortIDPrefix: 'scn', forget: 'never' }, // you remove it
    layout: { shortIDPrefix: 'lay', forget: 'plain' }, // a saved one
    widget: { shortIDPrefix: 'wdg', forget: 'never' }, // only screens.forget-widget erases it, with its instances
    instance: { shortIDPrefix: 'wdi', forget: 'never' },
    package: { shortIDPrefix: 'pkg', forget: 'plain' },
  },
  migrations: SCREENS_MIGRATIONS,
  uses: {
    files: files.use(),
    messages: threads.messages.use({ tapped, changed }),
    triggers: threads.triggers.offer({
      offers: SCREENS_OFFERS, // changed
      readMatchWords, // reads the screen's name: "the Hallway tablet goes offline"
    }),
    ...(draw === null ? {} : { draw }), // a disposable sandbox with one slot, from options.drawing
  },
});

// A widget's name, manifest and files are one versioned item, from the projects design. A revision is
// that item's version, and the published one is a column beside it.
const WIDGETS = versioned<ScreensTables>()({
  owner: 'screens',
  type: 'widget',
  body: widgetBody,
  undo: false,
});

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
  // null: no previews and no packages. The image comes from NIXIE_RENDER_IMAGE, a deployment
  // setting, and readPage reads the bundle that the web build makes of the live screen's components
  drawing: { image, clock, readPage },
  pickSessionID, // the session in an action's cause
  screenActorID: actors.screen.id, // tells a wall screen from your own browser
  isSessionOpen: devices.isSessionOpen, // asked for each request of a page
  isSessionLive: devices.isSessionLive, // for screens.remove alone
  readDeviceName: devices.readDeviceName,
  readLastWriter, // from the thread's record and the action behind it: the browser that sent your last message
  library: images.library, // keeps a saved preview, and says which picture counts as a photo of yours
  readShortID, // from the running host: the ID that the assistant reads for a picture, for nixie.image
  // for the files of widgets, from the settings file: 256 MiB and 4 GiB unless you change them
  limits: { projectBytes: settings.projectsProjectBytes, totalBytes: settings.projectsTotalBytes },
  readCallSession: calls.readCallSession, // the session whose browser carries your live call
  packageRegistry: settings.screensPackageRegistry, // where add-package reads. The public npm registry by default
  scanText: secretsService.scanText, // with { shapes: true, isAddress: true }, refuses a secret
  isPublicSite, // false for a private address, a name with no dot, and an origin on this machine
});

createDevices({
  sessionKinds: [
    { name: 'app', actor: actors.owner, hasFeed: true },
    { name: 'screen', actor: actors.screen, staysWhileOpen: true }, // no feed
  ],
  onSessionEnd: [screens.handleSessionEnd],
  // …
});

const { view, page } = screens.serve({ read: host.readPorts, clock });

createHTTPTransport({ connections: [view], framePages: [page], origin });
skills({ included: [screens.widgetSkill] }); // from the skills design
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
'screens.changed': threads, // a trigger
// every other operation of screens: ['you', ...threads]

// The starter rules. SCREEN_CHANGES is show, set-idle, set-layout, place, save-layout,
// restore-layout, preview, preview-widget, write-widget, edit-widget, publish-widget, add-instance,
// set-inputs, send-to-page, retire and restore. remove-layout is left out, so it asks.
// allow-wall-screens is in buildNixieBaseRules, because a wall screen can't work without it.
{ name: 'allow-screens', ruling: 'allow', effects: [...SCREEN_CHANGES],
  impact: { destinations: 'none' }, note: 'Changing what your screens show never asks.' },
{ name: 'allow-wall-screens', ruling: 'allow', actors: [actors.screen.id],
  effects: ['screens.view', 'screens.tap', 'screens.switch', 'devices.sign-out'],
  note: 'A wall screen never waits for a question that nobody is there to answer.' },

```

### Screens and layouts

Each change here has the impact `changesData: true, undoable: false, widensAccess: false` and no
destinations, unless the last column says otherwise. Each one that takes a `screenID` can refuse
`no-screen`, and all but the reads, `set-idle`, `save-layout` and `remove` refuse `screen-off`.

| Operation                | Input                                                                                      | Output                                                                        | Also refuses, and notes                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `screens.list`           | none                                                                                       | each screen, as below                                                         | A read                                                                                                                                                      |
| `screens.read`           | `screenID`, `region`                                                                       | `instanceID`, or `null` for a blank region                                    | `no-region`. A read, offline too                                                                                                                            |
| `screens.show`           | `screenID`, `markdown` (20,000 characters) or `fileID` with `fit`, `minutes?` (1–1440)     | `isWaiting`, true when offline                                                | `no-picture`. `fit` is `whole` or `fill`                                                                                                                    |
| `screens.set-idle`       | `screenID`, `blocks`: up to 8 of markdown or `fileID` with `fit`, 20,000 characters in all | `null`                                                                        | `no-picture`. Works offline and off. No blocks is a black screen                                                                                            |
| `screens.set-layout`     | `screenID`, `columns` and `rows` (12 each, `1fr`–`12fr`), `regions` (36). Or `clear: true` | the regions it emptied                                                        | `offline`, `bad-grid`. A region whose name stays keeps its content                                                                                          |
| `screens.place`          | `screenID`, `region`, `instanceID` or `null`, `minutes?`, `atEnd?`: `blank` or `previous`  | `null`                                                                        | `offline`, `no-region`, `no-instance`, `retired`, `has-secret`, `private-site`. Its `contacts` name each site the page fetches                              |
| `screens.save-layout`    | `screenID`, `name` (64)                                                                    | `layoutID`                                                                    | `no-layout`. The same name on the same screen replaces                                                                                                      |
| `screens.restore-layout` | `screenID`, `layoutID`                                                                     | `emptied`, the regions that came back blank                                   | `offline`, `has-secret`, `private-site`, and `missing` for a layout of another screen too. Its `contacts` name each site the pages fetch                    |
| `screens.list-layouts`   | `screenID`                                                                                 | each saved layout: `layoutID`, `name`, `savedAt`                              | A read, offline too                                                                                                                                         |
| `screens.remove-layout`  | `layoutID`                                                                                 | `null`                                                                        | `missing`                                                                                                                                                   |
| `screens.preview`        | `screenID`, `save?`                                                                        | `picture`, or `null` with a reason. `errors`, size, and `imageID` with `save` | `images-off` for `save` in a nixie without images. Offline, it has the errors and no picture. `errors` holds the last 20 of each region, each with its time |
| `screens.remove`         | `screenID`                                                                                 | `null`                                                                        | `signed-in`, for a session that still lives. You alone may call it                                                                                          |

```ts
interface ListedScreen {
  screenID: string;
  name: string; // the session's
  kind: 'screen' | 'browser';
  isSignedIn: boolean; // false once its session lapsed. Its layouts stay until you remove it
  sessionID: string | null; // what the Screens page signs out. null once the session has ended
  isOn: boolean;
  isOnline: boolean;
  offlineSince: string | null;
  sentLastMessage: boolean;
  isOnCall: boolean; // the browser that carries your live call. False while a call still connects
  size: { width: number; height: number; pixelRatio: number } | null; // null while offline
  showing:
    | { kind: 'show'; fileID: string | null; until: string | null } // the file that was shown, and not nixie's copy
    | { kind: 'layout' | 'idle' }
    | null;
  layout: { columns: string[]; rows: string[]; regions: ListedRegion[] } | null;
}

interface ListedRegion extends Region {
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
  `isListed: false`. Its `copies` name the original, the library's picture that holds it, what that
  picture was imported from, and the message that you sent it in. The screen draws that copy, and
  forgetting any of them blanks it.
- When nixie copies a picture to a screen or into a widget, it asks `library.isPhoto(tx, fileID)`
  and keeps the answer with the copy: in the event `picture-kept`, and in a widget's `added` entry
  and its row in `screens_widget_files`. A later preview may come from a thread that can't open the
  original, or after the original is gone. Without a library there is nothing to ask or keep.
- A preview draws with the same components as the live screen and with the data that nixie has
  already fetched, and it makes no request. A part of the live page's own state, such as an open
  menu, isn't in it.
- With `save`, the preview stages its picture in `prepare` with `library.stage`, and keeps it in
  `apply` with `library.save(tx.wired, staged, { hasPhoto, copies })`. `hasPhoto` is true when any
  copy that the picture shows is marked as a photo. `copies` holds the originals of those copies and
  the widgets on the screen, without an original that is already forgotten.
- A saved layout holds the ID of each region's instance and no copy of the widget. A restore uses
  the inputs and the code of today.
- A saved layout also holds when each timed page ends and what that page covers. A restore gives a
  page the minutes that it has left. A page whose minutes ran out stays off, and its region is blank
  and in `emptied`.

### Widgets

Writing, editing, publishing, retiring and restoring say `undoable: true`, because every revision
stays. `set-inputs` and `send-to-page` say `undoable: false`.

| Operation                | Input                                                                                                                                             | Output                                                                                                                                                                                                         | Refuses, and notes                                                                                                                                                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `screens.write-widget`   | `name`, `manifest`, `put`. To replace, `widgetID` and `revision`. `from` copies an older revision                                                 | `widgetID`, `revision`                                                                                                                                                                                         | `stale`, `name-taken`, `bad-widget` with each problem                                                                                                                                                                                                                                  |
| `screens.edit-widget`    | `widgetID`, `revision`, `changes`: put, remove, move, find and replace, name, manifest                                                            | `revision`                                                                                                                                                                                                     | The same, and `no-match` unless the text is there exactly once                                                                                                                                                                                                                         |
| `screens.publish-widget` | `widgetID`, `revision`                                                                                                                            | the instances and screens it changed                                                                                                                                                                           | `inputs-do-not-fit` with the instances, `bad-widget`, `has-secret`, `private-site`. Its `contacts` name each site it fetches                                                                                                                                                           |
| `screens.add-instance`   | `widgetID`, `name`, `inputs` (16 KiB)                                                                                                             | `instanceID`                                                                                                                                                                                                   | `not-published`, `name-taken`, `inputs-do-not-fit`                                                                                                                                                                                                                                     |
| `screens.set-inputs`     | `instanceID`, `name?`, and `merge` (top-level fields) or `replace`                                                                                | `mounted` and `listening`, counts of open views                                                                                                                                                                | `inputs-do-not-fit`, `retired`                                                                                                                                                                                                                                                         |
| `screens.send-to-page`   | `instanceID`, `data` (16 KiB)                                                                                                                     | `sent`, a count of open views                                                                                                                                                                                  | `no-instance`. Never kept for a page that isn't open                                                                                                                                                                                                                                   |
| `screens.list-widgets`   | `includeRetired?`                                                                                                                                 | each widget and its instances, with the screen, the region and the saved layout of each place                                                                                                                  | A read                                                                                                                                                                                                                                                                                 |
| `screens.read-widget`    | `widgetID` with `revision?`, and `path` or `history`. Or an `instanceID`                                                                          | files and manifest, one file, the revisions, or live views, each with its screen, its region, its revision, its last inputs, its handlers and the time of its report, and the errors of the published revision | `missing`. A read                                                                                                                                                                                                                                                                      |
| `screens.preview-widget` | `widgetID` with `revision?` and `inputs?`, or an `instanceID` with its own. `width?` and `height?` (up to 3840, or 1280 by 720), `theme?` (light) | as `screens.preview`                                                                                                                                                                                           | `missing`, `inputs-do-not-fit`                                                                                                                                                                                                                                                         |
| `screens.retire`         | a `widgetID` or an `instanceID`                                                                                                                   | `null`                                                                                                                                                                                                         | `in-use` with where. For a widget, it also names each instance that isn't retired. A saved layout and a covered `previous` count as use                                                                                                                                                |
| `screens.restore`        | a `widgetID`, or an `instanceID` with `inputs?`                                                                                                   | `null`                                                                                                                                                                                                         | `missing`, `name-taken`, `inputs-do-not-fit`                                                                                                                                                                                                                                           |
| `screens.forget-widget`  | `widgetID`, and the `name` and `instanceIDs` that you saw                                                                                         | `null`                                                                                                                                                                                                         | `in-use` unless the widget and each instance are retired and shown nowhere. `list-changed` when the instances differ from those you saw. You alone may call it                                                                                                                         |
| `screens.add-package`    | `name`, an exact `version`                                                                                                                        | publisher, size, hash, up to 200 file paths, and the count                                                                                                                                                     | `not-exact`, `missing`, `too-big` past 5 MiB unpacked, `already-added`, `bad-package`, `registry-unavailable`, `no-renderer`. The assistant has no such tool in a nixie without the image. A send, with `undoable: false`, `uses: []` and `price: 0`. Its `contacts` name the registry |

```ts
interface Manifest {
  description?: string;
  entry?: string; // index.html
  inputs?: JSONSchema; // up to 12 deep, with type, description, properties, required,
  events?: Record<string, JSONSchema>; // additionalProperties, items and enum alone
  packages?: string[]; // up to 20, such as chart.js@4.4.6
  images?: string[]; // up to 20 file IDs, for nixie.image
  sources?: { url: string; refreshMinutes?: number }[]; // up to 8, https alone, 5–1440. Left out: once
}
```

- A widget has up to 128 files and 8 MiB, a manifest of 32 KiB and HTML of 200,000 characters.
- `put` takes `{ path, text }` or `{ path, fileID }`, each with an optional `mediaType`, such as
  `text/css`. When you leave it out, a file keeps its own type. A text gets the type of its path's
  ending, or `text/plain` for an ending that nixie doesn't know. nixie copies that file, and each
  one in `images`, into the widget, with the original in `copies`.
- A write or an edit refuses `bad-widget` for a limit, a path or a manifest of the wrong shape
  alone, so the assistant can save an unfinished page. Publishing also refuses HTML with a link,
  iframe, frame, object or embed tag, and a file, a picture or a package that the page names and
  nixie lacks. nixie keeps what a page needs with each revision, so a publish refuses before it asks
  you. nixie keeps nothing of what a copied file names, so a publish finds a problem there only
  after you say yes. `preview-widget` lists those in `errors` beside the picture.
- nixie refuses with `private-site` when a source is no site on the internet: a private address, a
  name with no dot, or an origin that you listed as one on this machine. nixie checks each source
  before it asks you, and again at each fetch.
- nixie wraps each page in a script that strips those tags at run time too. The script always wraps
  the setters, such as `innerHTML`.
- The wrapper also puts v1's rule for trusted types in a meta tag:
  `require-trusted-types-for 'script'; trusted-types default`. A browser that knows the rule then
  sends each string of markup through the script's own policy. The rule stands in a meta tag because
  the web server takes only whole origins in the frame's policy.
- A text change in an edit is `{ replace: { path, find, replace } }`, and goes through
  `libs/text-edit`, which the notebook shares. `find` has to be in the file exactly once.
- A manifest without `events` allows any event. One with `events` allows those it declares, when
  their data fits.
- Once you switch on the included skill `screens:widgets`, the assistant reads it before its first
  `write-widget` or `edit-widget`. It shows the page's API, which is v1's:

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
- **Add a package** shows the name, the exact version and the registry, and says that its code runs
  only inside a widget's frame.

### The screen's side

```ts
const view: LiveConnection = {
  operation: 'screens.view', // a read. The first one of a session makes its screen
  open: (value, socket) => followScreen(parseView(value), socket),
};
// to the screen:   { kind: 'scene' }, with a ticket for each page and picture and each page's inputs,
//                  'message', 'source-changed', 'data'
// from the screen: { kind: 'size' | 'views' | 'error' | 'read-data' }

// /rpc/pages/screens/<ticket>/index.html, with the widget's other files beside it
// /rpc/pages/screens/<ticket>/packages/chart.js@4.4.6/dist/chart.js
const page: FramePage = { name: 'screens', answer: (path, asked) => answerPage(path, asked) };
// Its policy, with no connects:
// { scripts: [origin], styles: [origin], images: [origin, 'data:'], fonts: [origin, 'data:'] }
// /rpc/pages/screens/<ticket> alone is a picture of a show or an idle scene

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

- The messages of both sides, the script around a page and the checks of an event's data are in
  `libs/screen-page`, because the server, the web client and the drawing program all read them.
- nixie strips the tags named under Widgets from a page's HTML before it serves the page.
- Each web page of nixie frames its own origin alone. When a page sends its frame to another
  address, the screen closes the page and reports the error.
- A declared picture is at `pictures/<file_id>` beside the page, under its file's full ID. A page
  gets that address from `nixie.image()`, which takes the full ID, the short ID that the assistant
  reads, or the picture's v1 ID. nixie looks the short ID up as it serves the page, because nothing
  translates an ID inside a script.
- The frame has no session and can't call nixie. It tells the web page around it, which taps with
  the session's own right.
- A ticket is random, opens one region's page or one picture of a show or an idle scene, and lasts
  while that is shown. Each request asks `isSessionOpen`, so a locked browser gets nothing.
- The policy allows `data:` because packages keep icons and fonts in their styles. It opens no way
  out of the frame: such an address holds its own bytes, so the browser sends no request for it.
- A fetched body has up to 2 MiB, and a connection takes messages up to 1 MiB, so nixie sends a
  larger body in parts, and each part waits until `readWaitingBytes()` has room for it.
- Each open view reports itself every 40 seconds, and nixie forgets one it hasn't heard from in 120.
  It keeps up to 16 views and 20 errors for a page, in memory. With each view it keeps the revision
  and the inputs that the page holds, from the scene that the tab was last sent.
- nixie keeps the errors of each revision apart, and a read or a preview gives those of the
  published one. So once a new revision is published, neither gives the errors from before it. An
  older revision that is published again has the errors that its pages reported earlier, each with
  its time. A tab reports each error with the revision of its page. nixie keeps the error only when
  the scene that the tab was last sent has the page in that revision.
- A tab reports its size, its theme and its time zone when it connects and after each change. nixie
  holds them in memory, and a preview draws with them. A tab that draws the screen reports that
  area, and any other its window. The latest from a tab that draws it counts, or else the latest of
  any.

### Taps

```ts
await kit.uses.messages.deliver(tx.wired, threadID, 'tapped', {
  key: event.id,
  value: { screenID, region, instanceID, revision, name, data }, // name, data: field.outsideText()
  copies: [instance, widget],
  wake: input.wantsWake && hasWakeLeft, // 6 an hour for each screen, counted from the stored taps
  ...(isWallScreen ? { from: { action: tx.action } } : {}),
});
```

- A tap in your own browser runs as you, because the session is yours. Its message leaves `from`
  out, and reads as the page's text.
- The web page around the frame lets up to 1 tap a second and 30 a minute through from a region, and
  drops an event that the manifest doesn't allow, before it calls `screens.tap`. The server checks
  the same again. A refusal there leaves an action in the log, so it is only the backstop.
- `screens.changed` matches a screen, and going online or offline. A firing counts while the task's
  last run still works.
- After a restart, the first connection of a screen writes `connected`, which wakes the page
  fetches. `screens.changed` stays quiet for a screen that is back within 60 seconds.

### What the pages fetch

```ts
kit.worker({
  name: 'page-data',
  everyMs: 60_000,
  runsWhileHeld: 'only-a-pause', // a tide table stays right while you pause nixie
  wakesOn: { kinds: [PLACED, LAYOUT_RESTORED, PUBLISHED, SWITCHED, CONNECTED] },
  reaches: (tx) => readDueSources(tx), // [{ origin, coveredBy }], for screens that are online and on
  work: fetchDueSources,
});
```

- `coveredBy` is the later of the action that placed the instance and the one that published its
  revision. When you did or approved that action, it covers the fetches. When a rule allowed it, the
  rules judge each fetch again, and an ask counts as a no.
- A source that is refused or fails tells its own page and the preview's errors, and the others go
  on. A refused source stops until its widget is placed or published again. A failed one tries again
  after its own `refreshMinutes`, and one that is read once doesn't. A 429 or 503 pauses its site.
- A redirect goes on only to the same host over https, once its address is scanned for secrets.
- Fetched bodies stay in memory, so after a restart a page waits for its first fetch.

### What nixie keeps

| Events of `screens`                                                      | Clear                                                  | Sealed                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------- |
| `connected`, `disconnected`, `switched`, `removed`                       | the session, on or off                                 | nothing                                                 |
| `shown`, `idle-set`                                                      | how long it lasts, and whether it waits for the screen | the markdown, and the file of a picture                 |
| `picture-kept`, for each picture copied to a screen                      | the copy's file                                        | the original's ID, and whether it counts as a photo     |
| `layout-set`, `layout-saved`, `layout-restored`, `layout-removed`        | what each region shows and covers, and when it ends    | the grid, and the names of the regions and the layout   |
| `placed`, `tapped`                                                       | the instance, the revision, the end, whether it woke   | the region, the event's name and its data               |
| `instance-changed`, `instance-retired`, `instance-restored`, `published` | the widget and the revision                            | the name, the inputs, and the addresses that it fetches |
| `package-added`                                                          | the hash, the size and the files                       | the name, the version and the publisher                 |

- The tables are `screens_screens`, `screens_regions`, `screens_layouts`, `screens_instances`,
  `screens_packages`, `screens_widgets`, `screens_widget_files` and the four of a versioned item.
  They hold IDs, times and states, and no words.
- `screens_widgets` holds the published revision of each widget. A region keeps everything placed
  there in one list, newest first, so `previous` brings back the next one that hasn't ended.
- An instance copies its widget, and a tap copies its instance and its widget, because a forget
  follows `copies` for one step alone. Forgetting a widget erases its revisions, its instances and
  their taps.
- `handleSessionEnd` removes the screen and its layouts for `signed-out` alone. After `lapsed` or
  `restored`, the screen stays on the list until you remove it.

### The pages

- **`/screen`** fills the window, for either kind of session. It shows "Full screen", "Switch off
  screen" and "Sign out" for 4 seconds after a touch or a pointer move, and "Close" in your own
  browser. A wall screen shows this page at every address, so it has nothing to close to. A screen
  that is off shows "Switch on screen". Signed out, the page is the enrolment form. It keeps the
  display awake while it is connected. A call goes on when you open or leave it, and its bar shows
  here too.
- **Screen**, in the menu at `/my-screen`, draws this browser's own screen inside the app, and
  leaves room for the call bar. No badge says that something is new on it.
- **Screens**, in the menu at `/screens`, lists each screen by its name, with "This browser",
  "Browser" or "Screen", as in v1. All but yours have "Remove", which names the saved layouts that
  go. It calls `devices.revoke` for a session that still lives, and `screens.remove` for one that
  doesn't. "Add a screen" shows a code from `devices.issue-code` with `sessionKind: 'screen'`.
- On the same page, each widget opens to its published and draft files as plain text, its instances,
  their inputs and where they show. A retired widget has "Forget", which names its instances and
  runs `screens.forget-widget`.

### When something fails or arrives in the middle

- **nixie is paused.** Screens keep what they show, pages go on fetching, and nixie stores taps.
- **nixie crashes during a publish.** The old revision stays everywhere, because one commit changes
  every screen.
- **The renderer is missing or fails.** The preview answers with no picture, the reason and the
  errors.
- **You forget a widget while a preview draws it.** The preview ends as `failed` and keeps nothing.
- **A package's file doesn't match the hash that the registry lists.** `add-package` answers
  `bad-package` and keeps nothing.
- **The same tap arrives twice.** It is one action, under the key that the page made for it.

### What comes along from v1

The importer in `migration/v1-screens` reads v1's widgets and their instances. Its report lists
everything that stays out.

- A widget keeps its ID and every revision. A revision that v1's key no longer opens arrives erased,
  and a widget whose newest revision doesn't open stays out.
- The importer publishes each published widget again with `screens.publish-widget`, so one that v2
  refuses comes in as a draft.
- Your screens and their saved layouts stay out, because every session ends with the move and a
  layout goes back only on its own screen. Sign each tablet in again, and the assistant sets its
  layout anew.
- Declared pictures come along under their v1 IDs. The
  [images importer](images.md#what-comes-from-v1) brings them first, and this one copies each into
  its widget. The manifest names each by its file ID, and `nixie.image()` still takes the v1 ID, so
  a page's own script finds them. The report lists a picture that v1 no longer holds.
- Packages come from the folder `device-packages/` beside v1's database, with their names, versions
  and files. v1 keeps no hash of a file, so the importer checks the paths and the total size against
  v1's record. It brings the packages before it publishes a widget. The report lists a package that
  is missing or doesn't match.
- A record of v1 about a tap or a placement copies its widget, so forgetting the widget erases it.

## How it's built

The feature is built. The program that draws a preview and unpacks a package is a package of its
own, `adapters/draw-chromium`.

The tests prove the same behaviour as these v1 tests:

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

Other tests prove that two tabs of one browser count as one screen, that a tap in your own browser
doesn't read as your message, and that a screen refuses another screen's layout.

Two journeys of `bun verify` come from v1's `feature-devices` and `feature-device-layout` maps:

- **`feature-screens`**: sign a screen in with a code, switch it on, show a picture, then remove it.
- **`feature-widgets`**: write and publish a widget, place three instances, change one, save the
  layout, replace it and restore it. Tap a widget and see the assistant wake. Approve a site from
  the card of a publish.

Find the rest in the core pages: [connections and frames](../core/web-connections.md),
[background network](../core/background-network.md),
[devices and taps](../core/devices-and-taps.md),
[threads and triggers](../core/threads-and-triggers.md) and [files](../core/files.md). Find widget
files in the [projects design](projects.md), and the included skill in the
[skills design](skills.md).
