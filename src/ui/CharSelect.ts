/**
 * Character select — public entry.
 * Implementation lives under `ui/select/*` (DOM/nav/chart).
 */
export { CharSelect } from './select/CharSelect';
export type {
  CharSelectState,
  CharSelectResult,
  NavField,
} from './select/types';
export { defaultCharSelectState } from './select/types';
