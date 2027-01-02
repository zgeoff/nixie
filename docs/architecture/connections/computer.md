# Control of the assistant's desktop

The user can watch the assistant's computer or take over to finish a step in person. The desktop
stays the same when control changes hands. The server decides who can act, even while the sandbox
running the desktop is busy or out of contact.

```mermaid
flowchart LR
    Assistant[Assistant can act] -->|User asks to take over| Wait[Finish current action]
    Wait -->|Grant control| Page[One page holds control]
    Page -->|Hand back| Assistant
    Page -->|Page disappears| Grace[Wait for another page]
    Grace -->|Resume| Page
    Grace -->|Timeout| Assistant
```

The [sandbox host](../platform/sandboxes.md) keeps the disk. The
[sandbox network](../platform/sandbox-network.md) limits where the computer can go.
[Coding sessions](coding.md) on other machines run under a separate service's control.

## Which page holds control

A take-over stops new actions from starting before it waits for the current action to finish.
Otherwise a stream of actions could keep the user waiting, or the assistant's last click could land
on a page the user just opened.

The server records which page took over. A second press from that page doesn't reset the list of
sites the user visited. If another page has since taken over, a late hand-back from the first page
can't release the second page's hold.

## What the assistant learns

The desktop is shared, so each piece of news about it goes to
[one thread](../assistant/threads.md#news-goes-back-to-its-thread). While an ask to take over
stands, that is the thread that asked. With no ask, it is the thread that used the computer last.
The thread that hears of a take-over or of the user watching also hears how it ended, even when
another thread has used the computer since.

When the user hands the computer back, the assistant can pick up from the window the user left in
front. The server checks the sites against the [rules](../policy/rules.md) that apply to the agent
it tells. That agent doesn't get the names of sites a rule denies. If a site the assistant can visit
includes a frame from one it can't, nixie withholds the text of the whole page when the user hands
back control.

If the sandbox can't report what the user did, the server can still return control and tell the
assistant. Even after a restart, the server can end a take-over without the original connection.

## What keeps the desktop awake

The user can open the work window while the assistant uses the computer. The window requests
`computer.watch` with `preview: true`. After the usual checks, the server waits for a desktop that
another connection already holds. Each preview uses a separate connection to that desktop, and the
connection closes when the desktop goes away. A preview accepts no keyboard, pointer or clipboard
input, sends no arrival or departure to the assistant and cannot start the desktop or keep it awake.

When the user chooses "Watch live" or opens the Computer page, the watch can start the desktop. The
assistant hears when the user starts and stops watching.

A card waiting for the user can depend on what the desktop shows. Closing the desktop while the card
waits could leave the user deciding about a page that no longer exists. When the desktop can go to
sleep, the server gives the browser a chance to save its sign-ins. To move the desktop to a new
version of its software, the server stops the sandbox before copying the browser profile and files,
so they can't change during the copy.
