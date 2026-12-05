<div align="center">
  <h1>@heynixie/pulumi-k8s</h1>
  <p>
    <a href="https://www.npmjs.com/package/@heynixie/pulumi-k8s"><img src="https://img.shields.io/npm/v/@heynixie/pulumi-k8s" alt="npm version"></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>
  <p>
    <a href="../../docs/architecture/deployment/kubernetes.md#the-pulumi-component">Kubernetes</a> •
    <a href="../../docs/architecture/deployment/release-pipeline.md">Release pipeline</a>
  </p>
</div>

**pulumi-k8s** runs nixie on Kubernetes from your Pulumi program.

It registers nixie's StatefulSet and the web client in the namespace you pass, and a backup job when
you set a backup. Each release of nixie publishes the component at its own version, so bump the
version to take a change to that shape.

## Install

The package ships an ES module with its type declarations, so a Pulumi program on Node or on Bun
loads it. Install its peer dependencies, `@pulumi/pulumi` 3.268.0 or later and `@pulumi/kubernetes`
4.34.2 or later, beside it.

```bash
bun add @heynixie/pulumi-k8s
```

## Usage

```ts
import { createNixie, nixieAPIPort, nixieWebPort } from '@heynixie/pulumi-k8s';

const nixie = createNixie(
  'nixie',
  {
    namespace: 'assistant',
    image: 'ghcr.io/zgeoff/nixie:<version>@sha256:<digest>',
    web: { image: 'ghcr.io/zgeoff/nixie-web:<version>@sha256:<digest>' },
    config: configText,
    secretsFile: sopsFileText,
    ageKey: ageKeySecret,
    definitions: { repository: '<owner>/<repo>', ref: 'live', deployKey: deployKeySecret },
    storageClassName: 'local-path',
  },
  { provider: cluster },
);
```

Point your ingress at its 2 Services: nixie's API on `nixieAPIPort`, and the web client on
`nixieWebPort`.

## Features

- You run one nixie replica on a `ReadWriteOnce` claim, with the configuration, the encrypted
  secrets and a git-sync container that follows your definitions repo on GitHub.
- You get a web client Deployment that rolls out after nixie and reaches its API by short name.
- Set a backup and you get a CronJob that, by default, runs the release's backup image on nixie's
  staging folder, on the node that holds nixie's volume, and ships each snapshot set to your 2
  restic repositories.
- You move a stack onto it with no replacement when it declared the same resources at its root,
  under the same names.

## Configuration

Pass the per-deployment values to `createNixie(name, args, opts)` in `args`, and your Kubernetes
provider in `opts`. See [`src/types.ts`](src/types.ts) for the type of each value. To make every
resource the component registers wait for something you create first, pass it in `args.dependsOn`,
which takes the value Pulumi's `dependsOn` takes.

`args.config` is the text of nixie's `config.yaml`, which the component passes through unread.
[The component's config](../../docs/architecture/deployment/kubernetes.md#the-components-config)
says which sections turn each feature on.
