/**
 * Electric + Death → Shocked dead (product entry).
 * Impl under shock/: gravestone, field cloud, risen surface crackle.
 * Stroke primitives: import from `shock/lightningStroke` (not here).
 */
export type { ShockPulseCbs } from './shock/types';
export { shockedFuseBurst, shockedMeleeBurst } from './shock/fuseBurst';
export {
  dressShockedGravestone,
  tickShockedStone,
} from './shock/gravestone';
export {
  attachShockField,
  tickShockField,
  fireShockFieldPulse,
} from './shock/fieldCloud';
export {
  dressShockedRisen,
  tickShockedRisen,
  disposeShockedRisen,
} from './shock/risenCrackle';
