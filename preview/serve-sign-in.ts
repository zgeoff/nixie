// Runs beside the preview's nixie, on the loopback that only the preview's proxy shares: signs in each
// browser that opens a page, and says which commit the preview runs. It runs on Bun alone in the
// image, so it imports no package.
import { answerPageCheck } from './answer-page-check.ts';
import { parseServedCommit } from './parse-served-commit.ts';

const nixieCommand = process.argv.at(2) ?? '';
const nixie = { url: `http://127.0.0.1:${process.env['NIXIE_PORT'] ?? ''}`, issueCode };
const headFile = Bun.file(`${import.meta.dir}/../.git/HEAD`);

const hasHead = await headFile.exists();

const head = hasHead ? await headFile.text() : null;
const commit = parseServedCommit(head);

Bun.serve({
  hostname: '127.0.0.1',
  port: 8083,
  routes: {
    '/sign-in': async (request) => {
      try {
        return await answerPageCheck(request, nixie);
      } catch (error) {
        // the page still loads, and shows the enrol form or that nixie is starting
        console.error(`the preview signed no browser in: ${String(error)}`);

        return new Response(null);
      }
    },
    '/preview/commit': () =>
      commit === null
        ? new Response('this preview was not built from a detached checkout\n', { status: 404 })
        : new Response(`${commit}\n`),
  },
});

// The error leaves out what the command printed, because that can hold the code.
async function issueCode(): Promise<string> {
  const ran = Bun.spawn([process.execPath, nixieCommand, 'enrol-code'], {
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const printed = await ran.stdout.text();

  const code = /^enrolment code (?<code>[^\s,]+),/mu.exec(printed)?.groups?.['code'];

  if (code === undefined) {
    const exitCode = await ran.exited;

    throw new Error(`nixie enrol-code printed no code, and exited ${String(exitCode)}`);
  }

  return code;
}
