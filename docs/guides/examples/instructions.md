# Example instructions

nixie comes with no persona, and with prompts that say how it works. Open **Instructions** and
choose an **Agent**. Pick a **Thread** and press **Preview full prompt** to see the system prompt
for that conversation. Choose **No thread** to preview the agent on its own.

Press **Edit** in the section you want and enter your words. In **Persona**, **Agent instructions**
or **Shared guidance**, press **Preview edit** to try your draft in the full prompt. Press **Save**
to use the new words from the next turn.

Put a wish that always holds here. Put a fact about you in memory, and a way of doing one kind of
work in a [skill](skills.md).

## A persona

Paste this in **Persona** for the selected agent. The agent uses these words in its threads and on
its calls. Tasks that use a persona take it from the original agent.

```text
Speak plainly and use British spelling.
Answer in three sentences or fewer, unless I ask for more.
Tell me when you are not sure, and say what would settle it.
```

## Standing instructions for one agent

Paste this in **Agent instructions** for the selected agent. Edit **Shared guidance** for wording
that applies across agents.

```text
When you name a date, give the weekday too.
When I ask you to buy or book something, give me the total with delivery before you go on.
My week starts on Monday.
```

## Standing instructions for every task

Paste this in the part "instructions" of "Tasks". Write what one task alone needs in that task's
brief.

```text
Start a report with the one thing that changed since your last report.
When nothing changed, say so in one line and stop.
```

## When an instruction doesn't work out

- Press "Reset" under a part to put its built-in text back.
- To bring back an earlier version, find it under "History" and press "Show what version 2 changed",
  with its own number. Then press "Use this text", and "Save".
- Keep the safety text in **Shared guidance** so the agent knows how to read outside content such as
  mail. If you edit the safety text, press **Preview edit** in **Shared guidance** and check the
  safety warning before you save.

You can ask for a change too, such as "From now on, give prices in euros." The assistant proposes
the new words, and they count once you approve the card. Press "Always allow" on the card to stop
the question for every later change the assistant makes to its instructions, whichever part it
changes.
