# Sandboxes

Code that a model wrote, and pages from outside, never run in nixie's own process. They run in a
sandbox: a small machine on a sandbox host, which nixie asks to make, wake, put to sleep and
destroy. A feature declares a kind of sandbox, with its image and its limits, and the sandboxes
service owns each sandbox's life. The service notes a sandbox in the store before it asks the host
to make it, so a crash at any moment leaves no sandbox that nixie doesn't know of.

```mermaid
stateDiagram-v2
  [*] --> noted: an open finds none
  noted --> awake: the host made it
  awake --> asleep: the last one closed it
  asleep --> awake: an open
  asleep --> moving: a new image
  moving --> asleep: its files are in a new sandbox
  awake --> [*]: removed
  asleep --> [*]: removed
```

A disposable sandbox lives for one use and is destroyed when it closes. A persistent one belongs to
a key, keeps its files, and sleeps between uses. The diagram shows a persistent one. A runtime is
the adapter that speaks to one sort of host. A carry-over is the feature's own code that copies the
files that matter from an old sandbox to a new one.

[Features](../server/features.md) says how a feature uses a service, and
[a sandbox's network](sandbox-network.md) says what a sandbox reaches and who may open it.

## One sandbox for a key

Everyone who opens a key shares its one sandbox. It sleeps once the last of them has closed it. A
kind can name an idle time, which delays that sleep, so a page opened by one action is still there
for the next. A feature that keeps something in a sandbox which must go with a forget removes the
key in the write that handles the forget.

After a restart, the clean-up destroys each disposable sandbox that the last nixie left and puts
each persistent one to sleep. A persistent sandbox of a kind with no carry-over holds nothing that
matters, so it is destroyed once it has gone unused for long enough.

A disposable kind can limit how many are open at once. A sandbox whose destroy failed keeps its
place until a later try destroys it, because it still takes the host's memory.

## Whether the host is there

The service knows from memory whether its host answers, and nobody waits to learn it. It asks the
host at a steady pace, in a pause too, because work that waits for the host never makes a call that
would show it is back. A silent host is asked sooner, at waits that double up to a limit.

Only silence counts against the host. A runtime reports a host it can't reach with a
`HostSilentError`, and a create that is slow or refused proves that the host answers. A call that
reaches its time limit is followed by a ping, and the host counts as silent only when that fails
too. So one bad image or one full disk never stops every turn.

While the host is silent, a turn of the conversation waits, and goes on by itself once the host
answers. An open is still tried, because the host may be back before the next ping. The exception is
a host that has never answered, where an open fails at once with the reason.

nixie starts while its host is down. A kind that needs a network the host can't enforce stops the
start. When the host answers only later, that kind alone stays closed until nixie restarts.

## Time limits

Each call to the host has a time limit, and so does each command of a carry-over. The service sets
no limit on a feature's own command in a sandbox, so the feature sets one. The limit for taking an
image is far longer, because the host may have to pull it. A carry-over as a whole has no limit,
because a large disk takes minutes.

A destroy that has begun never waits behind another call for the same sandbox. The runtime ends that
call, or a wake that hangs would keep its sandbox alive for good.

## Images

The service has the host take each kind's image at the start, and keeps trying after a refusal. A
refused image closes no other kind and never stops the start. An image with no digest does stop it,
because its name could later mean other code.

## Moving to a new image

When a release brings a new image, or a kind's limits or network change, the service moves each
persistent sandbox that has a carry-over, with nobody waiting for it. A move starts once the host
holds the image and the old sandbox sleeps. A copy taken while somebody has the sandbox open would
lose what they write after it. Until the move starts, an open shares the old sandbox.

The new sandbox takes the key only after the whole copy, in one write that also marks the old one
for destruction. A crash on either side of that write leaves one sandbox with all the files. The
write refuses when the old sandbox is no longer the key's own, so a key removed during a move never
comes back.

An open during a move waits for it, or is refused at once when its caller asks for that. An open
never starts a move. A failed move leaves the old sandbox in use, and the service tries again only
after somebody has used it and it sleeps, or at the next start. An open refused during a move
doesn't count as use, so a page that keeps asking can't keep a failing copy running.

A removed key ends the command that its move is running and refuses the next one. The service waits
a limited time for the copy to let go of both sandboxes, then destroys them.

## What the user and the log are told

The service's health check answers from memory. It fails while the host is silent, while the host
refuses an image, while a kind stays closed, and while the last open of a persistent sandbox failed.
Its reason names the image or the kind and leaves out the error, which may quote what ran.

The kernel of a sandbox kills a program that takes too much memory, and the program's own failure
seldom says so. The service reads the count of such kills before each sleep and destroy, and logs a
line when it has risen. It waits only briefly for the count, so a hung guest never holds up its own
destruction.
