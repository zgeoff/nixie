// The folder the build writes: index.html and its hashed assets, which the distribution serves on
// the same origin as the API.
export const webBuildFolder = new URL('../dist/', import.meta.url).pathname;
