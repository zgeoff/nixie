# Glossary

Look up a word that nixie's pages, guides, API or architecture docs use in a sense of their own. The
tables are in order, from what you see each day to what runs underneath.

## What the assistant works on

| Term         | Meaning                                                                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent        | The part of the server that puts together requests for the model, follows up on tool calls and records what happened. See [how the assistant takes a turn](architecture/assistant/agent.md). |
| Assistant    | The part of nixie that you talk with. A [model](guides/models.md) decides what it says and which tools it uses.                                                                              |
| Brief        | The instructions of one task, which you can change on the task's page. Copy one from the [example tasks](guides/examples/tasks.md).                                                          |
| Conversation | The one line of messages between you and the assistant, on nixie's first page.                                                                                                               |
| Ongoing      | An ongoing task keeps its thread between starts. A one-off task gets a new thread each time. See [example tasks](guides/examples/tasks.md#watch-something-over-months).                      |
| Recording    | A sound file, such as a voice memo or a song, that you attach to a message. See [Recordings](guides/recordings.md).                                                                          |
| Task         | Work that the assistant does in the background, at a time, after an event or at once. See the [example tasks](guides/examples/tasks.md).                                                     |
| Task run     | One time that a task works, from its start to its report. The page "Past runs" lists the ones that ended.                                                                                    |
| Thread       | A line of work with messages of its own, such as the conversation, one task or one call. See [threads and triggers](architecture/assistant/threads.md).                                      |
| Transcript   | What the model reads as the history of a thread. nixie opens a new one after a summary or a fresh start. See [the conversation](architecture/assistant/conversation.md).                     |
| Trigger      | What starts a task or wakes the conversation, such as a time, a mail that arrives or a while with no message from you. See the [example tasks](guides/examples/tasks.md#answer-to-a-mail).   |
| Turn         | One round of the assistant's work, from what woke it to its last word. A turn can use many tools.                                                                                            |

## What happens to your messages

When you forget a message, nixie erases its words from that message. Copies in other records, such
as a saved model request, can remain.

| Term      | Meaning                                                                                                                                                                                                                                                                                                  |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cleared   | Every message stays. nixie drops the transcript that the assistant reads, and opens a new one. After a fresh start, the new transcript holds none of the old messages. After any other clear, it opens with your recent messages and the assistant's replies, and none from before the last fresh start. |
| Erased    | nixie destroyed the key that opens this record's words. The [event log](architecture/platform/event-log.md) still shows when the message existed.                                                                                                                                                        |
| Forgotten | You forgot the message, so nixie erased its words. The page keeps the message's place, author and time ([decision 0072](decisions/0072-forget-is-narrow.md)).                                                                                                                                            |
| Fresh     | Every message stays on the page, and the assistant can still look it up. After you press "Start fresh", the assistant's next turn has its memories and none of the old messages.                                                                                                                         |

## What the assistant may do

| Term          | Meaning                                                                                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Action        | One thing that the assistant, a task or you ask nixie to do, such as sending mail. nixie checks the caller's access before applying your rules. See [Actions](architecture/policy/actions.md).                            |
| Always asks   | Said of an action that nixie asks you about by itself, such as one that would let it do more, until a rule you wrote or approved lifts the question. When your approval takes a passkey tap, you answer the card alone.   |
| Approval      | Your yes to a card, on the "Approvals" page.                                                                                                                                                                              |
| Blocked place | A site, address or phone number that you or the assistant blocked. You can see it on the "Places" page. You can remove the [starter rule](architecture/policy/outside-access.md#what-a-place-means) that refuses contact. |
| Card          | A question on the "Approvals" page that shows what nixie wants to do, and waits for your answer. See [Cards and answers](architecture/policy/cards-and-answers.md).                                                       |
| Known place   | A site, address or phone number that you marked as known, or that the assistant marked with your permission. The starter rules let mail and texts go there without asking.                                                |
| Lapse         | What a card does when nobody answers it in time. nixie then doesn't do the action.                                                                                                                                        |
| Mandate       | A set of allow rules for one piece of work, which ends by itself. See the [example](guides/examples/rules.md#give-freedom-for-a-while).                                                                                   |
| Place         | Where an action goes outside nixie: a site, a mail address, a phone number or a tool server. In a rule, `nowhere` means that it stays inside.                                                                             |
| Routine       | Said of a card that you can approve together with others in one press.                                                                                                                                                    |
| Rule          | Your answer in advance to a kind of action: allow it, ask first or refuse it. See the [example rules](guides/examples/rules.md).                                                                                          |
| Starter rule  | One of the rules that nixie comes with. You can change or retire each one.                                                                                                                                                |

## What the assistant keeps and reads

| Term         | Meaning                                                                                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instructions | The words that every turn starts with: the persona and the prompts. See the [example instructions](guides/examples/instructions.md).                             |
| Layout       | On the "Instructions" page, the text that puts the parts of a prompt in order. On a screen, how its widgets are arranged.                                        |
| Memory       | The facts that the assistant keeps, also after a fresh start. The "Memory" page shows each one, with the messages it came from.                                  |
| Notebook     | The notes and checklists that the assistant writes and you read.                                                                                                 |
| Persona      | Who the assistant is and how it speaks, in your words. nixie comes with none. See the [example](guides/examples/instructions.md#a-persona).                      |
| Pinned       | Said of a fact that the assistant has before it in every turn, or of a picture that stays on the "Images" page.                                                  |
| Prompt       | The instructions that nixie gives a model for one kind of work, such as the conversation, tasks or a call. The "Instructions" page shows each one, part by part. |
| Retired      | Put away and no longer used, but still there to bring back. You can retire a fact, a skill or a rule.                                                            |
| Self-note    | A fact in memory that the assistant keeps about its own work.                                                                                                    |
| Skill        | A folder of instructions for one kind of work, which the assistant reads when the work matches. See [Bring in a skill](guides/bring-in-a-skill.md).              |
| Summary      | A short text that replaces the older part of a long transcript, so that the rest fits in the model.                                                              |
| Topic        | The heading that a fact is filed under in memory, such as `Health` or `Garden/Tools`.                                                                            |

## Devices and services

| Term           | Meaning                                                                                                                                                                                                                    |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Computer       | The desktop with a browser that the assistant uses. You watch it on the "Computer" page, where "Take over" gives you its mouse and keyboard.                                                                               |
| Enrolment code | A code that signs in a new browser once. `nixie enrol-code` prints one on the host, and the "Screens" page makes one for a screen.                                                                                         |
| Hand back      | To let the assistant use the computer again after you took it over.                                                                                                                                                        |
| Notice         | A message from your browser that something waits for you in nixie, or that nixie is calling. See [Notices](guides/notices.md).                                                                                             |
| Passkey        | What your phone or computer keeps to prove that you are there, with your face, finger or code. Its use is called a tap in the architecture docs, and one tap counts for 10 minutes. Some actions take a new tap each time. |
| Provider       | A service nixie calls to use a model. See [Models](guides/models.md).                                                                                                                                                      |
| Ring           | A call that the assistant starts. See [Voice calls](guides/voice-calls.md#let-the-assistant-ring-you).                                                                                                                     |
| Sandbox        | A small machine, apart from nixie, for work that nixie doesn't trust: calling a model, running code that a model wrote, or the assistant's computer. See [Sandboxes](architecture/platform/sandboxes.md).                  |
| Sandbox host   | The server that runs the sandboxes. See [Set up the sandbox host](guides/sandbox-host.md).                                                                                                                                 |
| Screen         | A browser that shows what the assistant puts on it. See [Wall screen](guides/wall-screen.md).                                                                                                                              |
| Tool           | One thing that the assistant can use, such as a web search. Its own tools are part of nixie, and a [tool server](guides/tool-servers.md) adds more.                                                                        |
| Tool server    | A program outside nixie that offers tools over MCP, the Model Context Protocol. See [Tool servers](guides/tool-servers.md).                                                                                                |
| Voice typing   | Talking to your phone's keyboard, which types what you say. nixie only asks the browser for the microphone. See [Recordings](guides/recordings.md#talk-instead-of-typing).                                                 |
| Widget         | A small page that the assistant writes for a screen. See the [example](guides/examples/requests.md#a-screen-on-the-wall).                                                                                                  |

## Running nixie

| Term     | Meaning                                                                                                                                                                           |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Held     | Said of a nixie that starts and does no work until you press "Resume nixie", such as after a [restore](runbooks/backup-and-restore.md#restore).                                   |
| Host     | The machine that nixie runs on. The server that runs the sandboxes is always called the sandbox host.                                                                             |
| Imp      | A virtual machine on a sandbox host that runs impz. The program there that makes imps is called impd.                                                                             |
| Origin   | The address that your browser opens, such as `https://nixie.example.com`. You set it in `config.yaml`.                                                                            |
| Root key | The key you need to open the store or restore a backup. [Locked vault entries](architecture/policy/secrets.md) need a separate key too. See [Compose](guides/compose.md#install). |
| Short ID | The short name of one record, such as `nte_4k2p` for a note. nixie's pages and commands use it.                                                                                   |
| Store    | The local database where nixie keeps its work. Attached files can live in a separate folder. See [Storage](architecture/platform/storage.md).                                     |

## In the API and the architecture docs

| Term         | Meaning                                                                                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actor        | Who asks for an action: you, the assistant or a part of nixie.                                                                                                                                                      |
| Adapter      | The part of nixie that talks to one outside system. See the [layers](architecture/server/features.md#layers).                                                                                                       |
| Capability   | What lets an actor run a set of operations. See [Features and operations](architecture/server/features.md).                                                                                                         |
| Distribution | A choice of features, how they work together and the policy they follow. See the [layers](architecture/server/features.md#layers).                                                                                  |
| Event        | A record of one change to what nixie knows. See [The event log](architecture/platform/event-log.md).                                                                                                                |
| Feature      | One part of what nixie does, such as reminders, that a distribution can leave out. See the [layers](architecture/server/features.md#layers).                                                                        |
| Impact       | What an operation says it would do before it runs: the data it changes, the places it reaches, and whether you can undo it. Your rules match on it. See [Features and operations](architecture/server/features.md). |
| Kernel       | The part that checks, runs and records every action. See the [layers](architecture/server/features.md#layers).                                                                                                      |
| Operation    | One kind of work, such as sending mail. See [Features and operations](architecture/server/features.md).                                                                                                             |
| Port         | A connection that lets one part of nixie ask another for a specific service. See [Features and operations](architecture/server/features.md).                                                                        |
| Projection   | A view of events that nixie can rebuild from the log. See [The event log](architecture/platform/event-log.md).                                                                                                      |
| Question     | The record behind a card. See [Cards and answers](architecture/policy/cards-and-answers.md).                                                                                                                        |
| Ruling       | What the rules decide about one action: allow, ask or deny.                                                                                                                                                         |
