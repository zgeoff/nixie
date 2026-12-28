# Settings and versions

A feature often keeps a value that people change over time: a setting, or a text such as a note. A
helper for settings and one for versioned items keep such values for it, and both work the same way.
The value stays sealed in the event that set it, and the feature's tables hold only which event that
was, the version, the time and who did it. So a forget that erases the event erases the value
everywhere, and the history survives without the words.

Both run inside the feature's own transactions. [The event log](event-log.md) owns the events they
write, and
[secrets are stored apart from settings](../../decisions/0076-settings-and-secrets-are-two-stores.md).

## Two edits at once

An edit of a versioned item names the version it was made from. A change of a setting may name one,
and applies to any version when it names none. When two edits name the same version, the first
applies and the second is answered `stale` with the current version, so neither overwrites words its
author never saw. An edit that changes nothing is answered `unchanged` and adds no version. A repeat
of an edit that named its version and applied is answered `stale`, so it never applies twice.

## Settings

A setting reads as its default when nothing has set it, when the event that set it was erased, and
when the stored value no longer fits the schema. In the last case the read also names the key among
its issues, because the user chose a value that nixie isn't using.

## Versioned items

Each version of an item is stored whole, so any version that isn't forgotten can be read by itself.
A forgotten item leaves every list and reads as forgotten, never as missing, so a caller that holds
its ID can say what happened to it. A version whose event can't be opened reads as damaged.

A feature can check each change and refuse it with a code and a message.

## Old shapes

A stored value keeps the shape it had when it was written, because its event never changes. So a
schema that changes must go on accepting every shape it ever stored, or a setting falls back to its
default and a version reads as damaged.
