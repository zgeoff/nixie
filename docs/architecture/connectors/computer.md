# The assistant's computer

The assistant has one desktop of its own: a sandbox that runs Chromium, a terminal and a folder of
files, created when a call or a watch first needs it, and kept across restarts and releases until a
new image replaces it. The assistant drives it with the `computer.*` tools, and the user can watch
the screen and take the desktop over. The design follows from one idea: one actor uses the desktop
at a time. Tool calls take turns, and while the user holds the desktop the assistant's guarded tools
wait or refuse. What nixie checked when it prepared an act lives only in the server's memory, so an
act whose preparation is lost refuses instead of running against a screen nobody checked.

The guest is the program nixie runs inside the sandbox, which starts the desktop and answers each
tool call. A watch is a live view of the screen in the web client. A take-over gives one device
session the hold, so its keys and pointer reach the desktop, and a hand-back ends the hold. A
handover is the assistant's ask for the user to take over, such as for a CAPTCHA.

[Sandboxes](./sandboxes.md) owns the sandbox, the guest and the wire between them.
[Actions](../core/actions.md) owns the queue that runs the acts, and
[approvals](../policy/approvals.md) owns what the user approves. Without a `computer` config section
the feature is off, as [feature switches](../platform/feature-switches.md) describes, and nixie
offers no computer tool.

## The sandbox and its disk

A call that waits past its turn limit returns `BUSY`, which the action queue treats as retryable. A
watch takes a turn only to start the guest, and its screen stream then runs outside the turns.

On an adapter that can suspend to memory, the sandbox sleeps after a quiet spell, which stops the
guest and closes every tab. An open watch, a hold and each prepared queued act keep it awake. A
prepared act keeps it awake for at most the proposal lapse time from its preparation, even when the
user declines the act.

A guest restart or a sleep keeps every file, but a replacement sandbox gets only Chromium's profile
and the assistant's `~/files`. When the computer's sandbox spec changes, as with a new image, the
next call or watch creates a sandbox on the new spec and copies both folders into it. Copy each
folder that holds data the user keeps, because nothing else moves. Until the move finishes, no
computer tool reaches the guest. Only a finished move destroys the old sandbox, once the new folders
list the same entries as the old ones, so a failed copy or a failed destroy keeps it, and the sweep
of stale sandboxes leaves it alone. A server reset is the exception: it destroys every sandbox with
no copy.

Chromium, the terminal and the screen run as separate accounts. The VNC server asks for no password
and listens only on a Unix socket that the screen account and the guest can open, so the socket's
permissions are all that keep a page or a command from connecting to it. The terminal and every
command run in one group with its own memory limit, so the kernel kills that group when it goes
over, and Chromium keeps its memory. After a memory kill during a command, nixie doesn't stop the
guest itself, taking the kill for the group's. After one during any other call, nixie stops the
guest, because the browser may be gone.

## Prepared acts

A browser fill or click, a screen click or type, and a command run as queued actions, so they pass
the [decision point](../policy/decision-point.md) and can wait for the user's approval. The tool
records the page, window or files when it prepares the call, before the user approves it, so the
attempt checks that target again before it acts. The other tools skip the queue, a navigation
included, but a click on a plain link still queues.

- A fill or a click refuses with `PAGE_CHANGED` when the tab's URL changed, or when a click's
  control changed whether it is a plain link or which hosts it reaches. The guest then checks the
  control, and a fill that submits checks the form's origin. A hold alone never refuses a browser
  act.
- A screen click or type finds its prepared window by the action hash, which binds the approval to
  that window and to the click's picture when the preparation took one. The guest checks that the
  window is still there, without comparing pixels. A hold since the preparation refuses it with
  `SCREEN_CHANGED`.
- A command refuses with `FILES_CHANGED` when a count has moved that rises with each write through
  the file tools, each download that reaches its write, each other command and each hold. The count
  records what nixie's tools tried, not what the disk holds.

An attempt that finds no prepared entry refuses, so a restart can't let an unchecked act run. Keep
that fail-safe. An entry is keyed by tool and input, so a new preparation with the same input
supplies one again, though a screen act's entry must still match the window its action hash names. A
browser act or a command spends its entry when its attempt runs, so a retry after the act returns
`BUSY` refuses, but a screen act keeps its entry.

## The hold

```mermaid
stateDiagram-v2
  [*] --> Free
  Free --> Waiting: user calls take-over
  Waiting --> Held: running calls finish
  Waiting --> Free: running calls overrun (BUSY_TOO_LONG)
  Held --> Ending: user hands back
  Held --> Ending: assistant takes back
  Held --> Ending: no input for the idle time
  Held --> Ending: guest stops
  Ending --> Free: end record written or failed
  Held --> Free: nixie restarts
```

The desktop counts as held from the moment the user calls a take-over, so the assistant's guarded
calls wait from then on. They keep waiting while the hold ends: the user's input stops first, and
the calls go on once nixie has tried to write the end record. A guest that stops for any reason ends
the hold. The hold lives in memory, so when nixie starts with the computer on and the log shows a
hold with no end, it writes the end.

While a take-over waits or holds, the assistant can still read the screen and its pages. Once the
user holds the desktop, the assistant can take it back. The direct tools that would move the screen
under the user's hands refuse with `TAKEN_OVER`. A queued attempt of a guarded tool waits in the
queue until the hold ends. The guarded tools are every queued `computer.*` tool, the vault's account
tools and the wallet's pay tool. Guard each new tool that drives the browser the same way. The
vault's erasure of a site's data is not a tool call and skips this guard.

At a hand-back, the guest reports the first sites the browser loaded in any tab, by scheme and host,
the tabs left open, and the window in focus, as the terminal's last lines, the page's text or
another window's title. The end record carries whatever the guest could report and wakes the
assistant, which reads the screen text as untrusted. [Forgetting](../core/forgetting.md) can erase
the report, and the record keeps who ended the hold and how long it lasted.

Revoking a session closes its watch at once, but the hold lasts until it ends another way. When the
watch's subscription to the log has failed, its periodic check of the session takes over, and a
check that finds the session gone for any reason, expiry included, ends the hold too.

The assistant asks for a take-over with `computer.handover` and a reason. One ask stands at a time,
and only full-scope sessions receive it. A take-over that starts answers the ask, and the assistant
can cancel it. Otherwise the ask expires a set time after it was first asked, so a restart doesn't
extend it, and only the expiry wakes the assistant. The expiry waits while a hold stands. A task the
conversation starts never gets the handover tools.

## Watching the screen

Only a full-scope session, which [auth](../channels/auth.md) describes, may watch or take over,
because the screen can show a signed-in account. A watch socket opens with a one-use ticket held in
memory and the cookie of the session that got it. The server spends the ticket first, so a failed
upgrade needs a new ticket.

The server reads the VNC stream in both directions and passes only what it can frame:

- A viewer's key and pointer messages pass only while its device holds the desktop.
- A viewer's clipboard message never passes, so the web client types a paste as keystrokes.
- The desktop's clipboard text passes only to the viewer that holds the desktop.
- Bytes the server can't frame end the stream, because they could be clipboard text it misread. A
  new VNC message or encoding ends the stream until the filters frame it.

## What crosses between the computer and nixie

Chromium and the terminal reach the network through the guest's proxy, and the server scans the
requests it sees for a secret, as [outbound requests](./outbound-requests.md) describes with the
requests the scan misses. Chromium runs with QUIC off and WebRTC limited to proxied traffic.

The text that each computer tool returns from its run passes the vault's guard, as
[credentials](./credentials.md) describes. Screenshots, the hand-back report and a refusal at
preparation reach the assistant without it.
