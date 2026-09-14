// The in-house table: the shipping engine playing full hands against a
// population fitted to the fleet's measured opponents. Pure TypeScript — no
// Electron, DOM or filesystem — so it bundles for the CLI, the tests and a
// renderer worker alike.

export { tuningForStyle, DEFAULT_ISO_BASE } from '../poker/decision';
export * from './rng';
export * from './population';
export * from '../poker/rake';
export * from './table';
export * from './hero';
export * from './villain';
export * from './session';
