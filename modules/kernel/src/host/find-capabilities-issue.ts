import { KERNEL_OPERATION_FACTS } from '../kernel-ops/constants.ts';
import type { AnyFeature, TableFacts } from '../types.ts';
import { findBroughtIssue } from './find-brought-issue.ts';
import { findRowsIssue } from './find-rows-issue.ts';

// Why the table doesn't fit what a start installs, or null: one row for each operation there from
// the start, the kernel's included, and the features that bring others. What they bring has no row.
export function findCapabilitiesIssue(
  table: TableFacts,
  features: readonly AnyFeature[],
): string | null {
  const installed = [
    ...features.flatMap((feature) => Object.keys(feature.operations)),
    ...KERNEL_OPERATION_FACTS.map((facts) => facts.operation),
  ];

  return findRowsIssue(table.rows, installed) ?? findBroughtIssue(table, features);
}
