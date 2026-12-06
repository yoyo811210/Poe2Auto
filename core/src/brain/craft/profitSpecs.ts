// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Curated Patch 0.5.5 crafting-profit recipes (profit_specs.py default_curated_recipes) and the
// recipe / stage / market spec shapes. Recipe names, stage descriptions and notes are poe2brain's
// English playbook text.
import type { AffixSide, Rarity, TargetInput } from './types.ts';

export type BudgetTier = 'low' | 'mid' | 'high';

export type CraftStageKind = 'magic_opener' | 'planner' | 'essence_regal' | 'regal_step' | 'pad_mods' | 'fracture_lock'
  | 'crystallisation_swap' | 'desecration_unveil' | 'targeted_slam' | 'chance_unique' | 'runeforge_recipe';

export interface MarketQuerySpec {
  category: string | null;
  baseType: string | null;
  uniqueName: string | null;
  rarity: 'normal' | 'magic' | 'rare' | 'nonunique' | 'unique';
  minIlvl: number | null;
  minEs: number | null;
  minSpirit: number | null;
  minRuneSockets: number | null;
  /** (stat text, min, max) */
  statFilters: Array<[string, number | null, number | null]>;
  matchAnyExplicitDomain: boolean;
  economyQuery: string | null;
  fallbackPriceEx: number;
  fallbackLiquidityCount: number;
}

export interface CraftStageSpec {
  kind: CraftStageKind;
  description: string;
  lever: string | null;
  secondaryLever: string | null;
  omens: string[];
  targetMod: TargetInput | null;
  targetMods: TargetInput[];
  padSide: AffixSide | null;
  padCount: number;
  acceptAnyRoll: boolean;
  resetWithOmenOfLight: boolean;
  fixedProbability: number | null;
  runeforgeSourceBase: string | null;
  runeforgeVariantProb: number;
}

export interface CraftRecipeSpec {
  recipeId: string;
  name: string;
  budgetTier: BudgetTier;
  archetype: string;
  baseType: string;
  ilvl: number;
  startingRarity: Rarity;
  baseMarket: MarketQuerySpec;
  exitMarket: MarketQuerySpec;
  stages: CraftStageSpec[];
  targetMods: TargetInput[];
  liveTradePriority: number;
  queryLiveBase: boolean;
  notes: string;
}

export type MarketQueryInput = Partial<MarketQuerySpec>;
export type CraftStageInput = Partial<CraftStageSpec> & Pick<CraftStageSpec, 'kind' | 'description'>;
export type CraftRecipeInput = Partial<Omit<CraftRecipeSpec, 'baseMarket' | 'exitMarket' | 'stages'>>
  & Pick<CraftRecipeSpec, 'recipeId' | 'name' | 'budgetTier' | 'archetype' | 'baseType'>
  & { baseMarket: MarketQueryInput; exitMarket: MarketQueryInput; stages?: CraftStageInput[] };

/** Apply poe2brain's model defaults to a market query. */
export function marketQuery(m: MarketQueryInput): MarketQuerySpec {
  return {
    category: m.category ?? null, baseType: m.baseType ?? null, uniqueName: m.uniqueName ?? null, rarity: m.rarity ?? 'nonunique',
    minIlvl: m.minIlvl ?? null, minEs: m.minEs ?? null, minSpirit: m.minSpirit ?? null, minRuneSockets: m.minRuneSockets ?? null,
    statFilters: m.statFilters ? m.statFilters.map(f => [f[0], f[1], f[2]]) : [], matchAnyExplicitDomain: m.matchAnyExplicitDomain ?? true,
    economyQuery: m.economyQuery ?? null, fallbackPriceEx: m.fallbackPriceEx ?? 5, fallbackLiquidityCount: m.fallbackLiquidityCount ?? 10,
  };
}

/** Apply poe2brain's model defaults to a stage. */
export function craftStage(s: CraftStageInput): CraftStageSpec {
  return {
    kind: s.kind, description: s.description, lever: s.lever ?? null, secondaryLever: s.secondaryLever ?? null, omens: [...(s.omens ?? [])],
    targetMod: s.targetMod ?? null, targetMods: [...(s.targetMods ?? [])], padSide: s.padSide ?? null, padCount: s.padCount ?? 1,
    acceptAnyRoll: s.acceptAnyRoll ?? false, resetWithOmenOfLight: s.resetWithOmenOfLight ?? true, fixedProbability: s.fixedProbability ?? null,
    runeforgeSourceBase: s.runeforgeSourceBase ?? null, runeforgeVariantProb: s.runeforgeVariantProb ?? 1,
  };
}

/** Apply poe2brain's model defaults to a recipe (use for caller-supplied recipes). */
export function craftRecipe(r: CraftRecipeInput): CraftRecipeSpec {
  return {
    recipeId: r.recipeId, name: r.name, budgetTier: r.budgetTier, archetype: r.archetype, baseType: r.baseType, ilvl: r.ilvl ?? 81,
    startingRarity: r.startingRarity ?? 'normal', baseMarket: marketQuery(r.baseMarket), exitMarket: marketQuery(r.exitMarket),
    stages: (r.stages ?? []).map(craftStage), targetMods: [...(r.targetMods ?? [])], liveTradePriority: r.liveTradePriority ?? 10,
    queryLiveBase: r.queryLiveBase ?? false, notes: r.notes ?? '',
  };
}

/** Curated Patch 0.5.5 recipes across Low (<5 Div), Mid (5-40 Div) and High (40+ Div). */
export function defaultCuratedRecipes(): CraftRecipeSpec[] {
  return CURATED.map(craftRecipe);
}

const CURATED: readonly CraftRecipeInput[] = [
  {
    "recipeId": "sekhema_boots_35ms_es",
    "name": "Sekhema Sandals (ilvl 82): 35% Movement Speed + High Energy Shield",
    "budgetTier": "low",
    "archetype": "Tiered Basic Floor Culling + Deterministic Greater Essence",
    "baseType": "Sekhema Sandals",
    "ilvl": 82,
    "liveTradePriority": 1,
    "baseMarket": {
      "category": "armour.boots",
      "baseType": "Sekhema Sandals",
      "rarity": "normal",
      "minIlvl": 82,
      "fallbackPriceEx": 25
    },
    "exitMarket": {
      "category": "armour.boots",
      "minEs": 220,
      "statFilters": [
        [
          "Movement Speed",
          35,
          null
        ]
      ],
      "fallbackPriceEx": 1800
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Roll 35% Movement Speed (T1, ilvl 82) via floor=70 orbs",
        "lever": "Perfect Orb of Transmutation",
        "secondaryLever": "Perfect Orb of Augmentation",
        "targetMod": "MovementVelocity6"
      },
      {
        "kind": "essence_regal",
        "description": "Guarantee (68-79)% increased Energy Shield (Magic -> Rare)",
        "lever": "Greater Essence of Enhancement"
      },
      {
        "kind": "targeted_slam",
        "description": "Slam open prefix for flat/hybrid ES (floor=35)",
        "lever": "Greater Exalted Orb",
        "omens": [
          "Omen of Sinistral Exaltation"
        ],
        "acceptAnyRoll": true
      },
      {
        "kind": "targeted_slam",
        "description": "Fill high-tier resistance/attribute suffix (floor=35)",
        "lever": "Greater Exalted Orb",
        "acceptAnyRoll": true
      }
    ],
    "notes": "Perfect Transmutation/Augmentation (floor=70) culls sub-70 tiers while keeping the highest eligible tier of low-cap Boots_int prefix families (GGG floor exemption), yielding a 1/6 (16.7%) 35% MS hit rate per prefix roll."
  },
  {
    "recipeId": "boots_30ms_60augment_2s",
    "name": "2-Socket Sekhema Sandals: 30% MS + 60% Socketed Augment Effect",
    "budgetTier": "low",
    "archetype": "Dual Corrupted Essence + Sinistral/Dextral Crystallisation",
    "baseType": "Sekhema Sandals",
    "ilvl": 80,
    "liveTradePriority": 2,
    "baseMarket": {
      "category": "armour.boots",
      "rarity": "rare",
      "minIlvl": 78,
      "minEs": 180,
      "minRuneSockets": 2,
      "fallbackPriceEx": 180
    },
    "exitMarket": {
      "category": "armour.boots",
      "minEs": 160,
      "minRuneSockets": 2,
      "statFilters": [
        [
          "Movement Speed",
          30,
          null
        ],
        [
          "effect of Socketed Augment Items",
          55,
          null
        ]
      ],
      "fallbackPriceEx": 3600
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Open 2-Socket Sekhema Sandals to Magic with a disposable Prefix",
        "lever": "Orb of Transmutation",
        "acceptAnyRoll": true
      },
      {
        "kind": "essence_regal",
        "description": "Guarantee +(31-35)% Lightning Resistance Suffix (Magic -> Rare)",
        "lever": "Greater Essence of Grounding"
      },
      {
        "kind": "pad_mods",
        "description": "Ensure 2 disposable Prefixes while Resistance Suffix stays safe",
        "padSide": "prefix",
        "padCount": 2
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #1 & force 60% Socketed Augment Effect Suffix",
        "lever": "Essence of Horror",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #2 & force 30% Movement Speed Prefix",
        "lever": "Essence of Hysteria",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "targeted_slam",
        "description": "Slam open Prefix for Local % / Flat Energy Shield",
        "lever": "Greater Exalted Orb",
        "omens": [
          "Omen of Sinistral Exaltation"
        ],
        "acceptAnyRoll": true
      }
    ],
    "notes": "100% deterministic 30% Movement Speed + 60% Socketed Augment Effect + +(31-35)% Lightning Res on 2-Rune-Socket ES Boots via Sinistral Crystallisation."
  },
  {
    "recipeId": "staff_plus6_spell_archmage",
    "name": "Paralysing Staff (ilvl 81): +6 All Spell Skills + (38-43)% Cast Speed + Mana",
    "budgetTier": "low",
    "archetype": "Cross-Side Sinistral Crystallisation + Perfect Essence + Celestial Alloy",
    "baseType": "Paralysing Staff",
    "ilvl": 81,
    "liveTradePriority": 3,
    "baseMarket": {
      "category": "weapon.staff",
      "rarity": "normal",
      "minIlvl": 81,
      "fallbackPriceEx": 15
    },
    "exitMarket": {
      "category": "weapon.staff",
      "statFilters": [
        [
          "Level of all Spell Skills",
          5,
          null
        ],
        [
          "Cast Speed",
          35,
          null
        ],
        [
          "maximum Mana",
          135,
          null
        ],
        [
          "Spell Damage per 100 maximum Mana",
          4,
          null
        ]
      ],
      "fallbackPriceEx": 4500
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Open Magic base with any Prefix so Greater Essence lands cleanly",
        "lever": "Orb of Transmutation",
        "acceptAnyRoll": true
      },
      {
        "kind": "essence_regal",
        "description": "Guarantee (38-43)% increased Cast Speed Suffix (Magic -> Rare)",
        "lever": "Greater Essence of Alacrity"
      },
      {
        "kind": "pad_mods",
        "description": "Ensure 2 disposable Prefixes exist for cross-side Sinistral swaps",
        "padSide": "prefix",
        "padCount": 2
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove 1 disposable Prefix & force +5 All Spell Skills Suffix",
        "lever": "Perfect Essence of Sorcery",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove remaining disposable Prefix & force +1 All Spell Skills + (142-188) Mana Prefix",
        "lever": "Celestial Alloy",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "desecration_unveil",
        "description": "Unveil Kurgal (4-5)% Spell Damage per 100 Max Mana Prefix (100%)",
        "lever": "Preserved Jawbone",
        "omens": [
          "Omen of the Blackblooded",
          "Omen of Sinistral Necromancy"
        ],
        "targetMod": {
          "query": "Spell Damage per 100 maximum Mana",
          "source_pool": "desecrated"
        }
      }
    ],
    "notes": "Cross-side Omen of Sinistral Crystallisation removes disposable Prefixes while Perfect Essence of Sorcery (+5 Spell) & Celestial Alloy (+1 Spell + Mana) land with 100% determinism and 0% risk to Cast Speed!"
  },
  {
    "recipeId": "wand_plus6_lightning_archmage",
    "name": "Galvanic Wand (ilvl 81): +5 Lightning & +1 All Spell (+6) + Cast Speed + Mana + Ele Dmg",
    "budgetTier": "mid",
    "archetype": "Tag-Culled Base + Cross-Side Sinistral Alloys + Amanamu Desecration",
    "baseType": "Galvanic Wand",
    "ilvl": 81,
    "liveTradePriority": 4,
    "baseMarket": {
      "category": "weapon.wand",
      "baseType": "Galvanic Wand",
      "rarity": "normal",
      "minIlvl": 81,
      "fallbackPriceEx": 10
    },
    "exitMarket": {
      "category": "weapon.wand",
      "statFilters": [
        [
          "Level of all Lightning Spell Skills",
          5,
          null
        ],
        [
          "Level of all Spell Skills",
          1,
          null
        ],
        [
          "Cast Speed",
          25,
          null
        ],
        [
          "Elemental Damage",
          70,
          null
        ]
      ],
      "fallbackPriceEx": 9800
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Roll +5 Lightning Spell Skills on tag-culled Galvanic Wand (abandon missed bases)",
        "lever": "Perfect Orb of Transmutation",
        "secondaryLever": "Greater Orb of Augmentation",
        "targetMod": "GlobalLightningSpellGemsLevelWeapon5"
      },
      {
        "kind": "regal_step",
        "description": "Upgrade Magic -> Rare forcing a disposable Prefix",
        "lever": "Regal Orb",
        "omens": [
          "Omen of Sinistral Coronation"
        ]
      },
      {
        "kind": "pad_mods",
        "description": "Ensure 2 disposable Prefixes (protecting +5 Lightning Suffix)",
        "padSide": "prefix",
        "padCount": 2
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #1 & force (26-31)% Cast Speed + (7-11)% Extra Cold Suffix",
        "lever": "Transcendent Alloy",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #2 & force +1 All Spell Skills + (142-188) Mana Prefix",
        "lever": "Celestial Alloy",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "desecration_unveil",
        "description": "Unveil Amanamu (74-89)% Elemental Damage Prefix (100% 3-of-3)",
        "lever": "Preserved Jawbone",
        "omens": [
          "Omen of the Liege",
          "Omen of Sinistral Necromancy"
        ],
        "targetMod": {
          "query": "Elemental Damage",
          "source_pool": "desecrated"
        }
      }
    ],
    "notes": "Galvanic Wand's native no_fire/cold/chaos/phys_spell_mods tags shrink the Perfect Transmutation pool from 10,050 to 8,050 (+25% hit rate), followed by 3 100%-deterministic Alloy & Boss-Bone steps without needing a Fracturing Orb."
  },
  {
    "recipeId": "amulet_plus3_spell_defences",
    "name": "Solar Amulet (ilvl 75): +3 All Spell Skills + (20-30)% Global Defences + Body ES%",
    "budgetTier": "mid",
    "archetype": "ilvl-75 Pool Cap + Perfect Essence of Enhancement + Kurgal Desecration",
    "baseType": "Solar Amulet",
    "ilvl": 75,
    "liveTradePriority": 5,
    "baseMarket": {
      "category": "accessory.amulet",
      "baseType": "Solar Amulet",
      "rarity": "normal",
      "minIlvl": 75,
      "fallbackPriceEx": 12
    },
    "exitMarket": {
      "category": "accessory.amulet",
      "statFilters": [
        [
          "Level of all Spell Skills",
          3,
          null
        ],
        [
          "Global Armour, Evasion and Energy Shield",
          20,
          null
        ],
        [
          "Energy Shield from Equipped Body Armour",
          35,
          null
        ]
      ],
      "fallbackPriceEx": 9500
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Roll +3 All Spell Skills on ilvl 75 Solar Amulet (blocks ilvl 80-82 dilution)",
        "lever": "Perfect Orb of Transmutation",
        "secondaryLever": "Greater Orb of Augmentation",
        "targetMod": "GlobalSpellGemsLevel3"
      },
      {
        "kind": "regal_step",
        "description": "Upgrade Magic -> Rare adding 1 disposable Prefix",
        "lever": "Regal Orb",
        "omens": [
          "Omen of Sinistral Coronation"
        ]
      },
      {
        "kind": "crystallisation_swap",
        "description": "Replace disposable Prefix with (20-30)% Global Defences (0% risk to +3 Spell)",
        "lever": "Perfect Essence of Enhancement",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "desecration_unveil",
        "description": "Unveil Kurgal (35-50)% Energy Shield from Equipped Body Armour (100%)",
        "lever": "Preserved Collarbone",
        "omens": [
          "Omen of the Blackblooded",
          "Omen of Sinistral Necromancy"
        ],
        "targetMod": {
          "query": "Energy Shield from Equipped Body Armour",
          "source_pool": "desecrated"
        }
      },
      {
        "kind": "targeted_slam",
        "description": "Slam high-tier Suffix (Resists/Attr/Crit) via Greater Exalted Orb",
        "lever": "Greater Exalted Orb",
        "acceptAnyRoll": true
      }
    ],
    "notes": "Capping Solar Amulet at ilvl 75 unlocks +3 Spell Skills (req_lvl=75) while blocking 8,850 weight of ilvl 80-82 mana/resist/attribute tiers!"
  },
  {
    "recipeId": "amulet_plus3_proj_defences",
    "name": "Stellar Amulet (ilvl 75): +3 Projectile Skills + (20-30)% Global Defences + Body ES%",
    "budgetTier": "mid",
    "archetype": "ilvl-75 Pool Cap + Perfect Essence of Enhancement + Kurgal Desecration",
    "baseType": "Stellar Amulet",
    "ilvl": 75,
    "liveTradePriority": 6,
    "baseMarket": {
      "category": "accessory.amulet",
      "baseType": "Stellar Amulet",
      "rarity": "normal",
      "minIlvl": 75,
      "fallbackPriceEx": 15
    },
    "exitMarket": {
      "category": "accessory.amulet",
      "statFilters": [
        [
          "Level of all Projectile Skills",
          3,
          null
        ],
        [
          "Global Armour, Evasion and Energy Shield",
          20,
          null
        ],
        [
          "Energy Shield from Equipped Body Armour",
          35,
          null
        ]
      ],
      "fallbackPriceEx": 9000
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Roll +3 All Projectile Skills on ilvl 75 Stellar Amulet",
        "lever": "Perfect Orb of Transmutation",
        "secondaryLever": "Greater Orb of Augmentation",
        "targetMod": "GlobalProjectileSkillGemLevel3"
      },
      {
        "kind": "regal_step",
        "description": "Upgrade Magic -> Rare adding 1 disposable Prefix",
        "lever": "Regal Orb",
        "omens": [
          "Omen of Sinistral Coronation"
        ]
      },
      {
        "kind": "crystallisation_swap",
        "description": "Force (20-30)% Global Defences Prefix (Sinistral Crystallisation)",
        "lever": "Perfect Essence of Enhancement",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "desecration_unveil",
        "description": "Unveil Kurgal (35-50)% ES from Body Armour Prefix (100%)",
        "lever": "Preserved Collarbone",
        "omens": [
          "Omen of the Blackblooded",
          "Omen of Sinistral Necromancy"
        ],
        "targetMod": {
          "query": "Energy Shield from Equipped Body Armour",
          "source_pool": "desecrated"
        }
      }
    ],
    "notes": "Targets Bow/Crossbow/Spear ES/Hybrid builds needing attributes (+5-7 All Attr implicit) and +3 Projectile levels."
  },
  {
    "recipeId": "robe_high_es_spirit",
    "name": "Feathered Raiment (ilvl 80): +(45-61) Spirit + High Energy Shield + Kurgal MoM",
    "budgetTier": "mid",
    "archetype": "Spirit Prefix Opener + Greater Essence ES% + Kurgal MoM Desecration",
    "baseType": "Feathered Raiment",
    "ilvl": 80,
    "liveTradePriority": 7,
    "baseMarket": {
      "category": "armour.chest",
      "baseType": "Feathered Raiment",
      "rarity": "normal",
      "minIlvl": 80,
      "fallbackPriceEx": 20
    },
    "exitMarket": {
      "category": "armour.chest",
      "minEs": 550,
      "statFilters": [
        [
          "to Spirit",
          45,
          null
        ]
      ],
      "fallbackPriceEx": 6800
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Roll T1/T2 Spirit (+47-61 Spirit) via Perfect Transmute/Augment",
        "lever": "Perfect Orb of Transmutation",
        "secondaryLever": "Greater Orb of Augmentation",
        "targetMod": "T2 to Spirit"
      },
      {
        "kind": "essence_regal",
        "description": "Guarantee (68-79)% Local Energy Shield Prefix (Magic -> Rare)",
        "lever": "Greater Essence of Enhancement"
      },
      {
        "kind": "targeted_slam",
        "description": "Slam 3rd Prefix for Flat/Hybrid ES (Perfect Exalt + Sinistral)",
        "lever": "Perfect Exalted Orb",
        "omens": [
          "Omen of Sinistral Exaltation"
        ],
        "targetMod": "T3 maximum Energy Shield"
      },
      {
        "kind": "desecration_unveil",
        "description": "Unveil Kurgal (10-20)% Damage taken from Mana before Life Suffix",
        "lever": "Preserved Rib",
        "omens": [
          "Omen of the Blackblooded",
          "Omen of Dextral Necromancy"
        ],
        "targetMod": {
          "query": "Damage is taken from Mana before Life",
          "source_pool": "desecrated"
        }
      }
    ],
    "notes": "Stacks Feathered Raiment's (5-10)% MoM implicit with Kurgal's (10-20)% MoM Desecrated suffix, +(47-61) Spirit, and dual/triple Energy Shield prefixes."
  },
  {
    "recipeId": "fractured_gemini_bow_extra_arrow",
    "name": "Gemini Bow (ilvl 82): Fractured Additional Arrow + +2 Attack Skills + Quiver Bonus",
    "budgetTier": "high",
    "archetype": "4-Mod 25% Fracture Lock + Perfect Essences + Kurgal Quiver Desecration",
    "baseType": "Gemini Bow",
    "ilvl": 82,
    "liveTradePriority": 8,
    "baseMarket": {
      "category": "weapon.bow",
      "baseType": "Gemini Bow",
      "rarity": "normal",
      "minIlvl": 82,
      "fallbackPriceEx": 45
    },
    "exitMarket": {
      "category": "weapon.bow",
      "baseType": "Gemini Bow",
      "statFilters": [
        [
          "Surpassing chance to fire an additional Arrow",
          150,
          null
        ],
        [
          "Level of all Attack Skills",
          2,
          null
        ],
        [
          "bonuses gained from Equipped Quiver",
          28,
          null
        ]
      ],
      "fallbackPriceEx": 42000
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Roll T1 Surpassing Additional Arrow (175-200%) on Gemini Bow",
        "lever": "Perfect Orb of Transmutation",
        "secondaryLever": "Greater Orb of Augmentation",
        "targetMod": "AdditionalArrowChance4"
      },
      {
        "kind": "regal_step",
        "description": "Upgrade Magic -> Rare",
        "lever": "Regal Orb"
      },
      {
        "kind": "pad_mods",
        "description": "Slam cheap Exalted Orb(s) to reach exact 4-mod Fracture threshold",
        "padCount": 1
      },
      {
        "kind": "fracture_lock",
        "description": "Lock Additional Arrow Suffix with Fracturing Orb (1/4 = 25.0%)",
        "targetMod": "AdditionalArrowChance4"
      },
      {
        "kind": "pad_mods",
        "description": "Ensure 2 disposable Prefixes exist for cross-side Sinistral swaps",
        "padSide": "prefix",
        "padCount": 2
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove disposable Prefix & force +2 Attack Skills Suffix",
        "lever": "Perfect Essence of Battle",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove disposable Prefix & force Gain (15-20)% Extra Lightning",
        "lever": "Perfect Essence of Electricity",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "desecration_unveil",
        "description": "Unveil Kurgal (30-40)% bonuses from Equipped Quiver (100%)",
        "lever": "Preserved Jawbone",
        "omens": [
          "Omen of the Blackblooded",
          "Omen of Sinistral Necromancy"
        ],
        "targetMod": {
          "query": "bonuses gained from Equipped Quiver",
          "source_pool": "desecrated"
        }
      }
    ],
    "notes": "Always fracture at 4 mods (25.0%), never 5-6! Once Additional Arrow is fractured, Perfect Essence of Battle + Perfect Essence of Electricity + Kurgal Quiver Bonus all land deterministically."
  },
  {
    "recipeId": "ring_breach_quality_mana_chaos",
    "name": "Prismatic Ring (ilvl 80): +20% Max Quality + Chaos Res + Attack Speed + Spell ES",
    "budgetTier": "low",
    "archetype": "Zero-RNG Triple Essence/Alloy + Kurgal Desecration Ring",
    "baseType": "Prismatic Ring",
    "ilvl": 80,
    "liveTradePriority": 11,
    "baseMarket": {
      "category": "accessory.ring",
      "baseType": "Prismatic Ring",
      "rarity": "normal",
      "minIlvl": 80,
      "fallbackPriceEx": 5
    },
    "exitMarket": {
      "category": "accessory.ring",
      "statFilters": [
        [
          "Maximum Quality",
          18,
          null
        ],
        [
          "Chaos Resistance",
          15,
          null
        ]
      ],
      "fallbackPriceEx": 1350,
      "fallbackLiquidityCount": 18
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Open Normal Prismatic Ring to Magic",
        "lever": "Orb of Transmutation",
        "acceptAnyRoll": true
      },
      {
        "kind": "essence_regal",
        "description": "Guarantee +(16-19)% Chaos Resistance Suffix (Magic -> Rare)",
        "lever": "Greater Essence of Ruin"
      },
      {
        "kind": "pad_mods",
        "description": "Pad Prefixes to 2 disposable Prefixes so Suffix stays 100% safe",
        "padSide": "prefix",
        "padCount": 2
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #1 & force (7-9)% Attack Speed Suffix (Swift Alloy)",
        "lever": "Swift Alloy",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #2 & force +20% Max Quality (Essence of the Breach)",
        "lever": "Essence of the Breach",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "desecration_unveil",
        "description": "Unveil Kurgal (15-25)% Spell Damage on Full ES Prefix (100%)",
        "lever": "Preserved Collarbone",
        "omens": [
          "Omen of the Blackblooded",
          "Omen of Sinistral Necromancy"
        ],
        "targetMod": {
          "query": "Spell Damage while on Full Energy Shield",
          "source_pool": "desecrated"
        }
      }
    ],
    "notes": "100% deterministic 4-affix craft using cross-side Sinistral Crystallisation plus Kurgal 2-pool Prefix Desecration with 0% collateral risk."
  },
  {
    "recipeId": "focus_plus2_spell_transcendent_es",
    "name": "Tasalian Focus (ilvl 80): +2 All Spell Skills + (26-31)% Cast Speed + Extra Cold + ES%",
    "budgetTier": "low",
    "archetype": "Basic-Floor Skill Level Opener + Sovereign & Transcendent Alloys",
    "baseType": "Tasalian Focus",
    "ilvl": 80,
    "liveTradePriority": 12,
    "baseMarket": {
      "category": "armour.focus",
      "baseType": "Tasalian Focus",
      "rarity": "normal",
      "minIlvl": 80,
      "fallbackPriceEx": 10
    },
    "exitMarket": {
      "category": "armour.focus",
      "minEs": 240,
      "statFilters": [
        [
          "Level of all Spell Skills",
          2,
          null
        ],
        [
          "Cast Speed",
          25,
          null
        ]
      ],
      "fallbackPriceEx": 1950,
      "fallbackLiquidityCount": 22
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Roll +2 All Spell Skills (req_lvl=41 — use basic floor=1 orbs!)",
        "lever": "Orb of Transmutation",
        "secondaryLever": "Orb of Augmentation",
        "targetMod": "GlobalSpellGemsLevel2"
      },
      {
        "kind": "pad_mods",
        "description": "Upgrade Magic -> Rare & pad 2 disposable Prefixes",
        "padSide": "prefix",
        "padCount": 2
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #1 & force (26-31)% Cast Speed + Extra Cold Suffix",
        "lever": "Transcendent Alloy",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #2 & force (24-30)% Runic Ward Prefix",
        "lever": "Sovereign Alloy",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      }
    ],
    "notes": "Anti-trap: +2 All Spell Skills on Focus is req_lvl=41, so Greater/Perfect Transmutation (floor 55/70) has 0.0% hit probability! Basic orbs hit cleanly."
  },
  {
    "recipeId": "fractured_wand_plus6_mirror_tier",
    "name": "Galvanic Wand (ilvl 81): Fractured +5 Lightning + +1 All Spell + Cast Speed + Augment Effect",
    "budgetTier": "high",
    "archetype": "4-Mod Fracture Lock + Triple Alloy (Transcendent/Sovereign/Celestial)",
    "baseType": "Galvanic Wand",
    "ilvl": 81,
    "liveTradePriority": 13,
    "baseMarket": {
      "category": "weapon.wand",
      "baseType": "Galvanic Wand",
      "rarity": "normal",
      "minIlvl": 81,
      "fallbackPriceEx": 10
    },
    "exitMarket": {
      "category": "weapon.wand",
      "statFilters": [
        [
          "Level of all Lightning Spell Skills",
          5,
          null
        ],
        [
          "Level of all Spell Skills",
          1,
          null
        ],
        [
          "effect of Socketed Augment Items",
          20,
          null
        ]
      ],
      "fallbackPriceEx": 38000,
      "fallbackLiquidityCount": 8
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Roll +5 Lightning Spell Skills on ilvl 81 Galvanic Wand",
        "lever": "Perfect Orb of Transmutation",
        "secondaryLever": "Greater Orb of Augmentation",
        "targetMod": "GlobalLightningSpellGemsLevelWeapon5"
      },
      {
        "kind": "regal_step",
        "description": "Upgrade Magic -> Rare",
        "lever": "Regal Orb"
      },
      {
        "kind": "pad_mods",
        "description": "Slam Exalted Orb(s) to hit exact 1/4 Fracture threshold",
        "padCount": 1
      },
      {
        "kind": "fracture_lock",
        "description": "Lock +5 Lightning Spell Skills with Fracturing Orb (25.0%)",
        "targetMod": "GlobalLightningSpellGemsLevelWeapon5"
      },
      {
        "kind": "pad_mods",
        "description": "Ensure 3 disposable Prefixes for triple deterministic Alloys",
        "padSide": "prefix",
        "padCount": 3
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #1 & force (26-31)% Cast Speed + Extra Cold Suffix",
        "lever": "Transcendent Alloy",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #2 & force (20-30)% Socketed Augment Effect Suffix",
        "lever": "Sovereign Alloy",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "crystallisation_swap",
        "description": "Remove Prefix #3 & force +1 All Spell Skills + (142-188) Mana",
        "lever": "Celestial Alloy",
        "omens": [
          "Omen of Sinistral Crystallisation"
        ]
      },
      {
        "kind": "desecration_unveil",
        "description": "Unveil Amanamu (74-89)% Elemental Damage Prefix (100%)",
        "lever": "Preserved Jawbone",
        "omens": [
          "Omen of the Liege",
          "Omen of Sinistral Necromancy"
        ],
        "targetMod": {
          "query": "Elemental Damage",
          "source_pool": "desecrated"
        }
      }
    ],
    "notes": "Fracturing +5 Lightning unlocks all 3 Suffixes (+5 Lt, Transcendent Cast Speed, Sovereign 30% Augment Effect) plus +1 All Spell & Amanamu Ele Dmg."
  },
  {
    "recipeId": "verisium_runic_fork_proj_transform",
    "name": "Verisium Anvil: Runic Fork -> Runemastered Runic Fork (+2 Spell Projectiles)",
    "budgetTier": "low",
    "archetype": "Patch 0.5 Verisium Anvil 1-in-3 Base Implicit Transform",
    "baseType": "Runic Fork",
    "ilvl": 81,
    "liveTradePriority": 14,
    "baseMarket": {
      "category": "weapon.wand",
      "baseType": "Runic Fork",
      "rarity": "normal",
      "minIlvl": 81,
      "fallbackPriceEx": 15
    },
    "exitMarket": {
      "category": "weapon.wand",
      "baseType": "Runemastered Runic Fork",
      "fallbackPriceEx": 320,
      "fallbackLiquidityCount": 12
    },
    "stages": [
      {
        "kind": "runeforge_recipe",
        "description": "Transform Runic Fork + Liquid Verisium at Verisium Anvil (1/3)",
        "lever": "Liquid Verisium",
        "runeforgeSourceBase": "Runic Fork",
        "runeforgeVariantProb": 0.3333333333333333
      }
    ],
    "notes": "Verisium Anvil rolls uniformly across 3 Runemastered Runic Fork implicits; 1/3 hits (30-50)% chance for Spell Skills to fire 2 additional Projectiles."
  },
  {
    "recipeId": "expedition_tablet_verisium_roll",
    "name": "Expedition Tablet Rolling (Logbooks / Verisium / Rare Monsters)",
    "budgetTier": "low",
    "archetype": "0.5.5 Map Device Tablet Flipping & Juicing",
    "baseType": "Expedition Tablet",
    "ilvl": 82,
    "liveTradePriority": 6,
    "baseMarket": {
      "category": "map.tablet",
      "baseType": "Expedition Tablet",
      "rarity": "normal",
      "fallbackPriceEx": 8,
      "fallbackLiquidityCount": 200
    },
    "exitMarket": {
      "category": "map.tablet",
      "baseType": "Expedition Tablet",
      "rarity": "magic",
      "statFilters": [
        [
          "increased quantity of expedition logbooks",
          15,
          null
        ]
      ],
      "fallbackPriceEx": 180,
      "fallbackLiquidityCount": 60
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Transmute + Augment clean Expedition Tablet for Logbooks / Rarity",
        "lever": "Orb of Transmutation",
        "secondaryLever": "Orb of Augmentation",
        "targetMod": "Logbooks"
      }
    ],
    "notes": "High-velocity 0.5.5 hideout flip popularized on YouTube/Reddit: mass-roll Expedition Tablets for Logbook Quantity, Verisium, or Rare Monsters and slot directly into the Map Device (or sell bulk)."
  },
  {
    "recipeId": "sapphire_es_caster_jewel",
    "name": "ES + Spell / Crit Sapphire Jewel (Mid-Budget Jewel Flip)",
    "budgetTier": "mid",
    "archetype": "CI / Stormweaver / Blood Mage Jewel Slot",
    "baseType": "Sapphire",
    "ilvl": 82,
    "liveTradePriority": 7,
    "baseMarket": {
      "category": "jewel",
      "baseType": "Sapphire",
      "rarity": "normal",
      "fallbackPriceEx": 10,
      "fallbackLiquidityCount": 150
    },
    "exitMarket": {
      "category": "jewel",
      "baseType": "Sapphire",
      "rarity": "rare",
      "statFilters": [
        [
          "increased maximum energy shield",
          12,
          null
        ],
        [
          "increased spell damage",
          10,
          null
        ]
      ],
      "fallbackPriceEx": 450,
      "fallbackLiquidityCount": 45
    },
    "stages": [
      {
        "kind": "magic_opener",
        "description": "Transmute + Augment Sapphire targeting +% Maximum Energy Shield (Jewel mods require ilvl 1, so use base Transmute/Augment)",
        "lever": "Orb of Transmutation",
        "secondaryLever": "Orb of Augmentation",
        "targetMod": "Energy Shield"
      },
      {
        "kind": "regal_step",
        "description": "Regal Orb to Rare Sapphire",
        "lever": "Regal Orb"
      },
      {
        "kind": "targeted_slam",
        "description": "Exalted Orb slam for Spell Damage / Crit / Mana Recovery",
        "lever": "Exalted Orb",
        "targetMod": "Spell Damage"
      }
    ],
    "notes": "Sapphire jewels have a compact ES + Spell/Crit pool; hitting T1 ES + Spell Damage or Crit sells rapidly to CI Stormweaver, Chronomancer, and Blood Mage builds."
  },
  {
    "recipeId": "headhunter_chance_negative_ev_check",
    "name": "Chance Check: Heavy Belt + Orb of Chance -> Headhunter (Negative-EV Benchmark)",
    "budgetTier": "high",
    "archetype": "Chanceable T0 Unique Benchmark (Anti-Trap Verification)",
    "baseType": "Heavy Belt",
    "ilvl": 50,
    "liveTradePriority": 15,
    "baseMarket": {
      "category": "accessory.belt",
      "baseType": "Heavy Belt",
      "rarity": "normal",
      "fallbackPriceEx": 2
    },
    "exitMarket": {
      "category": "accessory.belt",
      "uniqueName": "Headhunter",
      "baseType": "Heavy Belt",
      "rarity": "unique",
      "economyQuery": "Headhunter",
      "fallbackPriceEx": 3895,
      "fallbackLiquidityCount": 1500
    },
    "stages": [
      {
        "kind": "chance_unique",
        "description": "Apply Orb of Chance to Normal Heavy Belt (T0 ~1/2000 odds)",
        "lever": "Orb of Chance",
        "fixedProbability": 0.0005
      }
    ],
    "notes": "Included to prove mathematically why chancing T0 Headhunter (~110 Div expected cost vs ~8.7 Div market buy) is a -92% ROI trap in Forbidden Rites."
  }
];
