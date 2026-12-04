import {
  sandboxImageKeys,
  sandboxImageRecords,
} from '../../modules/sandbox/src/sandbox/sandbox-image-keys.ts';

// Lists each way that main.yml's images, release and publish jobs and the unit tests disagree with
// the repo. chex checks the rest of the CI files, but misses a release or publish job that lost its
// push condition, and a release that stopped waiting for pack.
export function checkCIFiles(
  main: string,
  unitTestReasons: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  return [
    ...collectImageStepFaults(parseSteps(main, 'images')),
    ...collectReleaseJobFaults(main),
    ...collectUnitTestFaults(unitTestReasons),
  ];
}

interface Step {
  readonly id: string | undefined;
  readonly with: Readonly<Record<string, unknown>>;
}

function collectImageStepFaults(steps: readonly Step[]): readonly string[] {
  const problems: string[] = [];

  for (const key of sandboxImageKeys) {
    const record = sandboxImageRecords[key];
    const step = steps.find((candidate) => candidate.id === key);

    if (step === undefined) {
      problems.push(`the images job has no build step with the id ${key}`);
    } else {
      const repository = step.with['repository'];

      if (typeof repository !== 'string' || !repository.endsWith(`/${record.repository}`)) {
        problems.push(`the ${key} images step does not build the repository ${record.repository}`);
      }

      if (step.with['dockerfile'] !== record.dockerfile) {
        problems.push(`the ${key} images step does not build ${record.dockerfile}`);
      }
    }
  }

  return problems;
}

function parseSteps(text: string, jobName: string): readonly Step[] {
  const jobs = pickRecord(Bun.YAML.parse(text), 'jobs');
  const steps = pickRecord(jobs, jobName)['steps'];

  return Array.isArray(steps) ? steps.map((step: unknown) => toStep(step)) : [];
}

function pickRecord(document: unknown, key: string): Readonly<Record<string, unknown>> {
  if (!isRecord(document)) {
    throw new TypeError('the file is not a mapping');
  }

  const value = document[key];

  return isRecord(value) ? value : {};
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toStep(value: unknown): Step {
  if (!isRecord(value)) {
    throw new TypeError('a step is not a mapping');
  }

  const id = value['id'];
  const stepWith = value['with'];

  return {
    id: typeof id === 'string' ? id : undefined,
    with: isRecord(stepWith) ? stepWith : {},
  };
}

// The jobs that tag and publish run on a push only, and a failed pack must stop the run before the
// release tags.
function collectReleaseJobFaults(main: string): readonly string[] {
  const jobs = pickRecord(Bun.YAML.parse(main), 'jobs');
  const problems: string[] = [];

  for (const name of ['release', 'publish']) {
    const condition = pickRecord(jobs, name)['if'];

    if (typeof condition !== 'string' || !condition.includes("github.event_name == 'push'")) {
      problems.push(`the ${name} job does not run on a push only`);
    }
  }

  const needs = pickRecord(jobs, 'release')['needs'];

  if (!Array.isArray(needs) || !needs.includes('pack')) {
    problems.push('the release job does not need the pack job');
  }

  return problems;
}

// The unit tests that start a server but stay on the pull request, because they caught real
// failures. Keep them only while the pull request job fits 5 minutes.
const keptUnitTests: ReadonlySet<string> = new Set([
  'apps/server/src/utils/run-server-reset.test.ts',
  'modules/api/src/image/create-images-procedures.test.ts',
  'modules/api/src/live/collect-module-record-topic-maps.test.ts',
  'modules/devices/src/api/create-device-procedures.test.ts',
]);

function collectUnitTestFaults(
  unitTestReasons: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  return [...unitTestReasons]
    .filter(([path, reasons]) => reasons.length > 0 && !keptUnitTests.has(path))
    .map(
      ([path, reasons]) =>
        `${path} is a unit test that ${reasons.join(', ')}; rename it to .heavy.test.ts`,
    );
}
