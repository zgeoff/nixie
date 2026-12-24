// A request's whole transcript, with room to spare, fits in 64 MiB.
export const REQUEST_LIMIT_BYTES = 64 * 1024 * 1024;

// A frame holds the request and the profile, so a request at its limit still fits.
export const HOST_FRAME_LIMIT_BYTES = REQUEST_LIMIT_BYTES + 1024 * 1024;

// A long answer fits in 4 MiB, and the cap stops a guest from making the host buffer more.
export const GUEST_FRAME_LIMIT_BYTES = 4 * 1024 * 1024;

export const MODEL_GUEST_ENVIRONMENT = {
  // The provider package reads the whole start-up environment from /proc/self/environ when
  // process.env is empty, so the guest always holds this one variable of its own.
  marker: { name: 'NIXIE_MODEL_GUEST', value: '1' },

  // The path, the home folder, the broker's proxy and its trusted certificates. Any other variable
  // could point the provider package at another host, add headers, or log a request.
  variableNames: [
    'PATH',
    'HOME',
    'HTTPS_PROXY',
    'https_proxy',
    'HTTP_PROXY',
    'http_proxy',
    'NO_PROXY',
    'no_proxy',
    'NODE_USE_ENV_PROXY',
    'SSL_CERT_FILE',
    'NODE_EXTRA_CA_CERTS',
  ],
} as const;
