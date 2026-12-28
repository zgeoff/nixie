# Settings and versions

The user can open the same note on two devices and change it on both. An edit that replaces existing
text identifies the version the user saw. That lets the server catch an edit that would silently
overwrite work from the other device.

```mermaid
flowchart LR
    Note[One version of a note] --> Phone[Phone]
    Note --> Laptop[Laptop]
    Phone -->|Saves first| New[Next version]
    Laptop -->|Saves from the old version| Stale[Server reports the current version]
```

The server keeps the values in the protected part of the [event log](event-log.md). The history can
still show who changed something and when after the words have gone.
[Credentials](../policy/secrets.md) have their own rules for use and renewal.

## Two edits at once

Suppose the phone saves a new title while the laptop changes the last paragraph. The server checks
the version of the whole note. It reports that the laptop's copy is out of date even though the two
edits changed different parts. The user can read the latest version before deciding how to combine
the changes.

If the only change is to add text at the end, the caller can leave out the version. The server
appends the text to the latest copy without replacing anyone else's work.

An edit that matches the current version and changes nothing adds no history. Once an edit has
created a version, sending it again with the old version number counts as an out-of-date edit. That
answer alone can't tell the user which device made the change.

## When a setting follows a different rule

A change to a setting can name the version it started from and get the same protection. It can also
leave the version out. In that case the server applies the change to the current settings even if
someone changed them in the meantime. Settings the change leaves out keep their values.

A feature uses its default when nobody has set a value or the user has erased it. If an upgrade can
no longer read a stored value, the feature uses its default and flags the affected setting.
Otherwise the user could believe a choice was still in effect.

## Reading the past

The server keeps each version of an item in full. Opening an old version doesn't require every
intermediate edit to be readable. If the server can't open a version, it reports damage. It never
substitutes another version's words.

A forgotten item disappears from lists. When looking up a version by ID, the server can still
distinguish a forgotten item from one that never existed.
