# 0023: A memory topic has no ID

- Date: 2026-11-11
- Decided by: the owner
- Status: decided

## Decision

Within each subject, nixie groups indexed items by the topic names in their labels. It stores labels
in encrypted form and never stores topic IDs or hashes for grouping.

## Why

- When nixie [destroys a forgotten item's keys](0007-crypto-shredding.md), its stored topic label
  must become as unreadable as its text.

## Rejected alternatives

| Option                                                | Why not                                                                 |
| ----------------------------------------------------- | ----------------------------------------------------------------------- |
| Store topics in a table and give each item a topic ID | Anyone who can resolve the ID can link a forgotten item to its topic.   |
| Store an unsalted hash of the topic beside each item  | Someone with the hash can compare it with hashes of likely topic names. |
