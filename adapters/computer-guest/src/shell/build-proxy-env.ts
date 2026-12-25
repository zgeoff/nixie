// The environment of a command whose every request leaves by the proxy at an address.
export function buildProxyEnv(
  baseEnv: Readonly<Record<string, string>>,
  proxyURL: string,
): Record<string, string> {
  const kept = Object.entries(baseEnv).filter(([name]) => !name.toLowerCase().includes('proxy'));

  return {
    ...Object.fromEntries(kept),
    HTTP_PROXY: proxyURL,
    HTTPS_PROXY: proxyURL,
    ALL_PROXY: proxyURL,
    http_proxy: proxyURL,
    https_proxy: proxyURL,
    all_proxy: proxyURL,
  };
}
