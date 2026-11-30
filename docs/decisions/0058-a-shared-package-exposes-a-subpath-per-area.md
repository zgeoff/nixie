# 0058: A shared package exposes a subpath per area

- Date: 2026-11-28
- Status: decided

## Decision

A package that others import exposes a few named subpaths in its `exports` map, one per area of what
it offers, such as `@heynixie/tools/registry` and `@heynixie/tools/run`. Each subpath points at a
small entry file that re-exports only that area. A package that is truly one area, such as
`libs/retry`, keeps `.`. A package that offers several areas has no `.`, so an import names the area
it uses. Every package that offers several areas is split this way.

The verify registry maps each feature to the files of its owners, in
`verify/src/verify/build-feature-files.ts`, and core code runs the smoke journeys. A change to a
package's entry file flags the features that own the files it re-exports.

The [code layout](../architecture/code-layout.md#packages) holds the current rules.

## Why

- A reviewer sees each package's boundary in its `exports` map.
- An `exports` map refuses a path it does not list, so the type check catches an import of an
  unlisted file.

## Rejected alternatives

| Option                                     | Why not                                                                                                               |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| One `src/index.ts` per package, as before  | Every importer reaches every file, so verify flags every feature for every change.                                    |
| An import of the internal file by its path | `turbo boundaries` refuses a relative path into another package, and the `exports` map would need a subpath per file. |
| A subpath per file                         | The map would mirror the folder tree, and no area would be a considered boundary.                                     |

## Consequences

- A feature that needs one area of a package reaches that area's files, and the files the area
  imports, and no more.
- A change that adds an export picks the area it belongs to, and adds an entry file only for a new
  area.
