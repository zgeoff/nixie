# Example instructions

nixie comes with no persona, and with prompts that say how it works. Open **Instructions** and
choose an **Agent**. Pick a **Thread** to preview the system prompt for that conversation, or **No
thread** to preview the agent on its own. If the preview is hidden, press **Preview full prompt**.

Press **Edit** in the section you want and enter your words. While you write in **Persona**, **Agent
instructions** or **Shared guidance**, an open preview shows your draft in the full prompt. When the
preview is hidden, or on a phone, press **Preview edit**. Press **Save** to use the new words from
the next turn.

Put a wish that always holds here. Put a fact about you in memory, and a way of doing one kind of
work in a [skill](skills.md).

## A persona

Paste this in **Persona** for the selected agent. The agent uses its persona in threads and on
calls.

```text
Speak plainly and use British spelling.
Answer in three sentences or fewer, unless I ask for more.
Tell me when you are not sure, and say what would settle it.
```

## Guidance for all agents

Paste this in **Shared guidance**.

```text
When you name a date, give the weekday too.
When I ask you to buy or book something, give me the total with delivery before you go on.
My week starts on Monday.
```

## Instructions for one agent

Select the agent who checks timetables and paste this in **Agent instructions**.

```text
When you check a timetable again, start with what changed since the last check in this thread.
When nothing changed, say so in one line.
```

## When an instruction doesn't work out

- Press "Reset" under a part to put its built-in text back.
- To bring back an earlier version, find it under "History" and press "Show changes" beside it. For
  an older one, press "Show earlier versions" first. Then press "Use this text", and "Save".
- Keep the safety text in **Shared guidance** so the agent knows how to read outside content such as
  mail. If you edit the safety text in **Shared guidance**, check the safety warning in the preview
  before you save.

You can ask for a change too, such as "From now on, give prices in euros." The assistant proposes
the new words, and they count once you approve the card. Press "Always allow" on the card to stop
the question for every later change the assistant makes to its instructions, whichever part it
changes.
