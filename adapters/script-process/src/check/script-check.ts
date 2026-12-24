import { pickUsedFunctions } from '@heynixie/script-replay/pick-used-functions';

// Reads the script that comes on stdin, and writes the functions that it uses to stdout.
const code = await Bun.stdin.text();

const used = pickUsedFunctions(code);

await Bun.write(Bun.stdout, JSON.stringify(used));
