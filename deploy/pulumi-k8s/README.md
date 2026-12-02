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

A Pulumi component that runs nixie on Kubernetes.

The component registers nixie's StatefulSet and the web client in the namespace you pass, and a
backup job when you set a backup, in the shape each nixie release ships. Each release of nixie
publishes the component at its own version, so bump the version to take a change to that shape. To
start, install the package, call `createNixie` with your namespace and images, and point your
ingress at its 2 Services: one for nixie's API, on `nixieAPIPort`, and one for the web client, on
`nixieWebPort`.

## Install

The package ships an ES module with its type declarations, so a Pulumi program on Node or on Bun
loads it. Add it with `bun add @heynixie/pulumi-k8s`, and install its peer dependencies,
`@pulumi/pulumi` 3 and `@pulumi/kubernetes` 4.

## Features

- You run one nixie replica on a `ReadWriteOnce` claim, with the configuration, the encrypted
  secrets and a git-sync container that follows your definitions repo on GitHub.
- You get a web client Deployment that rolls out after nixie and reaches its API by short name.
- Set a backup and you get a CronJob that runs the release's backup image on nixie's staging folder,
  on the node that holds nixie's volume, and ships each snapshot set to your 2 restic repositories.
- You move a stack onto it with no replacement, because each resource aliases the one you declared.

## Configuration

Pass the per-deployment values to `createNixie(name, args, opts)` in `args`, and your Kubernetes
provider in `opts`. See [`src/types.ts`](src/types.ts) for the type of each value.

`args.dependsOn` takes the same value as Pulumi's `dependsOn` option, and every resource the
component registers waits for it, such as a storage class or a namespace setup that your program
creates.

`args.config` is the text of nixie's `config.yaml`, which the component passes through unread.
[Deployment configuration](../../docs/architecture/deployment/configuration.md) describes the file,
and the [Kubernetes guide](../../docs/guides/kubernetes.md) walks through the secrets and keys. A
feature is on only when its section is in that text. To turn on the computer, the code tool, Google,
devices and the MCP proxy, add the sections `computer`, `code`, `google`, `devices` and `mcp`, each
empty as `{}`. A deployment with no `mcp` section turns MCP off. A deployment with no `coding`
section turns coding off, so keep the `coding` section of a deployment that runs coding sessions,
and keep its gateway token in the secrets file's `connector_credentials`. Keep your `voice` section
as it is, because calls stay on through it and it needs a `provider` and a `credential`. Bump to a
release that reads a section first, because an older release ignores it.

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
