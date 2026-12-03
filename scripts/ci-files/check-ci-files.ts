import {
  sandboxImageKeys,
  sandboxImageRecords,
} from '../../modules/sandbox/src/sandbox/sandbox-image-keys.ts';

export interface CIFiles {
  readonly ci: string;
  readonly pr: string;
  readonly main: string;
  readonly packageJSON: string;
}

// Lists each way that ci.yml, pr.yml, main.yml, package.json and the unit tests disagree.
export function checkCIFiles(
  files: CIFiles,
  unitTestReasons: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  const mainJobs = parseJobs(files.main);
  const slowTests = Object.keys(pickRecord(parseYAML(files.ci), 'slow-tests'));
  const slowJobs = Object.keys(mainJobs).filter((name) => isSlowJob(mainJobs, name));

  return [
    ...collectScriptFaults(files),
    ...collectSlowTestFaults(slowTests, slowJobs, Object.keys(parseJobs(files.pr))),
    ...collectReleaseJobFaults(mainJobs, slowJobs),
    ...collectImageStepFaults(mainJobs),
    ...collectUnitTestFaults(unitTestReasons),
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
  const jobs = pickRecord(parseYAML(text), 'jobs');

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

function parseYAML(text: string): unknown {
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
  return getJob(jobs, name).condition.includes(slowTestCondition);
}

function getJob(jobs: Readonly<Record<string, Job>>, name: string): Job {
  const job = jobs[name];

  if (job === undefined) {
    throw new Error(`the workflow has no job ${name}`);
  }

  return job;
}

function collectScriptFaults(files: CIFiles): readonly string[] {
  const packageJSON: unknown = JSON.parse(files.packageJSON);
  const scripts = pickRecord(packageJSON, 'scripts');
  const listed = pickList(parseYAML(files.ci), 'scripts');

  return listed
    .filter((script) => !(script in scripts))
    .map((script) => `ci.yml lists the script ${script}, which package.json lacks`);
}

function pickList(document: unknown, key: string): readonly string[] {
  return isRecord(document) ? toStrings(document[key]) : [];
}

function collectSlowTestFaults(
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
const gateNames = ['pick-tests', 'checks'] as const;

function collectReleaseJobFaults(
  jobs: Readonly<Record<string, Job>>,
  slowJobs: readonly string[],
): readonly string[] {
  const releaseJobs = Object.keys(jobs).filter(
    (name) => name === releaseJobName || collectNeeded(jobs, name).has(releaseJobName),
  );

  const problems = releaseJobs
    .filter((name) => !isPushOnly(getJob(jobs, name).condition))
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

  const queue = [...getJob(jobs, name).needs];

  for (const next of queue) {
    if (!seen.has(next)) {
      seen.add(next);
      queue.push(...(jobs[next]?.needs ?? []));
    }
  }

  return seen;
}

// True when the push test is a whole term of the condition's `&&` chain, and no `||` joins the
// chain's terms, so no other event can start the job.
const pushCondition = "github.event_name == 'push'";

function isPushOnly(condition: string): boolean {
  const terms = splitTerms(condition.replaceAll(/^\s*\$\{\{|\}\}\s*$/gu, ''));

  return terms !== undefined && terms.includes(pushCondition);
}

// Splits an expression at its `&&` outside any parenthesis or quoted string, and gives undefined
// when a `||` sits outside both too. A quoted string escapes a quote by doubling it, which toggles
// the string twice.
function splitTerms(expression: string): readonly string[] | undefined {
  const terms: string[] = [];
  let depth = 0;
  let start = 0;
  let quoted = false;

  for (let index = 0; index < expression.length; index += 1) {
    const char = expression.charAt(index);
    const pair = expression.slice(index, index + 2);

    if (char === "'") {
      quoted = !quoted;
    } else if (quoted) {
      continue;
    } else if (char === '(') {
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
    } else if (depth === 0 && pair === '||') {
      return undefined;
    } else if (depth === 0 && pair === '&&') {
      terms.push(expression.slice(start, index).trim());

      start = index + 2;
    }
  }

  terms.push(expression.slice(start).trim());

  return terms;
}

function collectImageStepFaults(jobs: Readonly<Record<string, Job>>): readonly string[] {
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
