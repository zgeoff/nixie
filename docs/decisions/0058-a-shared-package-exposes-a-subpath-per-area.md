# 0058: A shared package exposes a subpath per area

- Date: 2026-11-28
- Status: decided

## Decision

A package that others import exposes a few named subpaths in its `exports` map, one per area of what
it offers, such as `@heynixie/tools/registry` and `@heynixie/tools/run`. Each subpath points at a
small entry file that re-exports only that area. A package that is truly one area keeps `.`. A
package that offers several areas drops `.` when its split lands, so an import then names the area
it uses.

The verify registry names each feature's entry files, and wringer walks the imports of those files
one file at a time. A feature is changed when a file its entries reach is changed.

Until that split lands, the package follows the old rule: its `exports` map still points `.` at
`src/index.ts`. A one-area package, such as `libs/retry`, never splits. The
[split of the shared packages](https://linear.app/zgeoff/issue/GEO-2903) is tracked in Linear, and
the [code layout](../architecture/code-layout.md#packages) holds the current rules.

## Why

- A `src/index.ts` that re-exports a whole package makes every importer reach every file in it. A
  change to `modules/tools/src/build-tool-registry.ts` flags 41 of 41 features, although most of
  them never call the registry.
- The areas make a package's boundary a choice that a reviewer sees in the `exports` map, in place
  of whatever the index happens to export.
- An `exports` map refuses a path it does not list, so the type check catches an import of an
  unlisted file.

## Rejected alternatives

| Option                                     | Why not                                                                                                               |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| One `src/index.ts` per package, as before  | Every importer reaches every file, so verify flags every feature for every change.                                    |
| An import of the internal file by its path | `turbo boundaries` refuses a relative path into another package, and the `exports` map would need a subpath per file. |
| A subpath per file                         | The map would mirror the folder tree, and no area would be a considered boundary.                                     |

## Consequences

- Each package that offers several areas is split in its own pull request, with a codemod that
  rewrites its importers.
- A feature that needs one area of a package reaches that area's files, and the files the area
  imports, and no more.
- A change that adds an export picks the area it belongs to, and adds an entry file only for a new
  area.
