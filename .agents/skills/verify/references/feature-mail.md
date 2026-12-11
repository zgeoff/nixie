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
and after a release that ships either. In the same shell call as each command, set
`NIXIE_FASTMAIL_ADDRESS` to the deployment's `mail.address`, and set `NIXIE_FASTMAIL_TOKEN` from the
deployment's Fastmail token in its vault, without printing it. Run the round trip on `local` after
`up`, because it needs a running read-write target. It sends one mail from the mailbox to itself,
with a subject that starts `[nixie verify check]`, and passes when the mail is in Sent and then in
the inbox:

```wringer
bun verify mailbox round-trip --timeout-ms 300000
```

After a release, read prod's mail source, with the prod target set up as
[the prod check](prod-check.md) says. Wait at least 60 s after the round trip, then pass its
`data.sentAt` to `--since`, such as `bun verify prod mail --since 2027-03-09T04:30:00.000Z`. It
passes when the source reports `running` and logged no failed read since the send. A failed read's
reason names the origin the credential refused, such as a regional host that the Fastmail credential
lacks.

## Gotchas

- The host reads the mailbox on a poll, so a stored mail can take a few seconds. Read
  `mail_messages` again before you judge it.
- The mailbox keeps the mail and links of each mail check since `up`, so find yours by its sender.
- The mailbox and the `deliver-mail` action need the test build, so mail runs on `local` only. The
  real-mailbox round trip runs on `local` too, but it reaches Fastmail and leaves the test build's
  mailbox alone.
- Each round trip leaves one check mail in the real mailbox's Sent and inbox, and production nixie
  stores it when its source next reads the inbox. Leave both: nothing needs undoing.
