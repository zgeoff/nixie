# Split `allow-notes` into separate permissions

**Draft for review.** The starter rules let the assistant edit a notebook, rewrite its prompt,
publish a widget without a feed and delete a saved layout. One rule, `allow-notes`, grants all four
because every call declares `note`.

We retire `note` and replace `allow-notes` with narrower grants. **You can turn off prompt edits and
keep notebook edits.** Both still run by default. Deleting a saved layout starts asking for
approval. If you already run nixie, you review your own permission changes once before upgrading.

## What changes with the starter rules

Every action below runs under `allow-notes` before the change.

| Action                                               | New effect     | Proposed default                 |
| ---------------------------------------------------- | -------------- | -------------------------------- |
| Read a file or inspect a widget                      | `read`         | Allow reads                      |
| Edit a notebook, a skill or the prompt               | `write`        | Allow each under a separate rule |
| Draft a widget                                       | `write`        | Allow drafts                     |
| Publish a widget without a feed or update its inputs | `write`        | Allow display changes            |
| Set a reminder or subscribe to device changes        | `schedule`     | Allow scheduling                 |
| Unpin a memory                                       | `memory_write` | Allow alongside pinning          |
| Delete a saved layout                                | `delete`       | Ask before permanent deletion    |

You can already name individual tools in a rule. The new defaults do that for you. Remove the
display grant and keep the draft grant. If no other rule covers publication, you get these results.

```mermaid
flowchart LR
  B[widget.write] -->|write| D[Allow the draft]
  C[widget.publish] -->|write| E[Ask before publishing]
```

## Contracts

### Two independent grants

```yaml
draft-widgets:
  outcome: allow
  tools: [widget.write, widget.edit]
  effects: [write]

manage-displays:
  outcome: allow
  tools: [widget.publish, widget.set_inputs]
  effects: [write]
```

These excerpts cover widgets. A feed still needs approval under these rules. One rule must cover
both effects and every host. A separate permission to fetch cannot fill the gap.

```ts
// The devices module supplies the effects and destinations for each call.
widget.publish({ widget, revision: withFeed }); // write + fetch to weather.example.org
device.preview({ device }); // read
device.preview({ device, save: true }); // read + write
```

### One-time upgrade review

A direct rename would let the existing service write rule authorise prompt edits. Its destination
filter also matches calls with no destination. Limit that rule to the named service tools.

1. While the old server runs, use the new release's read-only CLI to compare your installed rules,
   task grants, places and overrides. Review new allows first, then new asks and denials. Each row
   shows both decisions, rules, effects and destinations.
2. Replace remaining `note` references in the entries the CLI lists. It rebuilds generated place
   grants in memory and flags broad rules or conditions the examples cannot settle.
3. To approve, copy the two hashes into the new server's configuration. A missing or stale pair
   stops the first upgrade before dispatch and tells you to repeat the comparison. Only the server
   commits the new policy. Fresh installs and later updates skip this step.

```yaml
# Proposed setting. Both hashes include the rules for preparing calls.
policy_upgrade: { from: '<current hash>', to: '<proposed hash>' }
```

## Constraints

- Keep the [current evaluator](../../architecture/policy/decision-point.md), rule precedence,
  destination matching and the existing meaning of `@assistant` as the assistant's mailbox.
- Check publication and input changes even when screens are offline. For `widget.publish`,
  `device.region` and `device.layout_restore`, replace `note` with `write` and, when sources exist,
  replace `read` with `fetch` for every source host. Keep extra effects from overrides.
- Keep the queue checks at registration and after approval. Allow direct writes and deletes only for
  the exact built-ins reviewed for direct execution. Keep external actions queued and preserve the
  effect-based queue decision for MCP tools.
- Read `note` in historical records only. Apply the
  [existing attempt checks](../../architecture/policy/decision-point.md#recorded-decisions-and-attempts)
  to changed declarations as for changed pins. Re-evaluate first attempts, stop retries and check
  each runner action separately.
- Build the
  [tool comparison](https://linear.app/zgeoff/issue/GEO-3064/compare-tool-permissions-before-retiring-the-note-effect)
  into policy tests. Fail on unmapped uses, including call-only tools, variants, prepared calls,
  runner starts and queued actions. The reviewed cases specify the declarations and grants for
  [retiring the effect](https://linear.app/zgeoff/issue/GEO-3065/grant-tool-permissions-independently-of-the-note-effect).

## Decisions

- Two tools can declare the same effect and have different permissions. You give
  [standing consent through rules](../../decisions/0059-the-rules-are-the-consent.md).

## Designer's calls and assumptions

- Use tool names to scope grants. Keep upgrade approval in deployment configuration so only the
  operator can grant it.

## Accepted risks

- If a missing grant interrupts routine work, you see an approval request and can add a rule.
- An MCP override can move a direct call into the queue. Show the change during review so you can
  revise the override before switching.

## Builder decides

- Choose test inputs, report layout and error wording.

## Out of scope

- Choosing personal grants, per-screen permissions and a new policy engine.
