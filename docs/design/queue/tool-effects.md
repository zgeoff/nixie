# Tool effects and standing permission

Retire the `note` effect. Drafting a widget and publishing it both count as `write`. You can allow
the assistant to draft freely and ask before publishing by naming the tools in separate rules.

- **Status:** Draft for owner review
- **Work items:**
  [Compare permissions](https://linear.app/zgeoff/issue/GEO-3064/compare-tool-permissions-before-retiring-the-note-effect)
  and
  [retire the note effect](https://linear.app/zgeoff/issue/GEO-3065/grant-tool-permissions-independently-of-the-note-effect)
- **Decision record:**
  [Standing consent through rules](../../decisions/0059-the-rules-are-the-consent.md)

## Shape

```mermaid
flowchart LR
  A[Draft a widget] -->|write| C{Only draft-widgets is set}
  B[Publish to a screen] -->|write| C
  C -->|widget.write| D[Allow]
  C -->|widget.publish| E[Ask]
```

## Contracts

### What the tool does

Keep the existing declaration and preparation contracts. Replace the catch-all `note` effect with
the operation the caller requests. Use the tool name to tell two writes apart. Use destinations for
the places a call reaches. Keep `@assistant` for the assistant's mailbox.

```ts
// The devices module supplies these facts to the policy module.
widget.write({ name, files }); // write, no destination
widget.publish({ widget, revision }); // write, no destination for a self-contained widget
widget.publish({ widget, revision: withFeed }); // write + fetch, destination weather.example.org
device.preview({ device }); // read
device.preview({ device, save: true }); // read + write
device.layout_remove({ device, name }); // delete
```

### What the user allows

These example rules grant independent permissions. They assume no other matching grants. With both
rules, a draft and a self-contained publication go through. Remove the second rule and the assistant
needs approval to publish or change inputs. Neither rule lets a widget fetch data from a host.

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

## Constraints

- Use the [existing decision point](../../architecture/policy/decision-point.md). One allow rule
  must cover all effects and destinations. Deny and ask still take precedence over allow.
- Require display permission for publication and input updates even when no screen is connected. A
  screen can reconnect with the saved inputs. Keep a private preview independent of publication.
- Classify `notebook.write`, `skill.write` and `prompt.edit` as writes. Each can have its own rule.
  Keep specialised effects for distinct powers such as scheduling, memory changes and running code.
- Limit service write grants to the named service tools. A destination filter alone still matches
  calls with no destination, including `gmail.label`. Preserve how “Always allow” uses `@task` for
  such calls.
- Check both the original call and any queued action under their own declarations. Keep the user's
  extra effects when preparation supplies call-specific ones.
- Keep execution separate from permission. The tools module uses the registered execution mode for
  built-ins, including after approval. A direct write stays direct. Keep the existing queue for
  external actions and the effect-based default for MCP tools.

### Upgrades

- Use the
  [comparison fixtures](https://linear.app/zgeoff/issue/GEO-3064/compare-tool-permissions-before-retiring-the-note-effect)
  for the proposed effects and starter grants. Run identical calls through the existing evaluator.
  Report newly allowed calls first, with both verdicts, effects, destinations and deciding rules.
- Keep the old policy in force until the owner accepts the new definitions format. Review broad
  grants and restrictions, including ones that never name `note`. For a blocked upgrade, list the
  affected user rules and overrides, then compare their explicit replacements separately.
- Regenerate system place rules from existing place levels. Keep user changes intact. Require
  replacement of remaining user-authored `note` references before activation.
- Activate declarations and rules together. Keep old decisions and snapshots readable. Hold a
  pending call whose original effects or destinations no longer match until it is prepared and
  authorised again.

## Decisions

- You grant permission through rules. Two tools with the same effect can have different permissions.

## Designer's calls and assumptions

- Reuse tool names instead of adding a resource registry. A rule can already name one tool or a
  family.
- Group display changes across screens. Per-screen grants would require resolving every placement of
  a shared instance before each change.

- Use the next definitions format as the owner’s explicit opt-in. An image update alone cannot
  express approval of changed permissions.

## Accepted risks

- An omitted grant can prompt the user for routine work. The user sees the request and can add a
  standing rule.

## Builder decides

- Choose the test fixtures, comparison format and wording of upgrade errors.

## Out of scope

- Personal rules, per-screen permissions and a new policy engine.
