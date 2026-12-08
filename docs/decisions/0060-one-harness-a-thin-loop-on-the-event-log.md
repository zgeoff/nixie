# 0060: nixie runs one model harness, a thin loop on the event log

- Date: 2026-12-08
- Decided by: the owner
- Status: decided

## Decision

nixie runs every model through one harness: a thin model loop whose guest stores nothing. The host
builds each model request from records in the event log, which is the only transcript. The harness
reaches each model API, and each plan login, through one provider package. It is built beside the 2
harnesses that exist and then swapped in, and it reads no session of an older harness.

A turn that a crash cuts goes on from its last stored record, and a tool call whose result is stored
never runs again.

## Why

- Each difference between the Agent SDK harness and the Codex harness costs a branch in a feature:
  sessions, resuming, compaction, live messages and the request each sends. One harness with no
  session removes the differences.
- With the transcript in the event log, the lease, the forget, the backup and the restore that guard
  the log guard the transcript too, and no second store can disagree with the log.
- In the [thin-loop spike](../../research/thin-loop-on-the-log/results.md), a kill of the guest at
  each of 11 points repeated no tool call, and a kill of the host repeated only calls that are safe
  to repeat. 2 processes built equal request bytes from the same records, and a new guest process
  read the prompt cache on its next request.
- The same spike ran a Claude model and a ChatGPT plan login through the provider package, so one
  guest serves both.

## Rejected alternatives

| Option                                         | Why not                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a durable agent library with a file of its own | It resumes a cut turn with no code of nixie's. Its file is a second transcript beside the log. In the [own-file spike](../../research/pi-durable-own-file/results.md), a guest that outlived its lease made 15 more commits, ran a write tool a second time and stored a second final answer. A forget left the text in the library's file, in 1 row and 6 copies, until an edit by hand and a `VACUUM`. A restore with a library file older than the log ran every tool of the turn again. |
| keep 2 harnesses                               | It needs no build. Each new feature then meets both harnesses' rules for sessions and compaction, and recent features stalled there.                                                                                                                                                                                                                                                                                                                                                        |

## Consequences

- nixie owns the loop's recovery: what a step does with an open request and an open tool round, and
  crash tests for each commit inside a step.
- The log holds each model input as sent, so a thread stores its text a second time, under keys that
  a forget removes.
- At the swap, the session boundary, the session copy, the purge frame, the request rewriter and the
  capability table have no reader left.
- A plan login depends on how the provider package shapes a plan request, which nixie does not
  control.
