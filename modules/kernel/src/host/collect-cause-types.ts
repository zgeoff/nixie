import type { AnyFeature } from '../types.ts';

export const KERNEL_SUBJECT_TYPES = [
  'kernel.action',
  'kernel.question',
  'kernel.send',
  'kernel.notice',
  'kernel.stop',
  'kernel.hold',
  'kernel.tool-use',
  'kernel.worker',
];

// Every subject type a cause may name: the kernel's, and each that a feature or a service's owner
// declares.
export function collectCauseTypes(features: readonly AnyFeature[]): ReadonlySet<string> {
  return new Set([
    ...KERNEL_SUBJECT_TYPES,
    ...features.flatMap((feature) =>
      Object.keys(feature.subjects).map((subject) => `${feature.name}.${subject}`),
    ),
  ]);
}
