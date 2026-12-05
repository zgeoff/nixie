<div align="center">
  <h1>nixie</h1>

  <p>
    <a href="./docs/README.md">Documentation</a> •
    <a href="./docs/guides/compose.md">Install</a> •
    <a href="./docs/README.md#decisions">Decisions</a> •
    <a href="./AGENTS.md">Agent Guidelines</a>
  </p>
</div>

**nixie** is the no bullshit assistant. It runs on your hardware, stores your data safely, and keeps
you in control.

It's early days, and going through rapid iteration. Check back sometime.

## Install

nixie runs on Docker Compose or k8s. Its sandboxes run on [impz](https://github.com/zgeoff/impz).

```sh
cp -r deploy/compose ~/my-nixie   # then fill in config.yaml, your persona and your secrets
cd ~/my-nixie

export NIXIE_SECRETS_FILE=secrets.sops.yaml NIXIE_AGE_KEY_FILE=host.age

docker compose up --wait
docker compose run --rm enrol      # prints a sign-in code for your first device
```

For the config, the secrets and the backups, read the [Compose guide](./docs/guides/compose.md). For
k8s, read the [Kubernetes guide](./docs/guides/kubernetes.md).

## Usage

### Give it a job

Add a task to your definitions repo, the private repo that holds nixie's tasks, rules and persona:

```yaml
name: Take notes
brief: Read your messages since the previous run and save the facts worth remembering.
trigger:
  schedule:
    repeat:
      frequency: daily
      at: ['21:00']
context: fresh
memory: read
log: conversation
tools:
  - log.read
  - memory.remember
  - memory.edit
```

### Write the rules

```yaml
allow-reads:
  outcome: allow
  effects: [read, fetch]
  note: Reading and fetching change nothing.
```

## Features

- **Memory:** tell nixie something once, and it remembers. Tell it to forget, and it's gone for
  good, from every backup too.
- **A computer of its own:** nixie drives a desktop, a browser and a shell in its own sandbox.
- **A phone number and a mailbox:** nixie texts and emails from its own number and address.
- **A vault:** nixie signs in to your accounts without ever seeing the passwords.
- **Gmail, Calendar and Drive:** nixie connects through your own Google OAuth client, and no tool
  ever holds a token.
- **Coding agents:** nixie starts and steers coding sessions through
  [atc](https://github.com/zgeoff/atc).

## Documentation

Start with the [overview](./docs/overview.md). Read [docs/](./docs/README.md) for the architecture,
the decisions and the guides, and [AGENTS.md](./AGENTS.md) for the commands and the rules for
working in this repo.
