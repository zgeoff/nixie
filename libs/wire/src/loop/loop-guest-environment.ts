export const loopGuestEnvironment = {
  // The provider package reads the whole start-up environment from /proc/self/environ when
  // process.env is empty, so the guest always holds this one variable of its own.
  marker: { name: 'NIXIE_LOOP_GUEST', value: '1' },

  // The path, the home folder, the proxy and the trusted certificates. Any other variable could
  // point the SDKs at another host, add headers to a request, or turn on logging of a request.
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
