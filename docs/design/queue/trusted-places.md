# Trusted places for search and browser downloads

- **Status:** partly built
- **Work items:** [review the checks for tool calls](https://linear.app/zgeoff/issue/GEO-2974) and
  [the assistant's computer](https://linear.app/zgeoff/issue/GEO-2730)

Use [destination permission](../../architecture/policy/decision-point.md#destination-permission) for
site-filtered searches and browser downloads. Pass their destinations to the decision point before
the tool sends a search or clicks a download control.

## Contracts

- When `web.search` takes `sites`, declare those sites as destinations for its fetch effect.
- Before `computer.browser_download` clicks a control, declare the live tab's host as a fetch
  destination. Bind the click to the checked host and have the guest refuse it if the host changes.
  Keep the browser's
  [request checks](../../architecture/connectors/computer.md#the-browser-and-terminal) on the
  download's requests and redirects.
- When the decision point blocks a declared destination, stop the search or download before it
  starts.
