# computer-watch

Contents: [Journey](#journey), [End state](#end-state).

The computer page at `/computer` shows the assistant's desktop live. The page asks nixie for a
one-use watch address, opens a socket to it and draws the desktop. While the computer sleeps, the
page says "The computer is waking.", and nixie wakes it. Once the viewer has drawn a picture, the
page says "Your input won't reach the computer until you take over." A connection that finishes the
handshake and sends no picture stays on "The computer is waking.". The page is view only until the
user takes over: "Take over" gives the user's device the keys and pointer of the desktop, and the
assistant's calls that change the desktop wait. "Hand back" gives the desktop back. Each take-over
and hand-back writes a record that the assistant reads, and the hand-back record lists every open
tab with its tab ID and site. While the user holds the desktop, a paste in the page reaches the
focused field and text the desktop copies reaches the user's clipboard. nixie drops clipboard
messages from any other viewer. `local`'s test build serves a fixed gradient picture in place of a
real desktop.

Run this journey on `local` only. The stand-in desktop exists only in `local`'s test build. On
`preview`, skip the journey and run no `done`. In your reply, list the feature as not verified
because it needs `local`.

Run [computer-browser](feature-computer-browser.md) first in the same `up`: its tab is `t1`, which
step 8 expects the 2 new tabs to follow.

After this journey, run `bun verify up --restart` and `bun verify doctor` before any journey that
sends a message. The hand-back record starts a conversation turn, and the journey gives that turn no
reply, so the turn fails.

## Journey

1. Sign the browser in:

   ```bash
   bun verify use --feature computer-watch
   bun verify sign-in
   ```

2. Open the computer page, and wait for the desktop. The status text appears once the viewer has
   drawn the picture, so the wait times out on a blank desktop.

   ```bash
   bun verify browser goto /computer
   bun verify browser snapshot --until-url '/computer' --until-text 'heading "Computer"' --until-text "Your input won't reach the computer until you take over." --until-text 'button "Take over"' --until-text "img \"The computer's desktop\""
   ```

3. Check that nixie stored at least one `computer.watch` call and no watch address. The stored
   result holds none, because a retry of the call mints a fresh one.

   ```bash
   bun verify db query "select count(*) >= 1 as watched, coalesce(sum(result like '%ticket%'), 0) as leaked from client_actions where procedure = 'computer.watch'" --expect-data '{"rows":[{"watched":1,"leaked":0}]}'
   ```

4. Leave the page, and come back to it. The second visit watches again with a new address, so the
   count of `computer.watch` calls grows within 10 s.

   ```bash
   COUNT_SQL="select count(*) as watches from client_actions where procedure = 'computer.watch'"
   BEFORE=$(bun verify db query "$COUNT_SQL" --get 'rows[0].watches')
   bun verify browser goto /images
   bun verify browser goto /computer
   bun verify browser snapshot --until-text "Your input won't reach the computer until you take over." --until-text "img \"The computer's desktop\""
   for _ in 1 2 3 4 5 6 7 8 9 10; do
     AFTER=$(bun verify db query "$COUNT_SQL" --get 'rows[0].watches')
     [[ $AFTER -gt $BEFORE ]] && break
     sleep 1
   done
   [[ $AFTER -gt $BEFORE ]]
   ```

5. Open 2 tabs in the assistant's browser, so the hand-back in step 8 has 2 tabs to list. Both opens
   run at once, because they only fetch and no place of the
   [directory](../../../../docs/architecture/policy/decision-point.md#destinations-and-their-permissions)
   names the site. The count is 3: the open of computer-browser and the 2 new ones.

   ```bash
   bun verify action use-computer --kind browser-two-tabs --text 'The assistant opened 2 tabs.' --expect-data '{"replies":3}'
   bun verify conversation turn --message 'Open the page in two tabs of your browser.' --reply 'The assistant opened 2 tabs.'
   bun verify proposals --tool computer.browser_open --waiting none
   bun verify db query "select count(*) as opened from records where kind = 'tool_called' and json_extract(payload, '$.tool') = 'computer.browser_open' and json_extract(decision, '$.outcome') = 'allow'" --expect-data '{"rows":[{"opened":3}]}'
   ```

6. Script the assistant's ask for a take-over, send a message, and wait for the banner. The scripted
   turn calls `computer.handover` with the reason, then replies. The banner shows the reason and a
   button "Take over".

   ```bash
   bun verify action script-reply --handover '{"reason":"itch.io asks for a CAPTCHA"}' --text 'I asked you to take over.' --expect-data '{"replies":3}'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Please sign in on itch.io.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Please sign in on itch.io.' --reply 'I asked you to take over.'
   bun verify browser snapshot --until-text 'asks you to take over the computer: itch.io asks for a CAPTCHA' --until-text 'button "Take over"'
   bun verify db query "select kind from records where kind like 'computer.handover_%' order by sequence" --expect-data '{"rows":[{"kind":"computer.handover_asked"}]}'
   ```

7. Answer the ask with the banner's Take over button. The banner can stay a few seconds after the
   page shows the take-over, so the snapshot waits for it to go. No `computer.handover_closed`
   record follows, because the user answered the ask by taking over.

   ```bash
   bun verify browser click --role button --name 'Take over'
   bun verify browser snapshot --until-url '/computer' --until-text 'You have taken over the computer' --until-text 'button "Hand back"' --until-no-text 'asks you to take over the computer'
   bun verify db query "select kind from records where kind like 'computer.takeover_%' order by sequence" --expect-data '{"rows":[{"kind":"computer.takeover_started"}]}'
   bun verify db query "select count(*) as closed from records where kind = 'computer.handover_closed'" --expect-data '{"rows":[{"closed":0}]}'
   ```

8. Hand the desktop back. The hand-back record's fields are erasable, so no query reads its tab
   list. The model's request for the turn that the record wakes lists both tabs from step 5 by tab
   ID and site, `t2` and `t3`, because computer-browser opened `t1`. `model received` counts every
   request that holds its text and needs 1 or more. The journey gives that turn no reply, so nixie
   retries it, and each retry sends the same request.

   ```bash
   bun verify browser click --role button --name 'Hand back'
   bun verify browser snapshot --until-text 'button "Take over"'
   bun verify db query "select kind from records where kind like 'computer.takeover_%' order by sequence" --expect-data '{"rows":[{"kind":"computer.takeover_started"},{"kind":"computer.takeover_ended"}]}'
   bun verify model received --text ', t2 http://pages.test'
   bun verify model received --text ', t3 http://pages.test'
   ```

## End state

- In step 2, the computer page showed "Your input won't reach the computer until you take over." and
  the desktop image.
- In step 3, no stored result held a watch address.
- In step 4, a second visit watched again.
- In step 5, the assistant opened 2 tabs, and nixie allowed 3 `computer.browser_open` calls and held
  none.
- In step 6, the page showed the banner with the assistant's reason, and nixie held one
  `computer.handover_asked` record.
- In step 7, the banner's Take over opened the computer page, which offered "Hand back" with no
  banner, and nixie held one start record.
- In step 8, the page offered "Take over" again, nixie held the start record and the end record, and
  the model received a hand-back that lists both tabs.
