// Only @task, which a job's own places meet, narrows to no place outside nixie. Every other place
// needs a kind v1 never recorded.
export function pickDestinations(destinations: unknown, role: 'grant' | 'hold'): 'none' | null {
  return role === 'grant' &&
    Array.isArray(destinations) &&
    destinations.length > 0 &&
    destinations.every((place) => place === '@task')
    ? 'none'
    : null;
}
