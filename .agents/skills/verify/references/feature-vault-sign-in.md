# vault-sign-in

Contents: [Journey](#journey), [End state](#end-state).

The user asks the assistant to sign in to an account that the vault holds. On `local`, a scripted
model answers in place of the real one. It opens the harness's `/login` page in the assistant's
browser, then calls `account.sign_in` on the entry `library card`. nixie holds the call and shows a
card with the entry's account ID, label, group, username and origin. The user approves it, and nixie
fills the page's email and password fields and presses the submit button, without the model seeing
the password. The page after the sign-in prints the password back, and the model's result shows the
vault marker in its place, such as `[vault password removed: A3]`.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_VAULT=1 bun verify up` runs a test build of nixie with a `vault` section
  in its config, and the harness page `pages.test`.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

The vault page adds an entry only after a passkey tap, which a journey cannot give. The action
`sign-in-to-account` adds the entry `library card` for the harness page as the host does.

Before each run of this journey, run `NIXIE_VERIFY_VAULT=1 bun verify up --restart` and
`bun verify doctor`. The journey adds the entry, uses the tab `t1` and expects one `account.sign_in`
action, so a second run on the same `up` fails. When a step fails, act on it as step 5 of the
[verify skill](../SKILL.md#check-a-change) says, and keep `NIXIE_VERIFY_VAULT=1` on each
`up --restart` it asks for.

## Journey

1. Sign the browser in, and record every later command under this feature:

   ```bash
   bun verify use --feature vault-sign-in
   bun verify sign-in
   ```

2. Add the entry, send the user's message and script the model's turn. The action queues 3 replies:
   a `computer.browser_open` call on the harness's `/login` page, an `account.sign_in` call on the
   entry, and the text in `--text`. nixie holds the sign-in until the user answers.

   ```bash
   bun verify action sign-in-to-account --text 'The assistant is waiting to sign in.'
   bun verify proposals --tool account.sign_in --waiting pending --wait-ms 10000
   ```

3. Script the model's text for the turn that the approval starts, then open the approvals page and
   open the card:

   ```bash
   bun verify action script-reply --text 'Thanks, you are signed in.'
   bun verify browser goto /proposals
   S=$(bun verify browser snapshot --until-text 'Sign in to library card' --get snapshot)
   REF=$(grep -o 'generic "Sign in to library card[^"]*" \[ref=[a-z0-9]*\]' <<<"$S" | head -1 | grep -o 'ref=[a-z0-9]*' | cut -d= -f2)
   bun verify browser click --ref "$REF"
   S=$(bun verify browser snapshot --until-text 'button "Sign in"' --get snapshot)
   [[ $S == *'term [ref='*'label'* && $S == *'definition [ref='*': library card'* ]]
   [[ $S == *': household'* && $S == *': nix@example.net'* && $S == *': http://pages.test:'* ]]
   [[ $S != *'fern-and-moss-12'* ]]
   ```

4. Approve the card:

   ```bash
   bun verify browser click --role button --name 'Sign in'
   ```

5. Read the call's result in the model's next input. The page signed in and printed the password,
   and the result holds the vault marker where the password was:

   ```bash
   T=$(bun verify model input --contains 'signed_in' --wait-ms 25000 --get text)
   [[ $T == *'\"status\":\"signed_in\"'* ]]
   [[ $T == *'Your password is [vault password removed: '* ]]
   [[ $T != *'fern-and-moss-12'* ]]
   ```

6. Check that no record of the event log holds the password, and that the call ran once:

   ```bash
   bun verify db query "select count(*) as leaked from records where cast(payload as text) like '%fern-and-moss-12%'" --expect-data '{"rows":[{"leaked":0}]}'
   bun verify db query "select tool, status from actions where tool = 'account.sign_in'" --expect-data '{"rows":[{"tool":"account.sign_in","status":"done"}]}'
   ```

## End state

- Step 2: nixie held the sign-in call for an answer.
- Step 3: the card showed the account, label, group `household`, username and the page's origin, and
  no password.
- Step 5: the model's result said `signed_in` for the tab `t1`, and the page's echo of the password
  showed as the vault marker.
- Step 6: no record holds the password, and the action settled as `done`.
