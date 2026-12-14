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

The [transcript](./loop-records.md) holds the input the host can reconstruct. The
[step](./loop-steps.md) owns retries, tool calls and the task's lease. Keep provider-specific
conversions in the guest so those rules hold across providers.

## One request

The host writes a request start before it sends a frame to the guest. It uses the sequence of that
record as the request number. An answer for a different number cannot settle the request. If the
channel breaks or a frame fails validation, the host treats the request as failed.

The guest sends the complete input. Disable provider retries, redirects and automatic continuation.
A retry inside the guest could spend twice for a single recorded attempt. A continuation would
depend on state that another process cannot recover. The host stops the guest before running the
tools in its answer, so a slow tool never needs an open model connection.

## Credentials and adapters

Each profile selects an API and either a key or a plan login. The guest starts with a restricted
environment and ignores local environment files because provider libraries can read settings when
they load. It uses a stand-in that selects the right authentication scheme. The
[sandbox broker](../connectors/sandboxes.md) or the [model gateway](../policy/model-gateway.md)
supplies the credential outside the guest.

- For Messages, the provider library chooses the authentication header from the form of the key.
  Keep that distinction when changing the stand-in. The
  [request probe](https://github.com/zgeoff/nixie/blob/352800bfc99d6f8ee8bb3de74cf87224f0462605/research/pi-durable-guest/results.md#5-logins-behind-a-placeholder-credential)
  checked the headers against a local server.
- For Responses, the guest requests no provider storage. On the ChatGPT plan route the gateway owns
  the account choice, so the adapter sends plain JSON to the route's Responses endpoint without an
  account header.

Preserve the provider, API and model that produced each answer. The provider library uses them to
decide whether it can send signed reasoning back. A
[replay test](https://github.com/zgeoff/nixie/blob/352800bfc99d6f8ee8bb3de74cf87224f0462605/research/thin-loop-on-the-log/results.md)
stored a signed block and three tool calls in JSON. The model accepted them from a fresh process.

## Deferred tools

The host fixes the tool list at the start of a transcript. With
[tool search](../connectors/tool-calls.md#deferred-tools) on, the model can read deferred names and
use `tool.search` to load definitions. The host records the load with the search result. A call in
the same answer as the search cannot use that load because the model has yet to read the result.

The Messages adapter marks deferred tools in the opening list and adds references to search results.
The Responses adapter leaves deferred definitions out of the initial list and supplies them in a
client-side search call and output pair. In both cases the model gets the definition without
changing the prefix of the previous request.

In
[one completed load per route](https://github.com/zgeoff/nixie/blob/352800bfc99d6f8ee8bb3de74cf87224f0462605/research/loop-tool-load-cache/README.md),
the next request reused all 3,181 previously cached tokens on the OpenAI API, all 5,146 on the
Claude plan and 3,072 of 3,184 on the ChatGPT plan. These measurements cover one model per route. A
profile with `tool_search: false` sends the full list at the outset.
