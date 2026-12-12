// how long a loop step waits for the frame that ends an aborted request, and for a guest to stop
export const abortWaitMs = 5000;

// The loop keeps no session, but a restart revives a waiting started task with no boundary as one
// that never ran its brief, so each committed step stores this mark. An older harness reads no
// session point from it, and starts a fresh session.
export const loopSessionBoundary = '{"harness":"loop"}';
