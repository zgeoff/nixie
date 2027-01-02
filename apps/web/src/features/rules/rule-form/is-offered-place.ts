// Whether a rule covers this place and no more. A star in a rule matches anything and can't be
// escaped, so a place holds one only to stand for the subdomains of a site.
export function isOfferedPlace(line: string): boolean {
  return /^host \*\.[^*\s]+$|^\S+ [^*\n]+$/u.test(line);
}
