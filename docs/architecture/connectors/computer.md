# The assistant's computer

The assistant has one desktop of its own: a long-lived sandbox per deployment that runs Chromium, a
terminal and a folder of files on a disk that outlives restarts and releases. The assistant drives
it with the `computer.*` tools, and the user can watch the screen from the web client and take the
desktop over. The design follows from one idea: one actor uses the desktop at a time. Tool calls
take turns, and while the user holds the desktop the assistant reads it and changes nothing. What
nixie remembers about the desktop between calls lives in memory, so after a restart an act that
waited refuses instead of running against a screen nobody checked.

The guest is the program nixie runs inside the sandbox, which starts the desktop and answers each
tool call. A take-over gives one device session the hold on the desktop, so its keys and pointer
reach the screen. A hand-back ends the hold. A handover is the assistant's ask for the user to take
over, such as for a CAPTCHA.

[Sandboxes](./sandboxes.md) owns the sandbox, the guest and the wire between them.
[Actions](../core/actions.md) owns the queue that runs the acts, and
[approvals](../policy/approvals.md) owns what the user approves. Without a `computer` config section
the feature is off, as [feature switches](../platform/feature-switches.md) describes, and nixie
offers no computer tool.

## The sandbox and its disk

nixie runs one call on the computer at a time. A call that waits past its turn limit returns `BUSY`,
which the action queue treats as retryable. A watch's screen stream takes no turn.

The sandbox sleeps after a quiet spell, but only on a sandbox adapter that can suspend to memory. A
sleep stops the guest, so every tab closes, and the browser's sign-ins stay on the disk. An open
watch, a hold and each prepared queued act keep the sandbox awake. A prepared act holds it until the
act runs or its proposal's lapse time passes, even when the user declines the proposal first.

The disk keeps 2 folders: Chromium's profile and the assistant's `~/files`. Nothing else outlives
the sandbox. When the computer's sandbox spec changes, as it does with a new image, the next call
creates a sandbox on the new spec and copies both folders into it. nixie destroys the old sandbox
only after the new folders list the same entries as the old ones. A failed copy keeps the old
sandbox, and every tool refuses with `COMPUTER_MOVING` until a copy succeeds. The sandboxes of the
earlier separate browser and shell move the same way, and the sweep of stale sandboxes leaves all of
them alone, because only a finished copy may destroy one. To keep another folder across releases,
add it to the copied folders.

Chromium, the terminal and the screen run as 3 separate accounts. The VNC server asks for no
password and listens only on a Unix socket that the screen account and the guest can open, so the
socket's permissions are all that keep a page or a command from connecting to it. The terminal and
every command share one memory limit, so a heavy command ends itself before it takes Chromium's
memory. A memory kill during a command keeps the guest and its tabs, and one during any other call
stops the guest, because the browser may be gone.

## Prepared acts

The tools that read or load a page run at once. The 5 tools that change something outside run as
queued actions, so they pass the [decision point](../policy/decision-point.md) and can wait for the
user's approval: `computer.browser_fill`, `computer.browser_click`, `computer.screen_click`,
`computer.screen_type` and `computer.run`. When it prepares one of these, the tool remembers what
the approval was given against, and the attempt checks it again before it acts:

- A fill or a click checks that the tab still shows the same URL, and a click checks whether its
  target is still a plain link. A change refuses with `PAGE_CHANGED`.
- A screen click or type checks the window and the picture it was prepared against, which the action
  hash covers. A hold that started or ended since then refuses it with `SCREEN_CHANGED`.
- A command checks a count of writes to `~/files`, which a hold also raises. A write, a download,
  another command or a hold since then refuses it with `FILES_CHANGED`.

This memory lives only in the server process. After a restart, each waiting act finds no entry and
refuses. Keep that fail-safe: never let an attempt with no prepared entry act. A fill or a click
compares only the URL, so one that waited across a hold still runs when the tab shows the same page.

## The hold

```mermaid
stateDiagram-v2
  [*] --> Free
  Free --> Waiting: user calls take-over
  Waiting --> Held: running calls finish
  Waiting --> Free: running calls overrun (BUSY_TOO_LONG)
  Held --> Free: user hands back
  Held --> Free: assistant takes back
  Held --> Free: no input for the idle time
  Held --> Free: guest stops or nixie restarts
```

One device session holds the desktop at a time. The desktop counts as held from the moment the user
calls a take-over, so the assistant's new calls wait from then on. The idle time is
`idle_hand_back_minutes` in the `computer` config section. The hold lives in memory, so an end by
restart is written at the next start. A guest that stops for any reason, such as a failed call or a
memory kill, ends the hold the same way.

While the desktop is held, the assistant can still read the screen and its pages. The direct tools
that would move the screen under the user's hands refuse with `TAKEN_OVER`. A queued attempt of a
guarded tool doesn't start, and waits in the queue until the hand-back. The guarded tools are every
`computer.*` tool and the tools that other features list because they act on the desktop: the
vault's account tools and the wallet's pay tool. When you add a feature whose tool drives the
browser, add its prefix to the guarded list when the feature starts.

At a hand-back, the guest reports the sites the browser showed, the tabs left open, and the text of
the window in focus, which for the terminal is its last lines. The end record carries that report on
the conversation's thread and wakes the assistant, which reads the screen text as untrusted text. An
end by restart carries no report. The records seal what they carry, so
[forgetting](../core/forgetting.md) can destroy it.

Revoking a session closes its watch at once, but its hold lasts until the idle hand-back. The one
exception is a revocation that the watch finds only by its periodic check of the session, after its
subscription to the log failed: that path ends the hold too.

The assistant asks for a take-over with `computer.handover` and a reason. One ask stands at a time,
and the web client shows it as a banner in every full-scope session. The ask closes when a take-over
starts, when the assistant cancels it, or when `handover_expiry_minutes` pass, and only the expiry
wakes the assistant. An ask survives a restart with its first asked time, so a restart doesn't
extend it. The handover tools belong to the conversation, and a task the conversation starts never
gets them.

## Watching the screen

Only a session of the full scope, which [auth](../channels/auth.md) describes, may watch or take
over, because the screen can show a signed-in account. A watch socket opens with a one-use ticket
that lives in memory, together with the session cookie of the session that got the ticket.

The server reads the VNC stream in both directions and passes only what it can frame:

- A viewer's key and pointer messages pass only while its device holds the desktop.
- A viewer's clipboard message never passes. The web client types a paste as keystrokes instead, and
  it types printable ASCII, tabs and line breaks only.
- The desktop's clipboard text passes only to the viewer that holds the desktop.
- Bytes the server can't frame end the stream, because they could be clipboard text it misread.

To support a new VNC message or encoding, teach the filters to frame it.

## What crosses between the computer and nixie

Every request from Chromium or the terminal leaves through the guest's checks, including a page's
own request that no tool call made, and the server scans it for a secret before it leaves, as
[outbound requests](./outbound-requests.md) describes. Chromium runs with QUIC and WebRTC off, and
the terminal's only way out is a proxy that refuses a tunnel it can't read, so no request skips the
scan.

Results go back to the assistant through the vault's guard, which replaces each stored secret with
dots. While the vault is off, the guard replaces nothing, as [credentials](./credentials.md)
describes.
