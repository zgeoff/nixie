# Following a coding session

When the assistant asks another machine to work on a repository, the coding service runs that work
under its own rules. nixie decides whether to make the request and follows what comes back. The
remote session can keep working while nixie is offline, or finish before nixie even learns its name.

```mermaid
flowchart LR
    Request[Start request] --> Place[Save place in service history]
    Place -->|Start with a key| Service[Coding service]
    Service -->|Session identity| Local[Local session]
    Service -->|History and current state| Follow[Follow changes]
    Follow --> Local
    Local -->|Question or result| Thread[Waiting thread]
```

The [gateway setup](../../guides/coding-service.md) determines which machines the service can use.
The [send](../policy/sends.md) carries the key that lets the service recognise the same start
request again.

## Stopping a session before the service replies

Before asking the service to start, nixie saves a place in the service's history. That place lets it
pick up events that happen before the answer comes back. It also marks the point after which nixie
has to allow for a session already running elsewhere.

If a stop arrives before that point, nixie can cancel the start locally. Afterwards, the server may
have to repeat the start with the same key to find out which session to stop. It remembers that the
stop is still wanted if the service fails to answer. Taking a machine off the list of new targets
doesn't remove the need to settle a previous start.

## A question while nixie was away

The service's history tells nixie what happened. Its current state tells nixie whether a question
still waits. The server reads the state after the page of history and records both with its new
place in the history. It checks again which sessions it still follows, so a late page can't bring
back work the user let go or change the records of a replacement service.

Closing a finished session removes it from the tasks page but keeps its history and result.
