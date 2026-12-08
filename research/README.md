# Spikes

A spike is a throwaway experiment that answers one research question for a design. Each folder here
holds one spike, and a spike with code is its own Bun package, pinned to the exact versions it ran
against. CI runs no spike and no spike test, and product code never imports from a spike.

A spike's README is its landing page: the question, the answer with its headline numbers, the
command that runs the spike, and what it left untested. The full report sits in `results.md` beside
the README, with the versions, the setup, every table, the reasons and the whole untested list. A
separate run, such as the voice-latency run on the deployment host, gets its own report beside
`results.md`. A reading spike with no code has no command to run. No other file in a spike is named
`README.md`, because the README line limit would then apply to it.

The root workspace installs the spikes, and CI typechecks each spike in it, so a spike that a later
design reruns still compiles. A spike whose pins the root install refuses, because a pin has an open
advisory or is younger than the minimum release age, stays out of the workspace and installs on its
own. The Agent SDK spikes (`sdk-*`) stay out of the workspace too. The workspace globs in the root
package.json exclude each such spike by name, and CI typechecks none of them.

Git ignores `research/*/runs/`, so run output stays on your machine. Write each spike's results into
its `results.md` and do not commit the files it printed. Run files that other spikes committed
before this rule are removed, and each spike's docs link the archived copy.

Spikes that call the model read a token from the repo's `.env`, which git ignores; `.env.example`
lists the variable.

| Spike                                                   | What it answers                                                                                                                                                                      |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [cache-lifetime](cache-lifetime/)                       | which CLI setting writes 1-hour prompt cache entries, and a turn after a pause under each lifetime                                                                                   |
| [code-environment](code-environment/)                   | Node.js, Python and shell programs in the code and worker images, and the size of each image and package group                                                                       |
| [codex-app-server](codex-app-server/)                   | which `codex app-server` methods and events a turn uses, usage for each call, the tool-call ID, and app-server against `codex exec`                                                  |
| [codex-request-bytes](codex-request-bytes/)             | each byte the Codex CLI sends the model on a task turn, its source, and the settings that remove Codex's own text                                                                    |
| [connector-account-pick](connector-account-pick/)       | whether the model passes the ID of the connector account that a message names                                                                                                        |
| [consent-checker](consent-checker/)                     | how often the consent checker credits consent wrongly or misses it, on one deployment's own messages                                                                                 |
| [desktop-memory](desktop-memory/)                       | the memory and CPU of the computer sandbox's virtual desktop, idle and watched, and the smallest imp that holds it                                                                   |
| [durable-harness-study](durable-harness-study/)         | what a durable agent harness does at each point a process can die, beside nixie's core and 3 durable execution engines, from reading the source                                      |
| [encoder](encoder/)                                     | which small local embedding model to ship, by retrieval quality, CPU time, memory and image size                                                                                     |
| [fetch-headless](fetch-headless/)                       | how far headless Chromium, held to the fetch sandbox's limits, gets on challenge-protected pages                                                                                     |
| [fetch-sandbox-start](fetch-sandbox-start/)             | how a fetch sandbox starts on impd: a new imp, a template, a fork, a wake or a warm imp                                                                                              |
| [forget-backups](forget-backups/)                       | whether a forget reaches the key backups: snapshot removal, pruning, and a restore after forget                                                                                      |
| [gpt-live-sideband](gpt-live-sideband/)                 | what GPT-Live's delegation, answer parts, cuts and session fields do over WebRTC with a server sideband, and how a call moves to a new session                                       |
| [google-oauth](google-oauth/)                           | an unverified client in production, Gmail's restricted scope, and token refresh past 7 days                                                                                          |
| [imp-worker-start](imp-worker-start/)                   | imp create and wake, and the SDK's first token inside an imp against the host                                                                                                        |
| [installed-web-app-android](installed-web-app-android/) | push, links, sessions, paste spans and sharing in the web app installed from Chrome on Android, with a device checklist                                                              |
| [mastra-connect](mastra-connect/)                       | a reading spike on Mastra Connect's connector model, with the ideas worth adapting                                                                                                   |
| [mcp-proxy-pin](mcp-proxy-pin/)                         | hash pinning, effect declarations and output checks on the v2 MCP packages                                                                                                           |
| [memory-retrieval](memory-retrieval/)                   | keyword search, BM25 and local embeddings, on synthetic memory and on one deployment's own turns, and the memory each turn brings                                                    |
| [model-eval](model-eval/)                               | persona, invented memory, tool honesty, cost and latency per model                                                                                                                   |
| [paste-spans](paste-spans/)                             | which spans of a message you pasted, kept right through edits                                                                                                                        |
| [pi-durable-guest](pi-durable-guest/)                   | whether pi-durable runs a model loop in a guest with its store on the host: storage conformance, kills of each side, a shared transaction, and the harness behaviours the wire needs |
| [policy-rules](policy-rules/)                           | one decision per call whatever the rule order, a stable snapshot hash, and prompts by cause                                                                                          |
| [replica-encryption](replica-encryption/)               | Litestream through a host crypt gateway, process outages, and a restore without the database                                                                                         |
| [sandbox-memory](sandbox-memory/)                       | where each sandbox's memory goes, the smallest size each passes at, and what huge pages cost a start and a wake                                                                      |
| [sandbox-under-load](sandbox-under-load/)               | a token rotation during a long turn under imp's broker, and parallel tool calls over HTTP MCP                                                                                        |
| [sdk-first-token](sdk-first-token/)                     | the time from the prompt to the first streamed token, on a live and on a new process                                                                                                 |
| [sdk-long-hold](sdk-long-hold/)                         | hook time limits, long holds, and `defer` across processes                                                                                                                           |
| [sdk-reasoning](sdk-reasoning/)                         | what nixie receives of the model's reasoning under its options, and its storage cost                                                                                                 |
| [sdk-skills](sdk-skills/)                               | which skills and slash commands reach the model under nixie's options                                                                                                                |
| [spend-proxy-imp](spend-proxy-imp/)                     | whether a preview's model calls reach the model API only through imp's broker and the host's model gateway                                                                           |
| [start-session-forwarding](start-session-forwarding/)   | a separate Start server that forwards the device session to the API and holds none itself                                                                                            |
| [pi-durable-own-file](pi-durable-own-file/)             | what a kill at each of 11 points repeats and costs when pi-durable keeps its own file and each entry is copied into the event log                                                    |
| [thin-loop-on-the-log](thin-loop-on-the-log/)           | whether one model loop with no session resumes a cut turn from records alone: kills of each side at 11 points, equal request bytes, and the prompt cache across processes            |
| [tools-reverse-forward](tools-reverse-forward/)         | relay overhead, streamed responses, egress isolation and reopening after wake                                                                                                        |
| [turn-tokens](turn-tokens/)                             | the tokens of a turn for each model role, and the budget defaults they set                                                                                                           |
| [voice-latency](voice-latency/)                         | the time from the end of speech to the first audio and the full answer, how a voice turn ends, and what speaks the reply                                                             |
| [worker-cold-start](worker-cold-start/)                 | first text on the worker image with the code runtimes in it, and a fresh fetch sandbox per fetch                                                                                     |
