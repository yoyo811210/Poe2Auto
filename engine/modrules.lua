-- Poe2Auto's own mod-line rules, added on top of Path of Building's parser (PoB's files stay untouched).
--
-- 1. MOD_RULES: lines PoB leaves unparsed although they are plain stats it already knows how to
--    calculate (a wording PoB's patterns miss). Each rule turns the line into the same mods PoB uses
--    for similar wording. Rules marked `estimate` assume an uptime and are shown as estimates.
-- 2. modNoEffect(line): lines that do not change DPS or EHP at all (movement, loot, flask triggers…),
--    shown as "no DPS / EHP effect" instead of "not calculated".
--
-- Loaded by worker.lua right after HeadlessWrapper.lua, before any build or item is read.

local mod = modLib.createMod
local function flag(name, ...) return modLib.createMod(name, "FLAG", true, ...) end
local bor = bit.bor

-- Lines matched by a rule, lower-cased -> "exact" | "estimate" (the UI labels them).
MOD_RULED = {}

-- Patterns are matched against the lower-cased line. Captures arrive as numbers when numeric.
local MOD_RULES = {
	-- Chains and forks (PoB knows "skills chain +n times" and "projectiles fork").
	{ "^lightning skills chain %+(%d+) times?$", function(n) return { mod("ChainCountMax", "BASE", n, nil, 0, KeywordFlag.Lightning) } end },
	{ "^projectiles from spells chain %+(%d+) times?$", function(n) return { mod("ChainCountMax", "BASE", n, nil, bor(ModFlag.Spell, ModFlag.Projectile)) } end },
	{ "^projectiles from spells fork$", function() return { flag("ForkOnce", nil, bor(ModFlag.Spell, ModFlag.Projectile)), mod("ForkCountMax", "BASE", 1, nil, bor(ModFlag.Spell, ModFlag.Projectile)) } end },
	-- Conversion limited to a weapon type ("with mace skills").
	{ "^convert (%d+)%% of (%a+) damage with mace skills to (%a+) damage$", function(n, from, to)
		local F, T = from:gsub("^%l", string.upper), to:gsub("^%l", string.upper)
		return { mod(F .. "DamageConvertTo" .. T, "BASE", n, nil, ModFlag.Mace) }
	end },
	-- Damage against enemies in your Presence (PoB sets EnemyInPresence when the enemy distance is within your Presence).
	{ "^(%d+)%% increased damage with hits against targets in your presence$", function(n)
		return { mod("Damage", "INC", n, nil, ModFlag.Hit, { type = "Condition", var = "EnemyInPresence" }) }
	end },
	-- Gain as chaos per undead minion (PoB counts summoned minions in Multiplier:SummonedMinion).
	{ "^gain (%d+)%% of damage as chaos damage per undead minion$", function(n)
		return { mod("DamageGainAsChaos", "BASE", n, { type = "Multiplier", var = "SummonedMinion" }) }
	end },
	-- Withered on hit (PoB's own "% chance to inflict withered" rule, with a "spells have" prefix).
	{ "^spells have a (%d+)%% chance to inflict withered for (%d+) seconds on hit$", function() return { flag("Condition:CanWither") } end },
	-- Onslaught for a few seconds when a minion dies: needs "Has a Minion Died Recently?" in the
	-- combat settings, like PoB's other "recently" effects.
	{ "^gain onslaught for (%d+) seconds when a minion dies$", function() return { flag("Condition:Onslaught", { type = "Condition", var = "MinionsDiedRecently" }) } end },
	-- Intimidate on hit: a few seconds per proc against a boss hit many times a second is near-permanent.
	{ "^(%d+)%% chance to intimidate enemies for (%d+) seconds on hit$", function(n, s)
		if n * s < 40 then return nil end
		return { mod("EnemyModifier", "LIST", { mod = flag("Condition:Intimidated") }) }
	end, estimate = true },
	-- Keeper of the Arc: the less-damage line alternates every 5 seconds with a damage-over-time one,
	-- so it is up half the time.
	{ "^take (%d+)%% less damage from hits$", function(n) return { mod("DamageTakenWhenHit", "MORE", -n / 2) } end, estimate = true },
}

local origParse = modLib.parseMod
modLib.parseMod = function(line, ...)
	local list, extra = origParse(line, ...)
	if extra and type(line) == "string" then
		local low = line:lower():gsub("^%s+", ""):gsub("%s+$", "")
		for _, rule in ipairs(MOD_RULES) do
			local caps = { low:match(rule[1]) }
			if caps[1] ~= nil then
				for i, c in ipairs(caps) do caps[i] = tonumber(c) or c end
				local ok, mods = pcall(rule[2], unpack(caps))
				if ok and mods then
					MOD_RULED[low] = rule.estimate and "estimate" or "exact"
					return mods, nil
				end
			end
		end
	end
	return list, extra
end

-- Lines with no DPS / EHP effect (checked on the lower-cased line).
local NO_EFFECT = {
	"dodge roll", "movement speed", "sprint", "item rarity", "rarity of items", "item quantity", "quantity of items",
	"gold", "experience", "light radius", "flask charges", "charm charges", "^used when", "can be used", "is used",
	"slowing potency", "slow potency", "duration of curses on you", "curses on you", "stun recovery", "reservation of",
	"waystone", "on your map", "chance to drop", "corpses", "unaffected by slows", "pierce",
	"knockback", "life flask recovery", "mana flask recovery", "^recover (%d+)%% of", "cannot be rerolled", "limited to",
	"stun threshold", "freeze threshold", "your speed",
}
function modNoEffect(line)
	local low = tostring(line or ""):lower()
	for _, p in ipairs(NO_EFFECT) do
		if low:find(p) then return true end
	end
	return false
end

-- A line that only continues the previous one (PoB splits some multi-line mods).
function modFragment(line)
	local s = tostring(line or "")
	return s:match("^%l") ~= nil or s:match("^%(") ~= nil and not s:match("^%(%d")
end
