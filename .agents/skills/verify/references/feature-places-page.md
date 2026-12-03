# places-page

Contents: [Journey](#journey), [End state](#end-state).

The places page at `/places` lists the entries of the places directory, with the level of each, who
added it and when a call last used it. The user adds an entry, raises its level and removes it. A
raise to Act, lifting a blocked entry and a key that covers subdomains take a passkey, which a
journey cannot give. This journey adds, raises and removes an entry only at Known and Read, which
take none.

Run this journey on `local` or on `preview`. It calls no model and no outside service.

## Journey

1. Sign the browser in, and open the page. It shows the heading "Places" and the form "Add a place".

   ```bash
   bun verify use --feature places-page
   bun verify sign-in
   bun verify browser goto /places
   bun verify browser snapshot --until-text 'heading "Places"' --until-text 'Add a place'
   ```

2. Add the site `library.example.org` at Known, with the name "Library". The page lists the entry at
   Known, with the name "Library", and the `places` table holds one live row for it.

   ```bash
   bun verify browser type --role textbox --name Place --value library.example.org
   bun verify browser type --role textbox --name Name --value Library
   bun verify browser check --role radio --name 'Add at Known'
   bun verify browser click --role button --name 'Add place'
   bun verify browser snapshot --until-text 'listitem "library.example.org"' --until-text 'radio "Known for library.example.org" [checked]' --until-text 'textbox "Name of library.example.org"' --until-no-text 'nixie holds no places yet'
   S=$(bun verify browser snapshot --get snapshot)
   grep -Eq '^ *- textbox "Name of library\.example\.org".*: Library$' <<<"$S"
   [[ $S != *'radio "Read for library.example.org" [checked]'* && $S != *'radio "Blocked for library.example.org" [checked]'* && $S != *'radio "Act for library.example.org" [checked]'* ]]
   bun verify db query "select trust, name from places where domain = 'library.example.org' and removed_sequence is null" --expect-data '{"rows":[{"trust":"known","name":"Library"}]}'
   ```

3. Raise the entry to Read. The checked radio is "Read for library.example.org".

   ```bash
   bun verify browser click --role radio --name 'Read for library.example.org'
   bun verify browser snapshot --until-text 'radio "Read for library.example.org" [checked]' --until-no-text 'radio "Known for library.example.org" [checked]'
   bun verify db query "select trust from places where domain = 'library.example.org' and removed_sequence is null" --expect-data '{"rows":[{"trust":"read"}]}'
   ```

4. Remove the entry. The page no longer lists it.

   ```bash
   bun verify browser click --role button --name 'Remove library.example.org'
   bun verify browser snapshot --until-text 'nixie holds no places yet' --until-no-text 'Level of library.example.org'
   bun verify db query "select count(*) as held from places where domain = 'library.example.org' and removed_sequence is null" --expect-data '{"rows":[{"held":0}]}'
   ```

## End state

- Step 2: the page lists `library.example.org` at Known, with the name "Library", and the `places`
  table holds one live row for it, with trust `known`.
- Step 3: the row's trust changed to `read`, and the page shows "Read for library.example.org"
  checked.
- Step 4: the page lists no `library.example.org` entry and the `places` table holds no row for it.
