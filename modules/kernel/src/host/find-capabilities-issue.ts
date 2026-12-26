import { KERNEL_OPERATION_FACTS } from '../kernel-ops/constants.ts';
import type { Feature, TableFacts } from '../types.ts';
import { findBroughtIssue } from './find-brought-issue.ts';
import { findRowsIssue } from './find-rows-issue.ts';

// Why the table doesn't fit what a start installs, or null: one row for each operation there from
// the start, the kernel's included, for each name the services' uses install beside them, and the
// features that bring others. What they bring has no row.
export function findCapabilitiesIssue(
  table: TableFacts,
  features: readonly Feature[],
  rowNames: readonly string[],
): string | null {
  const installed = [
    ...features.flatMap((feature) => Object.keys(feature.operations)),
    ...KERNEL_OPERATION_FACTS.map((facts) => facts.operation),
    ...rowNames,
  ];

  return findRowsIssue(table.rows, installed) ?? findBroughtIssue(table, features);
}
