# Edit the skill

- Give each feature a file, `references/feature-<name>.md`, with two sections:
  - `## Journey`, whose first `bash` block starts with `bun verify use --feature <name>`;
  - `## End state`, the state of the app that shows the feature works.
- Write the journey as numbered steps, each with a `bash` block that `bun verify journey run` runs
  as one bash script, so make each check fail its command:
  - Put a check flag on the command that returns the value, such as `--expect-data '{"count":2}'` or
    a `browser snapshot --until-text`. `--help` lists each command's flags.
  - Keep a value for a later command in a variable set from `--get`, such as
    `ID=$(bun verify action add-item --name Oats --get id)`, and write `"$ID"` where the later
    command takes it.
  - Test a value no flag checks with bash, such as `[ "$COUNT" -gt 0 ]`.
  - After each screenshot to look at, add `bun verify judge '<what to look for>'`.
  - Leave out `up`, `down`, `attach`, `detach`, `done`, `publish`, `use --target` and `--target`:
    you run them by hand around `journey run`. Leave out `set +e` and `|| true`, which hide a
    failure.
  - Make each `bash` block run alone in one shell, with the variables it uses set in it, so a reader
    can run one step by hand.
- Edit only these parts of `SKILL.md`. An upgrade of the template replaces every line of `SKILL.md`
  outside them.
  - the frontmatter's `name` and `description`, and the `#` title;
  - the lines between `<!-- repo: <block> -->` and the next `<!-- /repo -->`.
- After you change the registry, write `references/features.md` with
  `bun verify features --markdown --get markdown > <skill folder>/references/features.md`. The file
  is the repo's own, and an upgrade keeps it. When `bun verify lint` fails with check
  `feature-table`, run the command again.
- Leave `references/exit-codes.md` and this file unchanged. The template ships them, and an upgrade
  replaces them.
- Leave `metadata.wringer-template` in the `SKILL.md` frontmatter as it is. `bun verify lint`
  compares it with the hash of the installed template. When `lint` fails with check `template`, run
  `bun verify guide maintain`, and follow its steps to upgrade the template.
