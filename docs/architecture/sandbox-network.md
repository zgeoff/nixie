# A sandbox's network

Code that a model wrote and pages from outside run in a sandbox, so nixie trusts nothing they say
about where they go. No runtime gives a sandbox a network of its own. A sandbox reaches only the
ports that nixie forwards from inside it to the host, and what listens there decides what goes out.

A kind of sandbox has the network `none`, the default, or `public`. With `none`, its feature can
answer one port. With `public`, it reaches public sites through a proxy that nixie runs on the host.

```mermaid
flowchart LR
  closed[a sandbox with network none] -->|one port| answer[its feature's answer, on the host]
  answer -->|for a disposable one, the network of the work that opened it| site
  open[a sandbox with network public] -->|one or two ports| proxy[its own proxies, on the host]
  proxy -->|public address, no secret found| site
  proxy -->|anything else| refused
```

[Sandboxes](./sandboxes.md) says how a sandbox lives.

## What a sandbox is opened for

An opening names the send attempt, the thread's step or the finished action that it is for. When the
attempt or the step ends, every later call on the opening is refused, also when the attempt ran past
its time limit. An opening for a finished action lasts until its feature closes it. A persistent
sandbox itself stays for the others who have it open.

A public kind opens only for work whose action may contact any site. An action that names one site
can't open it, because a program in that sandbox could then contact them all. A finished action
opens one for a live connection, such as the user's own view of a desktop. The kernel accepts that
action only when it belongs to the calling feature, ended as done and hasn't been forgotten, and
never while a restored copy is held. Work that goes nowhere, such as a code run, names nothing and
gets no public kind.

A disposable sandbox's answer gets the network of the attempt or the step that opened it. So a
request from the guest leaves under the pass of that work, and reaches only the places the rules
allowed it. A persistent sandbox's answer gets no network, because those who have it open share it.

## The proxies

A public sandbox gets proxies of its own each time it wakes, and they end when it sleeps or goes.
They live with the sandbox and with no attempt, so an open page goes on loading between two acts.
Ending them cuts every connection through them. A sandbox that wakes only to have its files moved
gets none, because nobody asked it to reach the web.

The sandboxes service starts them, the network adapter builds them, and the distribution gives the
scan that says what counts as a secret. The runtime's one duty is to forward the ports, so a new
runtime can't weaken a check.

A proxy treats each unencrypted request the same way:

1. It reads the whole request, and refuses one that it can't read whole, such as a chunked or a very
   large body.
2. It scans the address, the headers and the body, as the site would get them, and refuses a request
   that holds a secret. A scan that fails refuses too.
3. It resolves the host, checks every address it has, and connects to the one it checked. Private
   addresses, the host's own and the ranges that the operator denies are never reachable.

It takes one request from each connection, because a second could leave unscanned. When the scan
refuses a request, the log names its rule and nothing of the request itself. The guest reads in the
reply why any other request was refused.

## Encrypted requests

A proxy can't read an encrypted request, so an ordinary one refuses every encrypted tunnel. A kind
can name one account of its guest in `tunnelAccount`, such as the account of a browser. That kind
gets a second proxy on a port of its own. The second proxy scans the host that a tunnel names, both
as the guest wrote it and as nixie looks it up. It checks the address of that host, then opens the
tunnel without reading what goes through.

Here nixie relies on a program of its own inside the guest, the driver of that account. Before the
driver lets a request be encrypted, it asks the second proxy to scan it, and the proxy answers with
the rule that refuses the request or with none.

That second proxy searches for the values nixie keeps. It skips the public shapes of keys, because
sites' own traffic matches those by chance.

The service tells the two accounts apart only by the port they come in on. Every program in the
guest can reach both ports unless the feature's image keeps the second from the others, so a kind
that names an account in `tunnelAccount` must do that. A sandbox stays on its old image until its
files have moved, so a kind that starts to name one takes a new name when its older images don't do
it.

## What this leaves open

The scan finds a secret only in the forms it knows, so a program can get one out by encrypting it
first, or by splitting it, such as over the labels of a host name. It finds no secret that is too
short for the log's scrubbing to look for. A program in a public sandbox gets a secret only when
nixie wrote the program. A page in a browser can also load parts from a site that a rule denies,
because the action that opened the browser allowed any.
