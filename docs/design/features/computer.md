# The assistant's computer

The assistant has one desktop that lasts: a browser, a terminal and a folder of files in a sandbox.
It uses them to do what a person does at a screen. You can watch live, take the keyboard and
pointer, and hand them back.

## Behaviours

| Behaviour in v1                                                                                                                                                                                                                                                                                                                                              | In v2                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One desktop. Its disk keeps the browser profile and the files when the guest restarts or its image changes                                                                                                                                                                                                                                                   | Kept                                                                                                                                                                                                                                     |
| A new image moves the disk at once, with nobody waiting. The move starts no desktop or browser, and the copy leaves out the caches that the browser rebuilds. Until it ends, the live view says that the computer is moving, and opens by itself after that                                                                                                  | Changed. A failed copy runs again after the computer next sleeps, or when nixie starts, and v1 tried again at the next call. An act asked for during a move can show its card first, and v1 refused it before the card. The rest is kept |
| The assistant opens, reads, scrolls, reloads and closes tabs, takes pictures, clicks, fills and downloads                                                                                                                                                                                                                                                    | Kept                                                                                                                                                                                                                                     |
| It clicks and types on the whole screen, runs commands, and reads, writes and exports files                                                                                                                                                                                                                                                                  | Kept                                                                                                                                                                                                                                     |
| An act that waits for approval names the page and control it was prepared on. nixie refuses it as stale when the page, the window or the file changed                                                                                                                                                                                                        | Kept. The act names a saved view, so the approval card shows what the assistant saw                                                                                                                                                      |
| A plain link counts as a fetch from both hosts. Any other control counts as a fetch and a send                                                                                                                                                                                                                                                               | Kept                                                                                                                                                                                                                                     |
| nixie checks the page's address again after each read, and shows nothing from a denied host                                                                                                                                                                                                                                                                  | Kept                                                                                                                                                                                                                                     |
| nixie checks every request a page makes for its own values and known vault secrets, between calls too, and blocks the request when a check fails                                                                                                                                                                                                             | Kept                                                                                                                                                                                                                                     |
| Public secret patterns are checked only in an address the assistant opens, text it types and a terminal request, because sites' own redirects, forms and cookies match them. An address you typed is exempt                                                                                                                                                  | Kept                                                                                                                                                                                                                                     |
| A form that posts to another origin, a service worker, a WebSocket and an encrypted terminal tunnel are all refused                                                                                                                                                                                                                                          | Kept                                                                                                                                                                                                                                     |
| The terminal's account can't read the browser profile or reach the display                                                                                                                                                                                                                                                                                   | Kept                                                                                                                                                                                                                                     |
| No picture and no waiting act on a tab that holds a filled card. Reading its text still works                                                                                                                                                                                                                                                                | Kept                                                                                                                                                                                                                                     |
| A challenge that a solving service answers is solved before the page comes back, so the assistant reads the page with no word about it. It is never asked to solve one. Only when that fails does the result say why, and to call `computer.hand-over`. No tool description mentions a captcha. The service's own prepaid balance is the only spending limit | Kept                                                                                                                                                                                                                                     |
| You watch over a one-time ticket. The stream closes when the session ends                                                                                                                                                                                                                                                                                    | Changed: a live connection opens by running an operation as your session, so the rules cover it and a ticket adds nothing                                                                                                                |
| You take over from one session. The assistant's changes wait, and it can still read                                                                                                                                                                                                                                                                          | Kept                                                                                                                                                                                                                                     |
| A take-over waits for acts that are running, and is refused when they outlast the limit                                                                                                                                                                                                                                                                      | Kept                                                                                                                                                                                                                                     |
| The assistant can ask for a take-over, cancel the ask or take the computer back. An ask lapses after an hour                                                                                                                                                                                                                                                 | Kept                                                                                                                                                                                                                                     |
| A take-over says when another browser holds the computer, and a hand-back says when you hold nothing. A link or a refresh only watches. An ask for a take-over shows on every open page, and clears when it closes or lapses                                                                                                                                 | Kept                                                                                                                                                                                                                                     |
| A take-over ends after 30 minutes with no input. The assistant then hears which pages and windows are open                                                                                                                                                                                                                                                   | Kept                                                                                                                                                                                                                                     |
| The desktop sleeps after 30 minutes idle, which closes the tabs and keeps the sign-ins. It stays awake during a watch, a take-over, or for up to 72 hours while an act waits for approval                                                                                                                                                                    | Kept. A later call on one of those tabs says that the sleep closed it                                                                                                                                                                    |
| The first result on a new, empty disk says so. A copied disk doesn't                                                                                                                                                                                                                                                                                         | Kept                                                                                                                                                                                                                                     |
| A memory kill in a command keeps the desktop. Any other broken exchange discards the guest, so a late reply never passes as the next one                                                                                                                                                                                                                     | Kept                                                                                                                                                                                                                                     |
| A guest whose connection to nixie closes ends its desktop and exits. A new guest first ends any earlier guest and desktop still running                                                                                                                                                                                                                      | Kept                                                                                                                                                                                                                                     |
| After a hand-back, tabs keep their IDs. A waiting browser act still runs when its page and control are the same. A waiting act on the screen, or a command whose files may have changed, is refused                                                                                                                                                          | Kept                                                                                                                                                                                                                                     |
| An act on a guest that stops answering ends as failed, and nixie asks nobody. Only a restart of nixie in the middle of an act asks you                                                                                                                                                                                                                       | Kept. The attempt sees the silence itself, and its result says that the act may have happened                                                                                                                                            |
| A restart of nixie ends a take-over and tells the assistant. An open ask for one survives with the time it had left. One ask is open at a time                                                                                                                                                                                                               | Kept. A hold is stored, so the start releases it                                                                                                                                                                                         |
| The assistant hears when you open or close the live view                                                                                                                                                                                                                                                                                                     | Kept                                                                                                                                                                                                                                     |
| Limits: 5 tabs, commands of up to 300 seconds with 64 KiB of each output, files of 25 MiB and typed text of 1,000 characters. The take-over times, the solver and the locale are settings                                                                                                                                                                    | Kept                                                                                                                                                                                                                                     |

## The feature in code

```ts
await act('computer.open', { url: 'https://shop.example/basket' });
// → { view: 'vue_3k9a', url, title, text: '…', controls: [{ id: 'E12', role: 'button', name: 'Pay' }] }

await act('computer.click', { view: 'vue_3k9a', control: 'E12' });
// → { view: 'vue_3m2c', … }  or refused: { kind: 'view-changed' | 'tab-gone' | 'holds-a-card' | 'no-answer' }

await act('computer.hand-over', { reason: 'the shop asks for a check by your bank' });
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
      image: 'computer',
      limits,
      network: 'public',
      tunnels: 'browser', // its driver has each request scanned before it is encrypted
      idleMs: 30 * MINUTE_MS, // it sleeps this long after the last act
      carryOver,
    }),
    files: files.use(),
    lapse: timers.use<ComputerScope>({ onDue: writeAskLapsed }),
    messages: threads.messages.use({ handedBack, askLapsed }),
  },
});

const inTurn = { lane: () => ({ name: DESKTOP, atOnce: 1 }) }; // the subject that `uses` names

const click = kit.operation({
  description: 'Clicks one control of a page you read.',
  input: z.object({ view: field.id('computer.view'), control: z.string() }),
  output: viewOutput, // its picture is field.file({ isShown: true })
  refusal: actRefusal,
  effects: ['computer.fetch', 'computer.send', 'computer.click'],
  check: refuseStaleView,
  impact: async (input, tx) => {
    const target = await readTarget(tx, input); // from the saved view, never from the live page

    return {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: target.hosts.map((id) => ({ kind: 'host', id })), // the page, and where a link goes
      effects: ['computer.fetch', 'computer.click', ...(target.isLink ? [] : ['computer.send'])],
      uses: [DESKTOP], // so a take-over makes the act wait
    };
  },
  describe: describeClick, // the picture, as { label, file, point }
  apply: (tx, input) => tx.send({ view: input.view, control: input.control }),
  send: {
    ...inTurn,
    intent: clickIntent,
    attempt: async (intent, context) => {
      await using desktop = await kit.uses.desktop.open('main', {
        attempt: context,
        whenMoving: 'refuse',
      });

      // Never tried again: the computer slept before the move, which closed the page.
      if (desktop === null) throw new SendRefusedError('the computer is moving');

      // Throws SendRefusedError when nothing ran. A guest that goes silent ends as { kind: 'no-answer' }.
      const after = await runClick(desktop, intent, context.signal);

      if (after.kind === 'no-answer') return after;

      const ruling = await context.checkDestination(after.url); // the page may have moved

      return ruling.kind === 'deny' ? withholdPage(after) : after;
    },
    retry: { kind: 'never' },
    waitMs: 60_000,
    record: writeView,
  },
});

// Open, read, scroll and the pictures change nothing, so they leave the desktop out of `uses`, and
// the assistant can still read while you hold the computer.
const readSend = { ...inTurn, retry: { kind: 'repeatable' } };
```

| The action                                | `destinations`                | `contacts`               |
| ----------------------------------------- | ----------------------------- | ------------------------ |
| opens an address, which wakes the desktop | its host                      | `'any'`                  |
| acts on or reads a page that is open      | the page's host, and a link's | left out, so those hosts |
| runs a command, or reads or writes a file | none                          | `'any'`                  |

Your side of it:

```ts
// 'computer.watch' says contacts: 'any', and its result names its own action. It never waits for a
// move: startWatch opens with whenMoving: 'refuse'. On null it sends { kind: 'moving' } and closes, and
// the page asks again.
const watch: LiveConnection = {
  operation: 'computer.watch',
  open: (value, socket) => startWatch(parseWatch(value), socket), // open('main', { action, whenMoving: 'refuse' })
};

const takeOver = kit.operation({
  // …no `uses`, so its own hold doesn't stop it
  apply: async (tx, input) => {
    await tx.hold(DESKTOP, 'computer.taken-over'); // from here no new act starts

    return tx.send({ connectionID: input.connectionID });
  },
  send: {
    ...inTurn, // so its turn comes when the running act has ended
    intent: takeOverIntent,
    startBeforeMs: (_intent, times) => times.queuedAtMs + TAKE_OVER_WAIT_MS,
    attempt: giveControl,
    retry: { kind: 'never' },
    whenUnknown: 'fail',
    runsWhileHeld: true, // you can take over during a pause
    waitMs: TAKE_OVER_WAIT_MS,
    record: writeTakenOver, // too late or failed: tx.release(DESKTOP, …)
  },
});

const handOverAsks = { wakesOn: ['computer.desktop'], read: readOpenAsk }; // has the shape of a WaitingSource

// Past idleMs, only a watch, a take-over or an open card keeps the desktop awake.
kit.worker({
  name: 'stay-awake',
  everyMs: 60_000,
  runsWhileHeld: true,
  work: async ({ read }) => {
    const cards = await read((tx) => tx.readOpenQuestions({ uses: DESKTOP }));
    const live = await read(readWatchAndTakeOver);

    // open('main', { action, whenMoving: 'refuse' }), the action that opened the tab
    await keepOpenWhile({ cards, live });
  },
});
```

- **During a move,** each act and read opens with `whenMoving: 'refuse'`, and throws a
  `SendRefusedError` on `null`. One that waited in `open` would pass its time limit, and nixie would
  ask you whether it happened.
  - An act on an open page, and every read, throws one that can't clear. The assistant hears at once
    that the computer is moving, and to try again in a few minutes.
  - An act that opens an address, runs a command or writes a file throws one with `canClear: true`.
    It then goes by itself after the move. As in v1, it fails when the move outlasts its 5 tries.
- **The page that saw `moving`** opens the connection again every 2 seconds, also after a try that
  failed, and says how the last try ended. It stops when the desktop shows, when nixie answers that
  it has no computer or refuses the watch, or when the session is locked or ended.
- **A hand-back** is a send too. It reads the open pages and windows, and its `record` releases the
  hold and delivers `handedBack`, however the send ended. Open questions stay, and each act checks
  itself.
- **When the sandbox host restarts,** it puts the desktop to sleep with the guest still running, and
  closes the guest's connection. An old guest that lives on after the wake holds the display, and
  every later act fails.
  - End the guest on a hangup signal and at the end of its input. Handle the hangup in the guest,
    because Playwright catches it while Chromium is open and doesn't exit. Handle it before the
    display starts. Stop Xvfb before the guest exits, because Xvfb never ends on a hangup.
  - Before a new guest starts the display, end any earlier guest and every process of the browser's,
    the screen's and the terminal's accounts.
  - Test the guest's exit with Chromium open, on a real sandbox that sleeps while the guest's
    connection is open. Test the cleanup with an earlier guest and its display still running.
- **After a restart**, a worker finds a stored take-over that no browser in memory holds. It
  releases the hold and tells the assistant.
- **Stored.** `computer.view` events hold the address and the controls. The page's text and picture
  are files that copy the view, so forgetting a view erases both. nixie never stores a key press or
  a frame of the live stream.
- **Ports the distribution wires.** `readView` and `fill` for features that type secrets or pay,
  `clearSite` for a removed account, `readIsActing` for the places page, `scanText` from secrets,
  `wasTyped` from threads, and `solver`, whose adapter is a solving service. `fill` hands its
  `attempt` on to `unsealing.fillPage`. For each field the browser reports the tab's top origin, the
  frame's origin, and whether that frame sits directly in the top page.
- **What the scan looks for.** The feature scans an opened address and typed text for known secrets
  and for the public shapes of keys. The browser's driver asks the proxy of its own account to scan
  each request of a page, for known secrets alone. The proxy answers for as long as the desktop is
  awake, so this needs no open handle. The driver sends it `POST /scan` with the `url`, `headers`
  and `body` as JSON, and lets the request go only on a `200` whose `rule` is null. It blocks
  WebSockets and service workers, which it can't scan.
- **The driver sends the exact encrypted request that it asked the proxy to scan.** The proxy can't
  check this inside a tunnel. It scans a plain request itself, in the form that it sends on.
  - Stop every request that will be encrypted once it is final, and send that same one after the
    scan, with nothing added or changed. Include redirects, retries after a sign-in, and the first
    request of a new tab. A hook that shows a request before the browser adds its cookies is too
    early.
  - Put the whole head in `headers`: the method, the address as the site gets it, and every header.
  - Block a request that the driver can't stop, can't read whole, can't turn into text without a
    loss, or can't fit in one scan.
  - Test it on a site that records what arrives. Compare that with what was scanned, for a host in
    capitals, a cookie and a redirect. Then have the scan refuse a redirect's second request, and
    check that the site never gets it.
- **The desktop's proxy ports.** The browser's account uses the port `GUEST_TUNNEL_PORT`, and every
  other account `GUEST_PROXY_PORT`. In the image, keep the other accounts from the first, as v1 did
  with a network namespace for the terminal. Test that the terminal's account can't reach
  `GUEST_TUNNEL_PORT`.
- **What the assistant reads.** Page text and window titles are `field.outsideText()`.
- **What the distribution sets.** `neverStanding` lists `computer.click` and `computer.fill`. A
  click or typing on the whole screen has effects of its own, so a card can offer a rule for its
  host. A command pins its first words.

## The core designs it uses

- [A sandbox's network](../../architecture/sandbox-network.md): the public desktop, `open` for an
  attempt or an action, and the browser's tunnel.
- [Sends](../core/sends.md): the desktop's lane, `startBeforeMs` and `runsWhileHeld`.
- [Outside access](../core/outside-access.md): `contacts` and `checkDestination`.
- [Connections](../core/web-connections.md): the live view, which ends with your session.
- [Cards and answers](../../architecture/cards-and-answers.md): `readOpenQuestions` by what a card
  uses.
- [Rules](../core/rules.md): `neverStanding`, and the starter rule for reads.
- [Locked secrets](../core/locked-secrets.md) and [secrets](../core/secrets.md): page fills and
  `scanText`.
- [Pictures for the model](../core/agent-pictures.md) and [files](../core/files.md): pictures in
  results.
- [Thread steps](../core/thread-steps.md): `wasTyped`.
