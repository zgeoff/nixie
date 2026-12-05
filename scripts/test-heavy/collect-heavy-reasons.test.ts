import { expect, test } from 'bun:test';
import { collectHeavyReasons } from './collect-heavy-reasons.ts';

// Each source is built from parts, so this file holds no call that it would itself count.
function setupTest() {
  const serve = ['Bun', 'serve'].join('.');
  const spawn = ['Bun', 'spawn'].join('.');
  const docker = ['dock', 'er'].join('');
  const start = ['st', 'art'].join('');

  const sources = {
    serves: `const server = ${serve}<Data>({ fetch });`,
    listens: `server.${['listen', '(0, done);'].join('')}`,
    spawns: `const child = ${spawn}(['sleep', '1']);`,
    shell: `${['import { $ }', "from 'bun'"].join(' ')};`,
    childProcess: `import { fork } from '${['node', 'child_process'].join(':')}';`,
    dockerArgv: `await run(['${docker}', 'run', image]);`,
    dockerLine: `await $\`${docker} build .\`;`,
    webView: `const view = ${['new Bun', 'WebView'].join('.')}({});`,
    helper: `const api = await ${start}TestAPI();`,
    adapterName: `const adapter = '${docker}';`,
    comment: `// ${serve} starts it\ntest('x', () => {});`,
    otherHelper: `await ${start}TestApiDefinitions();`,
  };

  return { sources, helperName: `${start}TestApi` };
}

test.each([
  ['a file that serves', 'serves', ['starts a server']],
  ['a file that listens on a port', 'listens', ['starts a server']],
  ['a file that spawns a child', 'spawns', ['spawns a process']],
  ['a file that imports the Bun shell', 'shell', ['spawns a process']],
  ['a file that imports a child process', 'childProcess', ['spawns a process']],
  ['a file that runs docker', 'dockerArgv', ['runs Docker']],
  ['a file that runs docker in a command line', 'dockerLine', ['runs Docker']],
  ['a file that opens a web view', 'webView', ['drives a browser']],
  ['a file that calls a helper in another letter case', 'helper', ['calls the helper {helper}']],
  ['a file that only names the docker adapter', 'adapterName', []],
  ['a file that only mentions a server in a comment', 'comment', []],
  ['a file that calls a function of another name', 'otherHelper', []],
] as const)('it reads %s', (_name, key, reasons) => {
  const ctx = setupTest();

  expect(collectHeavyReasons(ctx.sources[key], [ctx.helperName])).toStrictEqual(
    reasons.map((reason) => reason.replace('{helper}', ctx.helperName)),
  );
});
