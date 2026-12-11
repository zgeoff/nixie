import { runMailboxRoundTrip } from './run-mailbox-round-trip';

// Runs in its own process, which the command starts with NIXIE_TEST_BUILD set to false, as a
// release build sets it, so nixie's mail code runs as production runs it. Prints one JSON line.
const address = process.env['NIXIE_FASTMAIL_ADDRESS'] ?? '';
const token = process.env['NIXIE_FASTMAIL_TOKEN'] ?? '';

const outcome = await runMailboxRoundTrip({
  address,
  token,
  inboxWaitMs: 120_000,
  pollIntervalMs: 5000,
})
  .then((data) => ({ ok: true, data }))
  .catch((error: unknown) => ({
    ok: false,
    message: error instanceof Error ? error.message : String(error),
  }));

process.stdout.write(`${JSON.stringify(outcome)}\n`);
