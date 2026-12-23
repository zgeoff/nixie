// Whether only programs on this machine can reach a server that listens on the address.
export function isThisMachineAlone(address: string): boolean {
  // a URL writes an IPv6 address in its short form
  const short = address.includes(':') ? new URL(`http://[${address}]`).hostname : address;

  return short === '[::1]' || /^127(?:\.\d+){3}$/u.test(address);
}
