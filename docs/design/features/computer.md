# The assistant's computer

The assistant has one desktop that lasts: a browser, a terminal and a folder of files. It opens
sites, clicks, types and runs commands as a person would. You can watch it live, take the keyboard
and pointer, and hand them back. The desktop sleeps when nobody needs it and keeps its files and
sign-ins.

## The whole feature in code

```ts
// Every read saves a view, and every act names the view it was decided on.
const shop = await assistant.act('computer.browser-open', { url: 'https://tide.example' });
// → { viewID: 'vue_3k9a', tabID: 't2', address, title, text, controls: [{ control: 'E4', … }] }

await assistant.act('computer.browser-fill', {
  viewID,
  control: 'E4',
  value: 'lamp',
  submit: 'E5',
});
await assistant.act('computer.browser-click', { viewID, control: 'E7' });
// → a new view. refused: { kind: 'page-changed' | 'tab-closed' | 'card-held' | … }

await assistant.act('computer.run', { command: 'pdftotext form.pdf -', timeoutSeconds: 60 });
// → { exitCode: 0, stdout, stderr, isStdoutCut: false, isStderrCut: false, seconds: 1.2 }

await assistant.act('computer.hand-over', { reason: 'The bank wants a code from your phone' });

// You, on the Computer page.
await you.act('computer.watch', {}); // opened as a live connection
await you.act('computer.take-over', { connectionID });
await you.act('computer.hand-back', {});
```

```ts
const kit = defineFeature<ComputerTables>()({
  name: 'computer',
  subjects: {
    desktop: { shortIDPrefix: 'dsk', neverForgotten: true },
    view: { shortIDPrefix: 'vue' },
  },
  migrations: COMPUTER_MIGRATIONS,
  uses: {
    desktop: sandboxes.persistent({
      name: 'desktop',
      image: options.image,
      limits: options.limits,
      network: 'public',
      tunnels: 'browser', // the one account whose pages are encrypted
      idleMs: 30 * 60_000,
      carryOver: copyDisk, // the profile and the files, without the browser's caches
    }),
    files: files.use(),
    messages: threads.messages.use({/* handedBack, watchOpened, watchClosed, askLapsed */}),
    timers: timers.use({ onDue: endWhenDue }), // an idle take-over, an ask that lapses
  },
});

export interface ComputerOptions {
  readonly image: string;
  readonly limits: SandboxLimits;

  // What a typed text or an address must not hold, and what the browser may let out of a page.
  readonly scanText: (text: string, options?: ScanOptions) => string | null;
  readonly pageChecks: PageChecks;

  readonly wasTyped: WiredReadPort<[asked: { cause: Cause }, text: string], boolean>; // you typed the address
  readonly solver: ChallengeSolver | null; // null hands every challenge over to you
  readonly locale?: string; // the language that sites see
  readonly timeZone: () => string;
  readonly handBackAfterMs?: number; // 30 minutes with no input
  readonly handOverLapsesAfterMs?: number; // 1 hour
}
```

```ts
// The distribution. Leave this out, and nixie has no computer, no vault fills and no wallet.
const computer = createComputer({
  image,
  limits,
  scanText: secretsService.scanText,
  pageChecks: secretsService.unsealing.pageChecks,
  wasTyped: threads.wasTyped,
  solver: settings.solver === null ? null : createSolver(settings.solver),
  timeZone,
});

connections: [computer.watch], // the web server's live connections

// Consent. A card for a click or a fill never offers to allow every click.
neverStanding: ['computer.browser-click', 'computer.browser-fill'],

// Starter rules. Reads are covered by allow-reads.
{ name: 'allow-acting-on-known-sites', ruling: 'allow', effects: ['computer.fetch', 'computer.send'], impact: { destinations: [{ kind: 'host', in: ['@known', '@owner', '@assistant'] }] } },
{ name: 'allow-commands', ruling: 'allow', effects: ['computer.run', 'computer.write-file', 'computer.export-file'] },
{ name: 'allow-computer-care', ruling: 'allow', effects: ['computer.browser-close', 'computer.hand-over', 'computer.cancel-hand-over', 'computer.take-back'] },
// Only with a solver, and with its own site.
{ name: 'allow-solving', ruling: 'allow', effects: ['computer.fetch', 'computer.send'], impact: { destinations: [{ kind: 'host', in: [solver.host] }] } },
```

| Operation, each `computer.…`                                                                       | Who may call it  | Counts as                                                                    |
| -------------------------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------- |
| `browser-open`, `browser-navigate`, `browser-reload`, `browser-download`                           | threads          | `computer.fetch`, a read                                                     |
| `browser-read`, `browser-screenshot`, `browser-scroll`, `screenshot`, `screen-scroll`, `read-file` | threads          | a read                                                                       |
| `browser-click`, `browser-fill`                                                                    | threads          | `computer.fetch` for a plain link, and `computer.send` too for anything else |
| `screen-click`, `screen-type`                                                                      | threads          | `computer.screen-act`                                                        |
| `run`, `write-file`, `export-file`, `browser-close`                                                | threads          | its own name                                                                 |
| `hand-over`, `cancel-hand-over`, `take-back`                                                       | the conversation | its own name                                                                 |
| `watch`, `take-over`, `hand-back`                                                                  | you alone        | its own name                                                                 |

"Threads" means the conversation and the tasks.

## What changes from v1, and why

- **An act names a saved view.** Reading a page saves its address, its controls and its picture, and
  the card and the rules use that copy. v1 read the live page while it prepared the card, and a rule
  can't wait for a browser.
- **A live view opens by running `computer.watch`.** Your rules and your activity then cover it. v1
  used a one-time ticket, which adds nothing to the session's own check.
- **An act asked for while the computer moves to a new image can show its card first.** It then
  waits for the move, or is refused. v1 refused before the card.
- **A failed move runs again after the computer next sleeps, or when nixie starts.** v1 tried again
  at the next call and made the assistant wait for the copy.
- **A rule names the sites that a task may act on,** as one of the task's own rules. v1 read them
  from a list in the task's definition, named `@task`.

Everything else stays as in v1. A builder could overlook these:

- One desktop serves the conversation and every task, and one act runs on it at a time.
- While you hold the computer the assistant can still read it. Its acts wait for you, and so do a
  sign-in and a payment.
- A block on a site also stops the assistant reading it when you opened the page yourself.
- The assistant's screen tools refuse the terminal window and name `computer.run`. The window is
  there for you.
- An address that you typed yourself is opened without the check for the public shapes of keys.
- A solved challenge is never mentioned to the assistant.
- The first result on a new, empty disk says that the disk is new. A disk that moved to a new image
  doesn't.
- Every result of a screen tool names the window in front, with its tab and address, and says
  whether you are watching.
- A scroll says when it reached the end, a command how many seconds it took and which output was
  cut, and a take-back how long you held the computer.

### What shouldn't come along

- **The one-time ticket of the live view,** with its store and its limits.

## Choices only you can make

- **Does following a plain link count as reading?** Opening an address never asks, and clicking a
  link to the same address asks on a site you haven't marked as known, as in v1. My pick is that it
  counts as reading, because both load the same page. The cost is that a link which changes
  something when it is opened, such as an unsubscribe link, goes through without asking. An opened
  address already does that.

## The detail

### How an act reaches the desktop

A sandbox that can reach every site opens only for an action that may contact any site. A click
names the site it acts on, so it can't open the desktop itself. It uses the opening of the action
that last opened a page or a view, and that action said `contacts: 'any'`:

```ts
const DESKTOP = { type: 'computer.desktop', id: desktopID };
const inTurn = { lane: () => ({ name: DESKTOP, atOnce: 1 }) }; // the vault and the wallet use this lane too

const click = kit.operation({
  description: CLICK_TEXT,
  input: z.object({ viewID: field.id('computer.view'), control: z.string() }),
  output: viewOutput,
  refusal: actRefusal,
  effects: ['computer.fetch', 'computer.send'],
  check: refuseStaleView,
  impact: async (input, tx) => {
    const target = await readTarget(tx, input); // from the saved view

    return {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: target.hosts.map((id) => ({ kind: 'host', id })), // the page's, and a link's
      contacts: [], // the browser sends it. nixie sends nothing of its own
      effects: target.isLink ? ['computer.fetch'] : ['computer.fetch', 'computer.send'],
      uses: [DESKTOP], // so a take-over makes it wait
    };
  },
  describe: describeClick, // the picture, with the control marked as a point
  apply: (tx, input) => tx.send(input),
  send: {
    ...inTurn,
    intent: clickIntent,
    retry: { kind: 'never' },
    whenUnknown: 'fail', // the assistant reads the page to see what happened
    timeLimitMs: 60_000,
    waitMs: 60_000, // so the call answers with the new view
    attempt: async (intent, context) => {
      await using desktop = await openDesktop(context); // below

      const page = await runClick(desktop, intent, context.signal);
      const ruling = await context.checkDestination(page.address); // the page may have moved

      return ruling.kind === 'deny' ? withholdPage(page) : page;
    },
    record: writeView,
  },
});

async function openDesktop(context): Promise<OpenSandbox> {
  // The newest finished action of this feature that said contacts: 'any' and that nobody forgot.
  const action = await context.read(readLastOpening);

  if (action === null) throw new SendRefusedError('no page is open. Open one first');

  const desktop = await kit.uses.desktop.open('main', {
    action,
    signal: context.signal, // ends with this attempt, never with that action
    whenMoving: 'refuse',
  });

  if (desktop === null) throw new SendRefusedError('the computer is moving to a new version');

  await clearNotedSites(desktop, context.signal); // after a forget in the vault

  return desktop;
}
```

| The action                                             | `destinations`                | `contacts` | Opens the desktop with |
| ------------------------------------------------------ | ----------------------------- | ---------- | ---------------------- |
| opens, navigates to or downloads from an address       | its host                      | `'any'`    | its own attempt        |
| runs a command, or reads, writes or exports a file     | none                          | `'any'`    | its own attempt        |
| watches or takes over                                  | none                          | `'any'`    | itself                 |
| reads, pictures, scrolls, clicks or fills an open page | the page's host, and a link's | `[]`       | the last opening       |
| acts on or pictures the whole screen                   | the host of the page in front | `[]`       | the last opening       |

- A page can load parts from any site, so opening one says `'any'`. The card says that too. A rule
  that denies a host still stops an address there, because the host is a destination.
- Forgetting the conversation that opened a page takes its opening away. When none is left, the
  assistant opens the page again.
- While a restored copy of nixie is held, no opening counts and the desktop stays asleep.

### The browser

| Operation            | Input                                    | What to know                                                                                                |
| -------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `browser-open`       | `url`                                    | Opens a new tab, 5 at most. Refuses an address that holds a secret                                          |
| `browser-navigate`   | `tabID`, `url`                           | The same, in an open tab                                                                                    |
| `browser-reload`     | `tabID`                                  | Never asks                                                                                                  |
| `browser-read`       | `tabID`, `as: 'text' or 'controls'`      | Saves a view                                                                                                |
| `browser-screenshot` | `tabID`, `control?`                      | Saves a view. Refused while a filled card or a locked password is on the page, with that reason             |
| `browser-scroll`     | `tabID`, `to: 'up', 'down' or a control` | Saves a view                                                                                                |
| `browser-close`      | `tabID`                                  |                                                                                                             |
| `browser-download`   | `viewID`, `control`                      | Saves the file in the desktop's folder, 25 MiB at most. The result gives its path                           |
| `browser-click`      | `viewID`, `control`                      | A link is plain when its address is in the page and no script handles it                                    |
| `browser-fill`       | `viewID`, `control`, `value`, `submit?`  | One field. Refuses a value that holds a secret, and names `vault.sign-in` when the control takes a password |

- Each of them answers with the page that follows. A long page says that it was cut.
- An act is refused with `page-changed` when the tab left the page of its view, or when the control
  is gone or reads differently. The refusal comes with a new view.
- `tab-closed` says why the tab went: it was closed, the computer slept, or the browser restarted.
- nixie judges the page's address again after each read and act. It keeps the text and the picture
  of a denied site from the assistant, and names the rule.

### The screen

The desktop is 1280 by 800. `screenshot` saves a view of the whole screen, and the other three name
it.

| Operation       | Input                          | What to know                                              |
| --------------- | ------------------------------ | --------------------------------------------------------- |
| `screen-click`  | `viewID`, `x`, `y`, `button?`  | The card shows the picture with the point marked          |
| `screen-type`   | `viewID`, and `text` or `keys` | Up to 1,000 characters, or one key press such as `ctrl+s` |
| `screen-scroll` | `viewID`, `x`, `y`, `by`       | 50 steps at most, up or down                              |

They are refused with `screen-changed` when another window or page is in front, and with `use-run`
in the terminal. A click or a key press into the address bar gets `use-browser-open`, so an address
is always judged as one. When a page of a denied site is in front, a screenshot is refused and says
so.

### Commands and files

| Operation     | Input                        | What to know                                                                                    |
| ------------- | ---------------------------- | ----------------------------------------------------------------------------------------------- |
| `run`         | `command`, `timeoutSeconds?` | 1 to 300 seconds, 60 when left out. Gives 64 KiB of each output. A rule can pin its first words |
| `read-file`   | `path`, `part?`              | Text in parts, or a picture. Refuses other files with `not-text`                                |
| `write-file`  | `path`, `text`               | Replaces the file. The card shows the text                                                      |
| `export-file` | `path`                       | Gives a `fileID` that the assistant can send you, 25 MiB at most                                |

A command you approve can read files that changed while its card was open. So each download, write,
command and take-over appends `computer.files-changed`. A command or an export is refused with
`files-changed` when one of those is newer than its ask. It checks in `apply` and again as the
attempt starts, and an act that never waited for you skips it.

### Challenges

When a page asks for proof of a person, nixie sends the challenge to the solver before the result
goes back. The attempt asks `context.checkDestination` for the solver's site, which the
`allow-solving` rule covers, and an allow opens the network to that one site. The solver is an
adapter behind this port. It reads its key from a secret that the deployment mounts:

```ts
interface ChallengeSolver {
  readonly host: string;
  readonly solve: (challenge: Challenge, context: AttemptContext) => Promise<string | null>;
}
```

With no answer, or no solver, the result says that the page wants a person, and names
`computer.hand-over`. The solver's prepaid balance is the only limit on what it costs.

### Watching and taking over

```ts
const watch: LiveConnection = {
  operation: 'computer.watch', // contacts: 'any', and its result names its own action
  open: (value, socket) => startWatch(parseWatch(value), socket), // open('main', { action, whenMoving: 'refuse' })
};

const takeOver = kit.operation({
  // It uses no desktop in its impact, so its own hold doesn't stop it.
  apply: async (tx, input) => {
    await tx.hold(DESKTOP, 'computer.taken-over'); // from here no new act starts

    return tx.send({ connectionID: input.connectionID });
  },
  send: {
    ...inTurn, // so its turn comes when the act under way has ended
    startBeforeMs: (_intent, times) => times.queuedAtMs + TAKE_OVER_WAIT_MS,
    attempt: giveControl,
    retry: { kind: 'never' },
    whenUnknown: 'fail',
    runsWhileHeld: true, // you can take over during a pause
    record: writeTakenOver, // too late or failed: tx.release(DESKTOP, 'computer.taken-over')
  },
  // …
});
```

- **A take-over** belongs to one open page of yours. Another page is told that somebody holds the
  computer, and can watch.
- **A hand-back** is a send too. It reads the open tabs, the window in front and the terminal's
  text. Its `record` releases the hold, however the send ended.
- **It ends by itself** after 30 minutes with no input, or when nixie restarts. The assistant can
  end it with `take-back`.
- **An ask to take over** lapses after an hour. Your taking over answers it, and the assistant can
  withdraw it.
- **The assistant hears** when a watch opens or closes, when you take over, and what is open when
  you hand back: the sites you visited, the tabs, the window in front and whether the browser
  restarted. A message goes to the thread that asked, and otherwise to the conversation. It never
  hears what you typed.

### Staying awake

The desktop sleeps 30 minutes after its last use. Sleep closes the tabs and keeps the sign-ins.

```ts
kit.worker({
  name: 'stay-awake',
  everyMs: 60_000,
  runsWhileHeld: true,
  work: async ({ read }) => {
    const cards = await read((tx) => tx.readOpenQuestions({ uses: DESKTOP })); // 72 hours at most
    const live = await read(readWatchAndTakeOver);

    await keepOpenWhile({ cards, live }); // with the last opening, whenMoving: 'refuse'
  },
});
```

### What other features get

The distribution hands these to the vault and the wallet. Neither of them imports the computer.

```ts
interface BrowserView {
  readonly tab: BrowserTab; // the tab, and the page it showed
  readonly origin: string; // 'https://shop.example'
  readonly host: string;
  readonly desktop: SubjectRef; // for uses and the lane
  readonly picture: FileRef | null;

  // Each field a password or a card could go in, picked by the guest. The assistant picks none.
  readonly fields: readonly {
    readonly control: string;
    readonly role: FieldRole | null; // 'username', 'new-password', 'card-number', …
    readonly origin: string; // of the frame that holds it
    readonly depth: number; // 0 in the page, 1 in a frame directly in it
    readonly postsTo: string | null;
    readonly skipped: string | null; // why it takes no role
  }[];
  readonly total: { control: string; text: string; amount: string; currency: string | null } | null;
}

interface Landing {
  readonly origin: string;
  readonly address: string; // without what follows a ? or a #, where a form can put a password
  readonly hasMoved: boolean;
  readonly hasPasswordField: boolean;
  readonly hasCardField: boolean;
  readonly bankCheck: 'none' | 'passed' | 'timeout';
}

computer.readView; // WiredReadPort<[viewID], BrowserView | null>
// Each of the next three opens the desktop as a click does, with its caller's signal.
computer.fillPage; // FillPage, which secrets calls
computer.readLanding; // (tab, signal) => Promise<Landing>. Waits out a bank's check, 5 minutes at most
computer.savePage; // (tab, signal) => Promise<Uint8Array>, scrubbed, for a fill that failed
computer.clearSite; // WiredPort<[origins], void>. Notes the sites, which the next opening of any kind clears
computer.readIsActing; // for the places page, which takes no change while the assistant acts
computer.waiting; // the open ask to take over, for notifications
```

`readLanding` gives no text, so a page that repeats a locked password hands the caller nothing. The
text of the page comes from the fill's report, which secrets has scrubbed.

The worker `clear-sites` clears the noted sites at once, through the last opening, and tries again
until it has. Any opening of the desktop does it first, so nobody meets a forgotten sign-in.

### Events, files and tables

| Event                                                         | Clear                                    | Sealed                                  |
| ------------------------------------------------------------- | ---------------------------------------- | --------------------------------------- |
| `computer.viewed`, on the view                                | the tab, the action that opened it       | the address, title, controls and fields |
| `computer.opened`, on the desktop                             | the action, whether the disk is new      | nothing                                 |
| `computer.files-changed`, on the desktop                      | nothing                                  | nothing                                 |
| `computer.taken-over`, `computer.handed-back`, on the desktop | the connection, how it ended             | the sites and tabs                      |
| `computer.asked`, `computer.ask-ended`, on the desktop        | the thread, when it lapses, how it ended | the reason                              |

- The tables are `computer_views`, `computer_openings`, `computer_sites_to_clear` and
  `computer_control`, which holds the take-over and the open ask.
- A view's text and picture are files that copy the view, so forgetting the view erases both. The
  desktop's own files stay: you delete those on the desktop.
- nixie never stores a key press or a frame of the live view.
- Page text, titles and window names are `field.outsideText()`.

### The Computer page

- It shows the live screen and one line that says what is happening: connecting, waking, watching,
  moving, ended, failed, or that nixie has no computer.
- **Take over**, **Hand back** and **Watch again** are the buttons. A link or a refresh only
  watches.
- While you hold the computer you can paste up to 2,000 characters. When the browser refuses the
  clipboard, a button copies what you copied on the desktop.
- While the computer moves, the page tries again every 2 seconds. It stops when the desktop shows,
  when nixie refuses the watch, or when the session locks or ends.
- An ask to take over shows as a banner on every page of nixie, with the reason and a Take over
  button that takes over once. It goes when the ask ends.

### The guest

- **Accounts.** The browser, the screen and the terminal run under three accounts. The terminal's
  can't read the browser's profile, reach the display or reach `GUEST_TUNNEL_PORT`. The browser's
  account uses that port, and every other account uses `GUEST_PROXY_PORT`.
- **Scanning.** Before the browser's driver sends an encrypted request, it posts the `url`,
  `headers` and `body` to `/scan` on its own proxy, and sends only on a `200` whose `rule` is null.
  - It scans the request as the site will get it: after the cookies are added, and again for each
    redirect, each retry after a sign-in and the first request of a new tab.
  - It blocks a request it can't read whole, a WebSocket, a service worker, and a form that posts to
    another origin.
- **Typed secrets.** The driver asks `pageChecks` before it lets a request out of a page that holds
  one, and before a click, a download or a picture.
- **Sleep.** The sandbox host can put the desktop to sleep with the guest still running, and then
  closes the guest's connection. The guest ends on a hangup and at the end of its input. It handles
  the hangup itself before the display starts, because Playwright catches it while Chromium is open.
  It stops Xvfb first, because Xvfb never ends on a hangup.
- **Start.** A new guest ends any earlier guest and every process of the three accounts before it
  starts the display.

### When something arrives in the middle

| Arrives                     | What happens                                                                                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a forget of a view          | The page stays open. An act that names the view is refused, and the assistant reads the page again                                                                     |
| a pause                     | An act under way ends, and queued ones wait. You can still watch, take over and hand back                                                                              |
| a restart of nixie          | The desktop sleeps, so the tabs close. A take-over ends and the assistant hears of it. A click that was out ends as failed, and says that it may have happened         |
| a silent guest              | The time limit ends the act the same way                                                                                                                               |
| a move to a new image       | An act on an open page is refused at once, because the move closed the page. An open, a command and a write wait and go by themselves, for as many tries as a send has |
| you take over during an act | The act ends first. When it outlasts the wait, the take-over is refused and says so                                                                                    |
| the same act twice          | The second finds that the page changed                                                                                                                                 |

## How it's built

The sandbox service, the proxies, the tunnel, the live connection and the page checks are built. The
feature, its guest and its page aren't. The [vault](vault.md) and the [wallet](wallet.md) wait for
the ports.

1. The guest: carry the browser, the screen and the accounts over from `guests/computer`, with the
   scan of each encrypted request.
2. Open, read, picture, click and fill, with saved views and `openDesktop`.
3. Commands and files, then the screen.
4. Watching, taking over and handing back, with the page and the banner.
5. The solver, behind its port.
6. The ports for the vault and the wallet.

These v1 tests come across under their titles:

- `modules/connectors/src/computer/`: `build-computer-tools.test.ts`, `pick-click-reach.test.ts`,
  `ready-sandbox.heavy.test.ts` and the tests in `takeover/`, `handover/` and `watch/`
- the tests in `guests/computer/src/`
- `apps/web/src/components/computer-view.heavy.test.tsx`
- `apps/server/e2e/runtime-computer-browser.test.ts` and `journey-computer-handover.browser.test.ts`

These are new, on a real sandbox:

- The guest exits when the sandbox sleeps with Chromium open, and a new one starts beside an earlier
  guest that is still running.
- The terminal's account can't reach `GUEST_TUNNEL_PORT`.
- A site that records what arrives gets exactly what was scanned, also after a redirect. When the
  scan refuses the redirect, the site never gets it.
- A click on a site you marked as known goes without asking, under a rule that lists hosts. After
  you forget the conversation that opened the page, the next click is refused.

`bun verify` proves it with the `use-computer` journeys for the browser, two tabs, the screen and
the shell, and with a take-over and a hand-back on the page.
