# What the assistant remembers

The assistant can keep a fact in memory, mark a stretch of conversation as a moment or write a note
to work on later. A fact or note keeps its own words. A moment points back to the original messages,
so forgetting a message leaves a gap in the moment.

```mermaid
flowchart LR
    Message[Message] -->|Cited by| Item[Memory item]
    Item --> Topic[Topic index]
    Topic --> Context[Model context]
    Message -->|In a saved stretch| Moment[Moment]
    Note[Note] -->|Link| Message
```

The [event log](../platform/event-log.md#erasing) erases the item the user selects.
[Search](../platform/search.md) can find an item without the model carrying its full text in the
[conversation](conversation.md).

## Who sees an item

A memory item, a note or a moment belongs to the agent that made it, and only that agent and the
user can find or open it. Marking it system lets every agent see it. nixie works out whose an item
is from who made its first version. A retired agent keeps what it made. When nixie imports the
agents of an existing installation, it marks items that predate the agents as system and keeps the
record of who wrote them.

Every list, search and read by ID covers only the items that whoever asks can open. nixie takes who
is asking from the actor of the action and never from its input. An item out of reach reads like one
that does not exist. A link to it shows only the type of its target.

An agent's memory setting decides only whether nixie puts the memory index, recalled memories and
news about changed memories in front of it in a thread, and the index in a call. It never takes a
tool away from the agent or hides an item.

An agent can edit and retire a system item that another agent made. Only the agent that made it, or
the user, can forget it or make it agent level again. A system moment shows the messages and tool
results of its stretch to every agent that opens it, and no other part of the thread.

## What enters the transcript

An agent with memory on gets an index, news and recalled memories, which hold its own items and the
system ones.

The assistant can start a [thread](threads.md) with an index of topics. If memory changes during the
work, nixie can tell the model what changed. It can also bring in memories that match the work at
hand. The model knows which version of an item it read, so it can update that item without
overwriting a [later edit](../platform/settings-and-versions.md).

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

Forgetting the moment removes its title, note, reflections and copies of tool results. The
conversation it came from stays.

## Notes and their links

The assistant can mark a note as one of its own. The notebook lists those notes below the other
notes and marks them in search results. The user opens them the same way as any other note. The mark
does not change which agents see the note. The notebook counts links to and from the assistant's own
notes like any other links between notes.

Checklist item numbers stay fixed because a link can start from an item identified by number.
Removing an item leaves a gap in the checklist and deletes its outgoing links from the notebook.

Retiring a note leaves it available to read but closes it to new links. A note can retire on a date
in a particular zone. The notebook uses the first instant of that date, since the clock can skip
midnight. A link to a forgotten record can show that its target is gone without keeping a second
copy of the target's text.
