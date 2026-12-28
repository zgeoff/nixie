# Files and attachments

The user can upload a photo and then close the browser without sending the message. The server
already has the bytes, but the conversation has no attachment. The message and the right to open the
photo have to survive a restart together.

```mermaid
flowchart LR
    Upload[Upload] --> Staged[Staged file]
    Staged -->|Message commits| Saved[Saved file]
    Staged -->|Abandoned| Cleanup[Cleanup]
    Saved -->|Forget| Cleanup
    Saved -->|Thread can read| Picture[Picture for the model]
```

The [event log](event-log.md) keeps the record that opens a saved file. [Backups](backups.md) have
to account for the bytes even when they live outside the database.

## The gap between an upload and a message

The server stages encrypted bytes under a random ID. It holds the key in memory while the upload
waits. The action that claims the upload must come from the same actor and, when the upload names a
cause such as a session, the same cause. Knowing the ID alone doesn't let another session attach the
photo.

Saving the file records its name and key in the protected part of an event. The server releases the
key it held only after the transaction commits. If the message rolls back, the user can still try
again while the upload lasts. If the process dies first, the next process can discard the staged
bytes because it has lost their key.

Cleanup works from the server's records. It marks the file for removal before deleting the bytes, so
a late save can't succeed halfway through removal. A crash after deletion can leave the same work
for the next start. Removing a missing file therefore counts as success.

## A picture in another request

An attachment gives a thread access to a file. When the assistant asks to see a picture, a file
outside the thread's reach looks missing. A feature that needs to read a file for background work
has a separate way to read files it saved itself.

When a feature saves a file for an item, it passes the owner as `madeWith`. Forgetting the owner
also removes its unlisted files. The user can still open files saved separately on the Files page.

The server can shrink a picture on upload. It can fit the saved picture to a particular
[model](../assistant/models.md) again, or show a crop in more detail. A small picture in a request
says little about what the user can still open. For a
[drawing based on a photo](../connections/pictures.md), the right to read the photo and permission
to send it outside nixie are separate decisions.
