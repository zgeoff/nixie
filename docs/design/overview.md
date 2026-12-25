# nixie v2

nixie is a personal assistant that one person runs on hardware they control. It works in the
background, inside rules you set once, and can always show you what it did and why.

Version 1 works, and people can rely on it. Its features grew into each other, so a small change
could touch ten modules and every test. Version 2 keeps what v1 does and changes what it stands on:
a core that holds everything features share, features that never know about each other, and a thin
layer that joins them. The architecture has to hold when agents build on it for months with nobody
watching, and when someone else builds a nixie of their own.

These pages hold two kinds of design. Those in `core/` are ready to build from. Those in `features/`
are early sketches, one for each feature, written to test the core before anyone builds it. In both,
"you" is the person nixie works for.

## How it fits together

```mermaid
flowchart TB
  dist["distribution: chooses, wires, sets the options"]
  features["features: reminders, mail, tasks, rules"]
  services["core services: threads, agent, timers, secrets, files, devices, sandboxes"]
  kernel["kernel: actions, sends, the event log, forgetting"]
  adapters["adapters: one outside system each"]
  dist --> features
  dist --> adapters
  features --> services
  services --> kernel
```

- **The kernel** runs every action through one path, records it in one log, and makes every request
  that leaves nixie. It holds no opinion on what is allowed.
- **A core service** does one job that many features need, such as keeping a secret or waking a
  thread at a time.
- **A feature** is what you would miss if it went. It uses the kernel and the services, and never
  imports another feature or an adapter.
- **An adapter** speaks to one outside system.
- **A distribution** is one nixie. It lists the features, joins them, and sets every option, such as
  what asks you first. It holds no machinery of its own.

## One request, there and back

You write: "Tell Sam that 10 still works on Saturday."

1. The [web server](core/web-server.md) runs the post as your device's session. The message lands in
   the conversation's [thread](core/threads-and-triggers.md) and wakes it.
2. The [agent](core/agent.md) builds a request from the thread and asks the model. The model asks
   for `mail.send` with a tool use.
3. That becomes an [action](../architecture/actions.md). Mail says what it would do: send to Sam's
   address, through the mail service's site, with no way to undo it.
4. Your [rules](core/rules.md) judge that. If one allows mail to Sam, the action goes on. If not,
   you see [a card](../architecture/cards-and-answers.md), where you can change the words before you
   approve.
5. The kernel commits the action and the mail to send in one write. Only then does
   [the send](core/sends.md) start, with [a network](core/outside-access.md) that reaches the mail
   service's site and nowhere else. The [secrets](core/secrets.md) service adds the key as the
   request leaves, so neither mail nor the model sees it.
6. If nixie crashes here, it looks for the mail in the mailbox when it starts again. It never sends
   again on a guess.
7. The outcome is recorded, and the assistant tells you. The activity page shows each step from the
   record, with no model in between.
8. Sam answers. Mail's poll finds the reply, and the wait that mail set wakes the conversation.

A forget can come at any step. It erases an item, what nixie copied from it and the results of the
actions that opened it, and still finishes when a feature is broken. See
[events and forgetting](core/events-and-forgetting.md).

## Writing a feature

This is the reminders feature, which is built, cut to one operation. It says what it stores, what it
uses and what it does. It knows nothing of the conversation, the rules or the page.

```ts
export function createReminders(options: ReminderOptions) {
  const kit = defineFeature<RemindersTables>()({
    name: 'reminders',
    subjects: { reminder: { shortIDPrefix: 'rem', forget: 'plain' } },
    uses: {
      messages: threads.messages.use({ due: reminderDue }),
      due: timers.use<RemindersScope>({ onDue: (tx, due) => ring(tx, due) }), // delivers a message
    },
  });

  const set = kit.operation({
    description: 'Sets a reminder that comes once or repeats, and returns …', // what the assistant reads
    input: setReminderInput, // a name, a note, and one time or a schedule
    check: findWhenIssue, // refuses what can no longer work, so no card shows for it
    impact: () => CHANGES_REMINDER, // what the rules judge
    describe: describeReminder, // what a card shows, and which parts you can change
    expiresAtMs: (input) => ('at' in input.when ? input.when.at : null), // when its card closes by itself
    apply: async (tx, input) => {
      if ('at' in input.when && input.when.at <= tx.action.appliedAtMs) {
        return refuse(PAST); // the time may have come since check
      }

      const reminder = tx.newSubject('reminders.reminder');

      // An event names each subject whose words it copies. These words are the reminder's own.
      await tx.append({ kind: 'reminders.set', subject: reminder, copies: [], payload: input });
      await writeReminderTimer(tx, reminder.id, input.when); // kit.uses.due.at, or .repeat

      return done(await readChanged(tx, reminder.id, input.when)); // its ID and its next times
    },
  });

  return {
    feature: kit.feature({
      operations: { 'reminders.set': set },
      projections: [kit.projection(reminderProjection)], // its table, rebuilt from the log
    }),
  };
}
```

From that one operation, nixie gets a tool for the assistant, an action for the page, a function for
scripts, a card, a record and a forget. The distribution adds the feature to its list, says who may
run each operation, and gives it the thread that hears a reminder.

Never show a card whose action can do nothing. Do this for each operation that you write or bring
across from v1:

- Refuse the action in `check` when it would do nothing, such as a cancel of a reminder that already
  came. No card goes up. Test for it again in `apply`, because things can change up to that point.
- Name each thing that `check` depends on, such as the reminder, in the impact's `uses`. In each
  commit that changes one, call `tx.withdrawQuestions` for it, which closes the cards that name it.
  A forget closes them with no call.
- Name a subject of the feature's own as well when `check` depends on another feature's thing,
  because a feature can close only the cards that name its own subjects. For an action that skips
  the next time of a wait, name both the wait, which the threads service owns, and its timer.
- When the action works only until a set time, such as a reminder's due time, return that time from
  `expiresAtMs`. For an action that takes a `when`, return `waits.pickTooLateAtMs(when)`, because
  only the trigger's feature knows the time.
- Leave a thing that has no short ID out of `uses`. It gets one with its first event. An "Always
  allow" rule holds an action to the short ID of each thing it uses, so nixie can't offer the rule
  for a thing without one. A card that is already up then stays, and `apply` refuses your yes. A
  backup works this way: its card stays while an earlier backup waits to be sent.
- When a thing in `uses` comes and goes, such as one run of a task, add its type to `neverNamed` in
  the distribution. nixie then leaves the thing out of an "Always allow" rule, so the rule still
  covers the next one.

## When the designs don't answer

Take these in order. The first one that settles the question wins.

1. **Start from the cases.** Trace the features that need a thing before you choose its shape. A
   shape with no case behind it doesn't go in.
2. **Look at v1 first.** v1 is the floor. Keep its behaviour unless the design says why not, and
   bring its test across. Don't change what the model reads or does unless the work is about that.
3. **Do each core piece whole.** It does everything that v1's features need from it. A cut corner
   means opening the core again for each feature.
4. **Keep the boundaries hard.** Features never know about each other, and no package exists to
   bridge two of them. When a boundary is in the way, move the code to the package that owns it.
   Hold each boundary with a type or a check that CI runs. Nobody reads the code to spot a break.
5. **Leave consent to the distribution.** A feature says plainly what an action would do. Whether
   that asks, needs a tap or runs is a setting, so a cautious default never enters the core.
6. **Let a distribution be long, and never clever.** When a second distribution would have to write
   the same thing again, that thing belongs in a package. For each choice, say who has to get it
   right: the core, the feature's author or the distribution's author. Prefer the core, then a type
   error.
7. **Don't over-engineer.** Say what each guard is for, and drop one that guards an obscure case.
   Keep every exported interface as small as its users allow. A new property on an operation has to
   be a part of its life, from the request to its result. Anything else belongs to the feature or
   the distribution. Never guard against the person nixie works for. They know what a rule does, so
   tell them plainly and let them.
8. **Never leave a dead end.** An error says how to get past it, and nixie gets going again by
   itself where it can.
9. **Name things plainly.** A name that shows one part knowing another's insides marks a leak in the
   design. Use one word for one thing. One run of an operation is an action, and a model asks for
   one with a tool use. A call is only ever a phone call. Choose names yourself and go on. The owner
   reads the whole list of public names once, at the end of the core, because a rename is
   mechanical.

Bring the owner, who approves these designs, a choice when it changes how nixie feels to use, or
when it can't be undone. Show it as code, in plain words, with the answer you would pick.

## What is core, and what is scope creep

| The work                                                                                                              | What it is                                           |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Something the platform must do before v1's features can move, such as an approval that expires                        | core, even when it turns up late                     |
| A feature itself, such as mail, while the core isn't finished, or behaviour that v1 lacks and that does little for v2 | scope creep                                          |
| A bug fix, or a better way for you or the assistant to do what v1 does                                                | welcome, when it doesn't hold up a piece of the core |

## How the core is proved

- **One nixie, two ways for a model to act.** The standard distribution offers the regular tools and
  [scripts](../architecture/scripts.md), where the model writes a program that uses nixie. Both
  reach the same operations under the same rules, and no feature writes a line for either.
- **A second, small nixie.** [`apps/small`](core/distribution.md) has no rules feature, a policy of
  about 30 lines, and one feature that goes outside with a key. It copies nothing from the first.
  Tests take it through its first hour, from installing to restoring a backup.
- **One real tool server.** Neither of those adds a feature while nixie runs. Connecting an
  [MCP](features/mcp.md) server, using a tool and disconnecting it does, and goes outside with a
  secret too.

The core is finished when these pass and no core step in the tracking issue is left. A review with
nothing left to say is not a condition.

## Working from this set

- **Start from the tracking issue.** It alone says what is next and what is done. No page here holds
  a status.
- **Build from one design, and the contracts it links.** Stop when you have met the step's "Ends
  when" in the tracking issue.
- **Fix the design first.** When a contract turns out wrong, change it in the page that owns it, and
  check who else relies on it, before any code goes round it.
- **Finish a sketch before you build it,** then check the feature against v1 as it stands that day.
- **Check each design against the vision in [the agent guidelines](../../AGENTS.md), the engineering
  principles and the shape on this page.** Say in the pull request what the check found.
- **Have each finished design checked before you build it,** by someone who didn't write it, against
  v1 and the contracts it links. Say in the pull request who checked what.
- **Fold a built design into [the architecture docs](../architecture/) and delete it here.**
- **Keep no notes elsewhere.** Use a design, the issue or a [decision record](../decisions/).

## The core designs

| Area                     | Page                                                                 | What it settles                                           |
| ------------------------ | -------------------------------------------------------------------- | --------------------------------------------------------- |
| Acting                   | [Actions](../architecture/actions.md)                                | the path from a request to its result                     |
|                          | [Cards and answers](../architecture/cards-and-answers.md)            | asking you, and hearing what you changed                  |
|                          | [Rules](core/rules.md)                                               | what the rules judge, and which rulings win               |
|                          | [Suggested rules and mandates](core/suggested-rules-and-mandates.md) | rules that nixie offers, and rules that end               |
| Reaching outside         | [Sends](core/sends.md)                                               | changing something outside once, and saying what is known |
|                          | [Outside access](core/outside-access.md)                             | a network for one piece of work and its named places      |
|                          | [Background network](core/background-network.md)                     | the same for polls, calls and renewals                    |
| Secrets and models       | [Secrets](core/secrets.md)                                           | keeping keys and passwords that no feature reads          |
|                          | [Page fills](core/page-fills.md)                                     | typing a password or a card into a page                   |
|                          | [Browser sign-ins](core/browser-sign-ins.md)                         | connecting an outside account                             |
|                          | [Model providers](core/model-providers.md)                           | several at once, and a model for each kind of work        |
|                          | [Signing in with a code](core/model-code-sign-in.md)                 | connecting a model plan                                   |
| Threads and the agent    | [Threads and triggers](core/threads-and-triggers.md)                 | inboxes, waits and what wakes them                        |
|                          | [Steps of a thread](core/thread-steps.md)                            | what runs when a thread wakes                             |
|                          | [Times and the user's zone](../architecture/times.md)                | times, schedules and late ones                            |
|                          | [The agent](core/agent.md)                                           | the loop that runs a model on a thread                    |
|                          | [What a message shows the model](core/agent-pictures.md)             | pasted words, files and pictures                          |
|                          | `core/tool-surface.md`                                               | operations as tools, found when they are needed           |
|                          | [Scripts](../architecture/scripts.md)                                | one tool that takes a program                             |
| What nixie keeps         | [Events and forgetting](core/events-and-forgetting.md)               | the log, and what a forget takes                          |
|                          | [Stored shapes](core/stored-shapes.md)                               | opening a store that an older release wrote               |
|                          | [Files](core/files.md)                                               | keeping, listing and showing them                         |
| The web and your devices | [Web server](core/web-server.md)                                     | everything a device asks for, as that device              |
|                          | [Web connections](core/web-connections.md)                           | live connections, frames and sign-in returns              |
|                          | [Web client](core/web-client.md)                                     | the shared half of the page, and each feature's half      |
|                          | [Devices and taps](core/devices-and-taps.md)                         | signing in, passkeys and getting back in                  |
|                          | [Browser lock](core/browser-lock.md)                                 | covering a browser you leave open                         |
| Running it               | [Distribution](core/distribution.md)                                 | one function that puts a nixie together                   |
|                          | [Starting and settings](core/starting.md)                            | starts, stops and the environment                         |
|                          | [Backup and restore](core/backup-and-health.md)                      | copies elsewhere, and starting from one                   |
|                          | [Health and logs](core/health-and-logs.md)                           | knowing that something is wrong                           |

## The feature sketches

| Area                     | Page                                                     | What it covers                                       |
| ------------------------ | -------------------------------------------------------- | ---------------------------------------------------- |
| With you every day       | [Conversation](features/conversation.md)                 | the one thread between you and the assistant         |
|                          | [Activity](features/activity.md)                         | what nixie did and why, and what it is doing now     |
|                          | [Moments](features/moments.md)                           | stretches of the conversation kept whole             |
|                          | [Reminders](features/reminders.md)                       | notes that come back at a time                       |
|                          | [Notifications](features/notifications.md)               | hearing that something waits for you                 |
| What the assistant knows | [Memory](features/memory.md)                             | facts about you, with where they came from           |
|                          | [Notebook](features/notebook.md)                         | notes and lists, some private until you open them    |
|                          | [Skills](features/skills.md)                             | instructions for a kind of work                      |
|                          | [Instructions](features/instructions.md)                 | the persona and the prompts                          |
|                          | [Files](features/files.md)                               | the page of everything nixie keeps                   |
|                          | [Projects](features/projects.md)                         | small file trees with a history                      |
| Work and limits          | [Tasks](features/tasks.md)                               | work on a thread of its own                          |
|                          | [Rules](features/rules.md)                               | writing, testing and changing your rules             |
|                          | [Places](features/places.md)                             | who and where you know, and what you block           |
|                          | [Spending](features/spending.md)                         | allowances for paid tools, and what models cost      |
| The outside world        | [Web search and fetch](features/web-search-and-fetch.md) | finding and reading public pages                     |
|                          | [Images](features/images.md)                             | drawing, editing and looking closely                 |
|                          | [Mail](features/mail.md)                                 | the assistant's own mailbox                          |
|                          | [Google](features/google.md)                             | Gmail, Calendar and Drive                            |
|                          | [Texts](features/texts.md)                               | the assistant's own phone number                     |
|                          | [Calls](features/calls.md)                               | talking aloud                                        |
|                          | [Recordings](features/voice.md)                          | asking about a sound file                            |
|                          | [MCP](features/mcp.md)                                   | tools from outside servers                           |
|                          | [Coding](features/coding.md)                             | work handed to a coding agent                        |
|                          | [Scripts](features/scripts.md)                           | programs over nixie's actions, and code in a sandbox |
| Screens and money        | [Computer](features/computer.md)                         | a desktop you can watch and take over                |
|                          | [Wall screens](features/wall-screens.md)                 | a tablet the assistant lays out                      |
|                          | [Vault](features/vault.md)                               | passwords and cards that only nixie types            |
|                          | [The vault's locks](features/vault-locks.md)             | what opens only with your passkey                    |
|                          | [Wallet](features/wallet.md)                             | paying, and what was bought                          |
| Running nixie            | [Deployment](features/deployment.md)                     | Compose or Pulumi, from the same image               |
|                          | [Backups](features/backups.md)                           | the schedule, and what you hear                      |
|                          | [Health](features/health.md)                             | the page and the address that a deployment probes    |
|                          | [Devices](features/devices.md)                           | who is signed in                                     |
|                          | [Models](features/models.md)                             | connecting a provider and picking a model            |
|                          | [Import from v1](features/import-from-v1.md)             | one move, and then its code goes                     |
