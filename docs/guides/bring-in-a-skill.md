# Bring in a skill

A skill is a folder of instructions that the assistant reads before work that matches it. You can
write one, or bring in one that somebody else wrote. A skill guides what the assistant does, so read
every file of one from outside before you add it.

## Check the folder

nixie takes a folder that holds:

- a `SKILL.md` that starts with a header between two `---` lines;
- a `name` in the header, in lowercase letters, digits and single hyphens, up to 64 characters;
- a `description` in the header, up to 1,024 characters, that says when to use the skill. The
  assistant decides from it whether to read the rest;
- only text files, up to 1 MiB each and 10 MiB together, with no name that starts with a dot.

A skill written for another assistant can name tools that nixie doesn't have. Change those lines, or
the assistant can't follow them.

## Add it

1. On the "Skills" page, find "Add a skill".
2. Press "Take it from a folder" and pick the folder. To paste it instead, fill in "Name", and paste
   `SKILL.md` in the box under "Path of file 1". Press "Add a file" for each other file.
3. Press "Add the skill". If a skill with that name is active, review the replacement prompt and
   press "Replace it" to save the files.

Look for "Added" followed by the name. A newly created skill appears with its switch on. Replacing
an active skill keeps its switch setting.

In the conversation, the assistant learns of a new skill when nixie opens a new transcript. To use
the skill at once, open "Options" on the conversation page and press "Start fresh".

## Look after it

- To stop the assistant from using a skill, turn its switch off. This works for skills that come
  with nixie too.
- Open a skill you or the assistant wrote to edit, retire or restore it. You can both change the
  same skill. Open "History" to see who changed each version.

Copy either of the two [example skills](examples/skills.md).
