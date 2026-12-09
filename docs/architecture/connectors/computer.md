# The assistant's computer

The assistant uses one desktop to browse the web and work with files across turns. The user can
watch that desktop or take control of it. Nixie grants viewing and input separately, so the user can
watch while the assistant works. The sandbox disk keeps the browser profile and working files when
the desktop guest restarts.

```mermaid
flowchart LR
    assistant[Assistant] <-->|Tool calls and results| connector[Computer connector]
    user[User's web client] <-->|Watch and take-over| api[Computer API]
    api <-->|Filtered desktop stream and control| connector
    connector <-->|Tool replies, request scans and desktop stream| guest[Desktop guest]
    guest --- disk[Sandbox disk]
```

A watch is a live stream of the desktop. A take-over gives one signed-in device session control of
the keyboard and pointer. A handover is the assistant's request for the user to take over. The
desktop guest is the program that runs the browser, terminal and display inside the sandbox.

See [sandboxes](./sandboxes.md) for the guest wire and [tool calls](./tool-calls.md) for how a call
reaches the computer connector. The [decision point](../policy/decision-point.md) checks the
destinations and effects that the connector prepares.

## The desktop and its disk

The server wires the computer in `apps/server/src/part/`. The connector in
`modules/connectors/src/computer/` owns the sandbox lifecycle, tab references and tool preparations.
The guest in `guests/computer/` runs Chromium on the display the user watches and the assistant
captures. The wire in `libs/wire/src/computer/` separates scan requests and desktop streams from
tool replies. The connector serializes tool exchanges and assigns replies and scan refusals to the
active call.

A watch or tool can start the guest on demand. Watches, take-overs and time-limited holds for
prepared browser or screen acts keep the sandbox awake. With memory suspension, idle sleep stops the
guest and closes its tabs before the sandbox sleeps. The connector invalidates tab references when
the guest stops, and reports when a tab closed because of sleep. The connector discards the guest
after a broken exchange without a reported memory kill so a late reply cannot answer another call.
When the sandbox reports a memory kill during a command exchange, the connector keeps a surviving
guest because the terminal has its own memory limit. For other calls it discards the guest because
the browser can be gone.

Keep the profile and working files together when replacing a desktop disk. The connector checks the
copies before removing their sources and refuses use while the move is unfinished. A disk marked as
an unfinished replacement is ineligible as a source or as the kept desktop, even if cleanup failed.
The server sweep preserves the desktop and legacy browser and shell disks so the connector can move
their data before Chromium starts writing to the profile.

## The browser and terminal

The desktop image runs Chromium, the terminal and the display under separate accounts. The terminal
account owns `~/files`. The profile's permissions keep the terminal account from reading it, and the
parent directory keeps that account from replacing it. Commands and the interactive shell share a
memory limit and run in network namespaces that cannot reach the display socket. File tools check
for paths that escape `~/files` and perform reads and writes as the terminal account. Keep downloads
crossing through the connector, which copies the browser's bytes into `~/files` without sharing the
directory with Chromium.

Keep Chromium's request interception alongside its address-checking proxy. The server needs the
intercepted URL, headers and body because the proxy cannot read them inside an encrypted tunnel.
Chromium blocks service workers and WebSockets. The terminal proxy refuses encrypted tunnels because
it cannot scan their contents. The guest asks the server to scan even between calls, and a scan
failure blocks the request. Queued actions and scans outside an active call lack the URL scan
exemption the user can get by typing a qualifying address. See
[outbound requests](./outbound-requests.md) for the address checks.

Keep account and payment fills on the guest's guarded form path. The guest checks the live page,
control and permitted origins before filling secrets, and rechecks any bound total before clicking
to pay. The guest refuses tab pictures and queued browser acts on tabs it tracks as holding a filled
card. Before a desktop capture or screen act, the guest checks for visible tabs with tracked card
fills. The user still receives the live display through a watch. See [credentials](./credentials.md)
for how secrets reach a fill and [spending](../policy/spending.md) for payment authorization.

## Where an act lands

The connector takes destinations for tab reads and desktop screenshots from the live tab or focused
browser window. Check the URL that the tab read or screenshot tool returns against blocked places,
because the page can move after preparation. The connector redacts known vault secrets from page
text, URLs and links before storage. The assistant can read the stored page by its page reference.
Keep it out of the URL cache so a fresh fetch cannot reuse the signed-in page. The guest's challenge
notice sits outside the page text.

Queued browser fills and clicks need the URL from preparation. A plain link click counts as a fetch
and lets policy check both the tab and link hosts. Other controls add a send effect. Keep the
recheck of the link classification and destinations as well as the guest's URL check. A missing tab
or preparation makes the act stale.

A queued screen click or type binds to the window identified by the guest, including the tab and URL
for a browser target. When preparation supplies a click picture, its digest is part of the action
hash. The guest rechecks the live target and refuses screen acts aimed at the terminal, recognized
browser controls or an untracked browser window. Keep the binding through a busy refusal and reject
it after the desktop changes hands. A server restart loses the binding and requires a fresh
preparation. A click or type can succeed even if its follow-up picture fails.

The connector remembers a file version for a queued command. Commands, writes, downloads and
take-overs can invalidate the version nixie checks before the command waits its turn. The API
refuses place edits during and briefly after guest exchanges for queued browser or screen acts and
download clicks, because the page can send a request after the click returns.

## The watch stream

The API in `modules/api/src/computer/` issues a short-lived, single-use watch ticket to a signed-in
session with full access. An upgrade spends a valid ticket before checking that the cookie belongs
to the same live session, so a ticket alone wakes nothing. A retry of the same ticket request mints
a fresh one because nixie keeps the ticket out of the stored action result. The API tracks session
liveness from the start of the watch and closes the socket on revocation or expiry.

The web client in `apps/web/src/computer/` uses noVNC to view the stream relayed from the guest's
private Unix socket. Keep both directions of the stream filtered on the server. The relay passes key
and pointer input for the holding session and drops viewer clipboard messages, so the client sends a
plain-text paste as keystrokes. For clipboard text from the desktop, the relay checks control when
the header is complete and forwards the bounded message only once it is whole and the session still
holds control. Keep encoding negotiation within what the relay can parse. If framing fails, the
relay closes the stream because unknown bytes could contain clipboard text.

## Take-over and handover

A pending take-over closes admission to new guarded changes and waits for calls already running or
admitted. If one outlasts its limit, nixie refuses the take-over. Keep the check for a hold and
registration of a call as running work in the same step, so a racing take-over either leaves the
action pending or waits for it. During a hold, the queue leaves guarded work pending, including
account and payment actions wired to the desktop. Direct changes that require admission are refused,
while the assistant can still read. See [actions](../core/actions.md) for the queue.

The API refuses a competing take-over and accepts hand-back from the holding session. Retries of a
completed request replay its stored outcome. The assistant can take back control. Guest loss or a
period without holder input can end a hold. A viewer disconnect leaves control with the session.

On hand-back, drop wholly unsent input and send key and button releases before closing the holder's
streams. Keep assistant changes gated while the guest reports the sites shown, open tabs and focused
window. Clear the hold as the end record commits so work that wakes on the record sees the desktop
as available. Release the hold even if the write fails. The connector adopts the tabs the guest
reports and clears earlier references if the guest reports a Chromium restart. The end record wakes
the conversation and stores any report as erasable data. The assistant receives page and terminal
text as untrusted content.

A handover ask leaves input control with the assistant. The connector refuses a second ask or an ask
during a take-over. A take-over start record answers the ask for the client. The assistant can
cancel the ask, and an unanswered ask wakes the conversation when it expires. Expiry waits while a
take-over is pending. At startup with the computer enabled, nixie resumes a recorded open ask from
its original timestamp and, if no take-over is active, closes a recorded hold cut by restart without
reading the desktop. With the computer off, nixie skips that recovery. See
[feature switches](../platform/feature-switches.md).
