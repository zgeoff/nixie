# Request copies

The user can inspect what nixie sent to a model for a particular answer. The conversation alone
can't show which instructions, summaries and tool results the model received. A saved request can
still contain a message the user has forgotten.

```mermaid
flowchart LR
    Request[Request from a thread] -->|Copying enabled| Body[Remove detected secrets]
    Body --> File[Encrypted file]
    File --> Copy[Readable copy]
    Copy -->|Deletion or expiry| Key[Discard key]
    Key --> Remove[Remove file]
```

A copy holds the body of a request, without the headers that carry the provider's credentials. nixie
removes secrets it recognises before saving the body. Short values and values excluded from the
check can still appear in a copy.

## Which requests leave a copy

The Models page shows the controls only when the installation sets both `NIXIE_REQUEST_COPIES_DIR`
and `NIXIE_REQUEST_COPIES`. Compose and Pulumi set only the directory by default. Setting
`NIXIE_REQUEST_COPIES=off` lets the user turn copying on. With `NIXIE_REQUEST_COPIES=always`,
copying starts automatically. A choice the user saves on the Models page takes precedence.

A [turn](agent.md) can include several requests. Each copy describes one of them. A
[question outside a turn](asks-and-reads.md) leaves no copy. A failure to save a copy, such as a
full disk, leaves a gap in the record without stopping the request. The user can't tell from that
gap whether the model saw the request.

## What happens when the user forgets a message

A message can reach the model directly or through a tool result. In either case, the request copy
holds its own text. [Forgetting the message](../../decisions/0072-forget-is-narrow.md) leaves the
copy intact, even if nixie is still saving it when the user presses Forget.

The user can delete all request copies separately. This also turns copying off. If the server is
still writing a file when the user deletes the copies, it discards that file too. If a crash
interrupts the write, the server can find the unfinished file at the next start.

## How a copy disappears

Each copy has its own key. The server can discard that key at once, even when removing the file
takes longer. It checks again when the user downloads a copy because the user might have deleted the
copies on another device while the file was opening. The download bypasses the ordinary record of an
action's result, which would otherwise keep the same words again.

nixie keeps the files outside the folders it [backs up](../platform/backups.md). An
[export of the log](../../runbooks/export-the-log.md) leaves out the keys.

nixie removes the oldest copies as they reach the limits on age or space. A restored server waits
for the user to resume it before it expires copies, because the original server might still be using
the folder. The user can still delete the copies during that wait.
