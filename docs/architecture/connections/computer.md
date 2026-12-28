# Control of the assistant's desktop

The user can watch the assistant's computer or take over to finish a step in person. The desktop
stays the same when control changes hands. The server decides who can act, even while the guest that
runs the desktop is busy or out of contact.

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

The server records which page took over. A second press from that page doesn't restart the guest's
account of the sites the user visited. If another page has since taken over, a late hand-back from
the first page can't release the second page's hold.

## What the assistant learns

When the user hands the computer back, the assistant can pick up from the window the user left in
front. The server checks the sites against the [rules](../policy/rules.md) that apply to the
assistant. A denied site loses its name in the account of the visit. A denied frame is enough to
keep the words of the whole front page out of the message.

If the guest can't describe the hand-back, the server can still release the hold and tell the
waiting thread. A restart can therefore end a take-over even after the connection that witnessed it
has gone.

## What keeps the desktop awake

A card waiting for the user can depend on what the desktop shows. Closing the desktop while the card
waits could leave the user deciding about a page that no longer exists. When the desktop can go to
sleep, the server gives the browser a chance to save its sign-ins. For a move to a new image it
stops the guest before copying the profile and files, so they can't change during the copy.
