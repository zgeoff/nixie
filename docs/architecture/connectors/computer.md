# The assistant's computer

The assistant browses the web and works with files on one sandboxed desktop across turns. The
sandbox disk keeps the browser profile and working files across guest restarts. The user can watch
while the assistant works because nixie grants viewing and input separately.

```mermaid
flowchart LR
    assistant[Assistant] <-->|Tool calls and results| connector[Computer connector]
    user[User's web client] <-->|Watch and take-over| api[Computer API]
    api <-->|Filtered desktop stream and control| connector
    connector <-->|Tool replies, request scans and desktop stream| guest[Desktop guest]
    guest --- disk[Sandbox disk]
```

The user sees the live desktop stream during a watch and controls the keyboard and pointer from one
signed-in device session during a take-over. In a handover, the assistant asks the user to take
over. The desktop guest runs the browser, terminal and display inside the sandbox.

When changing the desktop, its tools, watches or take-overs, trace the affected tool call or user
request through the connector and check where nixie enforces each rule your change touches.

See [sandboxes](./sandboxes.md) for the guest wire and [tool calls](./tool-calls.md) for how a call
reaches the computer connector. See the [decision point](../policy/decision-point.md) for how nixie
checks the destinations and effects that the connector prepares.

## The desktop and its disk

The server wires the computer. The connector owns the sandbox lifecycle, tab references and tool
preparations. The guest runs Chromium on the display the user watches and the assistant captures.
Keep scan requests and desktop streams separate from tool replies on the wire. Serialize tool
exchanges so the connector can assign replies and scan refusals to the active call.

The connector can start the guest on demand for a watch or tool call. Keep the sandbox awake during
watches, take-overs and time-limited holds for prepared browser or screen acts. With memory
suspension, nixie stops the guest and closes its tabs before putting the idle sandbox to sleep. The
connector invalidates tab references when the guest stops and reports when a tab closed because of
sleep. After a broken exchange with no reported memory kill, discard the guest so the connector
cannot mistake a late reply for the next call's reply. When the sandbox reports a memory kill during
a command exchange, keep a surviving guest because the terminal has its own memory limit. For other
calls, discard the guest because the browser can be gone.

Keep the profile and working files together when replacing a desktop disk. The connector checks the
copies before removing their sources and refuses to use the disk while the move is unfinished.
Exclude any disk marked as an unfinished replacement when choosing a source or which disk to keep,
even if cleanup failed. Preserve the desktop and legacy browser and shell disks during the server
sweep so the connector can move their data before Chromium starts writing to the profile.

A new desktop image makes the computer's sandbox one to replace, so the server starts the move once
it has added the image, instead of at the first use. The move holds the same turn as a tool call,
creates no sandbox where none exists and starts no guest. A call that waits out its turn behind a
move answers that the computer is moving. A move that fails or that a stopping server cuts short
keeps the old disk, and the next use tries again. A full reset waits for the move to end before it
destroys the sandboxes, so no new sandbox lands afterwards. The copy skips a source folder with
nothing in it, so an empty disk that a stop left with no copy state cannot wipe the files from
another disk.

The copy leaves out the caches that Chromium rebuilds, so the first visit to a site after a move
loads more slowly. Small files travel together in archives that one sandbox writes and the other
reads, so neither disk holds a temporary copy, which a nearly full old disk has no room for.

## The browser and terminal

The desktop image runs Chromium, the terminal and the display under separate accounts. The terminal
account owns the directory for working files. The profile's permissions keep the terminal account
from reading the profile. The parent directory's permissions prevent the same account from replacing
the profile. Commands and the interactive shell share a memory limit and run in network namespaces
that cannot reach the display socket. File tools check for paths that escape the working files
directory and perform reads and writes as the terminal account. Send downloads through the
connector, which copies the browser's bytes into the working files directory without sharing the
directory with Chromium.

Keep Chromium's request interception alongside its address-checking proxy. The server needs the
intercepted URL, headers and body because the proxy cannot read them inside an encrypted tunnel.
Chromium blocks service workers and WebSockets. The terminal proxy refuses encrypted tunnels because
it cannot scan their contents. The guest asks the server to scan even between calls, and a scan
failure blocks the request. When the user gets a URL scan exemption by typing a qualifying address,
keep the exemption out of queued actions and scans outside an active call. See
[outbound requests](./outbound-requests.md) for the address checks.

Check the addresses the assistant asks to open and the text it asks to type against public secret
patterns. Check every part of a terminal request against the same patterns. Sites generate values
that match those patterns in redirects, forms and cookies, so applying the patterns to Chromium's
traffic can prevent a page from loading. Check that traffic for nixie's own values and known vault
secrets instead. Check cookies separately so permission to submit a password in a form does not
extend to sending it in a cookie.

When nixie blocks the main document, report the refusal on the affected tab. A page can start
another navigation after it loads, so Chromium can show an error even if the first request
succeeded. A blocked image alone does not mean the page failed.

Keep account and payment fills on the guest's guarded form path. The guest checks the live page,
control and permitted origins before filling secrets, and rechecks any bound total before clicking
to pay. The guest refuses tab pictures and queued browser acts on tabs it tracks as holding a filled
card. Before a desktop capture or screen act, the guest checks for visible tabs with tracked card
fills. The user can still see the live desktop during a watch. See [credentials](./credentials.md)
for how secrets reach a fill and [spending](../policy/spending.md) for payment authorization.

## Where an act lands

The connector takes destinations for tab reads and desktop screenshots from the live tab or focused
browser window. Check the URL in the guest's reply against the deny rules that have only
destinations, before exposing the result because the page can move after preparation. The connector
cuts known vault secrets and the server's values from page text, URLs and links before storage, and
the tool recorder scrubs the result again when the assistant reads the page, as
[credentials](./credentials.md) says. The assistant can read the stored page by its page reference.
Keep the stored page out of the URL cache so a fresh fetch cannot reuse the signed-in page. Keep the
guest's challenge notice separate from the page text.

Use the URL from preparation for queued browser fills and clicks. Treat a plain link click as a
fetch and check policy for both the tab and link hosts. Declare both a fetch and a send effect for
other controls, so a rule on either effect catches the click. Recheck the link classification and
destinations, and keep the guest's URL check. Treat the act as stale if the tab or preparation is
missing.

Bind a queued screen click or type to the window the guest identifies, including the tab and URL for
a browser target. If the preparation includes a click picture, include its digest in the action
hash. The guest rechecks the live target and refuses screen acts aimed at the terminal, recognized
browser controls or an untracked browser window. Keep the binding when nixie refuses the action as
busy. Reject the binding after the desktop changes hands and require fresh preparation after a
server restart. A click or type can succeed even if its follow-up picture fails.

Store the file version for each queued command and check it before the command waits its turn.
Commands, writes, downloads and take-overs can invalidate that version. Refuse place edits during
and briefly after guest exchanges for queued browser or screen acts and download clicks because the
page can send a request after the click returns.

## The watch stream

The API issues a short-lived, single-use watch ticket to a signed-in session with full access. On
upgrade, spend a valid ticket before checking that the cookie belongs to the same live session. Wake
the guest only after the session check passes. Keep the ticket out of the stored action result so
the API issues a fresh ticket when the client retries the same request. The API tracks the session
from the start of the watch and closes the socket when the session is revoked or expires.

A watch never waits for a disk to move. The server closes its socket with a close code that means
moving, and the web client says so and asks for a new ticket until the desktop shows. When an
attempt fails before then, the client shows the failure and keeps asking, unless the server says
there is no computer. For a while after a failed move, a watch closes as failed and starts no move,
so an open page can't copy the disk over and over.

The web client uses noVNC to view the stream relayed from the guest's private Unix socket. Keep both
directions of the stream filtered on the server. The relay passes key and pointer input for the
session that holds control. The client sends plain-text pastes as keystrokes because the relay drops
viewer clipboard messages. For clipboard text from the desktop, the relay checks control when it has
the full header. It forwards the bounded message only after receiving the whole message and
confirming that the session still holds control. Keep encoding negotiation within what the relay can
parse. If framing fails, the relay closes the stream because unknown bytes could contain clipboard
text.

## Captcha solving

When a tab shows a widget a solving service can answer, the connector asks the configured service,
sends the guest the token to inject, and reads the page again, so the tool result shows the answered
page with no challenge line. The composition root reads the service's key from the deployment's
settings, and the key never enters the sandbox. The service's prepaid balance is the only spend
limit; nixie keeps none of its own.

The solver is on when the `computer.captcha_solver` config section is present. CapSolver answers
reCAPTCHA v2 and Turnstile widgets; every other challenge a tab shows counts as other. When no
solver is configured, the challenge is not a widget, or the service returns no token, the result
carries the challenge line with the reason it went unsolved. Handover stays the fallback.

## Take-over and handover

While a take-over is pending, stop admitting guarded changes and wait for calls that are running or
that nixie has already admitted. If a call outlasts its limit, nixie refuses the take-over. Check
for a hold and register the call as running in the same step so a concurrent take-over either leaves
the action pending or waits for it. During a hold, leave guarded work in the queue, including
desktop account and payment actions. Refuse direct changes that require admission. The assistant can
still read. See [actions](../core/actions.md) for the queue.

The API refuses a competing take-over and accepts hand-back from the session that holds control.
When a client retries a completed request, the API returns the stored outcome. The assistant can
take back control. Nixie can end a hold if it loses the guest or receives no input from the holder
for a period. The session keeps control if its viewer disconnects.

On hand-back, drop wholly unsent input and send key and button releases before closing the holder's
streams. Block assistant changes while the guest reports the sites shown, open tabs and focused
window. Clear the hold as nixie commits the end record so work that resumes on that record can use
the desktop. Release the hold even if the write fails. The connector adopts the tabs the guest
reports and clears earlier references if the guest reports a Chromium restart. Use the end record to
wake the conversation and store any report as erasable data. The assistant receives page and
terminal text as untrusted content.

The assistant keeps input control while asking the user to take over. The connector refuses a second
handover request or one made during a take-over. The client uses the take-over start record to mark
the request as answered. The assistant can cancel the request. If the request goes unanswered, nixie
waits for any pending take-over before letting it expire and waking the conversation. At startup
with the computer enabled, nixie resumes an open handover request from its recorded timestamp. If no
take-over is active, nixie closes any recorded hold interrupted by the restart without reading the
desktop. With the computer off, nixie skips that recovery. See
[feature switches](../platform/feature-switches.md).
