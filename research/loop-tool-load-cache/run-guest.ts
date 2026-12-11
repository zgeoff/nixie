import type { FrameInput, LoopTurnProfile } from '../../libs/wire/src/entries/loop/index.ts';
import { pickModelAdapter } from '../../guests/loop/src/adapters/pick-model-adapter.ts';

// One guest process for one request, as the loop harness starts one for each step. It reads the
// frame input and the profile from stdin, sends the request with the loop guest's own adapter, and
// writes the answer to stdout. It holds only the stand-in credential that the adapter writes.
interface GuestJob {
  readonly input: FrameInput;
  readonly profile: LoopTurnProfile;
}

const job: GuestJob = JSON.parse(await Bun.stdin.text());
const answer = await pickModelAdapter(job.profile).request(job.input, job.profile, AbortSignal.timeout(180_000));

process.stdout.write(`${JSON.stringify(answer)}\n`);
process.exit(0);
