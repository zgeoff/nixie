// The program of the preview's container: runs nixie, signs in each browser that opens a page, and
// answers `bun verify`, all on the loopback that only the preview's proxy shares. It is bundled into
// the image, because the image holds no packages.
import type { NixieRunner } from '../verify/src/verify/harness/create-nixie-runner.ts';
import { runControlProgram } from '../verify/src/verify/harness/run-control-program.ts';
import { answerPageCheck } from './answer-page-check.ts';
import { parseServedCommit } from './parse-served-commit.ts';

type SignInNixie = Pick<NixieRunner, 'issueCode' | 'readLocalURL'>;

process.umask(0o077);

const stopped = new AbortController();

process.once('SIGTERM', () => {
  stopped.abort();
});

const headFile = Bun.file('/app/.git/HEAD');

const hasHead = await headFile.exists();

const head = hasHead ? await headFile.text() : null;

await runControlProgram({
  cliPath: '/app/apps/nixie/dist/fault-build/run-fault-nixie.js',
  env: process.env,
  nixiePort: Number(process.env['NIXIE_PORT']),
  controlPort: 8083,
  toolServerPort: 8084,
  realModelURL: process.env['NIXIE_MODEL_BASE_URL'] ?? null,
  commit: parseServedCommit(head),
  resetRefusal: null,
  backupJob: null,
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
