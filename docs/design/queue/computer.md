# The computer

- **Status:** draft
- **Related work:** [the assistant's computer](https://linear.app/zgeoff/issue/GEO-2730) and
  [the assistant's accounts](https://linear.app/zgeoff/issue/GEO-2731)

Build on [the assistant's computer](../../architecture/connectors/computer.md), including its
desktop, take-over and filled-tab checks. Give the assistant a way to page through long text, open a
stored link and copy existing content into the shell. Use the web client's reset when you want to
replace the computer.

## Contracts

- Add a `part` input to `computer.browser_read` and `computer.read_file` so the assistant can page
  through long text as it does with
  [web fetch](../../architecture/connectors/outbound-requests.md#web-fetch).
- Let `computer.browser_open` take a `link` from a stored page, using the same link IDs as
  `web.fetch`.
- Let `computer.write_file` copy an image, a `code.run` file or a note's current body into the
  shell. Accept these as `from: { image }`, `from: { file }` or `from: { note }`.
- When a write changes the computer's files, cancel queued `computer.run` calls for that computer
  and return their action IDs in `voids`. Tell the assistant in the pending command result that a
  write before approval cancels the command.
- When you reset the computer in the web client, call the connector's reset to destroy its sandbox.

## Open work to measure

- Check whether the browser can keep its tab IDs across sleep. Keep the current sleep behavior until
  the check passes.
- Measure the computer's memory needs and idle timeouts in a sandbox.
