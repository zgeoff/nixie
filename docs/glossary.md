# Glossary

Look up terms you meet in the code and runbooks. A nixie deployment works for one person. In
architecture docs, call that person **the user**. In guides, address that person as **you**. Follow
a term's links to read more.

## Conversations and tasks

| Term             | Meaning                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Conversation     | Your ongoing chat with nixie, backed by a task. [Conversation turns](architecture/core/conversation-turns.md)                                                |
| Task             | A piece of work with its own thread and state. [Tasks](architecture/core/tasks.md)                                                                           |
| Task run         | One stretch of work within a task. The task can stay open after the task run ends. [Task runs and reports](architecture/core/tasks.md#task-runs-and-reports) |
| Report           | The outcome and summary recorded when a task run ends. [Task runs and reports](architecture/core/tasks.md#task-runs-and-reports)                             |
| Report shape     | The schema nixie checks when a task run submits structured report fields. [Task runs and reports](architecture/core/tasks.md#task-runs-and-reports)          |
| Supervised agent | An agent nixie starts and steers through another service, such as the agent in a coding session. [Coding tasks](architecture/connectors/coding.md)           |
| Task definition  | Reusable instructions and settings for a task. [Task definitions](architecture/core/definitions.md#task-definitions)                                         |
| Trigger          | An event or condition that can start or wake a task, such as a schedule or incoming email. [Triggers](architecture/core/triggers.md)                         |
| Wait             | A condition that can wake a task, such as an answer or a timer. [Inbox and waits](architecture/core/tasks.md#inbox-and-waits)                                |
| Inbox            | Messages and events waiting for a task to read them. [Inbox and waits](architecture/core/tasks.md#inbox-and-waits)                                           |
| Lease            | A runner's time-limited claim to work on a task step. [Claims and leases](architecture/core/tasks.md#claims-and-leases)                                      |
| Code run         | An execution of code the assistant submits to a disposable sandbox. [Sandbox access](architecture/connectors/sandboxes.md#sandbox-access)                    |
| Model profile    | A named configuration for running a model. [Model gateway](architecture/policy/model-gateway.md)                                                             |
| Model role       | A job that uses a model profile, such as the checker. [Model gateway](architecture/policy/model-gateway.md)                                                  |

## Policy and approvals

| Term            | Meaning                                                                                                                                                                                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tool            | An operation the assistant can call. [Tool calls](architecture/connectors/tool-calls.md)                                                                                                                                                                                                   |
| Effect          | A declared description of what a tool does, such as read, send or spend. [Policy decision point](architecture/policy/decision-point.md)                                                                                                                                                    |
| Action          | Work that nixie queues to attempt separately from the call that requested it. [Actions](architecture/core/actions.md)                                                                                                                                                                      |
| Action queue    | The durable queue that tracks attempts and their outcomes. [Actions](architecture/core/actions.md)                                                                                                                                                                                         |
| Rule            | An allow, ask or deny that applies to matching calls. [Rules](architecture/policy/rules.md)                                                                                                                                                                                                |
| Always-ask set  | Effects that require approval if the call reaches the always-ask check. A spend call can proceed without a prompt when policy allows it and the applicable budget checks pass. [Policy decision point](architecture/policy/decision-point.md), [spending](architecture/policy/spending.md) |
| Mandate         | A group of rules with a shared expiry that you can end together. [Rules](architecture/policy/rules.md)                                                                                                                                                                                     |
| Consent checker | The model that checks whether you requested a call. [Permission to act](architecture/policy/decision-point.md#permission-to-act)                                                                                                                                                           |
| Prompt cause    | The reason nixie recorded for asking you to decide. [Proposals and approvals](architecture/policy/approvals.md)                                                                                                                                                                            |
| Proposal        | A request nixie holds for your decision. [Proposals and approvals](architecture/policy/approvals.md)                                                                                                                                                                                       |
| Approval        | Your permission to proceed with the action or change described in a proposal. [Proposals and approvals](architecture/policy/approvals.md)                                                                                                                                                  |
| Card            | A proposal and its available answers as shown in the client. [The proposal and its card](architecture/policy/approvals.md#the-proposal-and-its-card)                                                                                                                                       |
| Defer           | Put a proposal aside for later review. [Answers and retries](architecture/policy/approvals.md#answers-and-retries)                                                                                                                                                                         |
| Approval digest | The client view for proposals and actions that need your attention. [Web client](architecture/channels/web-client.md)                                                                                                                                                                      |

## Memory and definitions

| Term               | Meaning                                                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Memory item        | A saved statement nixie can recall. [Memory](architecture/core/memory.md)                                                                                                                                          |
| Subject            | Who a memory item concerns. `owner` means you, `shared` means you and nixie, and `self` means nixie. [Memory](architecture/core/memory.md)                                                                         |
| Self-note          | A memory item about nixie written in its own voice. [Memory](architecture/core/memory.md)                                                                                                                          |
| Notebook           | The assistant's collection of titled notes that it can open and search. [Memory](architecture/core/memory.md)                                                                                                      |
| Evidence           | A quote from a source message that supports a memory item or a request to retire it. [The write gate](architecture/core/memory.md#the-write-gate)                                                                  |
| Retire             | Remove an item from recall while keeping it available to restore. [Memory](architecture/core/memory.md)                                                                                                            |
| Forget             | Erase sealed content by destroying the keys that open it. If backups are enabled, nixie tracks their cleanup separately. Copies outside nixie's control can survive. [Forgetting](architecture/core/forgetting.md) |
| Moment             | A span of records kept together from a thread. [Moments and expiry](architecture/core/memory.md#moments-and-expiry)                                                                                                |
| Reflection         | A model's interpretation of a moment, stored with the moment. [Moments and expiry](architecture/core/memory.md#moments-and-expiry)                                                                                 |
| Definitions        | The persona, tasks, skills and policy inputs nixie loads. [Definitions](architecture/core/definitions.md)                                                                                                          |
| Definitions source | Where nixie reads your definitions. [The definitions source](architecture/core/definitions.md#the-definitions-source)                                                                                              |
| Skill              | Instructions the assistant can load for a kind of work. [Skills](architecture/core/definitions.md#skills)                                                                                                          |
| Skill catalog      | The skills and descriptions the assistant sees before loading a skill. [Skills](architecture/core/definitions.md#skills)                                                                                           |
| Vendored skill     | A skill copied from another repository at a pinned revision. [Skills](architecture/core/definitions.md#skills)                                                                                                     |

## Connections and sandboxes

| Term             | Meaning                                                                                                                                                                                                                                                                           |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connector        | The part of nixie that talks to an outside service. [Architecture overview](architecture/overview.md)                                                                                                                                                                             |
| Connection       | An account and the access nixie has to it. [Connections and accounts](architecture/connectors/connections.md)                                                                                                                                                                     |
| Disconnected     | The state of a connection you turned off. Nixie keeps its grant. [Status and scopes](architecture/connectors/connections.md#status-and-scopes)                                                                                                                                    |
| Sandbox adapter  | The part that starts guest programs and manages their sandboxes. [Sandboxes](architecture/connectors/sandboxes.md)                                                                                                                                                                |
| imp              | A sandboxed microVM that can run guest programs. [Sandboxes](architecture/connectors/sandboxes.md)                                                                                                                                                                                |
| Guest            | A program nixie starts inside a sandbox. [Sandboxes](architecture/connectors/sandboxes.md)                                                                                                                                                                                        |
| Test sandbox     | The test substitute that runs guest programs as local processes. [Sandboxes](architecture/connectors/sandboxes.md)                                                                                                                                                                |
| Memory kill      | A process kill by the sandbox's out-of-memory handler. [Sandbox access](architecture/connectors/sandboxes.md#sandbox-access)                                                                                                                                                      |
| Size row         | The CPU, memory and disk limits nixie selects by sandbox role. [Sandbox access](architecture/connectors/sandboxes.md#sandbox-access)                                                                                                                                              |
| Image key        | The name nixie uses to look up a sandbox image in the manifest. [Deployment](architecture/platform/deployment.md)                                                                                                                                                                 |
| Sandbox manifest | The release's mapping from image keys to image references pinned by digest. [Deployment](architecture/platform/deployment.md)                                                                                                                                                     |
| Grant            | In an imp, permission for the broker to attach a credential to matching requests. For a connection, the access issued by the outside service. [Sandbox grants](architecture/connectors/sandboxes.md#grants), [connection consent](architecture/connectors/connections.md#consent) |

## Records and recovery

| Term           | Meaning                                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Event log      | The durable history nixie records as work proceeds. [Event log](architecture/core/event-log.md)                                                                                                                          |
| Thread         | The records grouped under a conversation or task. [Event log](architecture/core/event-log.md)                                                                                                                            |
| Record         | An entry in the event log. [Records](architecture/core/event-log.md#records)                                                                                                                                             |
| Projection     | Stored state built from event log records for nixie to read. [Projections](architecture/core/event-log.md#projections)                                                                                                   |
| Dashboard      | The client view for tracking and controlling active tasks. [Web client](architecture/channels/web-client.md)                                                                                                             |
| Backup job     | The process that publishes staged backup sets to the backup repositories. [Staged sets and receipts](architecture/platform/backups.md#staged-sets-and-receipts)                                                          |
| Backup set     | The data and key store copies nixie stages together for publishing. [Backups and restores](architecture/platform/backups.md)                                                                                             |
| Publish number | The number a publish assigns to both its data and key snapshots. [Backup pairs](architecture/platform/backups.md#backup-pairs)                                                                                           |
| Backup pair    | The compatible data and key snapshots selected for a restore. [Backup pairs](architecture/platform/backups.md#backup-pairs)                                                                                              |
| Recovery       | A restore that nixie tracks under a recovery ID. [Backups and restores](architecture/platform/backups.md)                                                                                                                |
| Restart sweep  | Startup work that reconciles interrupted work before runners resume. [Restart sweep](architecture/core/actions.md#restart-sweep)                                                                                         |
| Restore marker | The marker the server reads to distinguish a restore in progress from one ready for the restore pause. [File replacement and the restore pause](architecture/platform/backups.md#file-replacement-and-the-restore-pause) |
| Reader gate    | The minimum schema version a build must support to open the database. [Releases](architecture/platform/releases.md)                                                                                                      |

## Code and harnesses

| Term               | Meaning                                                                                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider           | An implementation supplied to a module for an interface the module uses. [The composition root](architecture/code-layout.md#the-composition-root)                          |
| Adapter            | The implementation that connects a module to an outside system. [Dependency boundaries](architecture/code-layout.md#dependency-boundaries)                                 |
| Harness            | The part that runs a model loop in a guest. [The wire](architecture/connectors/sandboxes.md#the-wire)                                                                      |
| Model runtime      | The program the harness uses to call the model API. [Model gateway](architecture/policy/model-gateway.md)                                                                  |
| Harness capability | A feature the harness declares it supports, such as resuming a session. [The wire](architecture/connectors/sandboxes.md#the-wire)                                          |
| Session point      | The position in a harness session that the harness can resume from. [Replies and the session point](architecture/core/conversation-turns.md#replies-and-the-session-point) |
| Turn outcome       | How the guest reports that a model turn ended. [Replies and the session point](architecture/core/conversation-turns.md#replies-and-the-session-point)                      |
