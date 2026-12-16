// Stops this process with SIGSTOP when `V1_IMPORT_STOP_AT` names the point, so an interruption
// check can SIGKILL it there. Only the stop-point preload loads this; the importer never does.
export function stopAt(point: 'created' | 'staged' | 'activated'): void {
  if (process.env['V1_IMPORT_STOP_AT'] === point) {
    process.kill(process.pid, 'SIGSTOP');
  }
}
