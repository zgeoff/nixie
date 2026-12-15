<div align="center">
  <h1>@heynixie/contract</h1>

  <p>
    <a href="https://www.npmjs.com/package/@heynixie/contract"><img src="https://img.shields.io/npm/v/@heynixie/contract" alt="npm version"></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="../../docs/architecture/channels/api.md">API</a> •
    <a href="../../docs/architecture/platform/releases.md#release-artifacts">Release pipeline</a>
  </p>
</div>

**contract** is the typed nixie API: build a client of it and every call is checked.

Each release of nixie publishes the contract at that release's version, so bump the package to take
a change to the API. To start, install the package beside `@orpc/client`, build a client of the
`ContractClient` type on the link that `buildRPCLink` makes for your nixie's address, and send the
client header on every call.

## Install

The package ships an ES module with its type declarations, so a client on Node, on Bun or in a
browser bundle loads it. It depends on oRPC and Zod at the versions nixie pins.

```bash
bun add @heynixie/contract @orpc/client
```

## Usage

Build a client on the link that `buildRPCLink` makes, and send the client header on every call. Give
`buildRPCLink` your nixie's address without `/rpc`, and the `fetch` that sends each request:

```ts
import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';

const nixie = createORPCClient<ContractClient>(
  buildRPCLink({
    baseURL: 'https://nixie.example.test',
    fetch: (url, init) => fetch(url, init),
    headers: { [clientHeaderName]: 'web' },
  }),
);
```

An oRPC error holds no HTTP status, so read the status of a failed call with
`readErrorStatus(error)`, which gives 401 when the device session is missing, lapsed or revoked.

## Features

- **The contract.** `contract` holds every procedure the API serves, with the Zod schema of each
  input and output, and `hostContract` holds the procedures that the host commands call on the
  server's local socket.
- **The client types.** `ContractClient`, `ContractInputs` and `ContractOutputs` give each
  procedure's call, input and output.
- **The link.** `buildRPCLink` builds the oRPC link of a client. It keeps the path prefix and the
  query string of the address you give it, follows no redirect, and turns a refusal that is not an
  oRPC answer, such as the API's plain-text 403, into the oRPC error for its HTTP status, with the
  status and headers in the error's `data`.
- **The error statuses.** `ERROR_STATUS_MAP` holds the HTTP status the API answers for each error
  code, and `readErrorStatus` reads the status of a failed call.
- **The call headers.** `clientHeaderName` holds the name of the header the API needs on every call,
  and `sessionCookieName` holds the name of the cookie that carries a device session.

## Configuration

`buildRPCLink` points a client at the API's `/rpc` path under the address you give it. See
[the API](../../docs/architecture/channels/api.md) for how a call carries its device session.
