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

nixie runs on one Linux host with Docker Compose. Its sandboxes run on
[impd](https://github.com/zgeoff/impz), which needs a host with `/dev/kvm`.

```sh
cp -r deploy/compose ~/my-nixie   # then fill in config.yaml, your persona and your secrets
cd ~/my-nixie
NIXIE_SECRETS_FILE=secrets.sops.yaml NIXIE_AGE_KEY_FILE=host.age docker compose up --wait
NIXIE_SECRETS_FILE=secrets.sops.yaml NIXIE_AGE_KEY_FILE=host.age docker compose run --rm enrol
```

The last command prints a sign-in code for your first device. The
[Compose guide](./docs/guides/compose.md) covers the config, the secrets and the backups, and
[Kubernetes](./docs/guides/kubernetes.md) works too.

## Usage

### Talk to it

Open the web client, and ask:

> remind me to call the vet back at 3, and find out whether the bakery on Fenn Street opens on
> Sundays

nixie answers in the same conversation, and messages you first when a reminder or a piece of work
comes due. Open any task it started to see what it did.

### Give it a job

A task is a folder in your definitions repo. This one runs every night, reads the day's
conversation, and saves what's worth remembering:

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

Merge it, and nixie picks it up. The [guides](./docs/README.md) have more examples.

### Write the house rules

Every tool call meets your rules first. A rule allows it, denies it, or asks you, and a call that no
rule covers asks:

```yaml
allow-reads:
  outcome: allow
  effects: [read, fetch]
  note: Reading and fetching change nothing.
```

When nixie asks, you get a card with Approve, Always allow, Defer and Decline. Always allow writes
the rule for you. Spending money, widening a rule and raising a budget always ask, and approving one
takes a passkey tap.

## Features

- **Memory you can forget:** each memory item is encrypted under its own keys. Forget it, and every
  version is unreadable, in the database and in every backup.
- **A computer of its own:** a sandbox with a desktop, a browser and a shell, which nixie drives
  with a pointer and a keyboard. Every model loop runs in a disposable
  [imp](./docs/architecture/connectors/sandboxes.md).
- **A phone number and a mailbox:** nixie can text and email from its own number and address.
  Incoming mail and texts wake it only when one of your rules says so.
- **A vault:** nixie signs in to your accounts in its browser without seeing the passwords.
- **Gmail, Calendar and Drive:** through your own Google OAuth client, and no tool ever holds a
  token.
- **Coding agents:** nixie starts and steers coding sessions through
  [atc](https://github.com/zgeoff/atc).
- **A spending stop:** a model gateway on the host cuts off model spending at your limit, and
  budgets cap everything else.

## Documentation

Start with the [overview](./docs/overview.md). [docs/](./docs/README.md) holds the architecture, the
decisions and the guides, and [AGENTS.md](./AGENTS.md) holds the commands and the rules for working
in this repo.
