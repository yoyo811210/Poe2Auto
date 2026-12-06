// What the toolbox knows about the analysed build (all optional: the toolbox also works without one).
export interface ToolboxBuild {
  className?: string;
  ascendancyName?: string;
  level?: number;
  mainSkill?: string;
  /** Names of the build's skill gems. */
  skills: string[];
  /** Allocated keystone names. */
  keystones: string[];
  /** PoB output stats (Life, EnergyShield, Mana, CritChance, FireResist, …). Numbers only. */
  stats: Record<string, number>;
  /** Base type names of the equipped items. */
  equippedBases: string[];
}

/** A string in both languages, as the ported modules return it. */
export interface Bilingual { zh: string; en: string }
