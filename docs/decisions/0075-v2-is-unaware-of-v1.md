# 0075: v2 is unaware of v1; a one-time import carries history and converts definitions

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Outcome

The one-time import ended and nixie removed `migration/`. Existing stores keep their imported
history. The plans below to import more records as features arrive no longer apply.

## Decision at the time

v2's runtime never reads a v1 format and holds no rename table. Everything that knows v1 lives in
`migration/`.

A one-time, offline import carries your history and converts your definitions once: rules, jobs,
persona, prompt overrides, skills and settings. The converter writes each definition through v2's
own operations, so it lands as an ordinary versioned item. A definition the converter can't express
goes in the import's manifest, for you to finish with the assistant.

The manifest lists every v1 table and record kind as imported, as dropped with a reason, or as "no
feature yet". A table with no feature yet gets an importer when its feature lands and the build is
close enough to v1's shape. A v1 capability that v2 lacks is not ported yet, unless a decision drops
it.

## Why

- You won't port your definitions by hand, so the import converts them.
- Deleting `migration/` leaves a working build that carries none of v1's shapes.
- Imported definitions meet the same checks and get the same versions as new ones.
- Some data has no v2 home yet, such as web fetch links, and importing it later costs little.

## Rejected alternatives

| Option                            | Why not                                           |
| --------------------------------- | ------------------------------------------------- |
| reading v1 formats in the runtime | v2 would carry v1's shapes for good.              |
| a rename table in the runtime     | The runtime would keep knowing v1's names.        |
| porting definitions by hand       | It won't happen.                                  |
| dropping data with no v2 home     | Importing it once its feature lands costs little. |
