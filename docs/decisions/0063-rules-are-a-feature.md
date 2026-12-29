# 0063: Rules are a feature, kept as versioned items

- Date: 2026-12-17
- Updated: 2026-12-29
- Decided by: the user
- Status: decided

## Decision

Rules are a feature. The rules feature owns the rules as state, its operations to list, propose and
change them, and the policy it exports for the distribution to hand the kernel. Each rule is a
versioned item, so a ruling credits each rule with the item version that matched, and you can read
earlier versions and edit a rule again.

Rules live in the event log. You can edit them directly, and the assistant can change them under
[your consent rules](0059-the-rules-are-the-consent.md). Approving a
[task's permissions](0061-a-jobs-yes-is-a-rule-change.md) or a
[mandate](../architecture/policy/rules.md#permission-for-later-actions) changes rules too. When you
or the assistant end a mandate, nixie retires the rules that are still as the mandate wrote them. A
rule that you changed since stays.

nixie has no rules file, no rules import and no rules export. The
[retired importer](0075-v2-is-unaware-of-v1.md) carried existing rules into v2 once.

## Why

- A ruling names the exact rule and version that decided an action.
- The versions package stores items, checks each edit against the version read, and keeps retire,
  restore and history, so the rules feature writes none of that.
- You want to change rules in the app or by asking the assistant.

## Rejected alternatives

| Option                              | Why not                                                                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| rules files read at start           | An edit needs a restart and leaves no versions.                                                            |
| rules files as import and export    | You don't want them.                                                                                       |
| a rule-engine package with no state | The rules' storage, versions and proposals would still need an owner, so a second package would hold them. |
| a definitions repo as the source    | You want git to stop being the home of your configuration.                                                 |
