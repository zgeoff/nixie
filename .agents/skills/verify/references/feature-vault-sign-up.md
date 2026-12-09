# vault-sign-up

Contents: [Journey](#journey), [End state](#end-state).

The user asks the assistant to sign up for an account. On `local`, a scripted model answers in place
of the real one. It opens the harness's `/join` page in the assistant's browser, then calls
`account.sign_up` with the label `garden forum`. nixie holds the call and shows a card with the
label, the username, the vault group and the page's origin. The user approves it, and nixie makes a
password, fills the page's email field and both password fields with it, and presses the submit
button, without the model seeing the password. The page after the sign-up prints the password back,
and the model's result shows the vault marker in its place. The vault page then lists the new entry
as ready.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_VAULT=1 bun verify up` runs a test build of nixie with a `vault` section
  in its config, and the harness page `pages.test`.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

Before each run of this journey, run `NIXIE_VERIFY_VAULT=1 bun verify up --restart` and
`bun verify doctor`. The journey uses the tab `t1` and expects one `account.sign_up` action, so a
second run on the same `up` fails. When a step fails, act on it as step 5 of the
[verify skill](../SKILL.md#check-a-change) says, and keep `NIXIE_VERIFY_VAULT=1` on each
`up --restart` it asks for.

## Journey

1. Sign the browser in, and record every later command under this feature:

   ```bash
   bun verify use --feature vault-sign-up
   bun verify sign-in
   ```

2. Send the user's message and script the model's turn. The action queues 3 replies: a
   `computer.browser_open` call on the harness's `/join` page, an `account.sign_up` call, and the
   text in `--text`. nixie holds the sign-up until the user answers.

   ```bash
   bun verify action sign-up-for-account --text 'The assistant is waiting to sign up.'
   bun verify proposals --tool account.sign_up --waiting pending --wait-ms 10000
   ```

3. Script the model's text for the turn that the approval starts, then open the approvals page and
   open the card:

   ```bash
   bun verify action script-reply --text 'Thanks, you are signed up.'
   bun verify browser goto /proposals
   S=$(bun verify browser snapshot --until-text 'Sign up for garden forum' --get snapshot)
   REF=$(grep -o 'generic "Sign up for garden forum[^"]*" \[ref=[a-z0-9]*\]' <<<"$S" | head -1 | grep -o 'ref=[a-z0-9]*' | cut -d= -f2)
   bun verify browser click --ref "$REF"
   S=$(bun verify browser snapshot --until-text 'button "Sign up"' --get snapshot)
   [[ $S == *': garden forum'* && $S == *': household'* && $S == *': nix@example.net'* ]]
   [[ $S == *': http://pages.test:'* ]]
   ```

4. Approve the card:

   ```bash
   bun verify browser click --role button --name 'Sign up'
   ```

5. Read the call's result in the model's next input. The page took the made password and printed it
   back, and the result holds the vault marker where the password was:

   ```bash
   T=$(bun verify model input --contains 'signed_in' --wait-ms 25000 --get text)
   [[ $T == *'\"status\":\"signed_in\"'* && $T == *'\"state\":\"ready\"'* ]]
   [[ $T == *'Your password is [vault password removed: '* ]]
   ```

6. Check that the vault page lists the new entry as ready, and that the action settled:

   ```bash
   bun verify browser goto /vault
   S=$(bun verify browser snapshot --until-text 'garden forum' --get snapshot)
   [[ $S == *'garden forum'* && $S != *'Pending, no sign-in yet'* ]]
   bun verify db query "select tool, status from actions where tool = 'account.sign_up'" --expect-data '{"rows":[{"tool":"account.sign_up","status":"done"}]}'
   bun verify db query "select state, is_assistant_owned from vault_entries" --expect-data '{"rows":[{"state":"ready","is_assistant_owned":1}]}'
   ```

## End state

- Step 2: nixie held the sign-up call for an answer.
- Step 3: the card showed the label, username, group `household` and the page's origin, and no
  password.
- Step 5: the model's result said `signed_in` with a `ready` entry, and the page's echo of the made
  password showed as the vault marker.
- Step 6: the vault page lists `garden forum` with no pending note, and the action settled as
  `done`.
