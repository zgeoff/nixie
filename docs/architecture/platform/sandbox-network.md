# A sandbox's network

The program inside a [sandbox](sandboxes.md) can't make a direct connection to another machine. The
server can give it a channel for a particular job, such as talking to a model provider, or let it
browse public sites through a proxy. A proxy is an intermediary that decides whether to open a
connection on the program's behalf.

```mermaid
flowchart LR
    Client[Model client] --> Broker[Model broker]
    Broker --> Provider[Chosen provider]
    Browser[Desktop browser] --> Proxy[Web proxy]
    Proxy -->|Public address and checks pass| Site[Website]
    Proxy -->|Private address| Refusal[Refusal]
```

## Permission for one job

A program that needs a single service can talk to a part of nixie that knows how to contact that
service. For example, the [model broker](../assistant/agent.md#where-the-providers-reply-goes)
handles a model request while keeping the provider's credential outside the sandbox.

In a disposable sandbox the server can make requests on behalf of the work that opened it, subject
to that work's [destination checks](../policy/outside-access.md). When the attempt or step ends, its
permission ends too. In a shared machine the server can't tell which of several callers caused a
request, so it doesn't lend one caller's permission to the shared channel.

## Permission to browse

A website can load images, scripts and other resources from many sites. Permission to contact one
named site can't authorise a sandbox with public web access. The action has to allow contact with
arbitrary sites. A page can therefore load resources from a site the user's rules would refuse as a
destination for a separate action.

The user can keep watching the desktop after the action that opened the view has finished. The
server checks that the desktop feature completed that action successfully and the user hasn't
forgotten it. A [restored server](backups.md) on hold won't accept that action to open the
connection.

The proxy stays with the machine while it's awake, so a page can continue loading between actions.
Putting the machine to sleep closes its connections. Waking it just to copy files during an upgrade
gives it no web access.

## What the proxy checks

For an unencrypted request, the proxy checks the address, headers and body for stored secrets before
sending anything. It refuses requests it can't read in full or scan. It handles one request per
connection so a second one can't slip through unchecked.

A public name can point to a private address. The proxy checks the addresses the name resolves to
and connects to an address it checked. It won't connect to a private address, the host itself or a
range the operator has blocked.

## Where encryption changes the checks

The proxy opens encrypted tunnels for the terminal and the browser. It checks the destination of
each tunnel. For a terminal command, the check ends at the host because the proxy can't read the
encrypted request.

The browser has its own route. Its controller asks nixie to check an HTTP request's address, headers
and any body bytes it can read before the browser sends it. For an upload, the browser passes the
request details to the controller without the file's bytes. For a WebSocket, the proxy checks where
the connection goes. The messages inside the connection go unread.

That arrangement depends on the sandbox keeping the browser's route private to its account. The
proxy can tell which route a request arrived on, but can't identify the program that made it. If a
host can't enforce the required network restrictions, nixie refuses to start with that sandbox
enabled. If the host first answers after startup, the affected kind stays unavailable until restart.

nixie scans for stored secrets to limit accidental disclosure. A value can look like a key and still
pass. A stored secret can escape detection if it's too short to match or arrives in a form the scan
doesn't recognise. The scan can't guarantee that an untrusted program with access to a secret will
keep it private.
