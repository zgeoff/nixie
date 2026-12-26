# Example tasks

nixie comes with no tasks. Copy one of these, change it to fit you, and send it as a message in the
conversation. The assistant makes the task. When the task may do something that your rules don't
allow yet, one card in "Approvals" asks you to let it. The names and places are invented.

To change a task later, open it on the "Tasks" page and press "Change". Its instructions are in
"Brief". In the same form, you can change when it starts, what it may use and whether it reports to
you.

## Keep notes on what you say

This task saves what is worth keeping from the day's messages, so you don't have to ask.

```text
Make a task called "Evening notes". Start it every day at 21:00. It may read our messages, and
remember, find and edit facts in memory. It never reports to me. Its brief:

Read what I wrote in the conversation since your last start. Save each fact that is worth keeping to
memory, and cite the message it came from. When memory already holds the fact, correct that one. Save
nothing about a message that holds nothing to keep.
```

## Tidy memory

Facts pile up and go out of date. This task merges and retires them once a week.

```text
Make a task called "Tidy memory". Start it every Sunday at 03:00. It may find, edit and retire facts
in memory. Its brief:

Read the facts in memory. Merge the ones that say the same thing, correct the ones that are out of
date, and retire the ones that are wrong. Leave the rest alone. Report what you changed, in one line
for each.
```

A retired fact stays on the "Memory" page, where you can restore it.

## Watch something over months

An ongoing task keeps what it learned from one start to the next, so it can tell you what changed.

```text
Make an ongoing task called "Slate prices". Start it every Monday at 08:00. It may use the web and
the notebook. Its brief:

Look up the price of slate roof tiles at the 3 shops in the note "Slate shops". Write the prices with
today's date in the note "Slate prices". Report only when a price fell by more than 5%, and name the
shop.
```

Add a [key for web search](../connect-services.md#web-search) first. Also write the note "Slate
shops", or ask the assistant to.

## Work while you are away

This task starts once you have written nothing for 2 hours in the day.

```text
Make a task called "Quiet hour". Start it when I have been quiet for 120 minutes between 09:00 and
17:00. It may read the notebook. Its brief:

Read the notes that changed this week. Report the ones that hold a question nobody answered, with the
question in your own words. Report nothing when there is none.
```

## Answer to a mail

This task starts when a mail arrives in the assistant's own mailbox. Connect the
[mailbox](../connect-services.md) first, because nixie refuses the task without one.

```text
Make an ongoing task called "Roof quotes". Start it when a mail comes from office@slates.example with
"quote" in the subject. It may read its mail and use the notebook. Its brief:

Read the mail. Add the total, the date it holds until and what it leaves out to the note "Roof
quotes". Report the total and how it compares with the lowest one so far.
```
