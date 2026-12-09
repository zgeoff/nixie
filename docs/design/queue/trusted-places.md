# Trusted places for search and browser downloads

- **Status:** draft
- **Work item:** [review the checks for tool calls](https://linear.app/zgeoff/issue/GEO-2974)

Use [destination permission](../../architecture/policy/decision-point.md#destination-permission) for
site-filtered searches and browser downloads. Pass their destinations to the decision point before
the tool sends a search or clicks a download control.

## Contracts

- When `web.search` takes `sites`, declare those sites as destinations for its fetch effect.
- Before `computer.browser_download` clicks a control, declare the live tab's host as a fetch
  destination. Bind the click to the checked host. If the host changes, have the guest refuse the
  click. Keep the browser's
  [request checks](../../architecture/connectors/computer.md#the-browser-and-terminal) on
  intercepted requests.
- When the decision point blocks a declared destination, use its existing denial to stop either tool
  before it runs.
