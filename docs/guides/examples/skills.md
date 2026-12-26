# Example skills

Write a skill to tell the assistant how you like one kind of work done. The assistant reads it
before work that matches. Paste each example on the "Skills" page, as
[Bring in a skill](../bring-in-a-skill.md) says. The names and places are invented.

## A packing list

This skill has two files, so you can change what you always take without touching the steps.

1. In "Name", write `trip-packing`.
2. In the box under "Path of file 1", paste this:

   ```text
   ---
   name: trip-packing
   description: Makes a packing list for a trip. Use it when I ask what to pack, or name a trip and its dates.
   ---

   1. Look up the weather for the place and the dates.
   2. Read `kit.md`, which lists what I always take.
   3. Write the list as a checklist in the notebook, with a section for each bag.
   4. Leave out what I can buy there for less than 10 dollars.
   ```

3. Press "Add a file". In "Path of file 2", write `kit.md`. In the box under it, paste this:

   ```text
   # Always take

   - Reading glasses
   - Phone charger and a spare cable
   - Earplugs
   - A rain jacket, whatever the forecast says
   ```

4. Press "Add the skill".

To use it, press "Start fresh" on the conversation page, then ask "What do I pack for Fernhaven from
6 to 9 January?"

## Invitations the way you like them

The assistant decides from the description whether to read a skill. To make sure that it reads one
before it uses a certain tool, name the tool under `covered-tools`. When the assistant first uses
the tool, nixie shows it this skill before anything happens.

1. In "Name", write `invitations`.
2. In the box under "Path of file 1", paste this:

   ```text
   ---
   name: invitations
   description: How I like an event with guests set up. Use it before you invite anyone.
   covered-tools:
     - calendar_create_event
   ---

   - Leave 15 minutes free on each side of the event.
   - Name the event after what we meet about, never after me.
   - Put the address in the place field, and the way to the door in the description.
   ```

3. Press "Add the skill".

## Have the assistant write one

After you have worked something out together, ask the assistant to keep it:

```text
Save how we just sorted the receipts as a skill, so you do it the same way next month.
```

The assistant's skills stand beside yours on the "Skills" page, where you can read, turn off or
retire each one.
