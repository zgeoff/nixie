// The most of each output stream that an exec keeps.
export const EXEC_OUTPUT_LIMIT_BYTES = 1024 * 1024;

// how long a guest process gets between SIGTERM and SIGKILL
export const STOP_GRACE_MS = 5000;

// The port on a guest's loopback that reaches its sandbox's tool target.
export const GUEST_TOOL_PORT = 8901;

// The ports on the loopback of a guest with the public web that its requests leave by. A program that
// takes a proxy setting uses the first. The second is for the one guest account whose driver has each
// request scanned before it is encrypted, so only the second opens an encrypted tunnel.
export const GUEST_PROXY_PORT = 8902;
export const GUEST_TUNNEL_PORT = 8903;
