# The assistant's computer

The assistant has one desktop that lasts: a browser, a terminal and a folder of files. It opens
sites, clicks, types and runs commands as a person would. You can watch it live, take the keyboard
and pointer, and hand them back. The desktop sleeps when nobody needs it and keeps its files and
sign-ins.

## The whole feature in code

```ts
// Every read saves a view, and every act names the view it was decided on.
const shop = await assistant.act('computer.browser-open', { url: 'https://tide.example' });
// → { viewID: 'vue_3k9a', tabID: 't2', address, title, text: '… [E4 textbox "Search"] …', part, parts }

await assistant.act('computer.browser-fill', {
  viewID,
  control: 'E4',
  value: 'lamp',
  submit: true, // presses Enter in the control
});
await assistant.act('computer.browser-click', { viewID, control: 'E7' });
// → a new view. refused: { kind: 'page-changed' | 'tab-closed' | 'card-held' | … }

await assistant.act('computer.run', { command: 'pdftotext form.pdf -', timeoutSeconds: 60 });
// → { exitCode: 0, hasTimedOut: false, stdout, stderr, seconds: 1.2 }, and isStdoutCut when cut

await assistant.act('computer.hand-over', { reason: 'The bank wants a code from your phone' });

// You, on the Computer page.
await you.act('computer.watch', {}); // opened as a live connection
await you.act('computer.take-over', { connectionID });
await you.act('computer.hand-back', { connectionID });
```

## What changes from v1, and why

- **The desktop starts new.** Nothing of v1's disk comes across, so you sign in to each site again.
  This was asked for.
- **An act names a saved view.** Reading a page saves its address, its controls and its picture, and
  the card and the rules use that copy. The card shows the picture for a screen act, and words for a
  click or a fill. v1 read the live page while it prepared the card, and a rule can't wait for a
  browser. So an act is refused when its control no longer reads as in that copy.
- **A live view opens by running `computer.watch`.** Your rules and your activity then cover it, so
  it needs no one-time ticket as in v1.
- **An act asked for while the computer moves to a new image can show its card first,** and is
  refused once you approve it. v1 refused before the card. In v2 only an attempt may
  [open a sandbox that reaches the network](../../architecture/sandbox-network.md), so nixie learns
  of the move there.
- **A failed move runs again after the computer next sleeps, or when nixie starts.** v1 tried again
  at the next call. In v2 the [sandboxes service](../../architecture/sandboxes.md) moves every
  sandbox, and an open never starts a move.
- **The next part of a long page comes from `computer.browser-read`.** In v1 it comes from web
  fetch, and in v2 no feature calls another.
- **A take-over belongs to one open page of yours,** because it is held by that page's live
  connection. v1 gave it to every page of the browser that took over.
- **The captcha solver has a rule of its own, `allow-solving`,** because your rules judge every site
  that nixie contacts.
- **News that you started or stopped watching comes up to 2 seconds late.** v1 told the assistant at
  once. In v2 a live connection writes nothing itself, so a worker tells it. The news that you
  stopped can come a minute later when another page of yours asked for the live view and never
  opened it.
- **A task acts unasked on the sites in its `places`,** beside those you marked known. Your one yes
  to [the task](tasks.md#your-one-yes) covers its clicks, forms and downloads there. v1 read the
  sites from a list in the task's definition, named `@task`.

Everything else stays as in v1. A builder could overlook these:

- One desktop serves the conversation and every task, and one act runs on it at a time.
- A click on a plain link is a read on any site, so it never asks. Any other control asks on a site
  you haven't marked as known.

- The card for a click or a fill never offers to allow every one, because the control's name means
  something only on that page.
- While you hold the computer, the assistant can look and can't move anything. It can read a page,
  take a picture and read a file. A click, a fill, typing, a command, a sign-in and a payment wait
  for you. Everything else is refused at once with `taken-over`.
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

## The detail

### What it declares and takes

```ts
const kit = defineFeature<ComputerTables>()({
  name: 'computer',
  subjects: {
    desktop: { shortIDPrefix: 'dsk', forget: 'never' },
    view: { shortIDPrefix: 'vue', forget: 'plain' },
    clearing: { shortIDPrefix: 'clr', forget: 'never' }, // nixie forgets it once the site is clear
  },
  migrations: COMPUTER_MIGRATIONS,
  uses: {
    desktop: sandboxes.persistent({
      name: 'desktop',
      image: options.image,
      limits: options.limits,
      network: 'public',
      tunnelAccount: 'browser', // the one account whose pages are encrypted
      idleMs: 3 * 60_000, // the worker stay-awake holds it for longer
      carryOver: copyDisk, // the profile and the files, without the browser's caches
    }),
    files: files.use(),
    messages: threads.messages.use({/* watched, takenOver, handedBack, askLapsed */}),
  },
});

export interface ComputerOptions {
  readonly image: string | null; // null gives no thread these operations, and the page says so
  readonly limits: SandboxLimits;
  readonly clock: Clock; // when the last input of a take-over was
  readonly threadID: string; // hears of the desktop when no other thread asked: the conversation
  readonly ownerName: string; // what the messages about the desktop call you

  // What a typed text or an address must not hold, and what the browser may let out of a page.
  readonly scanText: SecretsService['scanText']; // (text, { shapes }) => { rule } | null
  readonly pageChecks: PageChecks;

  readonly wasTyped: WiredReadPort<[asked: Pick<ActionOrigin, 'cause'>, text: string], boolean>; // you typed the address
  readonly isSiteDenied: WiredReadPort<[site: ShownSite], boolean>; // whether a rule keeps the site from the assistant
  readonly solver: ChallengeSolver | null; // null hands every challenge over to you
  readonly passwordFieldText: string; // the app's sentence for a password field. With a vault, it names vault.sign-in
  readonly locale?: string; // the language that sites see
  readonly timeZone: () => string;
  readonly handBackAfterMs: number;
  readonly handOverLapsesAfterMs: number;
}
```

### How the app joins it

```ts
// The distribution. Leave this out, and nixie has no computer, no vault fills and no wallet.
const computer = createComputer({
  image, // NEW setting NIXIE_COMPUTER_IMAGE, by digest
  limits,
  clock,
  threadID: CONVERSATION_THREAD_ID,
  ownerName: settings.ownerName,
  scanText: secretsService.scanText,
  pageChecks: secretsService.unsealing.pageChecks,
  wasTyped: threads.wasTyped,
  isSiteDenied, // by your rules and your places, for the assistant in that thread
  solver, // the adapter's createCapsolver, or null when captcha_solver is unset
  timeZone,
  locale, // computer_locale, such as en-AU. Unset keeps Chromium's own
  handBackAfterMs, // computer_idle_hand_back_minutes, 30 when left out
  handOverLapsesAfterMs, // computer_handover_expiry_minutes, 60 when left out
});

connections: [computer.watch], // the web server's live connections

// Consent. A card for a click or a fill never offers to allow every one, as in v1. A task's card
// covers them at the sites it names.
neverStanding: ['computer.send'], // the effect that both have. A plain link has only computer.fetch

// Starter rules. Reads are covered by allow-reads.
{ name: 'allow-acting-on-known-sites', ruling: 'allow', effects: ['computer.fetch', 'computer.send', 'computer.screen-act'], impact: { destinations: [{ kind: 'host', in: ['@known', '@owner', '@assistant'] }] } },
{ name: 'allow-commands', ruling: 'allow', effects: ['computer.run', 'computer.write-file', 'computer.export-file'] },
{ name: 'allow-computer-care', ruling: 'allow', effects: ['computer.browser-close', 'computer.hand-over', 'computer.cancel-hand-over', 'computer.take-back'] },
// The one site of the solver's adapter, so the rule also covers a solver that you set later.
{ name: 'allow-solving', ruling: 'allow', effects: ['computer.fetch', 'computer.send'], impact: { destinations: [{ kind: 'host', in: [solver.host] }] } },
```

| Operation, each `computer.…`                                                                       | Who may call it  | Counts as                                                                           |
| -------------------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------- |
| `browser-open`, `browser-navigate`, `browser-reload`, `browser-download`                           | threads          | `computer.fetch`, a read                                                            |
| `browser-read`, `browser-screenshot`, `browser-scroll`, `screenshot`, `screen-scroll`, `read-file` | threads          | a read                                                                              |
| `browser-click`, `browser-fill`                                                                    | threads          | a plain link is `computer.fetch`, a read. Any other control is `computer.send` too  |
| `screen-click`, `screen-type`                                                                      | threads          | `computer.screen-act` in the browser, and `computer.window-act` in any other window |
| `run`, `write-file`, `export-file`, `browser-close`                                                | threads          | its own name                                                                        |
| `hand-over`, `cancel-hand-over`, `take-back`                                                       | the conversation | its own name                                                                        |
| `watch`, `take-over`, `hand-back`                                                                  | you alone        | its own name                                                                        |
| `read`, who holds the desktop and the open ask, for the page and the banner                        | you alone        | a read                                                                              |

"Threads" means the conversation and the tasks. No starter rule covers `computer.window-act`, so an
act on another window asks, as in v1.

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
  recordsUse: ['computer.viewed', 'computer.opened', 'computer.files-changed'], // what a read here may append
  check: refuseStaleView,
  impact: async (input, tx) => {
    const target = await readTarget(tx, input); // from the saved view

    return {
      changesData: !target.isLink, // a plain link is a read
      undoable: false,
      widensAccess: false,
      destinations: target.hosts.map((id) => ({ kind: 'host', id })), // the page's, and a link's
      contacts: [], // the browser sends it. nixie sends nothing of its own
      effects: target.isLink ? ['computer.fetch'] : ['computer.fetch', 'computer.send'],
      uses: [DESKTOP], // so a take-over makes it wait
      price: solver === null ? 0 : null, // unknown once a captcha solver is set, which bills nixie
    };
  },
  describe: describeClick, // the site, the control and the tab, in words
  apply: (tx, input) => tx.send(input),
  send: {
    ...inTurn,
    intent: clickIntent,
    retry: { kind: 'never' },
    tries: () => 1, // a refusal reaches the assistant at once, as in v1. Each act here has it
    whenUnknown: 'fail', // the assistant reads the page to see what happened
    timeLimitMs: limitMs, // a minute, and 60 s more when a captcha solver is set
    waitMs: limitMs + 10_000, // past the limit, so the call answers with the new view or that none came
    attempt: async (intent, context) => {
      const opening = await context.read(readLastOpening);
      await using desktop = await openDesktop(opening, context.signal); // below

      const page = await runClick(desktop, intent, context.signal);
      const ruling = await context.checkDestination(page.address); // the page may have moved

      return ruling.kind === 'deny' ? withholdPage(page) : page;
    },
    record: writeView,
  },
});

// opening: the 20 newest finished actions of this feature that said contacts: 'any', with the sites
// still to clear. An action can't open the desktop once its thread is forgotten, or the view it
// answered with. The next newest is tried then, so a forgotten page doesn't lock the others.
async function openDesktop(opening: DesktopOpening | null, signal): Promise<OpenSandbox> {
  if (opening === null) {
    throw new SendRefusedError('no page is open. Open one first', { changed: 'nothing' });
  }

  // kit.uses.desktop.open('main', { action, … }) for each, until one may
  const desktop = await openWithNewest(opening.actionIDs, {
    signal, // ends with this attempt, never with that action
    whenMoving: 'refuse',
  });

  if (desktop === null) {
    throw new SendRefusedError('the computer is moving to a new version', { changed: 'nothing' });
  }

  await clearSites(desktop, opening.facts.origins, signal); // after a forget in the vault

  return desktop;
}
```

| The action                                             | `destinations`                | `contacts` | Opens the desktop with                               |
| ------------------------------------------------------ | ----------------------------- | ---------- | ---------------------------------------------------- |
| opens or navigates to an address                       | its host                      | `'any'`    | its own attempt                                      |
| downloads through a control of an open page            | the page's host, and a link's | `'any'`    | its own attempt                                      |
| runs a command, or reads, writes or exports a file     | none                          | `'any'`    | its own attempt                                      |
| watches                                                | none                          | `'any'`    | itself                                               |
| takes over                                             | none                          | `'any'`    | the watch, open already                              |
| hands or takes back                                    | none                          | `'any'`    | the watch, or the last opening once the page is gone |
| reads, pictures, scrolls, clicks or fills an open page | the page's host, and a link's | `[]`       | the last opening                                     |
| reloads an open page                                   | the page's host               | `[]`       | the last opening                                     |
| closes a tab                                           | none                          | `[]`       | the last opening                                     |
| acts on or pictures the whole screen                   | the host of the page in front | `[]`       | the last opening                                     |

- The desktop's own program, the guest, outlives the act that started it. The sandboxes service
  stops what an opening started once that opening closes, so the first act starts the guest as a
  process of its own, and each opening talks to it through a small program and a socket in the
  sandbox. The socket belongs to the guest's own account, so the browser, the screen and the
  terminal can't reach it. The answer to the first message names the guest. A tab belongs to one
  guest, so a tab of an earlier one is closed.
- A page can load parts from any site, so opening one says `'any'`. The card says that too. A rule
  that denies a host still stops an address there, because the host is a destination.
- Forgetting the conversation that opened a page takes its opening away, and so does forgetting the
  view that the action answered with. When none is left, the assistant opens a page again. The
  network of a sandbox belongs to [a named action](../../architecture/sandbox-network.md), so it
  ends with that action.
- While a restored copy of nixie is held, no opening counts and the desktop stays asleep.
- While a captcha solver is set, each act that answers with a page has `price: null`, for unknown.
  The solver bills for an answer, and nixie doesn't know how much. Every other send has `price: 0`.
- Every operation that waits or is refused while you hold the computer has `uses: [DESKTOP]`, and
  every other send, a hand-back too, has `uses: []`. The refused ones look at the take-over in
  `check`: `browser-open`, `browser-navigate`, `browser-reload`, `browser-close`,
  `browser-download`, `browser-scroll`, `screen-scroll`, `write-file` and `export-file`.

### The browser

| Operation            | Input                                                    | What to know                                                                                                                                                                                                                        |
| -------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `browser-open`       | `url`                                                    | Opens a new tab, 5 at most. Refuses an address that holds a secret                                                                                                                                                                  |
| `browser-navigate`   | `tabID`, `url`                                           | The same, in an open tab                                                                                                                                                                                                            |
| `browser-reload`     | `tabID`                                                  | Never asks                                                                                                                                                                                                                          |
| `browser-read`       | `tabID`, `as: 'text' or 'controls'`, or `viewID`, `part` | Saves a view, or gives another part of one that is saved                                                                                                                                                                            |
| `browser-screenshot` | `tabID`, `control?`                                      | Saves a view. Refused while a filled card or a locked password is on the page, with that reason                                                                                                                                     |
| `browser-scroll`     | `tabID`, `to: 'up', 'down' or a control`                 | Saves a view with its picture, and returns no words of the page                                                                                                                                                                     |
| `browser-close`      | `tabID`                                                  |                                                                                                                                                                                                                                     |
| `browser-download`   | `viewID`, `control`                                      | Saves the file in the desktop's folder, 25 MiB at most, and replaces an earlier download of the same name. The result gives its path. A read                                                                                        |
| `browser-click`      | `viewID`, `control`                                      | A plain link has a web address and no `onclick`. nixie opens the address itself, so no script of the page sees a click                                                                                                              |
| `browser-fill`       | `viewID`, `control`, `value`, `submit?: true`            | One field, with a value of any length. An empty value clears it, and `submit` presses Enter in it. Refuses a value that holds a secret, and a control that takes a password with `password-field` and the app's `passwordFieldText` |

- The words mark each control in its place, as in v1, such as `[E4 textbox "Search"]`, and
  `as: 'text'` leaves the marks out. When the page's own words, or a control's name or value, hold
  `[E` and a digit, nixie puts a space after the bracket.
- nixie counts the names of tabs from `t1` each time it starts, and uses no name twice before the
  next start. A view names its guest too, so an act on an old view never lands in a new tab.
- Each of them answers with the page that follows and its HTTP `status`, apart from a scroll, a
  screenshot and a close. The view keeps the whole text, and a long one comes in parts: the result
  has `part` and `parts`, and `browser-read` gives the next.
- When a site's bot protection answers in place of the page, `blocked` says why, and that trying
  again won't help.
- An act is refused with `page-changed` when the tab left the page of its view, or when the control
  is gone or reads differently. The assistant then reads the page again.
- A click or a `submit` that would send a form to another origin is refused as `posts-elsewhere`,
  and nothing is pressed. A page may still send such a form by itself. A fill for the vault or the
  wallet checks where the form and its button send before it types, and again before it presses. A
  password goes to the page's own site alone, and a card to the shop or to the frame that holds its
  field.
- `tab-closed` gives the possible causes: a closed tab, a sleep, or a restart of the browser.
- nixie judges the page's address again after each read and act. It keeps the text and the picture
  of a denied site from the assistant, and names the rule. It also closes a tab that `browser-open`
  opened for the page.
- nixie judges the address of each frame too, at any depth. It leaves out the words and the controls
  of a denied frame, and the picture of the page. `leftOut` says so and names the rule, and the rest
  of the page stays readable.
- nixie judges a page or a frame with no web address, such as a blank one, by the site it came from.
- nixie judges the site that a download came from after its redirects. It removes a file from a
  denied site, and refuses with `site-denied`. A download that fails leaves an earlier file of its
  name as it was.
- When a page can't be opened, the refusal gives the browser's own name for the error, such as
  `net::ERR_NAME_NOT_RESOLVED`, or the time limit that passed. It leaves out the rest of the
  browser's message, which can hold the address and a login in it.

### The screen

The desktop is 1280 by 800. `screenshot` saves a view of the whole screen, and the other three name
it.

| Operation       | Input                          | What to know                                                              |
| --------------- | ------------------------------ | ------------------------------------------------------------------------- |
| `screen-click`  | `viewID`, `x`, `y`, `button?`  | The card shows the picture with the point marked, and names a right click |
| `screen-type`   | `viewID`, and `text` or `keys` | Up to 1,000 characters, or one key press such as `ctrl+s`                 |
| `screen-scroll` | `viewID`, `x`, `y`, `by`       | 50 steps at most, up or down                                              |

They are refused with `screen-changed` when another window or page is in front, or when you held the
computer after the view was saved, and with `use-run` in the terminal. A click on the tabs or the
address bar, and a key press that reaches them, such as `ctrl+l`, get `use-browser-open`, so an
address is always judged as one. So does an act on a browser window that shows no tab, such as a
popup. A key that the desktop doesn't know gets `unknown-keys`. The saved view shows all but
`screen-changed`, so nixie refuses the others before any card. The rule that a card offers for a
click or typing holds for both on that site, so `viewID`, the point and the text have `pins: 'any'`.

A screenshot is refused, and names the rule, when a window on the screen shows a page or a frame of
a denied site, or when a tab of the browser is on one, because the window shows its title. The guest
gives no picture when it can't tell which page a browser window shows, such as when the page is too
busy to answer within 3 seconds. It gives none of the browser's own pages either, such as its
history, which can name any site.

Text, plain keys and each chord with Enter go to the page itself, so none lands in the address bar.
Any other chord with ctrl, alt or a function key goes through the display, where the browser hears
it too.

### Commands and files

| Operation     | Input                        | What to know                                                                                                                                       |
| ------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run`         | `command`, `timeoutSeconds?` | 1 to 300 seconds, 60 when left out. Gives 64 KiB of each output. A rule can pin its first words                                                    |
| `read-file`   | `path`, `part?`              | Text in parts. Refuses other files, pictures too, with `not-text`, which names `export-file`                                                       |
| `write-file`  | `path`, `text`               | Replaces the file, and gives its size in bytes. The card shows the text                                                                            |
| `export-file` | `path`                       | Gives a `fileID` that the assistant can send you, 25 MiB at most. A PNG, JPEG, GIF or WebP is known by its bytes, and any other file by its ending |

A command you approve can read files that changed while its card was open. So each download, write
and command appends `computer.files-changed`, and a take-over and a hand-back count as one too. A
command is refused with `files-changed` when one of those is newer than its ask. A command refused
for this never ran, so it appends no change of its own. Each command checks this as its attempt
starts, also one that never waited for you. An export doesn't check.

A command reads no start-up file, because an earlier command could have written one, and no card
would show what it adds. The terminal window starts a login shell, which reads them. When the disk
is full, a written file and a download are refused with `disk-full`.

When a command or a page takes too much memory, the kernel of the sandbox stops a process. The guest
reads the count of such stops before and after each act. When it rose, the act is refused with
`out-of-memory`, which says that a tab may be closed and that the files are kept. A take-over, a
hand-back and the guest's end go on anyway.

### Challenges

When a page asks for proof of a person, nixie sends the challenge to the solver before the result
goes back. The attempt asks `context.checkDestination` for the solver's site, which the
`allow-solving` rule covers, and an allow opens the network to that one site. The solver is an
adapter behind this port. `captcha_solver` in the [settings file](deployment.md) names the service,
and `capsolver` is the only one it takes. `captcha_solver_key_path` is the mounted file that holds
its key. nixie refuses to start with one of the two settings and not the other.

A solve changes the tab, so nixie sends no challenge while you hold the computer. It looks at the
take-over again before it puts the answer in the page. When you took over meanwhile, it drops the
answer and leaves the tab to you. After an answer it reads the page again.

```ts
interface Challenge {
  readonly family: string; // the kind of widget
  readonly siteKey: string;
  readonly origin: string; // of the page, never its whole address
}

interface ChallengeSolver {
  readonly host: string;
  readonly solve: (challenge: Challenge, context: AttemptContext) => Promise<Solution>; // 60 seconds at most
}

type Solution =
  | { readonly kind: 'solved'; readonly token: string }
  | { readonly kind: 'unsupported' | 'failed' | 'timeout' | 'balance' };
```

When the challenge stays, the result says that the page wants a person, and names
`computer.hand-over`. It also says why, in v1's words: no solver is set, the kind can't be solved,
the solve failed or took too long, or the solver's balance is out, so top it up. It also says when a
rule denies the solver. The solver's prepaid balance is the only limit on what it costs.

### Watching and taking over

```ts
const watch: LiveConnection = {
  operation: 'computer.watch', // contacts: 'any', and its result names its own action
  open: (value, socket) => startWatch(parseWatch(value), socket), // open('main', { action, whenMoving: 'refuse' })
};

const takeOver = kit.operation({
  // Its impact has uses: [] and price: 0. It leaves the desktop out, so its own hold doesn't stop it.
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
- **It ends by itself** after 30 minutes with no input, or the minutes you set, or when nixie
  restarts. The worker `stay-awake` ends the first kind, and tells the assistant the same as a
  hand-back does. It leaves out the text of a web page in front, whatever its site, because you
  didn't hand that page back. After a restart the desktop has slept, so there is nothing to read.
  The assistant can end it with `take-back`.
- **A reload or a closed page** leaves the take-over for a minute, in which any page of yours can
  take over again. That page goes on with the same take-over, and the assistant hears nothing new.
  After the minute the take-over ends by itself.
- **An ask to take over** lapses after an hour, which the same worker sees to. Your taking over
  answers it, and the assistant can withdraw it.
- **The assistant hears** when you start and stop watching, when you take over, and what is open
  when you hand back. The worker `tell-watching` looks every 2 seconds for a watch that opened or
  closed. After a hand-back it waits 2 seconds more, because the page then opens its watch again.
  After a reload the worker tells of no stop while the page is still opening the live view it asked
  for. A hand-back tells the sites you visited, the tabs, the window in front with up to 4,000
  characters of its text, and whether the browser restarted. A message goes to the thread that
  asked, and otherwise to the conversation. The message never holds your key presses or what is in a
  field. It says "a site that a rule denies" in place of a denied site's name, and leaves out the
  words of the window in front when its page or a frame in it is denied.
- **A hand-back, an ask that lapsed, and the start or the end of a watch each start a turn,** as in
  v1. Their messages show as `computer`. Your taking over starts none. It shows as `events`, and the
  assistant reads it with its next message.

### Staying awake

The desktop sleeps 30 minutes after its last use, and an act that is still out counts as use. Sleep
closes the tabs and keeps the sign-ins.

A sandbox host puts a sandbox to sleep after about a minute with no command from outside, whatever
runs in it. So the worker holds the desktop open, with a connection to the guest, from the commit of
each act until those 30 minutes are over. It lets go at once when you forget the conversation behind
the last opening, so that conversation's pages don't stay open. Then it tells the guest to end,
which closes the browser in order, and lets the desktop go. `idleMs` covers the moment between the
end of an act and the worker's round.

```ts
kit.worker({
  name: 'stay-awake',
  everyMs: 60_000,
  runsWhileHeld: true,
  wakesOn: {
    kinds: ['computer.opened', 'computer.viewed', 'computer.taken-over', 'computer.asked'],
    forgets: true, // so a forget of the last opening's conversation lets the desktop go at once
  },
  work: async ({ read }) => {
    const cards = await read((tx) => tx.readOpenQuestions({ uses: DESKTOP })); // until each lapses, after 3 days by default
    const live = await read(readLiveUse); // a watch, a take-over or an open ask

    // With the last opening, whenMoving: 'refuse', and a connection to the guest.
    await keepOpenWhile({ cards, live, usedWithinMs: 30 * 60_000 });
  },
});
```

### What other features get

The distribution hands these to the vault and the wallet. Neither of them imports the computer.

```ts
interface BrowserView {
  readonly tab: string; // names the tab and the page it showed, as the guest does: 't2.7'
  readonly guest: string; // a tab belongs to one guest, so a later one types nothing
  readonly opening: DesktopOpening | null; // as it stands when the view is read
  readonly origin: string; // 'https://shop.example'
  readonly host: string;
  readonly desktop: SubjectRef; // for uses and the lane
  readonly picture: FileRef | null;

  // Each control, so a card can mark the one that an act presses, and a fill stays in its form.
  readonly controls: readonly {
    control: string;
    depth: number; // as for a field
    form: number; // the place of its form in that page or frame, or -1 in none
    point: { x: number; y: number } | null; // null out of view
  }[];

  // Each field a password or a card could go in, picked by the guest. The assistant picks none.
  readonly fields: readonly {
    readonly control: string;
    readonly role: FieldRole | null; // 'username', 'new-password', 'card-number', …
    readonly origin: string; // of the frame that holds it
    readonly depth: number; // 0 in the page, 1 in a frame directly in it
    readonly postsTo: string | null;
    readonly form: number; // as for a control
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
// The caller reads the view in its attempt, and hands it on. Each of the next three opens the desktop
// with view.opening, and touches only view.tab.
computer.fillPage; // (fill: OpenedFill, view) => Promise<FillReport>
// Waits out a bank's check, 5 minutes at most. A frame of any other site that shows over the page counts
// as one, so paymentOrigins has the frames where the card was typed, which don't
computer.readLanding; // (view, { paymentOrigins, signal }) => Promise<Landing>
computer.readPageCopy; // (view, signal) => Promise<Uint8Array>, scrubbed, for a fill that failed
computer.clearSite; // WiredPort<[origins], void>. Notes the sites, which the next opening of any kind clears
computer.readIsActing; // for the places page, which takes no change while the assistant acts
computer.waiting; // the open ask to take over, for notifications: an alert, with wakesOn: ['computer.desktop']
```

`readLanding` gives no text, so a page that repeats a locked password hands the caller nothing. The
text of the page comes from the fill's report, which secrets has scrubbed.

The worker `clear-sites` clears the noted sites at once, through the last opening, and tries again
until it has. Any opening of the desktop does it first, so nobody meets a forgotten sign-in.

### Events, files and tables

| Event                                                         | Clear                                    | Sealed                                  |
| ------------------------------------------------------------- | ---------------------------------------- | --------------------------------------- |
| `computer.viewed`, on the view                                | the kind, guest, tab, page and files     | address, title, controls, fields, total |
| `computer.opened`, on the desktop                             | the action, whether the disk is new      | nothing                                 |
| `computer.files-changed`, on the desktop                      | nothing                                  | nothing                                 |
| `computer.taken-over`, `computer.handed-back`, on the desktop | the connection and thread, how it ended  | the hand-back's sites and tabs          |
| `computer.site-noted`, on the clearing                        | nothing                                  | the origins to clear                    |
| `computer.asked`, `computer.ask-ended`, on the desktop        | the thread, when it lapses, how it ended | the reason                              |

- The tables are `computer_views`, `computer_openings`, `computer_sites_to_clear` and
  `computer_control`, which holds the take-over and the open ask.
- A view's text and picture are files that copy the view, saved with `isListed: false`, so the Files
  page leaves them out and forgetting the view erases both. The desktop's own files stay: you delete
  those on the desktop.
- nixie never stores a key press or a frame of the live view.
- Page text, titles and window names are `field.outsideText()`.

### The Computer page

- It shows the live screen and one line that says what is happening: connecting, waking, watching,
  moving, ended, failed, or that nixie has no computer.
- **Take over**, **Hand back** and **Watch again** are the buttons. A link or a refresh only
  watches.
- On a phone, a tap is a click, a long press is a right click, and two fingers scroll.
- While you hold the computer you can paste up to 2,000 characters. The desktop takes plain
  characters only, so the page says when it left some out, such as accented letters.
- What you copy on the desktop goes to your clipboard at once, whether you use the keys or a menu.
  When the browser refuses the clipboard, a button copies it.
- While the computer moves, the page tries again every 2 seconds. It stops when the desktop shows,
  when nixie refuses the watch, or when the session locks or ends.
- An ask to take over shows as a banner on every page of nixie, with the reason and a Take over
  button that takes over once. It goes when the ask ends.

### The guest

- **Accounts.** The browser, the screen and the terminal run under three accounts. The terminal's
  shell and commands can't read the browser's profile, or reach the display or `GUEST_TUNNEL_PORT`.
  The browser's account uses that port, and every other account uses `GUEST_PROXY_PORT`.
- **Scanning.** Before the browser's driver sends an encrypted request, it posts the `url`,
  `headers` and `body` to `/scan` on its own proxy, and sends only on a `200` whose `rule` is null.
  - It scans the request as the site will get it: after the cookies are added, and again for each
    redirect and the first request of a new tab.
  - It lets a value that nixie typed on a page go to the value's own site, and still refuses any
    other secret in the same request.
  - The driver can't hold a WebRTC call or a page that Chromium loads ahead, so the browser turns
    both off.
  - It blocks a request it can't read whole, a WebSocket and a service worker.
  - It lets a page send a form to another origin once the scan and `pageChecks` let the request go,
    because a bank's check of a payment can start that way. v1 sends such a form too.
- **Typed secrets.** [Page fills](../core/page-fills.md) says how a value is typed. The driver asks
  `pageChecks` before it lets a request out of a page that holds one, and before a click, a download
  or a picture.
- **A quiet page.** After the last field is typed, the guest waits until no request of the page is
  under way and its text reads the same twice. It waits 3 seconds at most on each page, apart from
  the time a page takes to load, and 20 seconds in all. Then it checks the page again and presses. A
  checkout works out its total again once the card is typed, and a change at the press cancels it
  for good.
- **Sleep.** nixie tells the guest to end before it lets the desktop sleep. When nixie is gone, the
  last connection closes, and the guest ends by itself 3 minutes later, or at once on a hangup or a
  stop signal. It handles the hangup itself before the display starts, because Playwright catches it
  while Chromium is open. It closes the browser first, so its sign-ins reach the disk, and then
  kills the display, because Xvfb never ends on a hangup.
- **An act that doesn't stop.** Acts run one at a time. A press or typing under way keeps its turn
  until it has ended, so none lands after a take-over. When an act still runs 10 seconds after nixie
  gave it up, the guest ends, and the next connection starts a new one.
- **A move.** nixie ends the old desktop's guest before it copies the profile, so the browser writes
  its sign-ins down and changes nothing during the copy.
- **One nixie.** Each connection names the nixie that opened it. A guest that an earlier nixie
  started, such as one that a sandbox host froze and woke again, ends, and a new one starts.
- **Start.** A new guest ends any earlier guest and every process of the three accounts before it
  starts the display.

### When something arrives in the middle

| Arrives                     | What happens                                                                                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a forget of a view          | The page stays open. An act that names the view is refused, and the assistant reads the page again, or opens it again when no opening is left                  |
| a pause                     | An act under way ends, and queued ones wait. You can still watch, take over and hand back                                                                      |
| a restart of nixie          | The desktop sleeps, so the tabs close. A take-over ends and the assistant hears of it. A click that was out ends as failed, and says that it may have happened |
| a silent guest              | The time limit ends the act the same way                                                                                                                       |
| a move to a new image       | Each act is refused, and says that the computer is moving. The assistant tries again in a few minutes                                                          |
| you take over during an act | The take-over waits for the act to end, up to 130 seconds. When the act outlasts the wait, the take-over fails and says so                                     |
| the same act twice          | The second finds that the page changed                                                                                                                         |

## How it's built

The sandbox service, the proxies, the tunnel, the live connection, the page checks, the feature, its
guest, its page with the banner, and the solver are built. [Notifications](notifications.md) count
the open ask to take over, and the [places](places.md) page asks whether the assistant acts in the
browser. The [vault](vault.md) has [its ports](#what-other-features-get). The step left is to hand
the [wallet](wallet.md) its own.

`computer_locale`, `computer_idle_hand_back_minutes`, `computer_handover_expiry_minutes` and the two
settings of the solver keep v1's meaning, and stand in the [settings file](deployment.md).

These v1 tests come across under their titles:

- `modules/connectors/src/computer/`: `build-computer-tools.test.ts`, `pick-click-reach.test.ts`,
  `ready-sandbox.heavy.test.ts` and the tests in `takeover/`, `handover/` and `watch/`
- the tests in `guests/computer/src/`
- `apps/web/src/components/computer-view.heavy.test.tsx`
- `apps/server/e2e/runtime-computer-browser.test.ts` and `journey-computer-handover.browser.test.ts`

These are new, on a real sandbox:

- A page opened by one act is there for the next, after the first has closed the desktop.
- With no opening left, the guest that lives on reaches no site.
- The accounts of the browser, the screen and the terminal can't connect to the guest's socket.
- The guest ends with Chromium open once nobody is connected, and a new one starts beside an earlier
  guest that is still running.
- The terminal's account can't reach `GUEST_TUNNEL_PORT`.
- A page in which the bank's check starts with a form to another origin, in a frame, gets as far as
  the check. A click on the submit button of such a form is refused.
- A site that records what arrives gets exactly what was scanned, also after a redirect. When the
  scan refuses the redirect, the site never gets it.
- A click on a site you marked as known goes without asking, under a rule that lists hosts. After
  you forget the conversation that opened the page, the next click is refused.

`bun verify` proves it with the journeys of its `computer` feature, for the browser, two tabs, the
screen and the shell, and with a take-over and a hand-back on the page.
