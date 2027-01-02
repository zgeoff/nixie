# memory

The model saves facts. Each fact has its words, one short line that stands for it in lists, a topic
and the records it came from. A starter rule allows the write, because it can be undone, and the
conversation shows the user a notice. The memory page lists every fact, and the user corrects,
moves, retires, restores, forgets and exports facts there.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- notice: open the counts under the reply, expand the tool calls and press a change such as
  "Remembered 1 fact". Check the words before pressing "Undo". When the change has no matching
  reply, open it in the conversation. A move of many facts has no undo.
- in-view: a turn's line counts the facts the model had before it, such as "2 memories", and opens
  to them. Each shows its short ID, its score and its first line, and opens to its whole text. The
  score is "–" when no search by words brought the fact.
- index: a transcript opens with an index of the facts, one row per topic with its count. A row
  shows each fact's ID and line, or only the newest ones once the topic is folded. When the index
  runs out of room, it only counts the topics it left out.
- memory-page: `/memory` opens with what is new this week and the topics. Links open the lists:
  nixie's self-notes, ending soon, unused, retired and forgotten.
- item: open a fact to edit its words or check who wrote it and which records it came from. In
  "History", pick an earlier version. On a phone, press "History" to open the same list. Check that
  you can read the old words and return to the current draft without losing an edit.
- several: tick facts and choose "Move", "Retire" or "Restore". Open "Selection actions" to change
  which agents can see them or to forget them. Check what you picked before confirming.
- system: a fact belongs to the agent that saved it. Open the fact and turn on "Share with all
  agents". Its row then says "System".
- whose: with two or more agents, each row names its agent, with "(Retired)" on a retired one. Pick
  in the combobox "Whose" to list every agent's facts, one agent's or the system ones. With one
  agent, the page shows neither the names nor the combobox.
- memory-off: with "Memory" unticked on an agent on `/agents`, that agent gets no index, recalled
  facts or news of changes. Its memory tools still work.
- forget-everything: open "All of memory" to export or forget every fact, even when you filtered the
  list. Check the count before confirming.
- export: "Export" saves a file from the browser. Can't be driven: the page says that it saved the
  file, and no command reads the download.
- host: `nixie memory-show`, `memory-edit`, `memory-retire`, `memory-restore` and `memory-forget` do
  what an opened fact's buttons do. On `local`, take `db` and `cli` from `data.endpoints` in
  `bun verify status`. To forget every fact in the test store, run
  `bun verify exec -- env NIXIE_DATA_PATH=<db> bun <cli> reset --only memories --yes`. Without
  `--yes`, nixie explains the reset and exits with status 2.

## How a user reaches it

- The model saves a fact during a turn of the conversation, as the [chat map](feature-chat.md) says.
- Open "Brain" in the main navigation. Try `/memory?query=bees` and open a fact. Press "Back to
  memory", then check the search term and keyboard focus.

## How to drive it

Queue a reply that saves a fact, then send a message. The fact cites the message you send, and its
line reads "a scripted note":

```wringer
bun verify action script-reply --memory 'The user keeps bees on the allotment.' --text 'I will remember that.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'I took the bees some sugar water today.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'I will remember that.'
```

Open the counts below the reply by ref, expand the tool count and open "Remembered 1 fact". Read
which fact the assistant added and follow its link to the saved text.

To script a fact with an end, a topic or a trigger, or any other call of memory's tools, pass the
calls yourself. `$message` in a list stands for the message you send next:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"memory_remember","input":{"text":"The hose is on loan","gist":"the hose is on loan","topic":"Garden/Tools","subject":"owner","sourceIDs":["$message"]}}]}' --text 'Kept.'
```

Correct the fact on its page:

```wringer
bun verify browser goto '/memory?query=bees'
bun verify browser click --role link --name 'a scripted note'
bun verify browser type --role textbox --name 'What nixie remembers' --value 'The user keeps bees behind the shed.'
bun verify browser click --role button --name Save
```

To check that the model hears of the correction, queue a reply with `--text` alone and send a
message, as above. Then count the requests that hold `Changed in memory by`:

```wringer
bun verify model received '--text=Changed in memory by'
```

- To see the index, save a fact, press "Start fresh", queue a reply and send a message. Then run
  `bun verify model received '--text=Your memory index'`.
- To see a fact end, save a fact with `until` a day ahead. Move the clock on with
  `action advance-clock --minutes 1440`, send another message, and count the requests that hold
  `Lapsed from memory [mem_`.
- To see a related fact, queue `script-reply` with `--skill-write`. Word the skill to match a fact
  that the transcript doesn't hold yet, such as one saved before you pressed "Start fresh". Check
  for the fact in the first request after the write's result.
- To see the notes that link to a fact, script `memory_remember`, `notebook_write`, `notebook_link`
  and `memory_recall` in one reply. Give `notebook_link` the IDs of the first two results, with
  `"fromNoteID":{"from":"notebook_write","field":"noteID"}` and
  `"to":{"from":"memory_remember","field":"itemID"}`. Then count the requests that hold
  `"linkedNotes":{"notes":[{"note":`.
- To see the moments that link to a fact, link the fact on a moment's page, as the
  [moments map](feature-moments.md) shows. Then script `memory_recall`, and count the requests that
  hold `"linkedMoments":{"moments":[{"moment":`.
- To have the model move a whole topic, script `memory_move_topic` with
  `{"from":{"topic":"Garden","subject":"owner"},"to":{"topic":"Yard","subject":"owner"}}`.
- To move facts of different kinds, tick them, press "Move" and type the new topic. Then choose
  whose they are: click the combobox "Whose it is", and press `ArrowDown` and `Enter` with
  `browser press`. "Move them" stays off until you do.
- To see that another agent can't recall a fact, add an agent on the Agents page and open a thread
  with it. Script `memory_recall` for the fact, before and after you turn on "Share with all agents"
  on the fact’s page, and read what the model got with `model received`.
- To see a forget, tick a fact and choose "Forget" in "Selection actions". Compare the events before
  and after with the query in [Drive this app](../SKILL.md#drive-this-app).

## Gotchas

- Every fact from `--memory` has the same line, so tell them apart by their short IDs.
- The model hears of a change once, at the next turn, and never of a change to a topic or a line
  alone, because the fact's words stay the same. A fact it recalled or saved in the same transcript
  doesn't come up again by itself.
- Save about 20 facts before you look for a related or triggered one. With a handful in the test
  build, a match by words can score too low to show.
