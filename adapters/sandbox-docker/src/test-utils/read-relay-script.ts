const built: { relay: Promise<string> | null } = { relay: null };

// The relay that a Docker sandbox runs to carry its guest's port, bundled once per process.
export function readRelayScript(): Promise<string> {
  built.relay ??= bundleRelay();

  return built.relay;
}

const RELAY_ENTRY = new URL('../relay/relay-main.ts', import.meta.url).pathname;

async function bundleRelay(): Promise<string> {
  const output = await Bun.build({
    entrypoints: [RELAY_ENTRY],
    target: 'bun',

    // as the release build sets it
    development: true,
  });

  const [bundle] = output.outputs;

  if (!output.success || bundle === undefined) {
    throw new Error(
      `the relay did not bundle: ${output.logs.map((entry) => entry.message).join('\n')}`,
    );
  }

  return bundle.text();
}
