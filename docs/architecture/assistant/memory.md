# What the assistant remembers

The assistant can keep a fact in memory, mark a stretch of conversation as a moment or write a note
to work on later. A fact or note keeps its own words. A moment points back to the original messages,
so forgetting a message leaves a gap in the moment.

```mermaid
flowchart LR
    Message[Message] -->|Cited by| Item[Memory item]
    Item --> Topic[Topic index]
    Item -->|Pinned words| Context[Model context]
    Topic --> Context
    Message -->|In a saved stretch| Moment[Moment]
    Note[Note] -->|Link| Message
```

The [event log](../platform/event-log.md#erasing) erases the item the user selects.
[Search](../platform/search.md) can find an item without the model carrying its full text in the
[conversation](conversation.md).

## What enters the transcript

The assistant can start a [thread](threads.md) with the full text of pinned memories and an index of
topics. If a pin changes during the work, nixie can tell the model what changed. It can also bring
in memories that match the work at hand. The model knows which version of an item it read, so it can
update that item without overwriting a [later edit](../platform/settings-and-versions.md).

The index groups items under topics and subtopics. When space runs short, nixie shortens large
subtopics first, keeping a count and the gist of recent items. An item missing from the index can
still exist.

The assistant can cite where it learned something. If the user forgets that source, the citation can
show that it is gone while the memory item remains. Forgetting the memory item itself removes it
from memory and its index. The model can still read the words in an earlier
[transcript](conversation.md).

## The edges of a moment

The assistant can keep a stretch between messages or tool calls. nixie resolves both ends to
positions in the log before keeping the stretch. More messages arriving during the save cannot move
the end past what the assistant selected.

The user's note on a moment and the assistant's reflections stay even if they quote a forgotten
message. A moment also keeps its own copy of a tool result. The copy survives if the result expires
or the user forgets the action. When a tool call is still in progress and has no action to follow,
the moment keeps just its name.

For memory recall, the moment keeps item IDs and versions. This lets a task read the moment without
gaining access to the recalled words. When the user opens the moment, nixie looks up the current
words of each item the user can still read.

Forgetting the moment removes its title, note, reflections and copies of tool results. The
conversation it came from stays.

## Notes and their links

The assistant can mark a note private. The user can still open it and can see its words in activity
and tool details. When the user leaves private notes out, the notebook leaves them out of incoming
link counts too. Otherwise even a list of ordinary notes could reveal a private connection.

Retiring a note leaves it available to read but closes it to new links. A note can retire on a date
in a particular zone. The notebook uses the first instant of that date, since the clock can skip
midnight. A link to a forgotten record can show that its target is gone without keeping a second
copy of the target's text.
