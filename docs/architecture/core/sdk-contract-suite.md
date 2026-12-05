# The Agent SDK contract suite

The suite holds one probe for each behaviour of the Agent SDK that nixie's guests or designs rely
on. It runs each probe against the model, on the SDK version that `bun.lock` pins, so an SDK bump
that changes one of those behaviours fails the suite. The probes run Haiku 5.5 by default, with
options that mirror the guest's. `NIXIE_SDK_CONTRACT_MODEL` names another model, and
`NIXIE_SDK_CONTRACT_BASE_URL` another base URL. With a model set, the suite also sets the CLI's
small-model variables to it, as the guest does. The probes run in a config directory of their own,
and read the stream, the hooks and the session transcript rather than the model's prose wherever the
SDK exposes the answer.

Each probe is a function in the conversation guest's
[sdk-contract](../../../guests/conversation/src/sdk-contract/) folder. The test files in
[`guests/conversation/evals/sdk-contract/`](../../../guests/conversation/evals/sdk-contract/) run
each one against the model, and the guest's Agent SDK tests run it against a stub model on every
pull request. Only this suite runs `model-grant`, because only the real broker replaces the
placeholder credential, and the `mod-policy` case where a hook wedges the hooks worker, because the
case waits for the CLI's watchdog to fire.

## The probes

- `overflow`: with auto-compaction off, a turn past the context window ends in an `is_error` result
  whose `terminal_reason` is `blocking_limit` when the CLI refuses the call, or `prompt_too_long`
  when the model API does, and no other failure gives either reason. A fork at the last committed
  boundary drops the failed turn. [Conversation turns](conversation-turns.md) detect an overflow on
  that field.
- `resume-at`: in a fork that resumes with `resumeSessionAt` and `forkSession`, the model answers
  from the boundary after a later turn and after an aborted one, and the original session keeps
  every entry. A resume at a boundary that a compaction left out fails with
  `No message found with message.uuid of:`, and a resume of a session that the config directory does
  not hold fails with `No conversation found with session ID:`, which the guest reports as
  `session_missing`. The guest matches that message and the compaction case, and the host then opens
  a new session, as [resume and fork](./conversation-turns.md#resume-and-fork) covers.
- `pinned-core`: a resume with `snapshot: false` sends a changed system prompt, and a resume with
  the default snapshot keeps the recorded one, so
  [the guest's query](./conversation-turns.md#what-a-query-holds) sets the snapshot off on every
  query.
- `tool-list`: a resumed session with `snapshot: false` lists the tools again and sends the model a
  changed tool's new description and input schema. A session that snapshots its system prompt
  records the tool list beside it and keeps the recorded form on a resume. Inside a turn, the CLI
  keeps the tools it listed until a `notifications/tools/list_changed` makes it list them again.
  [A changed tool in a running task](../../design/platform/connectors/mcp-proxy.md#a-changed-tool-in-a-running-task)
  relies on the resume, and on the snapshot staying off.
- `owner-input`: a `next` message sent during a tool call reaches the model after that call, in the
  same turn, on an assistant message stamped with the message's `uuid`. An interrupt keeps a queued
  message, which starts the next turn. An interrupt during a reply that streams does the same: the
  receipt lists the message, the CLI sends the cut call as an `aborted` assistant message, and the
  next request holds the opening prompt once, the partial text, an interrupt marker and every queued
  message.
  [Messages into a running task](../../design/platform/channels/client.md#messages-into-a-running-task)
  rely on both.
- `precompact-block`: a `PreCompact` hook that returns block stops an automatic compaction, which
  runs when no hook blocks it. [Compaction](compaction.md) turns auto-compaction off instead, and
  the hook stays the second way to keep nixie's compactor the only one.
- `tool-output`: under the CLI's defaults, a tool result past its tool-output limit reaches the
  model as a pointer to a saved file. With the limit and the large output files that the
  conversation guest sets, a web fetch result at the default text limit reaches the model whole, and
  a longer result reaches it cut and inline. [Web fetch](../connectors/web-fetch.md) keeps its text
  limit under that limit. A result's image block reaches the model beside its text block.
- `mod-policy`: a Claude Code mod loaded into a query denies, rewrites and answers tool calls, and a
  catch handler turns a throwing hook into a deny. The mod's command is missing from the session
  when the mod throws as it loads, and leaves it when a hook wedges the hooks worker. No nixie code
  loads a mod, and the probe keeps that option checked. Its mods live in the guest's
  [mods](../../../guests/conversation/src/sdk-contract/mods/) folder.
- `tool-call-wait`: with the per-server `timeout` that the conversation guest sets on an HTTP tool
  server, a tool that returns inside the timeout gives the model its result, and a tool that returns
  after the timeout gives an error result that says the call timed out. The `agent-sdk` harness
  declares its tool-call wait only because this probe passes.
  [Conversation turns](conversation-turns.md) hold the wait.
- `end-turn`: a tool result whose `_meta` holds `claude/endTurn: true` ends the turn after that tool
  call. The CLI makes no further model call and writes no nudge for a missing reply into the
  session, and its result is a success whose stop reason is `tool_use`. A
  [silent turn](conversation-turns.md#a-turn-that-ends-with-nothing-sent) relies on it.
- `report-fields`: a report call whose `fields` argument is an object reaches an HTTP tool as the
  model wrote it. A task's [report](started-tasks.md#reports) with a `reportShape` relies on it.
- `start-tools`: the tool list that the SDK reports at init holds both the task start tool and the
  [coding](coding-tasks.md) start tool. The probe serves the tools from `start-tools.snapshot.json`,
  which a server test keeps equal to the conversation's own tool list: when a start tool's name,
  description or input schema changes, that test fails and prints the command that rewrites the
  snapshot. Init lists every tool the run can reach, deferred tools included, so the probe passes
  whether or not the conversation defers a start tool.
- `model-grant`: a turn whose only credential is the placeholder `nixie-broker-placeholder`, in
  either auth header's variable, gets its answer through the broker, because the broker replaces the
  header on each request it carries. The Agent SDK harness's `buildGrant` sets that placeholder,
  through `buildGrantEnv` in `libs/wire`. [Model profiles](model-profiles.md) give each model loop
  that grant.

## Run it

nixie's `sdk-contract` job runs the `test:model-api` lane on each pull request that changes the SDK
version, on Claude Haiku through OpenRouter, and posts the result as the `sdk-contract` check. The
`model-grant` probe, the pinned-memory test and the 2 `tool-output` tests that need the API's
`count_tokens` endpoint need an imp broker to reach Anthropic's own API, so they skip unless
`NIXIE_SDK_CONTRACT_BROKER=1` is set. Run them by hand in an imp. The check is optional. For the
job's secret and model, a by-hand run in an imp, and what to do when a probe fails, read the
[SDK contract suite runbook](../../runbooks/sdk-contract-suite.md).
