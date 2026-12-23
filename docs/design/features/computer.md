# The assistant's computer

The assistant has one desktop that lasts: a browser, a terminal and a folder of files in a sandbox.
It uses them to do what a person does at a screen. You can watch live, take the keyboard and
pointer, and hand them back.

## Behaviours

| Behaviour in v1                                                                                                                                                                                             | In v2                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| One desktop. Its disk keeps the browser profile and the files when the guest restarts or its image changes                                                                                                  | Kept                                                                                                                  |
| The assistant opens, reads, scrolls, reloads and closes tabs, takes pictures, clicks, fills and downloads                                                                                                   | Kept                                                                                                                  |
| It clicks and types on the whole screen, runs commands, and reads, writes and exports files                                                                                                                 | Kept                                                                                                                  |
| An act that waits for approval names the page and control it was prepared on. nixie refuses it as stale when the page, the window or the file changed                                                       | Kept. The act names a saved view, so the approval card shows what the assistant saw                                   |
| A plain link counts as a fetch from both hosts. Any other control counts as a fetch and a send                                                                                                              | Kept                                                                                                                  |
| nixie checks the page's address again after each read, and shows nothing from a denied host                                                                                                                 | Kept                                                                                                                  |
| nixie checks every request a page makes for its own values and known vault secrets, between calls too, and blocks the request when a check fails                                                            | Kept                                                                                                                  |
| Public secret patterns are checked only in an address the assistant opens, text it types and a terminal request, because sites' own redirects, forms and cookies match them. An address you typed is exempt | Kept                                                                                                                  |
| A form that posts to another origin, a service worker, a WebSocket and an encrypted terminal tunnel are all refused                                                                                         | Kept                                                                                                                  |
| The terminal's account can't read the browser profile or reach the display                                                                                                                                  | Kept                                                                                                                  |
| No picture and no waiting act on a tab that holds a filled card. Reading its text still works                                                                                                               | Kept                                                                                                                  |
| A challenge a solving service answers is solved when a solver is configured. Otherwise the result says why not                                                                                              | Kept                                                                                                                  |
| You watch over a one-time ticket. The stream closes when the session ends                                                                                                                                   | Changed: a live connection opens through an operation of your session, so it needs no ticket. The session check stays |
| You take over from one session. The assistant's changes wait, and it can still read                                                                                                                         | Kept                                                                                                                  |
| A take-over waits for acts that are running, and is refused when they outlast the limit                                                                                                                     | Kept                                                                                                                  |
| The assistant can ask for a take-over, cancel the ask or take the computer back. An ask lapses after an hour                                                                                                | Kept                                                                                                                  |
| A take-over ends after 30 minutes with no input. The assistant then hears which pages and windows are open                                                                                                  | Kept                                                                                                                  |
| The desktop sleeps after 30 minutes idle, which closes the tabs and keeps the sign-ins. It stays awake during a watch, a take-over, or for up to 72 hours while an act waits for approval                   | Kept                                                                                                                  |
| A memory kill in a command keeps the desktop. Any other broken exchange discards the guest, so a late reply never passes as the next one                                                                    | Kept                                                                                                                  |
| After a hand-back, tabs keep their IDs. A waiting browser act still runs when its page and control are the same. A waiting act on the screen, or a command whose files may have changed, is refused         | Kept                                                                                                                  |
| An act on a guest that stops answering ends as failed, and nixie asks nobody. Only a restart of nixie in the middle of an act asks you                                                                      | Kept                                                                                                                  |
| A restart of nixie ends a take-over and tells the assistant. An open ask for one survives with the time it had left. One ask is open at a time                                                              | Kept. A hold is stored, so the start releases it                                                                      |
| The assistant hears when you open or close the live view                                                                                                                                                    | Kept                                                                                                                  |
| Limits: 5 tabs, commands of up to 300 seconds with 64 KiB of each output, files of 25 MiB and typed text of 1,000 characters. The take-over times, the solver and the locale are settings                   | Kept                                                                                                                  |

## The feature in code

```ts
await act('computer.open', { url: 'https://shop.example/basket' });
// → { view: 'v3k', url, title, text: '…', controls: [{ id: 'E12', role: 'button', name: 'Pay' }] }

await act('computer.click', { view: 'v3k', control: 'E12' });
// → { view: 'v3m', … }  or refused: { kind: 'view-changed' | 'tab-gone' | 'holds-a-card' }

await act('computer.hand-over', { reason: 'the shop asks for a check by your bank' });
```

```ts
const kit = defineFeature<ComputerTables>()({
  name: 'computer',
  subjects: { desktop: { shortIDPrefix: 'dsk' }, view: { shortIDPrefix: 'vue' } },
  migrations: COMPUTER_MIGRATIONS,
  uses: {
    desktop: sandboxes.persistent({
      name: 'desktop',
      image: 'computer',
      limits,
      network: 'public',
      carryOver,
    }),
    files: files.use(),
    lapse: timers.use<ComputerScope>({ onDue: writeAskLapsed }),
    messages: threads.messages.use({ handedBack, askLapsed }),
  },
});

// A view is what nixie read, saved, so the rules and the card judge it and never the live page.
type ViewRead = {
  tab: string | null;
  origin: string;
  url: string;
  isLink: boolean;
  windowID: string;
};

const click = kit.operation({
  description: 'Clicks one control of a page you read.',
  input: z.object({ view: field.id('computer.view'), control: z.string() }),
  output: viewOutput, // its picture is field.file({ isShown: true })
  refusal: actRefusal,
  effects: ['computer.fetch', 'computer.send'],
  check: refuseStaleView,
  impact: async (input, tx) => {
    const target = await readTarget(tx, input);

    return {
      changesData: true,
      undoable: false,
      destinations: target.hosts.map((id) => ({ kind: 'host', id })),
      effects: target.isLink ? ['computer.fetch'] : ['computer.fetch', 'computer.send'],
      uses: [DESKTOP], // so a hold on the desktop makes the act wait
      widensAccess: false,
    };
  },
  describe: describeClick, // the picture, with { file, point } where it will click
  apply: (tx, input) => tx.send({ view: input.view, control: input.control }),
  send: {
    intent: clickIntent,
    lane: () => 'desktop', // NEW one act at a time, and a waiting act holds no send slot
    attempt: async (intent, context) => {
      await using desktop = await kit.uses.desktop.open('desktop', { attempt: context }); // NEW only an attempt opens a public sandbox
      const after = await runClick(desktop, intent, context.signal);

      await refuseUnlessAllowed(context, after.url); // context.checkDestination, after the page moved
      return after;
    },
    retry: { kind: 'never' },
    waitMs: 60_000,
    record: writeView,
  },
});

// open, read, scroll and the pictures change nothing, so nixie never asks what became of one. They
// leave the desktop out of `uses`, or a take-over would hold them too.
const readSend = { retry: { kind: 'repeatable' }, unanswered: 'fail' }; // NEW
```

Your side of it:

```ts
// 'computer.watch' answers { connectionID }, and the connection then carries only the picture stream.
const watch: LiveConnection = {
  // NEW
  operation: 'computer.watch',
  open: (value, socket) => startWatch(parseWatch(value), socket),
};

('computer.take-over'); // waits for running acts, then tx.hold(DESKTOP, 'computer.taken-over')
('computer.hand-back'); // tx.release(…), then delivers handedBack. Open questions stay, and each act checks itself

// Keeps the desktop awake while an approval card shows one of its views.
kit.worker({
  name: 'stay-awake',
  everyMs: 60_000,
  runsWhileHeld: true,
  work: async ({ read }) => {
    const waiting = await read((tx) => tx.readOpenQuestions(DESKTOP)); // NEW
    await keepOpenUntil(waiting, STAY_AWAKE_MS);
  },
});
```

- **Stored.** `computer.view` events hold the address and the controls. The page's text and picture
  are files that copy the view, so forgetting a view erases both. nixie never stores a key press or
  a frame of the live stream.
- **Ports the distribution wires.** `readView` and `browser` for features that type secrets or pay,
  `clearSite` for a removed account, `scan` from the secrets service, and `solver`, whose adapter is
  a solving service.
- **What the assistant reads.** Page text and window titles are `field.outsideText()`. `handedBack`
  names the pages and windows that are open.

## What it needs from the core

- **Sends:** a lane for acts on one thing, an unanswered read that fails, and the live page's
  address checked during the attempt, which `checkDestination` already does.
- **Sandboxes:** public network only for an attempt. A page goes on making requests after the
  attempt ends, so the contract says what covers that traffic: the scan of each request, the deny
  list inside the guest, and nothing else.
- **Kernel questions:** a feature can read which open questions name its subject in `uses`. The read
  that exists finds them by cause, which misses these.
- **Web server:** live connections that end with the session.
- **Agent:** pictures in results, and tools on demand, because this feature adds about 20 tools.
- **Secrets:** the check of each leaving request for known values, as built, and a pattern scan for
  opened addresses, typed text and terminal requests alone.
- **Holds:** as built. A take-over is a hold on the desktop.
