# Tool effects and standing permission

You can let the assistant draft widgets freely and require approval to publish. Both tools declare
`write` once nixie retires `note`. Your rules decide which calls go through.

- **Status:** Draft for owner review
- **Work items:**
  [Compare permissions](https://linear.app/zgeoff/issue/GEO-3064/compare-tool-permissions-before-retiring-the-note-effect)
  and
  [retire the note effect](https://linear.app/zgeoff/issue/GEO-3065/grant-tool-permissions-independently-of-the-note-effect)
- **Decision record:**
  [Standing consent through rules](../../decisions/0059-the-rules-are-the-consent.md)

## Shape

With only the draft rule enabled, you get two different decisions.

```mermaid
flowchart LR
  B[widget.write] -->|write| D[Allow the draft]
  C[widget.publish] -->|write| E[Ask before publishing]
```

## Contracts

### What the tool does

Tools declare effects and destinations. Rules can name individual tools. Keep `@assistant` for the
assistant's mailbox.

```ts
// The devices module supplies these facts to the policy module.
widget.write({ name, files }); // write, no destination
widget.publish({ widget, revision }); // write, no destination for a self-contained widget
widget.publish({ widget, revision: withFeed }); // write + fetch to weather.example.org
device.preview({ device }); // read
device.preview({ device, save: true }); // read + write
device.layout_remove({ device, name }); // delete
```

### What you allow

With only these rules, you allow drafts and publication without outside data. A feed still needs
approval. Neither rule covers both `write` and `fetch`, even if another rule allows all fetches.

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

### One-time upgrade approval

Review the comparison and copy its result into the new server's configuration.

```yaml
# The comparison prints both hashes over the effective policies, including the reviewed preparation rules.
policy_upgrade: { from: '<current hash>', to: '<proposed hash>' }
```

## Constraints

- Use the [existing decision point](../../architecture/policy/decision-point.md). One allow rule
  must cover all effects and destinations. Deny and ask still take precedence over allow.
- Check publication and input changes even when a screen is offline. It can reconnect later. For
  `widget.publish`, `device.region` and `device.layout_restore`, prepare `write` alone or `write`
  with `fetch` and every source host. Preserve extra effects from user overrides.
- Classify notebook, skill and prompt edits as writes. Give each a separate starter rule.
- Scope the starter service write rule to its service tools. A destination filter alone can match
  calls with no destination. Preserve how “Always allow” uses `@task` for these calls.
- Keep the queue check at registration and after approval. Permit direct writes and deletes only for
  the exact built-in tools reviewed for direct execution. Preserve mandatory queues for external
  actions and the effect-based queue decision for MCP tools.

### Retire `note` without silently changing grants

1. **Compare.** Build the
   [comparison fixtures](https://linear.app/zgeoff/issue/GEO-3064/compare-tool-permissions-before-retiring-the-note-effect)
   in policy tests. Fail on any unmapped use of `note`, including call-only tools, variants,
   prepared calls, runner starts and queued actions. Use the reviewed cases as the contract for the
   new declarations and starter rules.
2. **Review your installation.** While the old server runs, use the new release's read-only CLI to
   compare your rules, task grants, places and overrides. Show newly allowed calls first, then new
   asks and denials. Show both effects, destinations, verdicts and deciding rules. Flag broad rules
   and conditions the cases cannot settle for owner review.
3. **Activate together.** The CLI rebuilds generated place grants from existing levels in memory. It
   lists unresolved `note` references and prints hashes only after you replace them. On the first
   upgrade, the new server checks both hashes before serving calls. A missing or stale pair stops
   startup with instructions to rerun the comparison. Only the server commits the new seed. Fresh
   installs and later seeds skip this check.
4. **Preserve history.** Accept `note` only when reading older records, including proposals and
   snapshots. Keep the
   [existing attempt checks](../../architecture/policy/decision-point.md#recorded-decisions-and-attempts)
   for queued calls. Treat a changed declaration as a changed pin. Re-evaluate a first attempt and
   stop a retry. Check the runner's own action separately.

## Decisions

- You decide permission through rules. Two tools with the same effect can have different grants.

## Designer's calls and assumptions

- Scope rules by tool name to avoid a second list of resources.
- Keep upgrade approval in deployment configuration so only the operator can grant it.

## Accepted risks

- An omitted grant can prompt the user for routine work. You see the request and can add a standing
  rule.
- A changed MCP override can queue a formerly direct call. Show this in the comparison so you can
  revise the override before switching.

## Builder decides

- Choose test inputs, report layout and error wording.

## Out of scope

- Choosing personal grants, per-screen permissions and a new policy engine.
