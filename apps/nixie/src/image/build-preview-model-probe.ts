import { runPreviewModelCheck } from './run-preview-model-check.ts';

export function buildPreviewModelProbe(): string {
  return `try {
    await (${runPreviewModelCheck.toString()})(process.env, fetch, (reason, status) => {
      if (!Number.isInteger(status) || status < 100 || status > 599) {
        throw new Error();
      }
      console.log(reason + ' (HTTP ' + status + ')');
      process.exitCode = 1;
    });
  } catch (error) {
    console.log(error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'code error');
    process.exitCode = 1;
  }`;
}
