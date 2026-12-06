// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Item model shared by the clipboard parser, stat matcher, price check and triage (models/items.py).

export type ItemRarity = 'normal' | 'magic' | 'rare' | 'unique' | 'gem' | 'currency' | 'quest';
export type ModDomain = 'explicit' | 'implicit' | 'fractured' | 'desecrated' | 'rune' | 'enchant' | 'crafted' | 'corrupted' | 'skill';
export type AffixSide = 'prefix' | 'suffix' | 'implicit' | 'enchant' | 'socketable' | 'corrupted' | 'skill' | 'none';
export type SaleType = 'securable' | 'whisper' | 'unknown';

export interface StatRollRange { min: number; max: number }

export interface ItemRequirements { level: number; strength: number; dexterity: number; intelligence: number }

export interface ParsedMod {
  /** English mod text with inline roll ranges removed ("+80 to maximum Life"). */
  rawText: string;
  domain: ModDomain;
  affixSide: AffixSide | null;
  affixName: string | null;
  /** Ctrl+Alt+C "(Tier: N)" — 1 is the best tier. */
  displayTier: number | null;
  values: number[];
  rollRanges: StatRollRange[];
  tags: string[];
  unscalable: boolean;
  bonded: boolean;
  /** Official trade2 stat ids this line maps to (first is the preferred one). */
  tradeStatIds: string[];
  /** trade2/fetch tier code ("P1", "S3") when the mod came from the trade API. */
  tierCode?: string | null;
  requiredLevel?: number | null;
}

export interface ParsedItem {
  /** Clipboard text after zh -> English normalisation. */
  rawText: string;
  itemClass: string | null;
  rarity: ItemRarity;
  name: string | null;
  baseType: string;
  itemLevel: number | null;
  areaLevel: number | null;
  identified: boolean;
  unidentifiedTier: number | null;
  quality: number;
  catalystType: string | null;
  spirit: number | null;
  armour: number | null;
  evasion: number | null;
  energyShield: number | null;
  ward: number | null;
  blockChance: number | null;
  physicalDps: number | null;
  elementalDps: number | null;
  totalDps: number | null;
  attacksPerSecond: number | null;
  criticalHitChance: number | null;
  reloadTime: number | null;
  runeSockets: number;
  socketedRunes: string[];
  gemLevel: number | null;
  gemSockets: number | null;
  spiritReservation: number | null;
  waystoneTier: number | null;
  waystoneRevives: number | null;
  waystoneDropChancePct: number | null;
  requirements: ItemRequirements;
  corrupted: boolean;
  twiceCorrupted: boolean;
  sanctified: boolean;
  fractured: boolean;
  mirrored: boolean;
  veiledDesecrated: boolean;
  grantedSkills: string[];
  mods: ParsedMod[];
  note: string | null;
  /** 'zh' when the clipboard came from a Chinese client. */
  sourceLang: 'en' | 'zh';
  /** Chinese lines the normaliser could not translate (kept verbatim in rawText). */
  untranslatedLines: string[];
}

/** One priced trade2 listing (models.trade.TradeListing). */
export interface TradeListing {
  listingId: string;
  itemName: string | null;
  baseType: string;
  itemLevel: number | null;
  requiredLevel: number | null;
  corrupted: boolean;
  priceAmount: number;
  priceCurrency: string;
  priceExalted: number;
  saleType: SaleType;
  /** Gold fee: present on instant-buyout (securable) listings. */
  fee: number | null;
  whisper: string | null;
  accountName: string;
  online: boolean;
  indexedAt: string | null;
  pobItemText: string | null;
  modLines: string[];
}

export const isInstantBuyout = (l: TradeListing): boolean => l.saleType === "securable" || l.fee !== null;
