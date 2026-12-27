# Request copies

nixie can keep a copy of what it sent to a model, so the user can see what the model knew when it
answered. nixie keeps none until the user asks for them, in the settings or on the Models page,
because each one holds the user's words. When the user forgets a message, a saved request that
quotes it stays readable.

The model providers feature owns the copies, and the agent's `onRequestSent` hook, which
[asks and reads](./asks-and-reads.md#hooks) describes, hands it each request.

## Where the bytes live

A distribution offers copies only when it gives them a storage. The standard one does when
`NIXIE_REQUEST_COPIES` is set and `NIXIE_REQUEST_COPIES_DIR` names a folder. With `always`, nixie
copies from its first start. With `off`, it waits for the switch on the Models page, which counts
over the setting once the user presses it. nixie refuses to start when that folder is inside the
files folder or the backup folder, because a backup takes both whole. For the same reason, copies
refuse a storage that keeps its bytes in nixie's own store.

A copy holds the request's body and none of its headers, so it never holds the key that pays for the
request. Every secret nixie knows is cut out of the body before the bytes are sealed. Each copy has
a key of its own, which only its record holds. When the user deletes a copy, nixie erases its key
before removing the bytes. An export of the log leaves the key out.

## Writing a copy

The bytes are written outside every transaction, so a slow disk never holds up other writes. A note
goes into the log before the bytes do. A crash between the two leaves a note with no copy, and the
next start removes whatever bytes it finds under it.

A copy that can't be saved, such as on a full disk, is lost and logged, and the request still goes
to the model.

## Removing copies

One worker removes the bytes of every copy that was dropped, even during a pause. It removes the
oldest copies past the days or the bytes that the distribution sets. What is left of a record goes
only after its bytes do, so the worker tries again when it can't remove them.

The user can also delete every copy, which leaves copying off. All of the copies are dropped in one
transaction, so nixie opens none of them from then on, and the worker wakes to remove them. A copy
whose bytes are still being written is dropped too. Whoever writes those bytes then removes them,
because the worker could look for them too early.

A restored store is the exception. Until the user lets it go on, the original nixie may still run
and use the same folder. The worker then ages out no copy, and removes only the records of copies
that aren't there. It still removes a copy that the user deletes.

## Reading a copy

The operation `models.read-copy` decides whether whoever asks may have a copy, and answers with its
size. The page then downloads the bytes from an address of their own, which asks the operation
again. The bytes never pass through the action, because the log would otherwise keep a second copy.
