import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { buildBrowserProbe } from './build-browser-probe.ts';

// The computer image runs its headed Chromium, and the render image its headless shell.
const launchOptions = {
  computer: { channel: 'chromium', headless: true },
  render: { headless: true },
};

const browserImages = ['computer', 'render'] as const;

// A browser image starts its Chromium with no network and draws CJK and Thai text, so a purged
// library or a missing font fails the check.
async function runCLI(): Promise<void> {
  const command = parseStepCommand(
    'check-browser-image.ts',
    [{ choices: browserImages }],
    process.argv.slice(2),
  );

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const [name] = command.values;

  if (name !== 'computer' && name !== 'render') {
    console.error('usage: check-browser-image.ts <computer|render>');

    process.exitCode = 2;

    return;
  }

  const image = getStepEnv(process.env, 'IMAGE');
  const probe = buildBrowserProbe(launchOptions[name]);

  const result = await $`docker run --rm --network none --entrypoint bun ${image} -e ${probe}`
    .nothrow()
    .quiet();

  if (result.exitCode !== 0) {
    console.log(
      `::error::the ${name} image's browser fails to start or to draw CJK and Thai text: ${result.stderr.toString().trim()}`,
    );

    process.exitCode = 1;
  }
}

if (import.meta.main) {
  await runCLI();
}
