# The loop guest

The host decides what to send to the model and what to do with the answer. For each request it
starts a guest process in a sandbox. The guest translates between nixie's messages and the model API
without saving a transcript. The host can reuse the sandbox even though each request gets a fresh
process.

```mermaid
flowchart LR
    Host[Host] -->|Request| Guest[Loop guest]
    Guest -->|Answer or failure| Host
    Guest -->|Provider request| Broker[Credential broker]
    Broker -->|Direct route| API[Model API]
    Broker --> Gateway[Model gateway]
    Gateway --> API
```

The host reconstructs the input from the [transcript](./loop-records.md). It handles retries, tool
calls and the task's lease in each [step](./loop-steps.md). The guest handles provider-specific
conversions so those rules hold across providers.

## One request

The host writes a request start before it sends a frame to the guest. It uses the sequence of that
record as the request number. An answer for a different number cannot settle the request. If the
channel breaks or a frame fails validation, the host treats the request as failed.

The guest sends the complete input. It disables retries, redirects and automatic continuation. A
retry inside the guest could spend twice for a single recorded attempt. A continuation would depend
on state that another process cannot recover. The host stops the guest before running the tools in
its answer, so a slow tool never needs an open model connection.

## Credentials and adapters

The guest uses the API and key or plan login configured in the profile. The guest starts with a
restricted environment and ignores local environment files because provider libraries can read
settings when they load. It uses a stand-in that selects the right authentication scheme. The
[sandbox broker](../connectors/sandboxes.md) or the [model gateway](../policy/model-gateway.md)
supplies the credential outside the guest.

- For direct Messages requests, the provider library chooses the authentication header from the form
  of the key. The pinned OpenRouter adapter switches to a bearer header and includes the endpoint in
  the request with fallbacks disabled. The
  [request probe](https://github.com/zgeoff/nixie/blob/352800bfc99d6f8ee8bb3de74cf87224f0462605/research/pi-durable-guest/results.md#5-logins-behind-a-placeholder-credential)
  checked the headers against a local server.
- For Responses, the guest requests no provider storage. On the ChatGPT plan route the gateway owns
  the account choice, so the adapter sends plain JSON to the route's Responses endpoint without an
  account header.

The host records which provider, API and model produced each answer. The provider library uses them
to decide whether it can send signed reasoning back. A
[replay test](https://github.com/zgeoff/nixie/blob/352800bfc99d6f8ee8bb3de74cf87224f0462605/research/thin-loop-on-the-log/results.md)
stored a signed block and three tool calls in JSON. The model accepted them from a fresh process.

## Deferred tools

The host fixes the tool list at the start of a transcript. With
[tool search](../connectors/tool-calls.md#deferred-tools) on, the model can read deferred names and
use `tool.search` to load definitions. The host records the load with the search result. A call in
the same answer as the search cannot use that load because the model has yet to read the result.

The Messages adapter marks deferred tools in the opening list and adds references to search results.
The Responses adapter leaves deferred definitions out of the initial list and supplies them in a
client-side search call and output pair. Earlier message content stays intact when the host loads a
tool. A cache marker can move, but
[the next request can reuse cached input](https://github.com/zgeoff/nixie/blob/352800bfc99d6f8ee8bb3de74cf87224f0462605/research/loop-tool-load-cache/results.md).
With `tool_search: false`, the guest sends the full list at the outset.
