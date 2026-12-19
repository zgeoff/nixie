import { NAMESPACE_NAME, WORD_NAME } from '../constants.ts';
import type { AnyFeature, CoreSubjects, HostPlan } from '../types.ts';

const KERNEL_SUBJECT_TYPES = [
  'kernel.action',
  'kernel.question',
  'kernel.send',
  'kernel.notice',
  'kernel.stop',
  'kernel.hold',
  'kernel.tool-use',
  'kernel.worker',
];

// Every subject type a cause may name: the kernel's, each feature's, and each type a core-tier
// package declares.
export function collectCauseTypes(plan: HostPlan<readonly AnyFeature[]>): ReadonlySet<string> {
  return new Set([
    ...KERNEL_SUBJECT_TYPES,
    ...collectFeatureSubjectTypes(plan.features),
    ...collectCoreSubjectTypes(plan.coreSubjects),
  ]);
}

function collectFeatureSubjectTypes(features: readonly AnyFeature[]): string[] {
  return features.flatMap((feature) =>
    Object.keys(feature.subjects).map((subject) => `${feature.name}.${subject}`),
  );
}

function collectCoreSubjectTypes(declared: readonly CoreSubjects[]): string[] {
  return declared.flatMap((core) => core.subjects.map((subject) => `${core.namespace}.${subject}`));
}

// Why start refuses the core-tier declarations, or null. The kernel and each feature declare their
// own types, so a core package may not take their namespace, and no namespace is declared twice.
export function pickCoreSubjectsIssue(
  features: readonly AnyFeature[],
  declared: readonly CoreSubjects[],
): string | null {
  const owners = new Set(['kernel', ...features.map((feature) => feature.name)]);
  const seen = new Set<string>();

  for (const core of declared) {
    if (owners.has(core.namespace)) {
      return `the namespace ${core.namespace} belongs to the kernel or a feature, which declares its own subject types`;
    }

    if (seen.has(core.namespace)) {
      return `two core packages declare the namespace ${core.namespace}`;
    }

    seen.add(core.namespace);

    if (!NAMESPACE_NAME.test(core.namespace)) {
      return `the core namespace ${core.namespace} is not a lower-case name`;
    }

    const badSubject = core.subjects.find((subject) => !WORD_NAME.test(subject));

    if (badSubject !== undefined) {
      return `the core subject type ${core.namespace}.${badSubject} is not a lower-case name`;
    }
  }

  return null;
}
