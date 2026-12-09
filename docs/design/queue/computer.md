# The computer

- **Status:** draft
- **Related work:** [the assistant's computer](https://linear.app/zgeoff/issue/GEO-2730) and
  [the assistant's accounts](https://linear.app/zgeoff/issue/GEO-2731)

Extend [the assistant's computer](../../architecture/connectors/computer.md) so the assistant can
page through long text, open a stored link and copy existing content into the shell. Keep the
desktop, take-over and filled-tab checks. Add a web-client reset so you can replace the computer.

## Contracts

- Add a `part` input to `computer.browser_read` and `computer.read_file` so the assistant can page
  through long text as it does with
  [web fetch](../../architecture/connectors/outbound-requests.md#web-fetch).
- Accept a `link` from a stored page in `computer.browser_open`. Use the same link IDs as
  `web.fetch`.
- In `computer.write_file`, accept `from: { image }`, `from: { file }` or `from: { note }`. Copy the
  image, the `code.run` file or the note's current body into the shell.
- When a write changes the computer's files, cancel queued `computer.run` calls for that computer
  and return their action IDs in `voids`. Tell the assistant in the pending command result that a
  write before approval cancels the command.
- On a reset in the web client, call the connector's reset to destroy the computer's sandbox.

## Open work to measure

- Check whether the browser can keep its tab IDs across sleep. Keep the current sleep behavior until
  the check passes.
- Measure the computer's memory needs and idle timeouts in a sandbox.
