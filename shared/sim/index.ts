// The in-house table: the shipping engine playing full hands against a
// population fitted to the fleet's measured opponents. Pure TypeScript — no
// Electron, DOM or filesystem — so it bundles for the CLI, the tests and a
// renderer worker alike.

export { tuningForStyle, DEFAULT_ISO_BASE } from '../poker/decision';
// The named profiles, so the CLI can run `--profile wander` against
// `--vs-profile balanced` instead of the caller hand-assembling five numbers
// and getting one of them wrong.
export { BUILT_IN_PROFILES, DEFAULT_SETTINGS } from '../types';
export {
  hashableTuning,
  needsOpponentReads,
  profileNeedingReads,
  profileNotes,
  RECOMMENDED_PROFILE_ID,
} from '../poker/profiles';
export * from './rng';
export * from './population';
export * from '../poker/rake';
export * from './table';
export * from './hero';
export * from './villain';
export * from './session';
