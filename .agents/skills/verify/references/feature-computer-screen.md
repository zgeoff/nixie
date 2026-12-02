# computer-screen

Contents: [Journey](#journey), [End state](#end-state).

The user asks the assistant to look at its screen and click the middle of it. On `local`, a scripted
model answers in place of the real one. It calls `computer.screenshot`, then `computer.screen_click`
at the point 640, 400, on the tab that computer-browser left open on the harness site. The
screenshot runs at once. nixie holds the click until the user approves it, because a screen act on a
browser window is a `send` to the host of the tab it lands on. In a deployment, the screen is the
desktop of the computer sandbox. `local`'s test build has no desktop, so a stand-in drives the
headless browser, with one browser window the size of the display.

Run this journey on `local` only. The `use-computer` action and the page it opens, on the host
`pages.test`, exist only in `local`'s test build. On `preview`, skip the journey and run no `done`.
In your reply, list the feature as not verified because it needs `local`.

This journey does not check that nixie refuses a click on the terminal or on the address bar. The
stand-in has neither, and the guest's tests cover both refusals.

Before you start:

- Run [computer-browser](feature-computer-browser.md) first, in the same `up`. It leaves a tab open
  on the harness site, which the click lands on. Without that tab, the click lands on no browser
  window, and nixie asks for approval without naming a host.
- Run this journey once per `up`. Before you run it again, even after a failed journey, run
  `bun verify up --restart` and `bun verify doctor`. Then run computer-browser and this journey, in
  that order.
- Keep the table's order, which runs computer-shell first. This journey's end state holds either
  way: computer-shell changes only `isDiskNew`, which this journey does not check.

## Journey

1. Sign the browser in, and record every later command under this feature:

   ```bash
   bun verify use --feature computer-screen
   bun verify sign-in
   ```

2. Send the user's message and script the model's turn. `use-computer --kind screen` sends the
   message "Look at your screen and click the middle of it.", and queues 3 replies: a
   `computer.screenshot` call, a `computer.screen_click` call at 640, 400, and the text in `--text`.

   ```bash
   bun verify action use-computer --kind screen --text 'The assistant clicked the middle of the screen.' --expect-data '{"replies":3}'
   ```

3. Wait for the turn. `conversation turn` waits up to 10 s for the message and the reply in the
   event log. Give `--reply` the same text as `--text` in step 2. The reply arrives before the
   approval: nixie gives the model a tool result of `queued` for the held click at once, and holds
   the click itself as a proposal.

   ```bash
   bun verify conversation turn --message 'Look at your screen and click the middle of it.' --reply 'The assistant clicked the middle of the screen.'
   ```

4. Check that nixie holds the click and did not run it:

   ```bash
   bun verify proposals --tool computer.screen_click --waiting pending
   ```

5. Script the model's text for the turn that the approval starts. Without it, that turn fails. No
   step checks that turn's reply.

   ```bash
   bun verify action script-reply --text 'Thanks, I have your answer.' --expect-data '{"replies":1}'
   ```

6. Open the approvals page. The item reads "Run computer.screen_click to pages.test:", then a port,
   then "(send).". Click it to expand it.

   ```bash
   bun verify browser goto /proposals
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Run computer.screen_click to pages.test:' --get snapshot)
   ITEM_LINE=$(grep -m1 -E 'generic "Run computer\.screen_click to pages\.test:[0-9]+ \(send\)\." .*\[cursor=pointer\]' <<<"$SNAPSHOT")
   [[ $ITEM_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   ```

7. Check that the expanded item shows the screen with the click point, then click its approve
   button. The button's name repeats the item's text without "(send).", so find the button named
   `Run computer.screen_click to pages.test:<port>`.

   ```bash
   SNAPSHOT=$(bun verify browser snapshot --until-text 'group "Screen this click lands on"' --until-text 'img "The screen when the click was prepared"' --until-text 'img "Click point 640, 400"' --get snapshot)
   [[ $SNAPSHOT == *'group "Screen this click lands on"'*'img "The screen when the click was prepared"'*'img "Click point 640, 400"'* ]]
   BUTTON_LINE=$(grep -m1 -E 'button "Run computer\.screen_click to pages\.test:[0-9]+" \[ref=' <<<"$SNAPSHOT")
   [[ $BUTTON_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   ```

8. Check the outcomes. The picture count is the desktop after the click, sealed under the outcome
   record.

   ```bash
   bun verify proposals --tool computer.screen_click --waiting none --wait-ms 10000
   bun verify db query "select json_extract(payload, '$.status') as status from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'computer.screen_click'" --wait-ms 10000 --expect-data '{"rows":[{"status":"done"}]}'
   bun verify db query "select json_extract(res.payload, '$.outcome') as outcome from records call join records res on json_extract(res.payload, '$.callID') = json_extract(call.payload, '$.callID') where call.kind = 'tool_called' and res.kind = 'tool_result' and json_extract(call.payload, '$.tool') = 'computer.screenshot'" --expect-data '{"rows":[{"outcome":"result"}]}'
   bun verify db query "select count(*) as pictures from record_attachments where sequence in (select sequence from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'computer.screen_click')" --expect-data '{"rows":[{"pictures":1}]}'
   ```

## End state

- In step 4, nixie held one call of `computer.screen_click`.
- In step 6, the approvals page showed the host `pages.test` and its port, with the effect `send`.
- In step 7, the expanded item showed the screenshot of the click with the marker at 640, 400.
- In step 8, nixie holds no call, the click's outcome is `done`, and the model's one call of
  `computer.screenshot` returned a result. The click's outcome holds one picture.
