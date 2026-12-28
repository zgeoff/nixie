<div align="center">
  <h1>@heynixie/pulumi-k8s</h1>

  <p>
    <a href="https://www.npmjs.com/package/@heynixie/pulumi-k8s"><img src="https://img.shields.io/npm/v/@heynixie/pulumi-k8s" alt="npm version"></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>

  <p>
    <a href="../../docs/README.md">Documentation</a> •
    <a href="../../docs/guides/kubernetes.md">Run nixie on Kubernetes</a>
  </p>
</div>

**pulumi-k8s** runs nixie on Kubernetes from your Pulumi program. Each release of nixie publishes it
at its own version, so take the version that matches your image.

## Install

Call the component from Node 24 or Bun. [Run nixie on Kubernetes](../../docs/guides/kubernetes.md)
has the rest of the install.

```bash
bun add @heynixie/pulumi-k8s @pulumi/pulumi @pulumi/kubernetes
```

## Usage

```ts
import { createNixie, NIXIE_PORT } from '@heynixie/pulumi-k8s';
import { Config } from '@pulumi/pulumi';

const nixie = createNixie('nixie', {
  namespace: 'nixie',
  image: 'ghcr.io/zgeoff/nixie:<version>@sha256:<digest>',
  origin: 'https://nixie.example.com',
  rootKey: new Config().requireSecret('rootKey'),
  storageClassName: 'local-path',
});

// point your ingress at this service, on this port
export const backend = { service: nixie.service.metadata.name, port: NIXIE_PORT };
```

## Features

- **[Install](../../docs/guides/kubernetes.md#install):** a job makes the store once, on a volume
  that outlives the stack.
- **[Backups](../../docs/guides/kubernetes.md#back-up):** the volume has a folder for the backups
  you schedule yourself. The component makes none.

## Configuration

Pass the values of your deployment in the second argument, with the types in
[`types.ts`](src/types.ts), and your Kubernetes provider in the third. Set the keys of nixie's
[`config.yaml`](../../apps/nixie/config.schema.json) in `settings`.

## Documentation

Read more in [the documentation](../../docs/README.md).
