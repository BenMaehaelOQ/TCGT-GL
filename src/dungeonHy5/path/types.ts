import type { Pt } from '../types';

export type PathStation = {
  c: Pt;
  L: Pt;
  R: Pt;
  nx: number;
  nz: number;
  tx: number;
  tz: number;
  s: number;
  y: number;
  hw: number;
};

export type CorridorPath = {
  stations: PathStation[];
  /** Stations on the graded band (full path when grade is the whole run). */
  gradeStations: PathStation[];
  outline: Pt[];
  gradeOutline: Pt[];
  hw: number;
  centerRun: number;
  gradeT0: number;
  gradeT1: number;
};
