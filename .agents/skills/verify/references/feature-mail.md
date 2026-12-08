# mail

The assistant has a mailbox of its own. A mail wakes the conversation only when a wake rule that the
model set matches it, and the model then reads the mail with its mail tools. Each result that holds
a mail's sender, subject or text counts as outside content, and the model reads each link by a
number in place of its address.

## Sub-features

- wake-rule: the model sets a rule for mail from an address or a domain, such as
  `@library.example.org`, with a time window.
- no-wake: a mail that no rule matches is stored and wakes nothing.
- wake: a matching mail starts a turn. The conversation shows the turn, whose details name each
  call, such as "mail list: @library.example.org; mail read: <short ID>", then the reply.
- links: the model reads a link in a mail as text with a number, such as "Reset password [L1 ·
  library.example.org/reset]", and never the query string, which can hold a token.
- read-state: a mail the model opened is no longer unread.

## How a user reaches it

- Ask in the conversation to watch for a mail. The model sets the rule.
- Mail the assistant's own address. A matching mail shows its turn in the conversation.

## How to drive it

Start the run with `NIXIE_VERIFY_MAIL=1`, which gives the assistant a mailbox on a mail host in
memory. Queue a reply that sets the rule, send a message as the `chat` map says, and read the rule:

```wringer
bun verify action script-reply --text 'I will watch for the mail.' --mail-watch '{"from":"@library.example.org"}'
bun verify db query "select match, window_ms from wake_rules"
```

Deliver a mail that the rule misses, and read that it was stored and woke nothing:

```wringer
bun verify action deliver-mail --from news@school.example.org --subject 'Term dates' --text 'Term starts on Monday.'
bun verify db query "select direction, unread, received_at from mail_messages"
```

Queue the turn that the matching mail starts, deliver the mail, and read what the model got:

```wringer
bun verify action script-reply --text 'I read the sign-in mail.' --mail-read '{"from":"@library.example.org"}'
bun verify action deliver-mail --from hello@library.example.org --subject 'Reset your password' --text '' --html '<p>Tap <a href="https://library.example.org/reset?token=t0k3n">Reset password</a>.</p>'
bun verify model input --contains 'Tap Reset password [L1 · library.example.org/reset].' --lacks 't0k3n'
bun verify db query "select number, url from web_fetch_links"
```

## Gotchas

- The host reads the mailbox on a poll, so a stored mail can take a few seconds. Read
  `mail_messages` again before you judge it.
- The wake counts and the link numbers start from an empty mailbox. A second mail check in the same
  run sees the first one's mail and links.
- The mailbox and the `deliver-mail` action need the test build, so mail runs on `local` only.
