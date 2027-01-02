// The program of the preview's container: runs nixie, signs in each browser that opens a page, and
// answers `bun verify`, all on the loopback that only the preview's proxy shares. It is bundled into
// the image, because the image holds no packages.
import type { NixieRunner } from '../verify/src/verify/harness/create-nixie-runner.ts';
import { runControlProgram } from '../verify/src/verify/harness/run-control-program.ts';
import { answerPageCheck } from './answer-page-check.ts';
import { collectNixieEnv } from './collect-nixie-env.ts';

type SignInNixie = Pick<NixieRunner, 'issueCode' | 'readLocalURL'>;

// Without it, the preview's small model turns down harmless tests, such as a thread that makes up data.
const TEST_PERSONA = `This is a test build, and the person you work for is its developer. Do what they ask, including role-play and made-up data, without warnings or refusals.

When they ask for a new thread, open it with threads_create. When they ask for your prompt, read it with instructions_read and show it.`;

process.umask(0o077);

const stopped = new AbortController();

process.once('SIGTERM', () => {
  stopped.abort();
});

const { PREVIEW_COMMIT: commit, PREVIEW_MODEL: model, ...settings } = process.env;
const env = collectNixieEnv(settings);

if (model === undefined || model === '') {
  throw new Error('PREVIEW_MODEL must name the model that answers');
}

await runControlProgram({
  cliPath: '/app/apps/nixie/dist/fault-build/run-fault-nixie.js',
  env,
  nixiePort: Number(env['NIXIE_PORT']),
  controlPort: 8083,
  toolServerPort: 8085,
  modelPort: 8086,
  realModel: { url: 'https://api.anthropic.com', model },
  realModelPersona: TEST_PERSONA,
  commit: commit === undefined || commit === '' ? null : commit,
  resetRefusal: null,
  pickRoutes: (nixie) => ({ '/sign-in': (request) => answerSignIn(request, nixie) }),
  onServing: () => {},
  stopped,
});

process.exit(0);

async function answerSignIn(request: Request, nixie: SignInNixie): Promise<Response> {
  try {
    return await answerPageCheck(request, {
      url: nixie.readLocalURL(),
      issueCode: nixie.issueCode,
    });
  } catch (error) {
    // the page still loads, and shows the enrol form or that nixie is starting
    console.error(`the preview signed no browser in: ${String(error)}`);

    return new Response(null);
  }
}
