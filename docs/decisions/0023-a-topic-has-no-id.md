# 0023: A memory topic has no ID

- Date: 2026-11-22
- Decided by: Not recorded
- Status: decided

## Decision

Nixie groups memory items by the topic names in their labels. It stores the names encrypted and
keeps topic IDs and topic lookup hashes out of stored memory.

## Why

- A forgotten item's topic must become as unreadable as its text when nixie
  [destroys the item's keys](0007-crypto-shredding.md).

## Rejected alternatives

| Option                                                | Why not                                                                                |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Store topics in a table and give each item a topic ID | The ID still links a forgotten item to its topic after nixie destroys the item's keys. |
| Store a hash of the topic name beside each item       | Someone with the stored hash can compare it with hashes of likely topic names.         |
