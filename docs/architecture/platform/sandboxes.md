# Sandboxes

The assistant can run a program or read an unfamiliar web page without running that code inside the
server. The server asks a separate host for an isolated machine called a sandbox. Some work needs a
fresh machine each time. Other work, such as using the
[assistant's desktop](../connections/computer.md), needs to pick up where it left off.

```mermaid
flowchart LR
    Server -->|One use| Fresh[Disposable sandbox]
    Fresh -->|Work ends| Destroy[Destroy]
    Server -->|Open desktop| Awake[Persistent sandbox]
    Awake -->|Last use ends| Asleep[Asleep]
    Asleep -->|Open again| Awake
    Asleep -->|Upgrade| Replacement[Replacement with saved files]
    Replacement -->|Open| Awake
```

The [sandbox host guide](../../guides/sandbox-host.md) covers setup. The
[network](sandbox-network.md) limits what programs inside a sandbox can reach, even while the
sandbox is awake.

## What survives between uses

A disposable sandbox lives for one use, such as reading a web page. If the host fails to destroy it,
nixie keeps counting it against the limit on simultaneous uses. Otherwise a host that couldn't
remove old machines could run out of memory making new ones.

Several actions can share a persistent sandbox. A page the assistant opens can still be there when
the user starts watching the desktop. The machine stays awake until everyone has finished, sometimes
with an idle period so the next action can continue right away. Putting it to sleep keeps its files.
Once a machine has been idle long enough, nixie can discard it if the feature has no files to
preserve.

The persistent sandbox that reads a
[model provider's reply](../assistant/agent.md#where-the-providers-reply-goes) can serve later
requests for the same transcript, which share a cache key. A thread can use several keys as its
transcript changes. When nixie removes the transcript, it requests removal of the sandboxes for all
those keys because their memory can hold the thread's words. It does the same when an agent is
retired, or removed from the thread, with a turn under way or its next check scheduled. When the
agent has neither, nixie doesn't request removal of its sandboxes. It leaves them to the regular
clean-up, which removes a sandbox that has gone unused for a day.

## After a crash

The server records a sandbox in the [store](storage.md) before asking the host to create it. If the
host creates the machine but the server never hears back, the next server still knows to look for
it. It works from its own records because the same host can serve other installations.

On restart, the server destroys abandoned disposable machines and puts unused persistent ones to
sleep. A command that has stopped answering can't block destruction forever. When the host reports
that it killed a program for using too much memory, the server can record that cause even if the
program never had a chance to explain.

## When the host stops answering

A full disk can prevent the host from making a desktop while it can still do other work. The server
distinguishes a refusal from silence. If a request times out, it checks whether the host still
answers before making the conversation wait.

The server can start while the host is down. Until the first successful contact, an attempt to open
a sandbox fails immediately. The server keeps checking even while nixie is paused, so it can notice
a recovery without waiting for new work. A conversation waiting for the host can continue when the
host answers again.

## Moving to a new image

An image is the starting software for a sandbox. The server requires a digest that identifies the
exact image, because a name could refer to different software tomorrow. If the host can't obtain one
image, the server retries without preventing other kinds of sandbox from working.

An upgrade can change the image, resource limits or network a sandbox needs. When files have to
survive the move, the server waits until the host has the new image and the old machine is asleep.
Copying a live desktop could miss writes that happened after the copy started. Until the move
starts, work can still use the old machine. During the move a caller can wait or get an immediate
refusal.

Once the copy finishes, the server records the replacement and retires the old machine in a single
change. Even if the server crashes, it can tell which copy to use. A failed copy leaves the old
machine in use. The server can try again after another use or on restart. If the user requested
removal during the copy, the replacement can't bring the discarded machine back.
