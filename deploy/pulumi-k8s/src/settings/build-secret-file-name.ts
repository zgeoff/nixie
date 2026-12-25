// The file that holds a secret, by the key of config.yaml that names it: impd_token_path is impd-token.
export function buildSecretFileName(key: string): string {
  return key.replace(/_path$/u, '').replaceAll('_', '-');
}
