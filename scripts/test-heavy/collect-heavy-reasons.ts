// Code that starts a server and that no helper file of the repo wraps, so the helper scan cannot
// find it: a function of production code, and one that a package outside the repo exports.
export const seedStarterNames = ['startToolEndpoint', 'startTestImpd'] as const;

const serverPattern =
  /\bBun\.serve\b|\bserve\(|\bcreateServer\(|\bnew WebSocketServer\b|\bBun\.listen\b|\.listen\(\s*(?:\{|\d)/u;

const spawnPattern =
  /\bBun\.spawn(?:Sync)?\(|\bspawn(?:Sync)?\(|\bexecFile(?:Sync)?\(|\bexecSync\(|node:child_process|import\s*\{[^}]*\$[^}]*\}\s*from\s*'bun'|\bBun\.\$|\bfork\(/u;

const dockerPattern =
  /\bdocker\s+(?:run|exec|build|buildx|compose|pull|inspect|ps|rm|stop|kill|load|save|network|volume|image|container)\b|\[\s*['"]docker['"]\s*,|\$`docker\b/u;

const browserPattern = /playwright|\bBun\.WebView\b|\bnew WebView\b|puppeteer|headless-shell/iu;

// Lists why a unit test file, or a helper file, is heavy: it starts a server, spawns a process,
// runs Docker or drives a browser, directly or through one of the named helpers. A match is on the
// text, so a helper counts when the file names its main export, in any letter case.
export function collectHeavyReasons(
  source: string,
  starterNames: readonly string[],
): readonly string[] {
  const code = source.replaceAll(/\/\*[\s\S]*?\*\//gu, '').replaceAll(/^\s*\/\/.*$/gmu, '');

  const direct = [
    { reason: 'starts a server', pattern: serverPattern },
    { reason: 'spawns a process', pattern: spawnPattern },
    { reason: 'runs Docker', pattern: dockerPattern },
    { reason: 'drives a browser', pattern: browserPattern },
  ]
    .filter((candidate) => candidate.pattern.test(code))
    .map((candidate) => candidate.reason);

  const helpers = starterNames
    .filter((name) => new RegExp(`\\b${name}\\b`, 'iu').test(code))
    .map((name) => `calls the helper ${name}`);

  return [...direct, ...helpers];
}
