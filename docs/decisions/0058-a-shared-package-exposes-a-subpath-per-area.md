# 0058: A shared package exposes a subpath per area

- Date: 2026-11-28
- Updated: 2026-12-08
- Status: decided

## Decision

A package that others import exposes a few named subpaths in its `exports` map, one per area of what
it offers, such as `@heynixie/tools/registry` and `@heynixie/tools/run`. Each subpath points at a
small entry file that re-exports only that area. A package that is truly one area, such as
`libs/retry`, keeps `.`. A package that offers several areas has no `.`, so an import names the area
it uses. Every package that offers several areas is split this way.

The [code layout](../architecture/code-layout.md#packages) holds the current rules.

## Why

- A reviewer sees each package's boundary in its `exports` map.
- An `exports` map refuses a path it does not list, so the type check catches an import of an
  unlisted file.

## Rejected alternatives

| Option                                     | Why not                                                                                                               |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| One `src/index.ts` per package, as before  | Every importer reaches every file, so no import shows which area of the package it uses.                              |
| An import of the internal file by its path | `turbo boundaries` refuses a relative path into another package, and the `exports` map would need a subpath per file. |
| A subpath per file                         | The map would mirror the folder tree, and no area would be a considered boundary.                                     |

## Consequences

- An importer that needs one area of a package reaches that area's files, and the files the area
  imports, and no more.
- A change that adds an export picks the area it belongs to, and adds an entry file only for a new
  area.

## Changes

- 2026-12-08: verify no longer maps each feature to the files it imports, so a narrow import no
  longer narrows which features a change flags. The decision stands on the reviewer's view of each
  package's boundary.
