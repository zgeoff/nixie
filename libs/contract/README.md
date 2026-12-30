<div align="center">
  <h1>@heynixie/contract</h1>

  <p>
    <a href="https://www.npmjs.com/package/@heynixie/contract"><img src="https://img.shields.io/npm/v/@heynixie/contract" alt="npm version"></a>
    <a href="https://github.com/zgeoff/nixie/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="https://github.com/zgeoff/nixie/blob/main/docs/README.md">Documentation</a> •
    <a href="https://github.com/zgeoff/nixie/blob/main/docs/architecture/server/features.md">Features and operations</a>
  </p>
</div>

**contract** is the typed API of nixie: build a client of it, and the compiler checks every call.

Each release of nixie publishes the contract at its own version, so take the version that matches
your nixie.

## Install

Use it from Node, Bun or a browser bundle.

```bash
bun add @heynixie/contract
```

## Usage

Sign in once with a code from `nixie enrol-code`, and keep the token:

```ts
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';

const baseURL = 'https://nixie.example.com';

const { token } = await buildNixieClient({
  baseURL,
  fetch,
  headers: { [clientHeaderName]: 'my-client' },
}).session.enrol({
  clientActionID: crypto.randomUUID(),
  code: '<code>',
  deviceName: 'my client',
  tokenDelivery: 'bearer',
});
```

Then call an operation by its name. Every ending is a value, a refusal too:

```ts
const nixie = buildNixieClient({
  baseURL,
  fetch,
  headers: { [clientHeaderName]: 'my-client', authorization: `Bearer ${token}` },
});

const listed = await nixie.act('conversation.list', {});

if (listed.kind === 'done') {
  console.log(listed.value.items);
}
```

When a call throws, `readErrorStatus(error)` gives its HTTP status, such as 401 for a session that
ended.

## Features

- **[Operations](https://github.com/zgeoff/nixie/blob/main/docs/architecture/server/features.md):**
  `act` runs each operation, with its input, result and refusal typed.
- **Live events:** `follow` streams what nixie records, as it happens.
- **Files:** `uploadFile` and `openFile` send and read a file's bytes.

## Documentation

Read more in [the documentation](https://github.com/zgeoff/nixie/blob/main/docs/README.md).
