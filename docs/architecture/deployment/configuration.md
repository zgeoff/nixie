# Deployment configuration

nixie reads its deployment configuration from one YAML file when a process starts. A zod schema
validates the file, and nixie refuses to start on a file that still fails it once the loader has
removed its unknown keys, as [the schema](#the-schema) says. The file holds settings, never secrets:
every secret stays in nixie's encrypted secrets file, which
[the server](server.md#configuration-and-secrets) decrypts at start. A deployment repo keeps the
file beside its manifests or its Compose file, and changes it by pull request like the pinned image
digests.

## What the file holds

The file holds every setting that a part of nixie leaves to the deployment, in one section per part.
Read each part's doc for the meaning of its settings. The sections cover:

- where the server keeps its data, listens and finds the secrets file, and the lowest level of event
  it logs
- how long nixie must be down before the conversation's next turn says so, as
  `server.outage_notice_minutes`, which has a default: a shorter stop, such as a deploy, adds no
  line to the [events block](../core/conversation-turns.md#the-events-block)
- the user's name and pronouns, and the names the user calls the agent by
- the number and the Twilio IDs of the [phone](../connectors/phone.md#configuration), when the
  deployment turns the phone on
- the `vault` section: the [vault's](../connectors/vault.md) default group and its two sign-in
  settings, when the deployment turns the vault on
- the `wallet` section: the [wallet's](../connectors/wallet.md) conversion margin, when the
  deployment turns the wallet on beside the vault and the computer
- the hashes of the API's [read-only tokens](../channels/api.md#read-only-tokens)
- the `channels.push` section: the origin that each [notice](../channels/notices.md) links, the
  VAPID keys, how long a client holds a notice back, and the batch window. Its private key is a
  reference to a `settings` entry
- the [model profiles and the role map](../core/model-profiles.md#the-role-map), with each profile's
  [harness](../core/model-profiles.md#harnesses) and its credential as a reference, and when
  [compaction](../core/compaction.md) runs
- the sandbox adapter, and for imp, impd's address and the address ranges for
  [public egress](../connectors/sandboxes.md#the-imp-adapter)
- the [definitions](../core/definitions.md) source, how often nixie probes it, and the GitHub repo
  that [skills nixie wrote](../core/definitions.md#the-export-to-the-definitions-repo) export to
- the `mail` section: the assistant's address, the `host` that serves it, the Fastmail token as a
  reference, and how often nixie reads the host, as [the mailbox](../core/mailbox.md) describes. A
  release build needs `host: fastmail` and `credential`
- the [web fetch](../connectors/web-fetch.md) limits, the fetches one fetch sandbox serves, and the
  [time](../connectors/time.md) tool's default zone
- the [search](../connectors/search.md) tool's daily call cap, its API URL and its key as a
  reference
- the [listen](../connectors/listen.md) tool's key as a reference, its model and API URL, and its
  prices for each second and each call
- the [images](../connectors/images.md) profiles: each provider, model, price for each size and key
  as a reference, and `images.default`, the profile a draw uses when it names none. Set it: the
  shipped configs use `openai`. Every `image.draw` result names the profile and its `model`, and
  every refusal lists the profiles
- the [model gateway](../policy/model-gateway.md#how-nixie-uses-the-gateway) that counts every model
  request, which `spendStop` names, and the model limits it sets: the turns of the day and of the
  month
- the [retries of a failed connector call](../connectors/tool-calls.md#configuration): the attempts,
  the time they share and the cap on the provider's message in the error the model reads
- the shortest gap between two fires of a recurring [reminder](../core/reminders.md#tools)
- the task and action [claim pool](../core/leases-and-restart-sweep.md#claim-pools) sizes
- whether nixie stages [backups](backups.md), and how often
- the tuning of [memory in context](../memory/context.md)
- the limits of the [notebook](../memory/notebook.md#the-indexes): the characters of a body, the
  active notes, and how many links must repeat a reason before the check reports it
- `forget_notices`, which turns the line that the events block shows for each kind of forget on or
  off: `forget_notices: false` turns every kind off, and each of the keys `note`, `memory`, `moment`
  and `message` turns the line for that kind of forget off. Each key is on by default
- `model_credential`, which names when the model token that the deployment holds expires
  (`expires_at`), and how long before it the session's status tells the model once (`warn_before`, 3
  days by default). A token from `claude setup-token` never refreshes, so nixie cannot read its end
- `erasure.stuck_after_minutes`, which sets how long a forget stays open before nixie logs it as
  stuck, shows it to the user and the model, and retries it on a fixed interval (5 by default)
- `erasure.expire_after_days`, which sets how old a tool result, a connector's result for an action
  and a helper's working notes grow before nixie removes their text (365 by default; see
  [the event log](../core/event-log.md#expiry))

The model profiles, the definitions source and `images.default` have no defaults, so the file always
sets them. The imp section is required when the sandbox adapter is imp, which a release build always
runs. Every other setting the file leaves out takes the default its part names.

## The schema

`apps/server` owns the schema, composed from one zod schema per section. The package that reads a
section owns that section's schema: a module for its own settings, the imp adapter for the imp
section, and the server for its own, the user's and the sandbox adapter's. Each package therefore
validates the settings it reads, and one root schema still refuses the file as a whole before any
part starts. Every object in the schema is strict, so an editor flags an unknown key. The loader
removes each unknown key and parses again, and the server logs a `config.unknown_key` warning that
names the key's path at start. A newer release's key therefore never stops an older release from
starting, except a key inside a union branch: the schema reports that as one invalid union, which
still refuses the file. The cost: a mistyped key passes with the default of the setting it meant,
and only the warning shows it. The error lists the path of each other fault it refuses.

A setting that names a secret holds a reference of the form `deployment:<name>`, which names an
entry in the secrets file. A model profile's `credential` also accepts `stored:<name>`, which names
a key that the user stores from the admin page. Write the name with lowercase letters, digits and
hyphens, up to 100 characters, starting with a letter or a digit. nixie keeps that key in its
database, sealed, and never in the secrets file. One schema validates every such key: a model
profile's credential, the search and image keys, the model gateway's control token and the user's
name and pronouns. The user's name and each pronoun accept either a reference or the value, so a
deployment whose configuration lives in a public repo keeps them in the secrets file. The
[credential store](../connectors/credentials.md) resolves each reference once the secrets load, and
the server refuses to start when the secrets file lacks an entry, except a model profile's, which
the sandbox host may hold. nixie therefore never shows the model a reference in place of a name or a
pronoun.

The `phone` section's number, Twilio account SID and Twilio API key SID take either a reference to a
`settings` entry or the value too, and the server checks each entry against the pattern of the plain
value.

The server generates a JSON Schema from the zod schema and commits it as `config.schema.json`, and a
test fails when the committed file differs. Each release publishes that file
([the release contract](release-pipeline.md#the-release-contract)), and a pull request whose change
to it could refuse a released `config.yaml` fails until its title marks a breaking change
([breaking changes](release-pipeline.md#breaking-changes)). A deployment checks its file against the
schema before it rolls out.

## Mounting the file

nixie reads the file from `/etc/nixie/config.yaml`, mounted read-only, and a command-line flag
overrides the path:

- **Compose** bind-mounts the file from the deployment repo's checkout into the server and into the
  one-off host commands.
- **Kubernetes** mounts it from a ConfigMap that the deployment repo's manifests define, as
  [Kubernetes](kubernetes.md) describes.

nixie reads the file once at start. A change reaches nixie at its next start, which a deploy of the
changed file causes. A setting that changed mid-run would apply to some steps and not others, and a
restart puts every part on one version of the file.
