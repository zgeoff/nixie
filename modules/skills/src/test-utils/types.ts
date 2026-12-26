import type { TestDistribution } from '@heynixie/test-distribution';
import type { skills } from '../skills.ts';

export type SkillsTest = TestDistribution<readonly [ReturnType<typeof skills>['feature']]>;
