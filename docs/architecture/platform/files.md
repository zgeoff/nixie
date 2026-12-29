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
    Saved -->|Picture requested| Picture[Copy for the model]
```

The [event log](event-log.md) keeps the record that opens a saved file. [Backups](backups.md) have
to account for the bytes even when they live outside the database.

## The gap between an upload and a message

The server encrypts the photo and gives the upload a random ID. Until someone saves it, the server
holds the key in memory. The caller that attaches the photo must be the one that uploaded it. If the
upload came from a particular session, that session must claim it too. Knowing the ID alone doesn't
let a second device attach the photo.

Saving the file records its name and key in the protected part of an event. The server lets go of
the key in memory only once it has saved both the message and the attachment. If the server fails to
save the message, the user can still try again while the upload lasts. If the server restarts first,
it loses the key and can discard the abandoned upload.

Cleanup works from the server's records. It marks the file for removal before deleting the bytes, so
a late save can't succeed halfway through removal. A crash after deletion can leave the same work
for the next start. Removing a missing file therefore counts as success.

A [restored copy](backups.md) can see an upload waiting even though the original server has since
saved it. If the bytes live outside the database, cleaning up that upload could destroy the
original's file. While holding the restored copy for the user, nixie drops the record of the staged
upload and leaves those external bytes alone.

## Saved files

The assistant can open a saved file by ID from any thread. A feature that needs to read a file for
background work has a separate way to read files it saved itself.

An agent working in an ordinary thread can use a file ID to open a file the user uploaded or the
agent made, including files from other threads.

A [picture in the library](../connections/pictures.md) has a private file. The server removes that
file when the user [forgets the picture](event-log.md#erasing).

A photo the user uploads with a message has its own identity. Even though the ordinary Files list
leaves uploads out, the assistant can still read the photo after the user forgets the message. The
user doesn't need to save it again for it to survive.

## Pictures for the model

The browser converts HEIC pictures to JPEG before uploading them. The server keeps the bytes it
receives from chat intact. When the assistant asks to see a picture, nixie sends the
[model](../assistant/models.md) a copy without metadata. nixie can resize the copy or show a crop in
more detail. A small picture in a request says little about what the user can still open. For a
[drawing based on a photo](../connections/pictures.md), the right to read the photo and permission
to send it outside nixie are separate decisions.
