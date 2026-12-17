// The most of each output stream that an exec keeps.
export const EXEC_OUTPUT_LIMIT_BYTES = 1024 * 1024;

// how long a guest process gets between SIGTERM and SIGKILL
export const STOP_GRACE_MS = 5000;

// The port on a guest's loopback that reaches its sandbox's tool target.
export const GUEST_TOOL_PORT = 8901;
