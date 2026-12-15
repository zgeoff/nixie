// The bundler evaluates a lazily loaded module's CommonJS requires after its ES imports, so
// @simplewebauthn/server meets @peculiar/x509 before reflect-metadata, and tsyringe refuses to
// load. Loading the polyfill first, in a module of its own, keeps the order each command needs.
import 'reflect-metadata';
