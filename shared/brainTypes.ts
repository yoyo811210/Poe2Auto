// Results of the engine features ported from poe2brain (GPL-3.0-only).
// Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)

export interface AuditStats { dps: number; ehp: number; life: number; es: number }

export interface AuditCulprit {
  id: string;
  /** boss | penalty | custom | enemy | flask | charm | a PoB config section */
  category: string;
  key: string;
  label: string;
  from: unknown;
  to: unknown;
  dpsWithout: number;
  ehpWithout: number;
  dpsInflationPct: number;
  ehpInflationPct: number;
}

/** `terms`: English names inside `text` (gems; `culprit` = a culprit id) for the UI to show in its language. */
export interface AuditNote { code: string; text: string; terms?: Array<{ en: string; gem?: boolean; culprit?: string }> }

export interface AuditRisk { code: string; severity: 'critical' | 'high' | 'medium' | 'info'; text: string }

export interface AuditResult {
  raw: AuditStats;
  sustainable: AuditStats;
  culprits: AuditCulprit[];
  weaponSwap?: { dps: number; ehp: number; warnings: string[] };
  higherGroups: Array<{ group: number; skill: string; dps: number }>;
  warnings: AuditNote[];
  bottlenecks: AuditNote[];
  hc: { risks: AuditRisk[]; pinnacleReady: boolean };
  unparsed: Array<{ slot: string; line: string }>;
  rarity: number;
  level: number;
}

export interface RuneSide { dps: number; ehp: number; res: { fire: number; cold: number; lightning: number; chaos: number }; attrShort: number; spirit: number }

export interface RuneResult {
  objective: 'gaps' | 'balanced' | 'dps' | 'ehp';
  changes: Array<{ slot: string; socket: number; from: string; to: string; assumedSocket?: boolean }>;
  before: RuneSide;
  after: RuneSide;
  sockets: number;
}

export interface InsightGroup { index: number; name: string; main: boolean; source?: string; dpsPct: number; ehpPct: number; spiritCost: number; sustainPct: number }

export interface InsightsResult {
  objective: 'balanced' | 'dps' | 'ehp';
  base: { dps: number; ehp: number; spirit: number };
  groups: InsightGroup[];
  supports: Array<{ name: string; dpsPct: number; ehpPct: number }>;
  spirit?: { max: number; used: number; objective: string; groups: Array<{ name: string; index: number; cost: number; value: number; keep: boolean; dpsPct: number; ehpPct: number }> };
  prune: Array<{ id: number; name: string; points: number; dpsLossPct: number; ehpLossPct: number; lossPerPoint: number; kind: string; stats?: string[]; attributes?: boolean }>;
  weaponSets: { set1: number; set2: number; limit: number; notes: string[] };
}
