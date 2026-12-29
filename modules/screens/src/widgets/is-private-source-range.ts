export function isPrivateSourceRange(range: string, includesLoopback: boolean): boolean {
  const [address = '', size = ''] = range.split('/');
  const prefix = Number(size);

  if (address.includes(':')) {
    return (prefix >= 7 && /^f[cd]/u.test(address)) || (includesLoopback && address === '::1');
  }

  const [first, second = 0] = address.split('.').map(Number);

  return (
    (prefix >= 8 && first === 10) ||
    (prefix >= 10 && first === 100 && second >= 64 && second <= 127) ||
    (prefix >= 12 && first === 172 && second >= 16 && second <= 31) ||
    (prefix >= 16 && first === 192 && second === 168) ||
    (includesLoopback && prefix >= 8 && first === 127)
  );
}
