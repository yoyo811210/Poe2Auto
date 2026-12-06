// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Static tables generated from poe2brain knowledge/mechanics.py, knowledge/meta_catalog.py and
// i18n/slang.py (Python literals converted 1:1; dict order and duplicate-key semantics kept).

export interface AscendancyProfile { summary?: string; archetypes?: string[]; boss_bonus?: number; map_bonus?: number }

export const FTS_STOPWORDS: ReadonlySet<string> = new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "was",
  "were",
  "be",
  "to",
  "of",
  "in",
  "on",
  "for",
  "with",
  "how",
  "does",
  "do",
  "what",
  "why",
  "can",
  "poe",
  "poe1",
  "poe2",
  "work",
  "works"
]);

export const SPELLING_SYNONYMS: Readonly<Record<string, string>> = {
  "armor": "armour",
  "armour": "armor",
  "defense": "defence",
  "defence": "defense",
  "defenses": "defences",
  "defences": "defenses",
  "homogenizing": "homogenising",
  "homogenising": "homogenizing",
  "homogenize": "homogenise",
  "homogenise": "homogenize",
  "crystallization": "crystallisation",
  "crystallisation": "crystallization",
  "catalyzing": "catalysing",
  "catalysing": "catalyzing",
  "scepter": "sceptre",
  "sceptre": "scepter",
  "scepters": "sceptres",
  "sceptres": "scepters",
  "jeweler": "jeweller",
  "jeweller": "jeweler",
  "jewelers": "jewellers",
  "jewellers": "jewelers",
  "color": "colour",
  "colour": "color"
};

export const TOPIC_ABBREVIATIONS: Readonly<Record<string, string>> = {
  "ci": "Chaos Inoculation",
  "eb": "Eldritch Battery",
  "mom": "Mind Over Matter",
  "aof": "Avatar of Fire",
  "es": "Energy Shield",
  "coc": "Cast on Critical meta energy",
  "6l": "uncut gems jewellers sockets",
  "6-link": "uncut gems jewellers sockets",
  "six-link": "uncut gems jewellers sockets"
};

export const MECHANIC_HINT_TERMS: ReadonlySet<string> = new Set([
  "cap",
  "formula",
  "convert",
  "conversion",
  "extra",
  "double",
  "dipping",
  "quality",
  "block",
  "deflect",
  "deflection",
  "evasion",
  "armour",
  "armor",
  "chaos",
  "bleed",
  "bleeding",
  "poison",
  "es",
  "grim",
  "feast",
  "support",
  "lineage",
  "spirit",
  "meta",
  "energy",
  "homogenising",
  "homogenizing",
  "recombinator",
  "recombinators",
  "recombination",
  "scour",
  "scouring",
  "alteration",
  "bench",
  "tier",
  "omen",
  "omens",
  "desecrate",
  "desecration",
  "revive",
  "revives",
  "waystone",
  "tablet",
  "tablets",
  "inoculation",
  "eldritch",
  "avatar",
  "glancing",
  "ignite",
  "flammability",
  "stun",
  "cull",
  "culling",
  "leech",
  "charm",
  "charms",
  "flask",
  "flasks",
  "sanctification",
  "whittling",
  "fracture",
  "fracturing",
  "rule",
  "mechanic",
  "mechanics",
  "trap",
  "bypass"
]);

export const CATEGORY_DOC_TYPE_ALIASES: Readonly<Record<string, string>> = {
  "mechanic": "mechanic_fact",
  "mechanics": "mechanic_fact",
  "mechanic_fact": "mechanic_fact",
  "mechanics_facts": "mechanic_fact",
  "rule": "mechanic_fact",
  "rules": "mechanic_fact",
  "keyword": "keyword",
  "keywords": "keyword",
  "gem": "gem",
  "gems": "gem",
  "unique": "unique",
  "uniques": "unique",
  "base": "base_item",
  "bases": "base_item",
  "base_item": "base_item",
  "base_items": "base_item",
  "augment": "augment",
  "augments": "augment",
  "socketable": "augment",
  "crafting_lever": "crafting_lever",
  "crafting_levers": "crafting_lever",
  "lever": "crafting_lever",
  "levers": "crafting_lever",
  "runeforge": "runeforge_recipe",
  "runeforging": "runeforge_recipe",
  "runeforge_recipe": "runeforge_recipe",
  "runeforge_recipes": "runeforge_recipe",
  "ascendancy": "ascendancy",
  "ascendancies": "ascendancy",
  "class": "class",
  "classes": "class"
};

/** lower-case PoE1 base name -> [item class, poe2db slug, note]. */
export const POE1_BASE_TRAP_MAP: Readonly<Record<string, readonly [string, string, string]>> = {
  "vaal regalia": [
    "Body Armour",
    "Body_Armours_int",
    "PoE1 Intelligence ES Body Armour"
  ],
  "widowsilk robe": [
    "Body Armour",
    "Body_Armours_int",
    "PoE1 Intelligence ES Body Armour"
  ],
  "regalia": [
    "Body Armour",
    "Body_Armours_int",
    "PoE1 Intelligence ES Body Armour"
  ],
  "astral plate": [
    "Body Armour",
    "Body_Armours_str",
    "PoE1 Strength Body Armour"
  ],
  "glorious plate": [
    "Body Armour",
    "Body_Armours_str",
    "PoE1 Strength Body Armour"
  ],
  "royal plate": [
    "Body Armour",
    "Body_Armours_str",
    "PoE1 Strength Body Armour"
  ],
  "assassin's garb": [
    "Body Armour",
    "Body_Armours_dex",
    "PoE1 Dexterity Body Armour"
  ],
  "zodiac leather": [
    "Body Armour",
    "Body_Armours_dex",
    "PoE1 Dexterity Body Armour"
  ],
  "sadist garb": [
    "Body Armour",
    "Body_Armours_dex_int",
    "PoE1 Dex/Int Body Armour"
  ],
  "carnal armour": [
    "Body Armour",
    "Body_Armours_dex_int",
    "PoE1 Dex/Int Body Armour"
  ],
  "necrotic armour": [
    "Body Armour",
    "Body_Armours_dex_int",
    "PoE1 Dex/Int Body Armour"
  ],
  "saintly chainmail": [
    "Body Armour",
    "Body_Armours_str_int",
    "PoE1 Str/Int Body Armour"
  ],
  "sacred chainmail": [
    "Body Armour",
    "Body_Armours_str_int",
    "PoE1 Str/Int Body Armour"
  ],
  "triumphant lamellar": [
    "Body Armour",
    "Body_Armours_str_dex",
    "PoE1 Str/Dex Body Armour"
  ],
  "full dragonscale": [
    "Body Armour",
    "Body_Armours_str_dex",
    "PoE1 Str/Dex Body Armour"
  ],
  "sacrificial garb": [
    "Body Armour",
    "Body_Armours_str_dex_int",
    "PoE1 Atziri Body Armour"
  ],
  "hubris circlet": [
    "Helmet",
    "Helmets_int",
    "PoE1 Intelligence ES Helmet"
  ],
  "lich's circlet": [
    "Helmet",
    "Helmets_int",
    "PoE1 Intelligence ES Helmet"
  ],
  "bone helmet": [
    "Helmet",
    "Helmets_str_int",
    "PoE1 Minion Helmet"
  ],
  "royal burgonet": [
    "Helmet",
    "Helmets_str",
    "PoE1 Strength Helmet"
  ],
  "eternal burgonet": [
    "Helmet",
    "Helmets_str",
    "PoE1 Strength Helmet"
  ],
  "lion pelt": [
    "Helmet",
    "Helmets_dex",
    "PoE1 Dexterity Helmet"
  ],
  "deicide mask": [
    "Helmet",
    "Helmets_dex_int",
    "PoE1 Dex/Int Helmet"
  ],
  "nightmare bascinet": [
    "Helmet",
    "Helmets_str_dex",
    "PoE1 Str/Dex Helmet"
  ],
  "sorcerer boots": [
    "Boots",
    "Boots_int",
    "PoE1 Intelligence ES Boots"
  ],
  "warlock boots": [
    "Boots",
    "Boots_int",
    "PoE1 Intelligence ES Boots"
  ],
  "titan greaves": [
    "Boots",
    "Boots_str",
    "PoE1 Strength Boots"
  ],
  "slink boots": [
    "Boots",
    "Boots_dex",
    "PoE1 Dexterity Boots"
  ],
  "two-toned boots": [
    "Boots",
    "Boots_str_int",
    "PoE1 Atlas Hybrid Boots"
  ],
  "fugitive boots": [
    "Boots",
    "Boots_dex_int",
    "PoE1 Atlas Boots"
  ],
  "sorcerer gloves": [
    "Gloves",
    "Gloves_int",
    "PoE1 Intelligence ES Gloves"
  ],
  "fingerless silk gloves": [
    "Gloves",
    "Gloves_int",
    "PoE1 Spell Damage Gloves"
  ],
  "apothecary's gloves": [
    "Gloves",
    "Gloves_str_int",
    "PoE1 Atlas Gloves"
  ],
  "spiked gloves": [
    "Gloves",
    "Gloves_str",
    "PoE1 Melee Damage Gloves"
  ],
  "titan gauntlets": [
    "Gloves",
    "Gloves_str",
    "PoE1 Strength Gloves"
  ],
  "gripped gloves": [
    "Gloves",
    "Gloves_dex",
    "PoE1 Projectile Gloves"
  ],
  "slink gloves": [
    "Gloves",
    "Gloves_dex",
    "PoE1 Dexterity Gloves"
  ],
  "titanium spirit shield": [
    "Focus",
    "Foci",
    "PoE1 Caster ES Offhand (Foci replace Spirit Shields in PoE2)"
  ],
  "harmonic spirit shield": [
    "Focus",
    "Foci",
    "PoE1 Caster ES Offhand (Foci replace Spirit Shields in PoE2)"
  ],
  "archon kite shield": [
    "Shield",
    "Shields_str_int",
    "PoE1 Hybrid Shield"
  ],
  "colossal tower shield": [
    "Shield",
    "Shields_str",
    "PoE1 Tower Shield"
  ],
  "stygian vise": [
    "Belt",
    "Belts",
    "PoE1 Abyss Socket Belt (Belts roll Charm slots in PoE2)"
  ],
  "crystal belt": [
    "Belt",
    "Belts",
    "PoE1 ES Belt"
  ],
  "leather belt": [
    "Belt",
    "Belts",
    "PoE1 Life Belt (see Rawhide Belt / Fine Belt in PoE2)"
  ],
  "vanguard belt": [
    "Belt",
    "Belts",
    "PoE1 Armour/Evasion Belt"
  ],
  "imbued wand": [
    "Wand",
    "Wands",
    "PoE1 Attack/Caster Wand (PoE2 Wands are pure caster bases)"
  ],
  "prophecy wand": [
    "Wand",
    "Wands",
    "PoE1 Caster Wand"
  ],
  "opal wand": [
    "Wand",
    "Wands",
    "PoE1 Caster Wand"
  ],
  "profane wand": [
    "Wand",
    "Wands",
    "PoE1 Cast Speed Wand"
  ],
  "convoking wand": [
    "Wand",
    "Wands",
    "PoE1 Minion Wand (Minion skills live on Sceptres in PoE2)"
  ],
  "tornado wand": [
    "Wand",
    "Wands",
    "PoE1 Wand"
  ],
  "spine bow": [
    "Bow",
    "Bows",
    "PoE1 Bow"
  ],
  "thicket bow": [
    "Bow",
    "Bows",
    "PoE1 Attack Speed Bow"
  ],
  "imperial bow": [
    "Bow",
    "Bows",
    "PoE1 Elemental Bow"
  ],
  "harbinger bow": [
    "Bow",
    "Bows",
    "PoE1 Crit Bow"
  ],
  "opal ring": [
    "Ring",
    "Rings",
    "PoE1 Elemental Ring"
  ],
  "vermilion ring": [
    "Ring",
    "Rings",
    "PoE1 Life Ring"
  ],
  "cerulean ring": [
    "Ring",
    "Rings",
    "PoE1 Mana Ring"
  ],
  "iolite ring": [
    "Ring",
    "Rings",
    "PoE1 Chaos Damage Ring"
  ],
  "bone ring": [
    "Ring",
    "Rings",
    "PoE1 Minion Ring"
  ],
  "marble amulet": [
    "Amulet",
    "Amulets",
    "PoE1 Life Regen Amulet"
  ],
  "blue pearl amulet": [
    "Amulet",
    "Amulets",
    "PoE1 Mana Regen Amulet"
  ],
  "onyx amulet": [
    "Amulet",
    "Amulets",
    "PoE1 All-Attributes Amulet (Stellar Amulet in PoE2)"
  ],
  "turquoise amulet": [
    "Amulet",
    "Amulets",
    "PoE1 Dex/Int Amulet"
  ],
  "citrine amulet": [
    "Amulet",
    "Amulets",
    "PoE1 Str/Dex Amulet"
  ],
  "agate amulet": [
    "Amulet",
    "Amulets",
    "PoE1 Str/Int Amulet"
  ],
  "broadhead arrow quiver": [
    "Quiver",
    "Quivers",
    "PoE1 Quiver"
  ],
  "feathered arrow quiver": [
    "Quiver",
    "Quivers",
    "PoE1 Quiver"
  ],
  "vile arrow quiver": [
    "Quiver",
    "Quivers",
    "PoE1 Quiver"
  ],
  "gemini claw": [
    "Claw",
    "Claws",
    "PoE1 Claw"
  ],
  "imperial claw": [
    "Claw",
    "Claws",
    "PoE1 Claw"
  ],
  "jewelled foil": [
    "One Hand Sword",
    "One_Hand_Swords",
    "PoE1 Thrusting Sword"
  ],
  "vaalin axe": [
    "Two Hand Axe",
    "Two_Hand_Axes",
    "PoE1 Axe"
  ],
  "vaal axe": [
    "Two Hand Axe",
    "Two_Hand_Axes",
    "PoE1 Two Hand Axe"
  ],
  "despot axe": [
    "Two Hand Axe",
    "Two_Hand_Axes",
    "PoE1 Two Hand Axe"
  ]
};

/** [noun, item class, poe2db slug], checked in order. */
export const BASE_NOUN_SLUG_HINTS: ReadonlyArray<readonly [string, string, string]> = [
  [
    "quarterstaff",
    "Warstaff",
    "Quarterstaves"
  ],
  [
    "warstaff",
    "Warstaff",
    "Quarterstaves"
  ],
  [
    "crossbow",
    "Crossbow",
    "Crossbows"
  ],
  [
    "greathammer",
    "Two Hand Mace",
    "Two_Hand_Maces"
  ],
  [
    "greatclub",
    "Two Hand Mace",
    "Two_Hand_Maces"
  ],
  [
    "maul",
    "Two Hand Mace",
    "Two_Hand_Maces"
  ],
  [
    "sledge",
    "Two Hand Mace",
    "Two_Hand_Maces"
  ],
  [
    "hammer",
    "One Hand Mace",
    "One_Hand_Maces"
  ],
  [
    "mace",
    "One Hand Mace",
    "One_Hand_Maces"
  ],
  [
    "club",
    "One Hand Mace",
    "One_Hand_Maces"
  ],
  [
    "sceptre",
    "Sceptre",
    "Sceptres"
  ],
  [
    "scepter",
    "Sceptre",
    "Sceptres"
  ],
  [
    "talisman",
    "Talisman",
    "Talismans"
  ],
  [
    "spear",
    "Spear",
    "Spears"
  ],
  [
    "flail",
    "Flail",
    "Flails"
  ],
  [
    "wand",
    "Wand",
    "Wands"
  ],
  [
    "staff",
    "Staff",
    "Staves"
  ],
  [
    "bow",
    "Bow",
    "Bows"
  ],
  [
    "quiver",
    "Quiver",
    "Quivers"
  ],
  [
    "focus",
    "Focus",
    "Foci"
  ],
  [
    "buckler",
    "Buckler",
    "Bucklers"
  ],
  [
    "targe",
    "Shield",
    "Shields_str_dex"
  ],
  [
    "crest shield",
    "Shield",
    "Shields_str_int"
  ],
  [
    "tower shield",
    "Shield",
    "Shields_str"
  ],
  [
    "shield",
    "Shield",
    "Shields_str"
  ],
  [
    "raiment",
    "Body Armour",
    "Body_Armours_int"
  ],
  [
    "robe",
    "Body Armour",
    "Body_Armours_int"
  ],
  [
    "regalia",
    "Body Armour",
    "Body_Armours_int"
  ],
  [
    "cuirass",
    "Body Armour",
    "Body_Armours_str"
  ],
  [
    "plate",
    "Body Armour",
    "Body_Armours_str"
  ],
  [
    "coat",
    "Body Armour",
    "Body_Armours_dex"
  ],
  [
    "jacket",
    "Body Armour",
    "Body_Armours_dex"
  ],
  [
    "vest",
    "Body Armour",
    "Body_Armours_dex"
  ],
  [
    "garb",
    "Body Armour",
    "Body_Armours_dex_int"
  ],
  [
    "mantle",
    "Body Armour",
    "Body_Armours_str_int"
  ],
  [
    "chainmail",
    "Body Armour",
    "Body_Armours_str_int"
  ],
  [
    "mail",
    "Body Armour",
    "Body_Armours_str_dex"
  ],
  [
    "tiara",
    "Helmet",
    "Helmets_int"
  ],
  [
    "circlet",
    "Helmet",
    "Helmets_int"
  ],
  [
    "crown",
    "Helmet",
    "Helmets_str_int"
  ],
  [
    "mask",
    "Helmet",
    "Helmets_dex_int"
  ],
  [
    "cap",
    "Helmet",
    "Helmets_dex"
  ],
  [
    "helm",
    "Helmet",
    "Helmets_str"
  ],
  [
    "helmet",
    "Helmet",
    "Helmets_str"
  ],
  [
    "sandals",
    "Boots",
    "Boots_int"
  ],
  [
    "leggings",
    "Boots",
    "Boots_str_int"
  ],
  [
    "shoes",
    "Boots",
    "Boots_dex_int"
  ],
  [
    "sabatons",
    "Boots",
    "Boots_str_dex"
  ],
  [
    "greaves",
    "Boots",
    "Boots_str"
  ],
  [
    "boots",
    "Boots",
    "Boots_dex"
  ],
  [
    "cuffs",
    "Gloves",
    "Gloves_str_int"
  ],
  [
    "wraps",
    "Gloves",
    "Gloves_dex_int"
  ],
  [
    "bracers",
    "Gloves",
    "Gloves_dex"
  ],
  [
    "gauntlets",
    "Gloves",
    "Gloves_str"
  ],
  [
    "mitts",
    "Gloves",
    "Gloves_str"
  ],
  [
    "gloves",
    "Gloves",
    "Gloves_int"
  ],
  [
    "amulet",
    "Amulet",
    "Amulets"
  ],
  [
    "ring",
    "Ring",
    "Rings"
  ],
  [
    "signet",
    "Ring",
    "Rings"
  ],
  [
    "belt",
    "Belt",
    "Belts"
  ],
  [
    "vise",
    "Belt",
    "Belts"
  ],
  [
    "jewel",
    "Jewel",
    "Ruby"
  ],
  [
    "tablet",
    "TowerAugmentation",
    "Breach_Tablet"
  ]
];

export const GEM_GENERIC_TAGS: ReadonlySet<string> = new Set([
  "grants_active_skill",
  "support",
  "lineage",
  "strength",
  "dexterity",
  "intelligence",
  "buff",
  "persistent",
  "conditional"
]);

export const POB_UNIQUE_META_PREFIXES: readonly string[] = [
  "Has Alt Variant",
  "Selected Variant",
  "Selected Alt Variant",
  "Allow Duplicate Variants",
  "League:",
  "Source:",
  "LevelReq:",
  "Implicits:"
];

export const POE1_OR_UNRELEASED_TRAP_CLASSES: Readonly<Record<string, string>> = {
  "scion": "Scion does not exist in Path of Exile 2.",
  "ascendant": "Ascendant (Scion) does not exist in Path of Exile 2.",
  "marauder": "Marauder is a PoE1 class; check Warrior (Titan / Warbringer / Smith of Kitava) or Druid in PoE2 0.5.5.",
  "juggernaut": "Juggernaut is a PoE1 Marauder ascendancy; check Warrior (Titan / Smith of Kitava / Warbringer) in PoE2 0.5.5.",
  "berserker": "Berserker is a PoE1 Marauder ascendancy; check Warrior or Shaman (Rage scaling) in PoE2 0.5.5.",
  "chieftain": "Chieftain is a PoE1 Marauder ascendancy; check Smith of Kitava or Warbringer in PoE2 0.5.5.",
  "templar": "Templar is not in PoE2 0.5.5; check Druid (Oracle / Shaman) or Monk (Invoker) instead.",
  "inquisitor": "Inquisitor is a PoE1 Templar ascendancy; check Monk Invoker ('Sunder my Enemies...') or Oracle ('Forced Outcome') in PoE2 0.5.5.",
  "hierophant": "Hierophant is a PoE1 Templar ascendancy; check Sorceress (Stormweaver / Disciple of Varashta) or Druid (Oracle) in PoE2 0.5.5.",
  "guardian": "Guardian is a PoE1 Templar ascendancy; check Mercenary Tactician or Sorceress Disciple of Varashta in PoE2 0.5.5.",
  "shadow": "Shadow is not playable in PoE2 Patch 0.5.5 (scheduled for Version 1.0); check Monk (Martial Artist / Invoker / Acolyte of Chayula) or Huntress.",
  "assassin": "Assassin (Shadow) is not in PoE2 0.5.5; check Blood Mage ('Sunder the Flesh'), Oracle ('Forced Outcome'), or Amazon ('Critical Strike').",
  "trickster": "Trickster (Shadow) is not in PoE2 0.5.5; check Monk Invoker / Martial Artist or Sorceress Disciple of Varashta.",
  "saboteur": "Saboteur (Shadow) is not in PoE2 0.5.5.",
  "duelist": "Duelist is not playable in PoE2 Patch 0.5.5 (scheduled for Version 1.0); check Mercenary (Gemling Legionnaire / Witchhunter / Tactician) or Huntress.",
  "slayer": "Slayer (Duelist) is not in PoE2 0.5.5; check Amazon ('Mystic Harvest') or Witchhunter ('Pitiless Killer' / 'Judge, Jury, and Executioner').",
  "gladiator": "Gladiator (Duelist) is not in PoE2 0.5.5; check Warbringer ('Turtle Charm' / 'Renly's Training').",
  "champion": "Champion (Duelist) is not in PoE2 0.5.5; check Mercenary Tactician ('Polish That Gear' / 'Whoever Pays Best').",
  "necromancer": "Necromancer is a PoE1 Witch ascendancy; check Witch (Infernalist / Lich / Abyssal Lich) or Sorceress (Disciple of Varashta) in PoE2 0.5.5.",
  "elementalist": "Elementalist is a PoE1 Witch ascendancy; check Sorceress Stormweaver or Druid Shaman in PoE2 0.5.5.",
  "occultist": "Occultist is a PoE1 Witch ascendancy; check Witch Lich / Abyssal Lich ('Incessant Cacophony' / 'Rupture the Soul') in PoE2 0.5.5.",
  "raider": "Raider is a PoE1 Ranger ascendancy; check Ranger Deadeye / Pathfinder or Huntress Amazon in PoE2 0.5.5.",
  "warden": "Warden is a PoE1 Ranger ascendancy; check Ranger Deadeye / Pathfinder or Huntress Amazon / Spirit Walker in PoE2 0.5.5."
};

export const ASCENDANCY_SHORTHAND_ALIASES: Readonly<Record<string, string>> = {
  "gemling": "Gemling Legionnaire",
  "legionnaire": "Gemling Legionnaire",
  "varashta": "Disciple of Varashta",
  "disciple": "Disciple of Varashta",
  "djinn": "Disciple of Varashta",
  "martial": "Martial Artist",
  "martialartist": "Martial Artist",
  "stonefist": "Martial Artist",
  "spiritwalker": "Spirit Walker",
  "walker": "Spirit Walker",
  "smith": "Smith of Kitava",
  "kitava": "Smith of Kitava",
  "chayula": "Acolyte of Chayula",
  "acolyte": "Acolyte of Chayula",
  "abyssallich": "Abyssal Lich",
  "abysslich": "Abyssal Lich",
  "bloodmage": "Blood Mage",
  "sanguimancer": "Blood Mage",
  "chrono": "Chronomancer",
  "storm": "Stormweaver",
  "witchhunter": "Witchhunter"
};

export const ASCENDANCY_PROFILES: Readonly<Record<string, AscendancyProfile>> = {
  "Gemling Legionnaire": {
    "summary": "Universal attribute/gem-quality/max-resist hyper-scaler (Adaptive Capability, Thaumaturgical Infusion, Implanted Gems, Enhanced Effectiveness).",
    "archetypes": [
      "Elemental Crit Spear / Quarterstaff (Rakiata's Flow + Dialla's Desire)",
      "Twister / Spark Cast-on-Crit Projectile Stacker",
      "Attribute & Life/Mana Stacker (Enhanced Effectiveness)"
    ],
    "boss_bonus": 9.8,
    "map_bonus": 9.7
  },
  "Martial Artist": {
    "summary": "Combo & Hollow-Form Monk unlocking +5 tattooed Rune sockets (Runic Meridians) and Fists of Stone glove transformation (Way of the Stonefist).",
    "archetypes": [
      "Whirling Assault + Falling Thunder Combo Burst",
      "Tempest Flurry / Storm Wave Quarterstaff (Runic Meridians)",
      "Hollow Form Unarmed Technique"
    ],
    "boss_bonus": 9.5,
    "map_bonus": 9.4
  },
  "Disciple of Varashta": {
    "summary": "Invulnerable elemental Djinn commander (Ruzhan / Navira / Kelari) with elite ES-to-Armour, faster ES recharge, and 100% Elemental-from-Mana.",
    "archetypes": [
      "Ruzhan / Navira / Kelari Elemental Djinn Caster",
      "High-ES Sacred Rituals + Varashta's Intuition Tank Caster",
      "Staff + Focus Instruments of Power Hybrid"
    ],
    "boss_bonus": 9.1,
    "map_bonus": 9
  },
  "Oracle": {
    "summary": "Foresight Druid with Inevitable Critical Hits (Forced Outcome), Unlucky enemy damage/crits (The Lesser Harm), and radius keystone allocation.",
    "archetypes": [
      "Forced Outcome Cast-on-Crit Comet / Spark",
      "Entwined Realities Keystone-Jump Caster",
      "Unnamed Heartwood Spell/Attack Totems"
    ],
    "boss_bonus": 9.3,
    "map_bonus": 9.1
  },
  "Spirit Walker": {
    "summary": "Azmerian spirit-channeling Huntress (Vivid Stampede, Primal Bounty, Wild Protector) with Unique Beast capture and 60% weapon-damage companion scaling.",
    "archetypes": [
      "Vivid Stampede / Primal Bounty Projectile Huntress",
      "The Natural Order Unique Tamed Beast + Catha's Balance",
      "Azmeri Idol Reservation & Companion Stacker"
    ],
    "boss_bonus": 8.8,
    "map_bonus": 9.5
  },
  "Deadeye": {
    "summary": "High-velocity projectile specialist with Tailwind (Gathering Winds), +1 Projectile (Endless Munitions), Frenzy doubling, and Mirage Deadeye.",
    "archetypes": [
      "Lightning Arrow /Lightning Rod Bow Mapper",
      "Frenzy-Stacked Projectile Clearer",
      "Crossbow / Spear Far Shot Zoom"
    ],
    "boss_bonus": 8.2,
    "map_bonus": 9.6
  },
  "Infernalist": {
    "summary": "Demonflame, Hellhound DR pet, Beidat Life-reservation conversions (+Spirit/+ES/+Mana), and all-damage Ignite scaling.",
    "archetypes": [
      "Beidat's Will High-Spirit Minion Army",
      "Demon Form Uncapped Demonflame Caster",
      "Pyromantic Pact / Grinning Immolation Crit Caster"
    ],
    "boss_bonus": 8.6,
    "map_bonus": 8.5
  },
  "Stormweaver": {
    "summary": "Arcane Surge / MoM elemental caster with double Shocks (Strike Twice), double Chills (Heavy Snows), and +2 Elemental Skill Limits.",
    "archetypes": [
      "Archmage Spark / Orb of Storms MoM Caster",
      "Double-Shock / Double-Chill Elemental Storm Crit",
      "Elemental Infusion Remnant Caster"
    ],
    "boss_bonus": 8.5,
    "map_bonus": 8.9
  },
  "Titan": {
    "summary": "50% increased Small Passive effect (Hulking Form), +15% more Life, 50% more Body Armour, Crushing Blows, and Slam Aftershocks.",
    "archetypes": [
      "Hammer of the Gods / Stampede Aftershock Slammer",
      "Hulking Form Small-Passive Stacker",
      "Giant's Blood Dual-2H Mace / Armour Tank"
    ],
    "boss_bonus": 8.7,
    "map_bonus": 8.1
  },
  "Lich": {
    "summary": "Chaos/ES powerhouse with Eternal Life (Life cannot change while ES > 0), Crystalline Phylactery (100% jewel effect), +1 Curse, and 30% more spell damage.",
    "archetypes": [
      "Eternal Life Low-Life / Damage-Bypass Mitigation Tank",
      "Hexblast / Essence Drain + Contagion Chaos Explosion",
      "Unholy Might Minion / Spell Hybrid"
    ],
    "boss_bonus": 8.5,
    "map_bonus": 8.6
  },
  "Blood Mage": {
    "summary": "15% base Spell Crit (Sunder the Flesh), Life-per-ES Body Armour (Crimson Power), Crit Bonus per Life (Gore Spike), and 20% Spell Life Leech.",
    "archetypes": [
      "15% Base Spell Crit Rathpith Globe / Gore Spike Nuke",
      "Elemental Aggravated Bleed Caster (Blood Barbs)",
      "Progenesis-style Grasping Wounds Life Tank"
    ],
    "boss_bonus": 9,
    "map_bonus": 8.2
  },
  "Smith of Kitava": {
    "summary": "Customizes Normal Body Armour with bespoke notables (+Max All Res via Forged in Flame, Crit Immunity, Unaffected by Damaging Ailments, +Spirit%).",
    "archetypes": [
      "90% Max All-Res Forged in Flame Hardcore Tank",
      "Manifest Weapon / Temper Weapon Melee",
      "Fire Spell on Hit Melee Trigger"
    ],
    "boss_bonus": 8.3,
    "map_bonus": 7.9
  },
  "Chronomancer": {
    "summary": "Time Freeze boss lockdown, Temporal Rift instant rewind, 30% deferred hit mitigation (Phased Form), cooldown reset, and 20% AoE slow.",
    "archetypes": [
      "Time Freeze + Hammer/Comet Cooldown Reset Bosser",
      "Phased Form + Recoup Immortal Tank",
      "Temporal Rift HC Support / Control Caster"
    ],
    "boss_bonus": 8.6,
    "map_bonus": 7.8
  },
  "Invoker": {
    "summary": "Elemental Crit Monk ignoring enemy elemental resistances on crit, Spirit from Body Armour ES/Evasion, and 35% more Meta-Gem Energy.",
    "archetypes": [
      "Ice Strike / Tempest Flurry Crit Monk",
      "Cast-on-Crit / Cast-on-Freeze Meta-Gem Trigger",
      "Unbound Avatar Pinnacle Burst"
    ],
    "boss_bonus": 8.5,
    "map_bonus": 8.6
  },
  "Amazon": {
    "summary": "Converts excess Accuracy into base Crit Chance, adds 25% of weapon Accuracy as flat Phys, leeches Life from Elemental damage, and deals 50% more vs Open Weakness.",
    "archetypes": [
      "Accuracy-Stacking Crit Spear / Bow",
      "Elemental Surge Charge Consumer",
      "Predatory Instinct Pinnacle Bosser"
    ],
    "boss_bonus": 8.6,
    "map_bonus": 8.5
  },
  "Ritualist": {
    "summary": "+1 Ring Slot (Unfurled Finger) and 25% increased Ring/Amulet bonuses (Mystic Attunement), +1 Charm Slot, and Ritual Sacrifice.",
    "archetypes": [
      "3-Ring + Mystic Attunement Jewellery Attribute/Rarity Stacker",
      "4-Charm Mind Phylacteries Utility Build",
      "Blood Boil Clearer"
    ],
    "boss_bonus": 8.2,
    "map_bonus": 8.6
  },
  "Shaman": {
    "summary": "Unlocks Bonded modifiers on Runes/Idols (Wisdom of the Maji), +40 Spirit per empty Charm slot, Rage-to-Spell more damage, and elemental Adaptation.",
    "archetypes": [
      "Wisdom of the Maji Bonded Rune/Idol Stacker",
      "Rage-Stacking Apocalypse Spell Druid",
      "Reactive Growth Elemental Tank"
    ],
    "boss_bonus": 8.2,
    "map_bonus": 8.2
  },
  "Tactician": {
    "summary": "50% less Spirit reservation on persistent buffs, +1 Attack-synced Totem with 30% more speed, Projectile Pin, and unlimited Banners.",
    "archetypes": [
      "50% Buff Reservation Aura/Herald Stacker",
      "Siege Ballista / Artillery Totem Mercenary",
      "Pin-Lock Projectile Control"
    ],
    "boss_bonus": 8.1,
    "map_bonus": 8.2
  },
  "Witchhunter": {
    "summary": "100 Weapon-Set Passive Points, Culling + Decimating Strike, Concentration up to 40% more damage, Sorcery Ward, and 100% Life corpse explosions.",
    "archetypes": [
      "Dual-Tree 100-Point Weapon-Swap Specialist",
      "Zealous Inquisition Mapping Blaster",
      "Concentration-Break Boss Hunter"
    ],
    "boss_bonus": 8.1,
    "map_bonus": 8.5
  },
  "Pathfinder": {
    "summary": "Doubles max Poison stacks, immune to Slows, 50% Evasion to Elemental DR, non-queuing Enduring Life Flasks, and Concoctions.",
    "archetypes": [
      "Double-Stack Poison Bow / Concoction",
      "Sustainable Practices Evasion + Elemental DR Tank",
      "Traveller's Wisdom Attribute-Node Flex"
    ],
    "boss_bonus": 8,
    "map_bonus": 8.3
  },
  "Warbringer": {
    "summary": "75% max Block Turtle Charm, negative Armour Break (Imploding Impacts), zero-cooldown Warcry corpse explosions, and Jade Encase.",
    "archetypes": [
      "75% Block Turtle Charm + Svalinn Tank",
      "Zero-Cooldown Corrupting Cry / Warcry Exploder",
      "Negative Armour-Break Totem/Melee Bosser"
    ],
    "boss_bonus": 8.1,
    "map_bonus": 8
  },
  "Acolyte of Chayula": {
    "summary": "Doubles Chaos Resistance (+10% max Chaos Res = 85%), Chaos Leech, Volatility, Into the Breach remnants, or Spirit-for-Darkness swap.",
    "archetypes": [
      "85% Chaos Res + Chaos Leech Quarterstaff/Bow",
      "Into the Breach Purple Flame Stacker",
      "Archon of Chayula Chaos Hybrid"
    ],
    "boss_bonus": 7.7,
    "map_bonus": 7.8
  },
  "Abyssal Lich": {
    "summary": "Abyss-inflected Lich variant replacing Unholy Might/Power-Charge nodes with Umbral Souls, Steward of Kulemak, and self-targeted Culling Offerings.",
    "archetypes": [
      "Umbral Well Soul-Stacking Caster",
      "Steward of Kulemak Power-Charge Apparitions",
      "Self-Offering Eternal Life Witch"
    ],
    "boss_bonus": 8,
    "map_bonus": 8
  }
};

/** Curated PoE2 player slang (Simplified + some Traditional) -> English, in source order. */
export const ZH_TO_EN_ALIAS_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["风暴编织者","Stormweaver"],
  ["風暴編織者","Stormweaver"],
  ["塑时术师","Chronomancer"],
  ["时空术士","Chronomancer"],
  ["時空術士","Chronomancer"],
  ["瓦拉煞的门徒","Disciple of Varashta"],
  ["瓦拉什塔信徒","Disciple of Varashta"],
  ["瓦拉什塔門徒","Disciple of Varashta"],
  ["瓦拉什塔门徒","Disciple of Varashta"],
  ["古灵使徒斗士","Gemling Legionnaire"],
  ["古灵使徒","Gemling Legionnaire"],
  ["古灵军团","Gemling Legionnaire"],
  ["古灵","Gemling Legionnaire"],
  ["古靈","Gemling Legionnaire"],
  ["宝石军团","Gemling Legionnaire"],
  ["寶石軍團","Gemling Legionnaire"],
  ["宝石兵团","Gemling Legionnaire"],
  ["宝石军团兵","Gemling Legionnaire"],
  ["猎巫人","Witchhunter"],
  ["獵巫人","Witchhunter"],
  ["战术家","Tactician"],
  ["戰術家","Tactician"],
  ["武圣","Martial Artist"],
  ["武聖","Martial Artist"],
  ["武术家","Martial Artist"],
  ["武術家","Martial Artist"],
  ["祈求者","Invoker"],
  ["祈求師","Invoker"],
  ["白僧","Invoker"],
  ["夏乌拉追随者","Acolyte of Chayula"],
  ["夏乌拉侍僧","Acolyte of Chayula"],
  ["夏烏拉侍僧","Acolyte of Chayula"],
  ["夏乌拉门徒","Acolyte of Chayula"],
  ["黑僧","Acolyte of Chayula"],
  ["驱炎使","Infernalist"],
  ["狱火师","Infernalist"],
  ["獄火師","Infernalist"],
  ["炼狱师","Infernalist"],
  ["命源法师","Blood Mage"],
  ["血法师","Blood Mage"],
  ["血法師","Blood Mage"],
  ["血法","Blood Mage"],
  ["深渊巫妖","Abyssal Lich"],
  ["深淵巫妖","Abyssal Lich"],
  ["巫妖","Lich"],
  ["锐眼","Deadeye"],
  ["銳眼","Deadeye"],
  ["追猎者","Pathfinder"],
  ["追獵者","Pathfinder"],
  ["追猎","Pathfinder"],
  ["亚马逊","Amazon"],
  ["亞馬遜","Amazon"],
  ["灵行者","Spirit Walker"],
  ["靈行者","Spirit Walker"],
  ["灵魂行者","Spirit Walker"],
  ["靈魂行者","Spirit Walker"],
  ["仪祭师","Ritualist"],
  ["仪式行者","Ritualist"],
  ["仪式师","Ritualist"],
  ["儀式師","Ritualist"],
  ["泰坦","Titan"],
  ["战争使者","Warbringer"],
  ["戰爭使者","Warbringer"],
  ["奇塔弗匠师","Smith of Kitava"],
  ["奇塔弗铁匠","Smith of Kitava"],
  ["奇塔弗鐵匠","Smith of Kitava"],
  ["神谕者","Oracle"],
  ["先知","Oracle"],
  ["神谕","Oracle"],
  ["神諭","Oracle"],
  ["萨满","Shaman"],
  ["薩滿","Shaman"],
  ["女巫","Witch"],
  ["魔巫","Sorceress"],
  ["魔法师","Sorceress"],
  ["魔法師","Sorceress"],
  ["术士","Sorceress"],
  ["游侠","Ranger"],
  ["遊俠","Ranger"],
  ["女猎手","Huntress"],
  ["女獵手","Huntress"],
  ["战士","Warrior"],
  ["戰士","Warrior"],
  ["雇佣兵","Mercenary"],
  ["佣兵","Mercenary"],
  ["傭兵","Mercenary"],
  ["行者","Monk"],
  ["武僧","Monk"],
  ["德鲁伊","Druid"],
  ["德魯伊","Druid"],
  ["圣堂武僧","Templar"],
  ["聖堂武僧","Templar"],
  ["野蛮人","Marauder"],
  ["野蠻人","Marauder"],
  ["暗影刺客","Shadow"],
  ["决斗者","Duelist"],
  ["決鬥者","Duelist"],
  ["贵族","Scion"],
  ["貴族","Scion"],
  ["混沌免疫","Chaos Inoculation"],
  ["异能魔力","Eldritch Battery"],
  ["異能魔力","Eldritch Battery"],
  ["心灵升华","Mind Over Matter"],
  ["心靈昇華","Mind Over Matter"],
  ["苦痛灵曲","Pain Attunement"],
  ["苦痛靈曲","Pain Attunement"],
  ["巨人之血","Giant's Blood"],
  ["荣耀","Glory"],
  ["榮耀","Glory"],
  ["远古增幅","ancient augment"],
  ["遠古增幅","ancient augment"],
  ["远古增幅器","ancient augment"],
  ["遠古增幅器","ancient augment"],
  ["石拳","Fists of Stone"],
  ["雕琢威严","Carved Majesty"],
  ["雕琢威严雕像","Carved Majesty"],
  ["雕琢诡诈","Carved Cunning"],
  ["雕琢顽强","Carved Tenacity"],
  ["雕琢恶作剧","Carved Mischief"],
  ["能量护盾","Energy Shield"],
  ["能量護盾","Energy Shield"],
  ["护盾","Energy Shield"],
  ["護盾","Energy Shield"],
  ["精魂","Spirit"],
  ["精魄","Spirit"],
  ["武器套装","Weapon Set"],
  ["武器套裝","Weapon Set"],
  ["涂油","Anoint"],
  ["塗油","Anoint"],
  ["偏斜","Deflection"],
  ["格挡","Block"],
  ["格擋","Block"],
  ["护甲","Armour"],
  ["護甲","Armour"],
  ["闪避","Evasion"],
  ["閃避","Evasion"],
  ["感电","Shock"],
  ["感電","Shock"],
  ["冰缓","Chill"],
  ["冰緩","Chill"],
  ["冰冻","Freeze"],
  ["冰凍","Freeze"],
  ["点燃","Ignite"],
  ["點燃","Ignite"],
  ["流血","Bleed"],
  ["中毒","Poison"],
  ["暴击","Critical"],
  ["暴擊","Critical"],
  ["穿透","Penetration"],
  ["抗性","Resistance"],
  ["拉基亚塔的流光","Rakiata's Flow"],
  ["拉基亞塔的流光","Rakiata's Flow"],
  ["可控蜕变","Controlled Metamorphosis"],
  ["可控蛻變","Controlled Metamorphosis"],
  ["抗衡黑暗","Against the Darkness"],
  ["力抗黑暗","Against the Darkness"],
  ["深渊之暗","Against the Darkness"],
  ["无中生有","From Nothing"],
  ["無中生有","From Nothing"],
  ["妄想症","Megalomaniac"],
  ["信仰棱镜","Prism of Belief"],
  ["信仰稜鏡","Prism of Belief"],
  ["英雄悲剧","Heroic Tragedy"],
  ["英雄悲劇","Heroic Tragedy"],
  ["时空衣","Temporalis"],
  ["時空衣","Temporalis"],
  ["卡兰德之触","Kalandra's Touch"],
  ["卡蘭德之觸","Kalandra's Touch"],
  ["莫里奥","Morior Invictus"],
  ["莫里奧","Morior Invictus"],
  ["不败亡者","Morior Invictus"],
  ["华服","Morior Invictus"],
  ["斯瓦林","Svalinn"],
  ["丝袜林","Svalinn"],
  ["阿兹里的威权","Atziri's Rule"],
  ["镜子杖","Atziri's Rule"],
  ["三条龙","The Three Dragons"],
  ["三龙头","The Three Dragons"],
  ["寡妇雹","Widowhail"],
  ["寡妇弓","Widowhail"],
  ["猎首","Headhunter"],
  ["獵首","Headhunter"],
  ["法师之血","Mageblood"],
  ["法血","Mageblood"],
  ["魔血","Mageblood"],
  ["浮华","The Adorned"],
  ["拉维安加之灵","Lavianga's Spirits"],
  ["落刃时刻","The Fall of the Axe"],
  ["鹰隼雕像","Hawk Idol"],
  ["黑豹雕像","Panther Idol"],
  ["白鼬雕像","Stoat Idol"],
  ["暴击施放","Cast on Critical"],
  ["暴击时施放","Cast on Critical"],
  ["暴擊時施放","Cast on Critical"],
  ["元素异常状态时施放","Cast on Elemental Ailment"],
  ["法术图腾","Spell Totem"],
  ["大法师","Archmage"],
  ["大法師","Archmage"],
  ["永恒狂怒","Eternal Rage"],
  ["盛怒","Berserk"],
  ["魔力残片","Mana Remnants"],
  ["魔力殘片","Mana Remnants"],
  ["冰凇","Verglas"],
  ["雨凇","Verglas"],
  ["达拉的渴望","Dialla's Desire"],
  ["折射之镜","Mirror of Refraction"],
  ["崩雷鸣","Falling Thunder"],
  ["霹雳闪","Falling Thunder"],
  ["旋风","Twister"],
  ["回旋挥斩","Whirling Slash"],
  ["回旋斩","Whirling Slash"],
  ["寒冰弹","Frostbolt"],
  ["冰墙","Frost Wall"],
  ["冰霜射击","Ice Shot"],
  ["冰射","Ice Shot"],
  ["风暴呼唤箭矢","Stormcaller Arrow"],
  ["唤雷箭","Stormcaller Arrow"],
  ["烈焰爆破","Flameblast"],
  ["尖刺战吼","Earthshatter"],
  ["阴森之柱","Grim Pillars"],
  ["恐怖之柱","Grim Pillars"],
  ["攻城炮台","Artillery Ballista"],
  ["迫击炮","Artillery Ballista"],
  ["闪电箭","Lightning Arrow"],
  ["閃電箭","Lightning Arrow"],
  ["电球","Spark"],
  ["電球","Spark"],
  ["火花","Spark"],
  ["彗星","Comet"],
  ["电弧","Arc"],
  ["電弧","Arc"],
  ["冰霜炸弹","Frost Bomb"],
  ["冰霜炸彈","Frost Bomb"],
  ["幽灵舞步","Ghost Dance"],
  ["鬼舞","Ghost Dance"],
  ["神圣石","Divine Orb"],
  ["神聖石","Divine Orb"],
  ["崇高石","Exalted Orb"],
  ["混沌石","Chaos Orb"],
  ["机会石","Orb of Chance"],
  ["機會石","Orb of Chance"],
  ["富豪石","Regal Orb"],
  ["瓦尔宝珠","Vaal Orb"],
  ["瓦爾寶珠","Vaal Orb"],
  ["破裂石","Fracturing Orb"],
  ["破裂宝珠","Fracturing Orb"],
  ["破裂寶珠","Fracturing Orb"],
  ["分裂石","Fracturing Orb"],
  ["剥离石","Orb of Annulment"],
  ["剝離石","Orb of Annulment"],
  ["完美精华","Perfect Essence"],
  ["完美精華","Perfect Essence"],
  ["预兆","Omen"],
  ["預兆","Omen"],
  ["同质化","Homogenising"],
  ["同質化","Homogenising"],
  ["重铸","Recombinator"],
  ["重鑄","Recombinator"],
  ["亵渎","Desecration"],
  ["褻瀆","Desecration"],
  ["引路石","Waystone"],
  ["先驱石板","Precursor Tablet"],
  ["先驅石板","Precursor Tablet"],
  ["裂隙碑牌","Breach Tablet"],
  ["炸坟碑牌","Expedition Tablet"],
  ["祭坛碑牌","Ritual Tablet"],
  ["迷雾碑牌","Delirium Tablet"],
  ["碑牌","Tablet"],
  ["石板","Tablet"],
  ["丝克玛试炼","Trial of the Sekhema"],
  ["絲克瑪試煉","Trial of the Sekhema"],
  ["丝克玛","Sekhema"],
  ["絲克瑪","Sekhema"],
  ["混沌试炼","Trial of Chaos"],
  ["混沌試煉","Trial of Chaos"],
  ["巨灵之币","Djinn Barya"],
  ["巨靈之幣","Djinn Barya"],
  ["国王的觐见","An Audience with the King"],
  ["國王的覲見","An Audience with the King"],
  ["无名之仪","Rite of the Nameless"],
  ["無名之儀","Rite of the Nameless"],
  ["先祖秘藏","Expedition"],
  ["炸坟","Expedition"],
  ["裂隙石","Breachstone"],
  ["裂隙","Breach"],
  ["迷雾","Delirium"],
  ["譫妄","Delirium"],
  ["祭坛","Ritual"],
  ["圣物","Relic"],
  ["聖物","Relic"],
  ["维里西姆","Verisium"],
  ["維里西姆","Verisium"],
  ["符文","Rune"],
  ["灵魂核心","Soul Core"],
  ["靈魂核心","Soul Core"],
  ["法术技能等级","Spell Skills"],
  ["法術技能等級","Spell Skills"],
  ["闪电法术技能","Lightning Spell Skills"],
  ["閃電法術技能","Lightning Spell Skills"],
  ["施法速度","Cast Speed"],
  ["法术伤害","Spell Damage"],
  ["法術傷害","Spell Damage"],
  ["不朽恨意","Undying Hate"],
  ["不朽之恨","Undying Hate"],
  ["从无到有","From Nothing"],
  ["无根之源","From Nothing"],
  ["英雄的悲歌","Heroic Tragedy"],
  ["独创","Ingenuity"],
  ["智行之手","Hand of Wisdom and Action"],
  ["手艺","Hand of Wisdom and Action"],
  ["阿兹里的蔑视","Atziri's Disdain"],
  ["黑焰","Blackflame"],
  ["空明之掌","Hollow Palm Technique"],
  ["冰击","Ice Strike"],
  ["冰霜打击","Ice Strike"],
  ["风暴之钟","Tempest Bell"],
  ["充能长杖","Charged Staff"],
  ["震波图腾","Shockwave Totem"],
  ["电捷","Herald of Thunder"],
  ["冰捷","Herald of Ice"],
  ["火捷","Herald of Ash"],
  ["元素异常时施放","Cast on Elemental Ailment"],
  ["感电时施放","Cast on Shock"],
  ["冻结时施放","Cast on Freeze"],
  ["点燃时施放","Cast on Ignite"],
  ["闪避时施放","Cast on Dodge"]
];

/** Mainland CN client unique names missing from entity_names. */
export const MAINLAND_UNIQUE_NAMES: Readonly<Record<string, string>> = {
  "流丝之沙": "Sands of Silk",
  "法师之血": "Mageblood",
  "新生希望": "Nascent Hope",
  "乌崔德圣杯": "Uhtred's Chalice",
  "贝拉的苦楚": "Beira's Anguish",
  "欧罗什的决心": "Olroth's Resolve",
  "符文猎手的呼唤": "Runeseeker's Call",
  "巨铜之顶": "The Brass Dome",
  "极地之眼": "Alpha's Howl",
  "血肉玄炉": "Flesh Crucible",
  "无根之源": "From Nothing",
  "抗衡黑暗": "Against the Darkness",
  "可控变形": "Controlled Metamorphosis",
  "泉井之心": "Heart of the Well",
  "信念的棱镜": "Prism of Belief",
  "无生之辱": "Morior Invictus",
  "收缩指令": "Constricting Command",
  "遗孀之雹": "Widowhail",
  "阿兹里的统治": "Atziri's Rule",
  "神圣之火": "Sacred Flame",
  "浮华": "The Adorned",
  "拉维安加之灵": "Lavianga's Spirits",
  "落刃时刻": "The Fall of the Axe"
};

export const JEWEL_BASE_ZH_TO_EN: Readonly<Record<string, string>> = {
  "失落的宝钻": "Time-Lost Diamond",
  "失落的翡翠": "Time-Lost Emerald",
  "失落的蓝玉": "Time-Lost Sapphire",
  "失落的红玉": "Time-Lost Ruby",
  "永恒珠宝": "Timeless Jewel",
  "宝钻": "Diamond",
  "钻石": "Diamond",
  "翡翠": "Emerald",
  "绿宝石": "Emerald",
  "蓝玉": "Sapphire",
  "蓝宝石": "Sapphire",
  "红玉": "Ruby",
  "红宝石": "Ruby"
};
