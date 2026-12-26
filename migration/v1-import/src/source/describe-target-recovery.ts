// What an operator does when the target path is taken. An earlier import may have activated and
// died before it reported success, so the existing store comes first: a second import of the same
// source beside it would deliver every reminder twice.
export function describeTargetRecovery(target: string): string {
  return `${target} already exists. Check it before anything else: an earlier import of this source may have finished even if it never reported success. If nixie starts on it, that store is the import; use it and do not import this source again anywhere. If the file is empty (0 bytes), or nixie refuses to start on it as not activated or partial, an import was interrupted: delete ${target} and any ${target}-wal, -shm, -journal and -lock files, empty the folder that NIXIE_FILES_DIR named for that import, then import again into the same path`;
}
