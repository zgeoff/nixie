# google

Connect an account on the "Google" page (`/google`) to use Gmail, Calendar, Drive, Docs and Sheets
with the assistant. On `local`, use the stand-in accounts `fern@example.org` and `moss@example.org`.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- client: follow the six setup steps or press "I have a client" to jump to "Client ID". After saving
  the client, open "Show setup steps" or update the secret under "Change client". While an account
  uses the client, even an account the user turned off, the user can only change the secret.
- remove client: with no accounts connected, press "Remove the client". Check the client ID in the
  dialog. Press "Keep" to cancel or "Remove it" to erase the secret.
- connect: the user leaves for Google's page, allows an account there and comes back. The page lists
  the account with its state and its permissions. When the user cancels on Google's page, nixie says
  that it is not signed in.
- sign-in-again: press "Sign in again" for an account in the list and use your passkey. nixie
  refuses a sign-in to a different account.
- off: the assistant has no Google tools while the only account is off. "Turn on" needs no new
  sign-in.
- forget: open "Account details" to read the permissions. To erase the account, press "Forget", then
  "Forget for good". Under "Forgotten accounts", check whether Google ended the sign-in.
- answer-mail: a reply to somebody the user doesn't know waits on a card with the whole mail. "Edit"
  changes its text. An edited mail goes without its HTML, and the card hides the line "As HTML"
  while the text differs and after the user approves. To bring the line back, the user puts the old
  text back or presses "Cancel edit".
- wait-for-mail: the assistant waits for a sender, and a mail from that sender starts a turn. Other
  mail stays silent.
- calendar: an event with a guest whom the user doesn't know waits on a card, and Google mails the
  guest. An event with no guest needs no card.
- files: the assistant makes a file in Drive with no card.
- doc-passages: ask the assistant to edit a passage in place in a Google Doc, including a shared
  Doc. The starter rules allow the edit without a card.
- sheet-values: ask the assistant to read a sheet or range, write cells or add rows. The starter
  rules allow the edits without a card.
- shared-doc-replacement: nixie asks by default before replacing the whole text of a Doc that others
  can read. The card says that others can read the Doc. A rule can allow the replacement.
- missing-permission: the page names a permission that the user left out, and the tools that need
  it. Can't be driven: the stand-in's page has no permissions to untick.
- ended-sign-in: once Google ends a sign-in, every page shows a line that opens "Google", and a
  browser with notices on gets a notice. The conversation gets no message. The line goes when the
  user signs in again.
- answer-wakes: an answer to a mail that the assistant sent starts a turn. Can't be driven:
  `deliver-gmail` starts a new mail thread each time.

## How a user reaches it

- In Tinker, open "Google" to connect an account, turn it off or forget it.
- Ask the assistant in the conversation to work in Gmail, Calendar, Drive, Docs or Sheets.

## How to drive it

Connect an account first. `connect-google` saves a client if needed and presses "Allow" on Google's
page.

```wringer
bun verify action connect-google --account fern@example.org
```

To cancel a sign-in, press "Connect a Google account" yourself, then "Cancel" on Google's page.

Back on nixie's "Google" page, open "Show setup steps". Check the five API links in step 2 on a
phone. Press "Change client". Check that you can edit the secret and that both sign-in buttons are
unavailable. Press "Cancel".

- Press "Sign in again" to reconnect the same account.
- Press "Turn off". Check that the account stays in the list.
- Press "Turn on".
- Open "Account details". Press "Forget". Choose "Keep" to use the account for the next checks.

Queue one of these replies, and send a message as the [chat map](feature-chat.md) says. For
`--gmail-reply`, deliver a mail first, because the model searches the mail and answers the newest
that it finds:

```wringer
bun verify action deliver-gmail --from heron@marsh.example --subject 'The tide' --text 'When do we meet?'
bun verify action script-reply --gmail-reply '{"query":"from:heron@marsh.example","text":"I will be there at six."}' --text 'The answer waits for you.'
bun verify action script-reply --calendar-create '{"title":"Seed fair","start":"2027-01-06T09:00:00Z","end":"2027-01-06T10:00:00Z","guests":["otter@marsh.example"]}' --text 'The invitation waits for you.'
bun verify action script-reply --drive-create '{"name":"Tide table","text":"High water is at six."}' --text 'The table is in Drive.'
```

Add `html` to `--gmail-reply` for a mail with HTML too. Leave `guests` out of `--calendar-create`
for an event with no card. Answer a card as the [approvals map](feature-approvals.md) says. Then
read what reached Google:

```wringer
bun verify gmail sent
bun verify calendar written
bun verify drive files
```

### Docs and Sheets

On `local`, connect `fern@example.org` to work with the shared Doc "Harbor roster" and the
spreadsheet "Garden ledger". Queue the reply for the action you want to check. Use
`bun verify drive files` to inspect the file before and after you send a message as shown in the
[chat map](feature-chat.md).

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"drive_search","input":{"query":"Harbor roster"}},{"name":"drive_edit_doc","input":{"fileID":{"from":"drive_search","where":{"name":"Harbor roster"},"field":"fileID"},"changes":[{"find":"The launch is at nine.","replace":"The launch is at eleven."}]}}]}' --text 'I checked the roster.'
bun verify action script-reply --tool-calls '{"calls":[{"name":"drive_search","input":{"query":"Garden ledger"}},{"name":"drive_edit_sheet","input":{"fileID":{"from":"drive_search","where":{"name":"Garden ledger"},"field":"fileID"},"range":"Orders!A:C","rows":[["13 April","Clay pots",12.5]],"append":true}},{"name":"drive_read_sheet","input":{"fileID":{"from":"drive_search","where":{"name":"Garden ledger"},"field":"fileID"},"range":"Orders!A1:C3"}}]}' --text 'I checked the orders.'
bun verify action script-reply --tool-calls '{"calls":[{"name":"drive_search","input":{"query":"Harbor roster"}},{"name":"drive_change","input":{"fileID":{"from":"drive_search","where":{"name":"Harbor roster"},"field":"fileID"},"text":"Meet at the east pier."}}]}' --text 'I checked the replacement.'
```

- Change a passage in the shared Doc. Check that the surrounding text stays the same and the edit
  goes through without a card.
- Append a row and read it back. Compare the sheet values from `bun verify model input` with the
  values in the stand-in. Check that nixie adds the row once, leaves the other cells as they were
  and shows no card. To write cells in place, leave out `append` and set `range` to the cells to
  write.
- Ask to replace the shared Doc's whole text. Check the card for the notice that others can read the
  Doc. Read the Doc in the stand-in before you answer the card. Follow the
  [approvals map](feature-approvals.md) to approve or reject the replacement, then read the Doc
  again. Expect the new text if you approved the card and the original text if you rejected it.

### An ended sign-in

End the sign-in at the stand-in, and move the clock past nixie's next look for new mail:

```wringer
bun verify action end-google-sign-in --account fern@example.org
bun verify action advance-clock --minutes 3
```

Read the line on any page, and the push as the [notifications map](feature-notifications.md) says.
Then press "Sign in again" on "Google". The line goes, and the push that follows is silent.

### Incoming mail

To see a mail start a turn, queue a reply that waits for a sender, and send a message:

```wringer
bun verify action script-reply --gmail-watch '{"from":"bittern@marsh.example"}' --text 'I will tell you.'
```

Once the page shows that reply, deliver a mail from the sender. Queue the reply for the turn that
the mail starts, and move the clock past nixie's next look for new mail:

```wringer
bun verify action deliver-gmail --from bittern@marsh.example --subject 'The reeds' --text 'The reeds are cut.'
bun verify action script-reply --text 'The bittern wrote about the reeds.'
bun verify action advance-clock --minutes 3
```

## Gotchas

- Keep only one account connected when you queue a Google reply. The scripted calls name no account,
  so nixie refuses them when two could fit.
- Run `up --restart` to empty the stand-in's mail, events and files. `action reset-data` leaves them
  as they are.
- Leave the links to Google's console on the page alone. The browser blocks every address of
  `google.com` but the sign-in page, which the stand-in answers.
- On `preview`, Google has no stand-in, so check this feature on `local`.
