# What the assistant remembers

The assistant can keep a fact in memory, preserve a stretch of conversation as a moment or write a
note to work on later. These have different relationships to their sources. Forgetting a message can
remove a quotation while leaving a conclusion the assistant wrote in its own words.

```mermaid
flowchart LR
    Message[Message] -->|Cited by| Item[Memory item]
    Item --> Topic[Topic index]
    Item -->|Pinned words| Context[Model context]
    Topic --> Context
    Message -->|In a saved stretch| Moment[Moment]
    Note[Note] -->|Link| Message
```

The [event log](../platform/event-log.md) tracks which records copy words from others.
[Search](../platform/search.md) can find an item without the model carrying its full text in the
[conversation](conversation.md).

## What enters the transcript

A thread with memory can get the pinned items and a topic index when its transcript opens. As the
turn continues, nixie can tell the model which pins changed since it last heard about them. The
model can also get items that match the work at hand. The subject and version travel with the words
so the model can change what it read without overwriting a
[later edit](../platform/settings-and-versions.md).

The index groups items by topic path. When space runs short, nixie folds large subtopics first,
keeping a count and the gist of recent items. An item missing from the index can still exist. Even a
short gist can quote a forgotten fact, so the index names each item whose words it shows.

The assistant can cite where it learned something. If the user forgets that source, the citation can
show that it is gone while the memory item remains. Forgetting the item itself reaches copies of its
words in model context.

## The edges of a moment

The assistant can keep a stretch between messages or tool calls. nixie resolves both ends to
positions in the log before keeping the stretch. More messages arriving during the save cannot move
the end past what the assistant selected.

A moment can keep the words of a tool result past the result's ordinary expiry. The copy names the
action so that forgetting the action still takes those words. A tool call in progress can lack an
action to follow. In that case the moment keeps just its name.

## Notes and their links

The assistant can mark a note private. The user can still open it and can see its words in activity
and tool details. When the user leaves private notes out, the notebook leaves them out of incoming
link counts too. Otherwise even a list of ordinary notes could reveal a private connection.

Retiring a note leaves it available to read but closes it to new links. A note can retire on a date
in a particular zone. The notebook uses the first instant of that date, since the clock can skip
midnight. A link to a forgotten record can show that its target is gone without keeping a second
copy of the target's text.
