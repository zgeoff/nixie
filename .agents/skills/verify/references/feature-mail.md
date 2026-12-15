# mail

The assistant has a mailbox of its own. A mail wakes the conversation only when a wake rule that the
model set matches it, and the model then reads the mail with its mail tools. Each result that holds
a mail's sender, subject or text counts as outside content, and the model reads each link by a
number in place of its address.

## Sub-features

- wake-rule: the model sets a rule for mail from an address or a domain, such as
  `@library.example.org`, with a time window.
- no-wake: a mail that no rule matches is stored and wakes nothing.
- wake: a matching mail starts a turn. The conversation shows the turn, whose details name each mail
  call, then the reply.
- links: the model reads a link in a mail as its text with a link number and the site, and never the
  query string, which can hold a token.
- parts: the model reads a long mail in parts and asks for another with `part`. A long recipient
  list shows its first 50 addresses with the total. A mail under 20,000 bytes reads as one part.
- read-state: a mail the model opened is no longer unread.
- real-mailbox: nixie's Fastmail host sends from the deployment's real mailbox, finds the mail in
  Sent and reads it back from the inbox, and production nixie's mail source reads that inbox with no
  failure.

## How a user reaches it

- Ask in the conversation to watch for a mail. The model sets the rule.
- Mail the assistant's own address. A matching mail shows its turn in the conversation.

## How to drive it

Run `up --restart` with `NIXIE_VERIFY_MAIL=1`, which gives the assistant a mailbox on a mail host in
memory. Queue a reply that sets the rule, send a message as the [chat map](feature-chat.md) says,
and read the rule:

```wringer
bun verify action script-reply --text 'I will watch for the mail.' --mail-watch '{"from":"@library.example.org"}'
bun verify db query "select match, window_ms from wake_rules"
```

Deliver a mail that the rule misses, and read that it was stored and woke nothing:

```wringer
bun verify action deliver-mail --from news@school.example.org --subject 'Term dates' --text 'Term starts on Monday.'
bun verify db query "select direction, unread, received_at from mail_messages"
```

Queue the turn that the matching mail starts, deliver the mail, and read what the model got. Its
input shows the link by its number and site, with no token, and `web_fetch_links` holds the full
address under that number:

```wringer
bun verify action script-reply --text 'I read the sign-in mail.' --mail-read '{"from":"@library.example.org"}'
bun verify action deliver-mail --from hello@library.example.org --subject 'Reset your password' --text '' --html '<p>Tap <a href="https://library.example.org/reset?token=t0k3n">Reset password</a>.</p>'
bun verify model input
bun verify db query "select number, url from web_fetch_links"
```

### The real mailbox

Check the real mailbox when a change touches the Fastmail host or the credential store's origins,
and after a release that ships either.

- Run the round trip on `local` after `up`, with no `NIXIE_VERIFY_MAIL`. It needs a running
  read-write target, and it never touches the test build's mailbox.
- Set `NIXIE_FASTMAIL_ADDRESS` to the deployment's `mail.address`, and `NIXIE_FASTMAIL_TOKEN` to the
  deployment's Fastmail token from its vault. Set both in the same shell call as the command,
  because a variable doesn't carry over to the next call. Never print the token, because it can read
  the real mailbox and send from it.
- The round trip sends one mail from the mailbox to itself, with a subject that starts
  `[nixie verify check]`. It passes when the mail is in Sent and then in the inbox, and it puts the
  send's time in `data.sentAt`.

```wringer
bun verify mailbox round-trip --timeout-ms 300000
```

After a release, check that production nixie reads the same inbox. Set up the `prod` target as
[the prod check](prod-check.md) says, and pass the round trip's `data.sentAt` to `--since`, such as
`bun verify prod mail --since 2027-03-09T04:30:00.000Z`. The command passes when production's mail
source reports `running` and logged no failed read since the send. When a read fails, look in its
reason for the origin that the credential refused, such as a regional host that the Fastmail
credential lacks. The source reads the inbox every 30 s and logs nothing for a read that works, so
the command refuses a window under 60 s. Wait only for 60 s to pass since `data.sentAt`, then run
it.

## Gotchas

- The host reads the mailbox on a poll, so a stored mail can take a few seconds. Read
  `mail_messages` again before you judge it.
- The mailbox keeps the mail and links of each mail check since `up`, so find yours by its sender.
- The test build's mailbox and the `deliver-mail` action need the test build, so drive them on
  `local` only. The real mailbox's round trip runs on `local` and reaches Fastmail, and `prod mail`
  reads production.
- Each round trip leaves one check mail in the real mailbox's Sent and inbox, and production nixie
  stores it when its source next reads the inbox. Leave the check mail where it lands.
