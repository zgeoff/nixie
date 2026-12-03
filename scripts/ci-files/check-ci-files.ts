import {
  sandboxImageKeys,
  sandboxImageRecords,
} from '../../modules/sandbox/src/sandbox/sandbox-image-keys.ts';

export interface CiFiles {
  readonly ci: string;
  readonly pr: string;
  readonly main: string;
  readonly packageJson: string;
}

// Lists each way that ci.yml, pr.yml, main.yml, package.json and the unit tests disagree.
export function checkCiFiles(
  files: CiFiles,
  unitTestReasons: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  const mainJobs = parseJobs(files.main);
  const slowTests = Object.keys(pickRecord(parseYaml(files.ci), 'slow-tests'));
  const slowJobs = Object.keys(mainJobs).filter((name) => isSlowJob(mainJobs, name));

  return [
    ...checkScripts(files),
    ...checkSlowTests(slowTests, slowJobs, Object.keys(parseJobs(files.pr))),
    ...checkReleaseJobs(mainJobs, slowJobs),
    ...checkImageSteps(mainJobs),
    ...checkUnitTests(unitTestReasons),
  ];
}

interface Step {
  readonly id: string | undefined;
  readonly with: Readonly<Record<string, unknown>>;
}

interface Job {
  readonly needs: readonly string[];
  readonly condition: string;
  readonly steps: readonly Step[];
}

function parseJobs(text: string): Readonly<Record<string, Job>> {
  const jobs = pickRecord(parseYaml(text), 'jobs');

  return Object.fromEntries(Object.entries(jobs).map(([name, value]) => toNamedJob(name, value)));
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

function parseYaml(text: string): unknown {
  return Bun.YAML.parse(text);
}

function toNamedJob(name: string, value: unknown): [string, Job] {
  return [name, toJob(value)];
}

function toJob(value: unknown): Job {
  if (!isRecord(value)) {
    throw new TypeError('a job is not a mapping');
  }

  const needs = value['needs'];
  const condition = value['if'];
  const steps = value['steps'];

  return {
    needs: typeof needs === 'string' ? [needs] : toStrings(needs),
    condition: typeof condition === 'string' ? condition : '',
    steps: Array.isArray(steps) ? steps.map((step: unknown) => toStep(step)) : [],
  };
}

function toStrings(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item: unknown): item is string => typeof item === 'string')
    : [];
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

const slowTestCondition = 'needs.pick-tests.outputs.runs';

function isSlowJob(jobs: Readonly<Record<string, Job>>, name: string): boolean {
  return pickJob(jobs, name).condition.includes(slowTestCondition);
}

function pickJob(jobs: Readonly<Record<string, Job>>, name: string): Job {
  const job = jobs[name];

  if (job === undefined) {
    throw new Error(`the workflow has no job ${name}`);
  }

  return job;
}

function checkScripts(files: CiFiles): readonly string[] {
  const packageJson: unknown = JSON.parse(files.packageJson);
  const scripts = pickRecord(packageJson, 'scripts');
  const listed = pickList(parseYaml(files.ci), 'scripts');

  return listed
    .filter((script) => !(script in scripts))
    .map((script) => `ci.yml lists the script ${script}, which package.json lacks`);
}

function pickList(document: unknown, key: string): readonly string[] {
  return isRecord(document) ? toStrings(document[key]) : [];
}

function checkSlowTests(
  slowTests: readonly string[],
  slowJobs: readonly string[],
  prJobs: readonly string[],
): readonly string[] {
  return [
    ...slowJobs
      .filter((job) => !slowTests.includes(job))
      .map((job) => `the slow test ${job} has no slow-tests entry in ci.yml`),
    ...slowTests
      .filter((test) => !slowJobs.includes(test))
      .map((test) => `the slow-tests entry ${test} has no job in main.yml that pick-tests gates`),
    ...slowJobs
      .filter((job) => prJobs.includes(job))
      .map((job) => `pr.yml has the job ${job}, a slow test that only main.yml runs`),
  ];
}

const releaseJobName = 'release';
const pushCondition = "github.event_name == 'push'";
const gateNames = ['pick-tests', 'checks'] as const;

function checkReleaseJobs(
  jobs: Readonly<Record<string, Job>>,
  slowJobs: readonly string[],
): readonly string[] {
  const releaseJobs = Object.keys(jobs).filter(
    (name) => name === releaseJobName || collectNeeded(jobs, name).has(releaseJobName),
  );

  const problems = releaseJobs
    .filter((name) => !pickJob(jobs, name).condition.includes(pushCondition))
    .map((name) => `the release job ${name} does not run only on a push`);

  const needed = collectNeeded(jobs, releaseJobName);

  for (const name of [...gateNames, ...slowJobs]) {
    if (!needed.has(name)) {
      problems.push(`the release job ${releaseJobName} does not need the job ${name}`);
    }
  }

  return problems;
}

// Every job that the named job waits for, directly or through another job.
function collectNeeded(jobs: Readonly<Record<string, Job>>, name: string): ReadonlySet<string> {
  const seen = new Set<string>();

  const queue = [...pickJob(jobs, name).needs];

  for (const next of queue) {
    if (!seen.has(next)) {
      seen.add(next);
      queue.push(...(jobs[next]?.needs ?? []));
    }
  }

  return seen;
}

function checkImageSteps(jobs: Readonly<Record<string, Job>>): readonly string[] {
  const steps = jobs['images']?.steps ?? [];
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

// The unit tests that start a server but stay on the pull request, because they caught real
// failures. Keep them only while the pull request job fits 5 minutes.
export const keptUnitTests: readonly string[] = [
  'apps/server/src/utils/run-server-reset.test.ts',
  'modules/api/src/image/create-images-procedures.test.ts',
  'modules/api/src/live/collect-module-record-topic-maps.test.ts',
  'modules/devices/src/api/create-device-procedures.test.ts',
];

function checkUnitTests(
  unitTestReasons: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  return [...unitTestReasons]
    .filter(([path, reasons]) => reasons.length > 0 && !keptUnitTests.includes(path))
    .map(
      ([path, reasons]) =>
        `${path} is a unit test that ${reasons.join(', ')}; rename it to .heavy.test.ts`,
    );
}
