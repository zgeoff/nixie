import { readdirSync } from 'node:fs';

const group = process.argv.at(2);

if (group !== 'apps' && group !== 'checks') {
  throw new Error('Choose apps or checks for the unit tests.');
}

// Apps and adapters took 58% of unit time over ten runs. The other runner also checks types and
// runs lint. Give it every new root by default. Rig selects only tracked unit tests under each path.
const paths = readdirSync('.')
  .filter((name) => (name === 'apps' || name === 'adapters') === (group === 'apps'))
  .map((name) => `./${name}`);

if (paths.length === 0) {
  throw new Error(`No paths for the ${group} unit tests.`);
}

const tests = Bun.spawn(['bun', 'run', 'test', ...paths], {
  stdout: 'inherit',
  stderr: 'inherit',
});

process.exitCode = await tests.exited;
