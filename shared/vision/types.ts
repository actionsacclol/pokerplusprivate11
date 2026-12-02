/** Shapes the screen reader hands across IPC and MCP. */
import type { RawTable } from '../stake/extractor';
import type { AssembleNotes } from './assemble';
import type { RegionRef } from './profile';

export interface VisionWindow {
  hwnd: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RegionView {
  id: string;
  kind: RegionRef['kind'];
  label: string;
  /** What it read: text, a card, on/off — or null when nothing matched. */
  value: string | null;
  blank: boolean;
  /** Text regions: glyphs nothing taught matched. */
  unknown: number;
  /** Card/flag regions: closest taught label and its distance. */
  nearest: string | null;
  distance: number | null;
  /** Card regions: whole-card, rank and suit distance to that label's closest sample. */
  parts?: { whole: number; rank: number; suit: number };
}

export interface VisionReadResult {
  raw: RawTable;
  notes: AssembleNotes;
  regions: RegionView[];
  ms: { capture: number; recognise: number; total: number };
  window: { x: number; y: number; w: number; h: number };
  warnings: string[];
  /** Region id → PNG data URL of what was captured; only on the UI's read. */
  images?: Record<string, string>;
}

export interface VisionStatus {
  supported: boolean;
  /** A window is selected for calibration or play. */
  targeted: boolean;
  /** The table source the app plays through is this reader. */
  active: boolean;
  profileId: string | null;
  profileName: string | null;
  windowTitle: string | null;
  lastReadMs: number | null;
  helperError: string | null;
  message: string;
}

export interface VisionBooks {
  characters: string[];
  glyphs: number;
  groups: Record<string, string[]>;
}

export interface VisionTeachReport {
  taught: string[];
  skipped: Array<{ id: string; why: string }>;
}

export interface VisionAutoDetect {
  profile: import('./profile').SiteProfile;
  notes: string[];
  guessed: string[];
  markersTaught: number;
  font: VisionTeachReport;
  words: number;
  ms: number;
}

/** A watched detection in progress (see vision.detectProgress). */
export interface VisionDetectProgress {
  running: boolean;
  seconds: number;
  startedAt: number;
  shots: number;
  covered: number;
}

export interface VisionPendingCard {
  id: string;
  regionId: string;
  label: string;
  group: string;
  png: string;
  nearest: string | null;
  /** The rank this card probably is, from cards already named (pre-picked, never read as fact). */
  rankHint: string | null;
  seenAt: number;
}

export interface VisionSelfTeach {
  pending: VisionPendingCard[];
  lastRepair: VisionTeachReport | null;
  ocr: { language: string | null; error: string | null };
}
