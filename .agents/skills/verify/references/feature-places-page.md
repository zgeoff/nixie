# places-page

Contents: [Journey](#journey), [End state](#end-state).

The places page at `/places` lists the entries of the places directory, with the level of each, who
added it and when a call last used it. The user adds an entry, raises its level and removes it. A
raise to Act, lifting a blocked entry and a key that covers subdomains take a passkey, which a
journey cannot give. This journey adds, raises and removes an entry only at Known and Read, which
take none.

Follow the steps in [Check a change](../SKILL.md#check-a-change) for this journey. Read that section
for the commands `up` and `done`, and for the `data` field of each command's JSON output.

Run this journey on `local` or on `preview`. It calls no model and no outside service.

Before you start:

- When you have not run [sign-in-enrol](feature-sign-in-enrol.md) since `up`, run it first.
- When a command fails, do what its row in [Exit codes](exit-codes.md) says.

## Journey

1. Record every later command of this journey under this feature, and open the page:

   ```bash
   bun verify use --feature places-page
   bun verify browser goto /places
   bun verify browser snapshot
   ```

   Expect: the snapshot shows the heading "Places" and the form "Add a place".

2. Add the site `library.example.org` at Known, with the name "Library":

   ```bash
   bun verify browser type --role textbox --name Place --value library.example.org
   bun verify browser type --role textbox --name Name --value Library
   bun verify browser check --role radio --name 'Add at Known'
   bun verify browser click --role button --name 'Add place'
   bun verify browser snapshot --until-text 'Level of library.example.org'
   bun verify db query "select trust, name from places where domain = 'library.example.org' and removed_sequence is null"
   ```

   Expect: the snapshot lists the entry, and `data.rowCount` is 1.

3. Raise the entry to Read:

   ```bash
   bun verify browser check --role radio --name 'Read for library.example.org'
   bun verify browser snapshot
   bun verify db query "select trust from places where domain = 'library.example.org' and removed_sequence is null"
   ```

   Expect: the checked radio is "Read for library.example.org", and `data.rowCount` is 1 with a
   trust of `read`.

4. Remove the entry:

   ```bash
   bun verify browser click --role button --name 'Remove library.example.org'
   bun verify browser snapshot --until-text 'nixie holds no places yet'
   bun verify db query "select count(*) as held from places where domain = 'library.example.org' and removed_sequence is null"
   ```

   Expect: the snapshot no longer lists the entry, and `data.rows[0].held` is 0.

## End state

- Step 2: the page lists `library.example.org` at Known, with the name "Library", and the `places`
  table holds one live row for it, with trust `known`.
- Step 3: the row's trust changed to `read`, and the page shows "Read for library.example.org"
  checked.
- Step 4: the page lists no `library.example.org` entry and the `places` table holds no row for it.
