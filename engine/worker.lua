-- Poe2Auto calc worker: runs Path of Building (PoE2) headless and speaks
-- newline-delimited JSON over stdin/stdout.
--
-- Request : {"id": <any>, "cmd": "<name>", ...args}
-- Response: {"id": <same>, "ok": true, "result": ...} | {"id":..., "ok": false, "error": "..."}
--
-- Must be started with cwd = PathOfBuilding-PoE2/src (PoB uses relative dofile paths),
-- LUA_PATH/LUA_CPATH pointing at PathOfBuilding-PoE2/runtime, and PoB's patched lua51.dll.
-- See engine/pob.js for a launcher that sets all of this up.

-- Everything PoB prints goes to stderr; stdout is reserved for protocol lines.
local rawStdout = io.stdout
print = function(...)
	local parts = {}
	for i = 1, select("#", ...) do parts[i] = tostring((select(i, ...))) end
	io.stderr:write(table.concat(parts, "\t"), "\n")
end

local ffi = require("ffi")

-- ---------------------------------------------------------------------------
-- zlib via FFI. HeadlessWrapper stubs Inflate/Deflate to return "", which
-- breaks build-code import/export, so we provide real implementations.
-- ---------------------------------------------------------------------------
ffi.cdef[[
unsigned long compressBound(unsigned long sourceLen);
int compress2(uint8_t *dest, unsigned long *destLen, const uint8_t *source, unsigned long sourceLen, int level);
int uncompress(uint8_t *dest, unsigned long *destLen, const uint8_t *source, unsigned long sourceLen);
]]
local zlib = ffi.load("zlib1")
local Z_OK, Z_BUF_ERROR = 0, -5

local function zDeflate(data)
	local bound = zlib.compressBound(#data)
	local buf = ffi.new("uint8_t[?]", bound)
	local len = ffi.new("unsigned long[1]", bound)
	local rc = zlib.compress2(buf, len, data, #data, 9)
	if rc ~= Z_OK then error("zlib compress failed: " .. rc) end
	return ffi.string(buf, len[0])
end

local function zInflate(data)
	local size = math.max(#data * 8, 65536)
	while size < 512 * 1024 * 1024 do
		local buf = ffi.new("uint8_t[?]", size)
		local len = ffi.new("unsigned long[1]", size)
		local rc = zlib.uncompress(buf, len, data, #data)
		if rc == Z_OK then return ffi.string(buf, len[0]) end
		if rc ~= Z_BUF_ERROR then error("zlib uncompress failed: " .. rc) end
		size = size * 4
	end
	error("zlib uncompress: output too large")
end

-- ---------------------------------------------------------------------------
-- Boot PoB
-- ---------------------------------------------------------------------------
local t0 = os.clock()
dofile("HeadlessWrapper.lua")
-- Override the stubs after the wrapper defined them.
Inflate = function(data) return zInflate(data) end
Deflate = function(data) return zDeflate(data) end
-- Poe2Auto's extra mod-line rules (engine/modrules.lua, next to this file).
do
	local here = (debug.getinfo(1, "S").source or ""):match("^@(.*[\\/])") or ""
	local ok, err = pcall(dofile, here .. "modrules.lua")
	if not ok then io.stderr:write("modrules: " .. tostring(err) .. "\n") end
end

local dkjson = require("dkjson")

-- PoE2 1.0 rename/removal table (shared/migration-1.0.json, made by scripts/update-migration-1.0.mjs).
-- Dev layout: engine/worker.lua + shared/; packaged app: engine/worker.lua + library/. Missing file:
-- nil, and the app simply does not add the 1.0 notes.
local function loadMigrationTable()
	local dir = (arg and arg[0] or ""):match("^(.*)[/\\][^/\\]*$") or "."
	for _, p in ipairs({ dir .. "/../shared/migration-1.0.json", dir .. "/../library/migration-1.0.json" }) do
		local fh = io.open(p, "r")
		if fh then
			local s = fh:read("*a")
			fh:close()
			local ok, t = pcall(dkjson.decode, s)
			if ok and type(t) == "table" then return t end
		end
	end
	return nil
end
MIGRATION = loadMigrationTable()
-- Gems the 1.0 patch notes say can no longer be obtained (PoB still has them): never suggested or
-- put into library builds. From shared/migration-1.0.json (scripts/update-unobtainable-1.0.mjs).
UNOBTAINABLE = {}
for _, n in ipairs(MIGRATION and MIGRATION.unobtainableGems and MIGRATION.unobtainableGems.gems or {}) do UNOBTAINABLE[n] = true end
-- Gem name -> { removed = true } or { to = "new name" } for gems PoE2 1.0 removed or renamed.
function migrationGemNote(name)
	if not MIGRATION or not name then return nil end
	local g = MIGRATION.gems or {}
	for _, old in pairs(g.removed or {}) do if old == name then return { removed = true } end end
	for _, r in pairs(g.renamed or {}) do if type(r) == "table" and r.from == name then return { to = r.to } end end
	for _, r in ipairs(MIGRATION.patchNoteRenames or {}) do if r.from == name then return { to = r.to } end end
	return nil
end

-- PoB builds objects with new("X"):X(args); releases before 0.23 used new("X", args).
-- (The auto-updater may run either, so support both.)
function construct(className, ...)
	local ok, obj = pcall(new, className, ...)
	if ok then return obj end
	if not tostring(obj):match("Extra argument") then error(obj, 0) end
	local o = new(className)
	return o[className](o, ...)
end

-- PoB releases before Data/InventorySlots.lua existed (the auto-updater may run one): same table.
if not data.buildFileInventorySlotMap then
	data.buildFileInventorySlotMap = {
		["Weapon 1"] = { id = "Weapon1", slot_x = 0 }, ["Weapon 2"] = { id = "Offhand1", slot_x = 0 },
		["Helmet"] = { id = "Helm1", slot_x = 0 }, ["Body Armour"] = { id = "BodyArmour1", slot_x = 0 },
		["Amulet"] = { id = "Amulet1", slot_x = 0 }, ["Ring 1"] = { id = "Ring1", slot_x = 0 },
		["Ring 2"] = { id = "Ring2", slot_x = 0 }, ["Ring 3"] = { id = "Ring3", slot_x = 0 },
		["Gloves"] = { id = "Gloves1", slot_x = 0 }, ["Boots"] = { id = "Boots1", slot_x = 0 },
		["Belt"] = { id = "Belt1", slot_x = 0 }, ["Trinket"] = { id = "Trinket1", slot_x = 0 },
		["Flask 1"] = { id = "Flask1", slot_x = 0 }, ["Flask 2"] = { id = "Flask1", slot_x = 1 },
		["Charm 1"] = { id = "Flask1", slot_x = 2 }, ["Charm 2"] = { id = "Flask1", slot_x = 3 },
		["Charm 3"] = { id = "Flask1", slot_x = 4 },
		["Weapon 1 Swap"] = { id = "Weapon2", slot_x = 0 }, ["Weapon 2 Swap"] = { id = "Offhand2", slot_x = 0 },
	}
end

local function recalc()
	if installFullDpsGuard then installFullDpsGuard() end
	runCallback("OnFrame")
	local off = AUG_OFF or {}
	if sustainAugment and not off.sustain then sustainAugment() end
	if rotationAugment and not off.rotation then rotationAugment() else ROT_RESULT = nil end
	if inexAugment and not off.inex then inexAugment() end
	if metaAugment and not off.meta then metaAugment() end
	if gloryAugment and not off.glory then gloryAugment() end
	if ilAugment and not off.il then ilAugment() end
	if apparitionAugment and not off.apparition then apparitionAugment() end
	if sustainFinish and not off.sustain then sustainFinish() end
	if rotationFinish and not off.rotation then rotationFinish() end
end

-- Build codes are url-safe base64 of zlib-compressed XML.
local function decodeBuildCode(code)
	code = code:gsub("%s", ""):gsub("-", "+"):gsub("_", "/")
	return zInflate(common.base64.decode(code))
end

local function encodeBuildCode(xml)
	return (common.base64.encode(zDeflate(xml)):gsub("+", "-"):gsub("/", "_"))
end

local function scalarOutput(output)
	local res = {}
	for k, v in pairs(output or {}) do
		local t = type(v)
		if t == "number" or t == "boolean" or t == "string" then res[k] = v end
	end
	return res
end

local function buildInfo()
	local skills = {}
	for i, group in ipairs(build.skillsTab.socketGroupList or {}) do
		skills[#skills + 1] = {
			index = i,
			label = group.displayLabel or group.label,
			enabled = group.enabled ~= false,
			slot = group.slot,
		}
	end
	return {
		level = build.characterLevel,
		class = build.spec and build.spec.curClassName,
		ascendancy = build.spec and build.spec.curAscendClassName,
		mainSocketGroup = build.mainSocketGroup,
		skills = skills,
	}
end

local function summary(keys)
	local out = build.calcsTab and build.calcsTab.mainOutput or {}
	local stats
	if keys then
		stats = {}
		for _, k in ipairs(keys) do
			local v = out[k]
			if type(v) ~= "table" then stats[k] = v end
		end
	else
		stats = scalarOutput(out)
	end
	return { info = buildInfo(), stats = stats }
end

-- ---------------------------------------------------------------------------
-- Full analysis payload (sidebar, warnings, breakdowns, mod sources, gear)
-- ---------------------------------------------------------------------------

-- Copy plain data out of PoB tables: strings/numbers/booleans and nested tables,
-- skipping object references (items, mods, nodes) and cycles.
local SKIP_KEYS = { item = true, mod = true, node = true, cfg = true, modList = true, env = true, actor = true }
local function plain(v, depth, seen)
	local t = type(v)
	if t == "string" or t == "number" or t == "boolean" then
		if t == "number" and (v ~= v or v == math.huge or v == -math.huge) then return nil end
		return v
	end
	if t ~= "table" or depth > 5 or seen[v] then return nil end
	seen[v] = true
	local res, n = {}, 0
	for k, val in pairs(v) do
		if not SKIP_KEYS[k] and (type(k) == "string" or type(k) == "number") then
			local c = plain(val, depth + 1, seen)
			if c ~= nil then res[k] = c; n = n + 1 end
		end
	end
	seen[v] = nil
	if n == 0 then return nil end
	return res
end

-- Split a PoB breakdown entry into its line list plus any structured extras.
local function breakdownEntry(entry)
	if type(entry) ~= "table" then return nil end
	local lines = {}
	for _, l in ipairs(entry) do
		if type(l) == "string" then lines[#lines + 1] = l end
	end
	local res = { lines = lines }
	for _, key in ipairs({ "damageTypes", "slots", "rowList", "colList", "reservations" }) do
		if entry[key] then res[key] = plain(entry[key], 0, {}) end
	end
	if #lines == 0 and not res.damageTypes and not res.slots and not res.rowList then return nil end
	return res
end

local function collectBreakdowns(actor)
	local out = {}
	for key, entry in pairs(actor.breakdown or {}) do
		if key == "MainHand" or key == "OffHand" then
			for sub, subEntry in pairs(entry) do
				local b = breakdownEntry(subEntry)
				if b then out[key .. "." .. sub] = b end
			end
		else
			local b = breakdownEntry(entry)
			if b then out[key] = b end
		end
	end
	return out
end

-- Human-readable label for a mod source like "Tree:12345" or "Item:3:Name, Base".
local function sourceLabel(source)
	source = tostring(source or "")
	local kind, rest = source:match("^(%a+):(.*)$")
	if kind == "Tree" then
		local node = build.spec.nodes[tonumber(rest)] or (build.spec.tree.nodes and build.spec.tree.nodes[tonumber(rest)])
		return "Tree", node and node.dn or ("Node " .. rest)
	elseif kind == "Item" then
		local _, name = rest:match("^(%d+):(.*)$")
		return "Item", name or rest
	elseif kind == "Skill" then
		local effect = data.skills[rest]
		return kind, effect and effect.name or rest
	elseif kind then
		return kind, rest
	end
	return source, source
end

-- Which modifiers to tabulate for the "where does this number come from" view.
-- `skill = true` reads from the main skill's mod list (includes supports) with its cfg.
local SOURCE_STATS = {
	{ stat = "Life" }, { stat = "Mana" }, { stat = "EnergyShield" }, { stat = "Spirit" },
	{ stat = "Armour" }, { stat = "Evasion" },
	{ stat = "FireResist", names = { "FireResist", "ElementalResist" } },
	{ stat = "ColdResist", names = { "ColdResist", "ElementalResist" } },
	{ stat = "LightningResist", names = { "LightningResist", "ElementalResist" } },
	{ stat = "ChaosResist" },
	{ stat = "Str" }, { stat = "Dex" }, { stat = "Int" },
	{ stat = "Damage", skill = true, names = { "Damage", "PhysicalDamage", "FireDamage", "ColdDamage", "LightningDamage", "ChaosDamage", "ElementalDamage" } },
	{ stat = "Speed", skill = true },
	{ stat = "CritChance", skill = true },
	{ stat = "CritMultiplier", skill = true },
}

local function collectSources(actor)
	local out = {}
	local skill = actor.mainSkill
	for _, def in ipairs(SOURCE_STATS) do
		local store, cfg = actor.modDB, nil
		if def.skill then
			if not (skill and skill.skillModList) then goto continue end
			store, cfg = skill.skillModList, skill.skillCfg
		end
		local rows = {}
		for _, modType in ipairs({ "BASE", "INC", "MORE" }) do
			local ok, tab = pcall(store.Tabulate, store, modType, cfg, unpack(def.names or { def.stat }))
			if ok then
				for _, r in ipairs(tab) do
					if type(r.value) == "number" and r.value ~= 0 then
						local kind, label = sourceLabel(r.mod.source)
						rows[#rows + 1] = { type = modType, name = r.mod.name, value = r.value, kind = kind, source = label }
					end
				end
			end
		end
		if #rows > 0 then out[def.stat] = rows end
		::continue::
	end
	return out
end

local function collectSidebar()
	local rows = {}
	for _, row in ipairs(build.controls.statBox.list or {}) do
		if row[1] and row[2] then
			rows[#rows + 1] = { label = row[1], value = row[2], key = row.breakdown }
		elseif row[1] then
			rows[#rows + 1] = { label = row[1], note = true }
		elseif #rows > 0 and not rows[#rows].sep then
			rows[#rows + 1] = { sep = true }
		end
	end
	return rows
end

local function collectSkills()
	local list = {}
	for i, group in ipairs(build.skillsTab.socketGroupList or {}) do
		local gems = {}
		for _, gem in ipairs(group.gemList or {}) do
			local ge = gem.gemData and gem.gemData.grantedEffect
			gems[#gems + 1] = {
				name = gem.nameSpec or (ge and ge.name),
				gameId = gem.gemData and gem.gemData.gameId,
				-- Skill id (GrantedEffects) for the icon of skills that come from items (no gem).
				skillId = (gem.grantedEffect or ge) and (gem.grantedEffect or ge).id or nil,
				level = gem.level, quality = gem.quality,
				enabled = gem.enabled ~= false,
				support = ge and ge.support or false,
				-- PoB silently ignores gems it can't match (typos, renamed gems after a patch).
				unknown = gem.gemData == nil,
			}
		end
		list[#list + 1] = {
			index = i, label = group.displayLabel or group.label,
			enabled = group.enabled ~= false, slot = group.slot, gems = gems,
		}
	end
	return list
end

local function itemInfo(slotName, item)
	local mods = {}
	for _, group in ipairs({ item.enchantModLines or {}, item.runeModLines or {}, item.implicitModLines or {}, item.explicitModLines or {} }) do
		for _, ml in ipairs(group or {}) do
			if ml.line and ml.line ~= "" then mods[#mods + 1] = (ml.line:gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")) end
		end
	end
	-- Runes / soul cores in the item's sockets ("None" = empty socket) and the lines they add.
	local runes, runeMods
	if (item.itemSocketCount or 0) > 0 then
		runes = {}
		for i = 1, item.itemSocketCount do runes[i] = item.runes and item.runes[i] or "None" end
		runeMods = {}
		for _, ml in ipairs(item.runeModLines or {}) do
			if ml.line and ml.line ~= "" then runeMods[#runeMods + 1] = (ml.line:gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")) end
		end
	end
	return { slot = slotName, name = item.name, rarity = item.rarity, base = item.baseName, title = item.title, mods = mods, runes = runes, runeMods = runeMods }
end

local function itemModLines(item)
	local mods = {}
	for _, group in ipairs({ item.enchantModLines or {}, item.runeModLines or {}, item.implicitModLines or {}, item.explicitModLines or {} }) do
		for _, ml in ipairs(group or {}) do
			if ml.line and ml.line ~= "" then mods[#mods + 1] = (ml.line:gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")) end
		end
	end
	return mods
end

local function collectItems()
	local list = {}
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		local item = slot.selItemId and slot.selItemId ~= 0 and build.itemsTab.items[slot.selItemId]
		if item and not slot.nodeId then
			list[#list + 1] = {
				slot = slot.slotName, name = item.name, rarity = item.rarity, base = item.baseName,
				title = item.title, mods = itemModLines(item),
			}
		end
	end
	return list
end

-- Jewels socketed in the passive tree: socket node id -> the jewel.
local function collectJewels(spec)
	local list = {}
	for nodeId, itemId in pairs(spec.jewels or {}) do
		local node = spec.nodes[nodeId]
		local item = node and node.alloc and itemId and itemId ~= 0 and build.itemsTab.items[itemId]
		if item then
			list[#list + 1] = {
				id = nodeId, slot = "Jewel " .. nodeId, name = item.name, rarity = item.rarity, base = item.baseName,
				title = item.title, mods = itemModLines(item),
				radius = item.jewelRadiusLabel,
				-- Area drawn on the tree: around the socket, or around the keystones a From Nothing
				-- names (it works there, not at the socket). Tree units, like the layout.
				ring = (function()
					local r = item.jewelRadiusIndex and data.jewelRadius and data.jewelRadius[item.jewelRadiusIndex]
					if not r then return nil end
					local mult = data.gameConstants and data.gameConstants["PassiveTreeJewelDistanceMultiplier"] or 1
					local centres = {}
					if item.jewelData and item.jewelData.fromNothingKeystones then
						for keyName in pairs(item.jewelData.fromNothingKeystones) do
							for id, n in pairs(spec.nodes) do if n.type == "Keystone" and n.dn == keyName then centres[#centres + 1] = id end end
						end
					end
					if #centres == 0 then centres[1] = nodeId end
					return { inner = r.inner * mult, outer = r.outer * mult, centres = centres }
				end)(),
			}
		end
	end
	table.sort(list, function(a, b) return a.id < b.id end)
	return list
end

local OVERVIEW_KEYS = {
	"FullDPS", "CombinedDPS", "TotalDPS", "TotalDot", "AverageHit", "AverageDamage", "Speed", "CritChance", "CritMultiplier", "HitChance",
	"Life", "LifeUnreserved", "Mana", "EnergyShield", "Spirit", "Armour", "Evasion", "TotalEHP",
	"FireResist", "ColdResist", "LightningResist", "ChaosResist",
	"FireResistOverCap", "ColdResistOverCap", "LightningResistOverCap", "ChaosResistOverCap",
	"PhysicalMaximumHitTaken", "FireMaximumHitTaken", "ColdMaximumHitTaken", "LightningMaximumHitTaken", "ChaosMaximumHitTaken",
	"BlockChance", "EvadeChance", "DeflectChance", "MovementSpeedMod",
	-- For the advice report: how far each resistance is below its cap, attributes vs requirements.
	"MissingFireResist", "MissingColdResist", "MissingLightningResist", "MissingChaosResist",
	"FireResistTotal", "ColdResistTotal", "LightningResistTotal", "ChaosResistTotal",
	"Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt", "ManaUnreserved", "SpiritUnreserved",
}

-- PoB only computes the main skill. Recalculate each skill group as if it were the main one so the
-- UI can show every skill's damage. With autoMain, a build saved with a non-damaging main skill
-- (an aura, a buff…) switches to its strongest skill.
local function skillDamage(skills, autoMain)
	local function n(v) return type(v) == "number" and v == v and v ~= math.huge and v or 0 end
	local orig = build.mainSocketGroup
	local best, bestDps = nil, 0
	for _, s in ipairs(skills) do
		local active = false
		for _, g in ipairs(s.gems) do
			if g.enabled and not g.support and not g.unknown then active = true end
		end
		if s.enabled and active then
			build.mainSocketGroup = s.index
			build.buildFlag = true
			recalc()
			local out = build.calcsTab.mainOutput
			s.dps = n(out.CombinedDPS)
			if s.dps <= 0 and type(out.Minion) == "table" and n(out.Minion.CombinedDPS) > 0 then s.dps = n(out.Minion.CombinedDPS); s.minion = true end
			s.hitDps = n(out.TotalDPS)
			s.dotDps = n(out.TotalDot)
			s.averageHit = n(out.AverageHit)
			s.speed = n(out.Speed)
			if s.dps > bestDps then best, bestDps = s.index, s.dps end
		end
	end
	local main = orig
	local current = skills[orig]
	if autoMain and best and (not current or (current.dps or 0) <= 0) then main = best end
	build.mainSocketGroup = main
	build.buildFlag = true
	recalc()
	return main ~= orig
end

-- What kind of build this is (attack / spell / minion, crit, Cast on Critical, DoT, defence
-- layer), so advice and gear scoring follow the build's own plan, not only the DPS number.
-- Minion DPS next to the player numbers when the player has none of their own.
function withMinionDps(stats)
	local m = minionDps(build.calcsTab.mainOutput)
	local own = tonumber(stats.CombinedDPS) or 0
	if m > 0 and own <= 0 then stats.MinionDPS = m end
	return stats
end

local function buildArchetype()
	local function n(v) return type(v) == "number" and v == v and v ~= math.huge and v or 0 end
	local out = build.calcsTab.mainOutput or {}
	local env = build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	local flags = skill and skill.skillFlags or {}
	local types = skill and skill.skillTypes or (skill and skill.activeEffect and skill.activeEffect.grantedEffect and skill.activeEffect.grantedEffect.skillTypes) or {}
	local tags, seen = {}, {}
	local function add(t) if not seen[t] then seen[t] = true; tags[#tags + 1] = t end end
	if flags.minion or types[SkillType.Minion] then add("minion")
	elseif flags.spell or types[SkillType.Spell] then add("spell")
	elseif flags.attack or types[SkillType.Attack] then add("attack") end
	local triggers = {}
	for _, g in ipairs(build.skillsTab.socketGroupList or {}) do
		if g.enabled ~= false then
			for _, gem in ipairs(g.gemList or {}) do
				local name = gem.gemData and gem.gemData.name or gem.nameSpec or ""
				if gem.enabled ~= false and (name:match("^Cast on ") or name:match("^Trigger")) then
					triggers[#triggers + 1] = name
					add(name:match("^Cast on Critical") and "coc" or "trigger")
				end
			end
		end
	end
	if flags.totem then add("totem") end
	if flags.trap then add("trap") end
	if flags.mine then add("mine") end
	if n(out.CritChance) >= 25 then add("crit") end
	local dps = n(out.CombinedDPS)
	if n(out.TotalDot) > 0 and n(out.TotalDot) >= dps * 0.5 then add("dot") end
	local life, es = n(out.Life), n(out.EnergyShield)
	if es > life * 1.5 then add("es") elseif es > life * 0.4 then add("hybrid") else add("life") end
	local armour, evasion = n(out.Armour), n(out.Evasion)
	if armour > 1000 or evasion > 1000 then add(armour >= evasion and "armour" or "evasion") end
	-- What Full DPS is made of: each skill with its DPS and, for triggered ones, how it is triggered.
	local parts = {}
	for _, s in ipairs(type(out.SkillDPS) == "table" and out.SkillDPS or {}) do
		if n(s.dps) > 0 then
			parts[#parts + 1] = { name = s.name, dps = n(s.dps) * math.max(1, n(s.count)), count = n(s.count) > 1 and n(s.count) or nil,
				trigger = type(s.trigger) == "string" and s.trigger ~= "" and s.trigger:gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "") or nil, part = s.skillPart }
		end
	end
	table.sort(parts, function(a, b) return a.dps > b.dps end)
	-- Parts that need enemies to die: shown, but left out of the boss number.
	local okk, killTotal, killList = pcall(onKillDamage, out)
	if okk and killTotal > 0 then
		local set = {}
		for _, k in ipairs(killList) do set[k.name] = true end
		for _, p in ipairs(parts) do if set[p.name] then p.onKill = true end end
	end
	return {
		tags = tags, triggers = triggers, fullDps = n(out.FullDPS) > 0 and n(out.FullDPS) or nil, critChance = n(out.CritChance),
		autoFullDps = AUTO_FULL_DPS, skills = #parts > 0 and parts or nil,
		onKillDps = okk and killTotal > 0 and killTotal or nil,
		infernalLegionDps = n(out.InfernalLegionDPS) > 0 and n(out.InfernalLegionDPS) or nil,
		apparitionDps = n(out.AbyssalApparitionDPS) > 0 and n(out.AbyssalApparitionDPS) or nil, apparitionFinal = out.AbyssalApparitionFinal,
		metaTrigger = out.MetaTriggerInfo, glory = out.GloryLimit, inexorableSeconds = out.InexorableSeconds,
		minionSustain = out.MinionSustain, minionRotation = out.MinionRotation,
	}
end

-- PoB checks attribute requirements and Spirit on the active weapon set only. In play you swap:
-- a requirement met (or Spirit covered) on the other set is not a real problem. Recheck those
-- warnings with the other set active and say so; the build is put back as it was.
function swapRecheck(lines)
	local it = build.itemsTab
	local set = it and it.activeItemSet
	if not set then return lines end
	local function hasSwap()
		for _, s in ipairs({ "Weapon 1 Swap", "Weapon 2 Swap" }) do
			local slot = set[s]
			if slot and slot.selItemId and slot.selItemId ~= 0 then return true end
		end
		return false
	end
	if not hasSwap() then return lines end
	local attr = { Strength = "Str", Dexterity = "Dex", Intelligence = "Int" }
	-- (num() is a local defined further down the file, not visible here.)
	local function num(v) return type(v) == "number" and v == v and v or 0 end
	local checks = {}
	for i, w in ipairs(lines) do
		local a = w:match("^You do not meet the (%a+) requirement")
		if a and attr[a] then checks[i] = function(o) return num(o["Req" .. attr[a]]) <= num(o[attr[a]]) end
		elseif w:match("unreserved Spirit is negative") then checks[i] = function(o) return num(o.SpiritUnreserved) >= 0 end end
	end
	if not next(checks) then return lines end
	local before = set.useSecondWeaponSet
	set.useSecondWeaponSet = not before
	build.buildFlag = true
	recalc()
	local o = build.calcsTab.mainOutput or {}
	local other = before and 1 or 2
	local out = {}
	for i, w in ipairs(lines) do
		if checks[i] and checks[i](o) then
			-- Marker the interface reads (and shows as a note, not a warning).
			out[#out + 1] = w .. " ||swap:" .. other
		else
			out[#out + 1] = w
		end
	end
	set.useSecondWeaponSet = before
	build.buildFlag = true
	recalc()
	return out
end

local function analyze(autoMain)
	local actor = build.calcsTab.mainEnv.player
	local alloc, ascend = 0, 0
	for _, node in pairs(build.spec.allocNodes or {}) do
		if node.ascendancyName then ascend = ascend + 1 elseif node.type ~= "ClassStart" then alloc = alloc + 1 end
	end
	local info = buildInfo()
	info.skills = collectSkills()
	info.autoMain = skillDamage(info.skills, autoMain) or nil
	info.mainSocketGroup = build.mainSocketGroup
	local main = info.skills[build.mainSocketGroup]
	info.mainSkill = main and main.label
	info.passives = alloc
	info.ascendancyPassives = ascend
	local warnings = {}
	for _, w in ipairs(swapRecheck(build.controls.warnings.lines or {})) do warnings[#warnings + 1] = w end
	for _, group in ipairs(info.skills) do
		for _, gem in ipairs(group.gems) do
			if gem.unknown and gem.name == "Removed Skill" then
				warnings[#warnings + 1] = L("技能組「" .. tostring(group.label or "") .. "」裡有一顆已經被遊戲移除的寶石（PoB 顯示為 Removed Skill），計算時已忽略；在 PoB 刪掉或換成現有的寶石即可",
					"A gem the game has removed (PoB shows \"Removed Skill\") is in group \"" .. tostring(group.label or "") .. "\"; it is ignored. Remove or replace it in PoB")
			elseif gem.unknown and gem.name and gem.name ~= "" then
				local note = migrationGemNote(gem.name)
				if note and note.removed then
					gem.removedIn = "1.0"
					warnings[#warnings + 1] = L("寶石「" .. gem.name .. "」在 1.0 正式版已移除，計算時已忽略；請在 PoB 換成現有的寶石",
						"The gem \"" .. gem.name .. "\" was removed in 1.0; it is ignored in calculations. Replace it in PoB")
				elseif note and note.to then
					gem.renamedTo = note.to
					warnings[#warnings + 1] = L("寶石「" .. gem.name .. "」在 1.0 改名為「" .. note.to .. "」，計算時已忽略；請在 PoB 換成新名稱的寶石",
						"The gem \"" .. gem.name .. "\" was renamed to \"" .. note.to .. "\" in 1.0; it is ignored in calculations. Replace it in PoB")
				else
					warnings[#warnings + 1] = L("PoB 無法識別寶石「" .. gem.name .. "」，計算時已忽略", "PoB does not recognise the gem \"" .. gem.name .. "\"; it is ignored in calculations")
				end
			end
		end
	end
	do
		local w = incompleteAttackWarning(incompleteAttackSkills())
		if w then warnings[#warnings + 1] = w end
	end
	do
		local bad = {}
		for nm in pairs(FULLDPS_NAN_SKILLS) do bad[#bad + 1] = nm end
		table.sort(bad)
		if #bad > 0 then
			warnings[#warnings + 1] = L("PoB 算不出「" .. table.concat(bad, "、") .. "」的傷害（1.0 新資料尚未完整支援），Full DPS 已不計入這些技能",
				"PoB cannot compute the damage of " .. table.concat(bad, ", ") .. " yet (new 1.0 data); Full DPS leaves them out")
		end
	end
	-- PoE2 1.0: a build saved on an Early Access tree (0_x) still loads on that tree. Say so, and
	-- count allocated passives the newest tree no longer has (missing id or different name).
	info.treeVersion = build.spec and build.spec.treeVersion or nil
	info.latestTreeVersion = latestTreeVersion
	if info.treeVersion and latestTreeVersion and info.treeVersion ~= latestTreeVersion then
		local okTree, latest = pcall(function() return _G.main:LoadTree(latestTreeVersion) end)
		local total, gone = 0, 0
		for id, node in pairs(build.spec.allocNodes or {}) do
			if node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then
				total = total + 1
				local n = okTree and latest and latest.nodes and latest.nodes[id]
				if not n or n.dn ~= node.dn then gone = gone + 1 end
			end
		end
		info.treeOutdated = { from = info.treeVersion, to = latestTreeVersion, allocated = total, missing = okTree and gone or nil }
		local cnt = okTree and string.format("已配置的 %d 點中有 %d 點在新版樹已不存在或已改名", total, gone) or "無法載入新版樹比對"
		local cntEn = okTree and string.format("%d of %d allocated passives no longer exist or were renamed on the new tree", gone, total) or "the new tree could not be loaded for comparison"
		warnings[#warnings + 1] = L(
			string.format("這個 build 用的是 %s 版天賦樹（搶先體驗），目前最新是 %s 版；%s。計算仍照舊版樹進行，請在 PoB 天賦樹頁轉換到 %s 後重新配點", info.treeVersion, latestTreeVersion, cnt, latestTreeVersion),
			string.format("This build uses the %s passive tree (Early Access); the newest is %s — %s. Calculations still use the old tree; convert to %s in PoB's tree tab and re-allocate", info.treeVersion, latestTreeVersion, cntEn, latestTreeVersion))
	end
	-- A group whose own main skill deals nothing (a Cast on Critical group: the meta gem) gets the
	-- Full DPS share of the skills in it (e.g. the triggered Comet).
	local archetype = buildArchetype()
	archetype.dpsBreakdown = dpsBreakdown()
	for _, group in ipairs(info.skills) do
		if (group.dps or 0) <= 0 and archetype.skills then
			local names, sum = {}, 0
			for _, gem in ipairs(group.gems) do if not gem.support then names[gem.name] = true end end
			for _, p in ipairs(archetype.skills) do if names[p.name] then sum = sum + p.dps end end
			if sum > 0 then group.dps = sum; group.triggered = true end
		end
	end
	return {
		archetype = archetype,
		info = info,
		overview = withMinionDps(summary(OVERVIEW_KEYS).stats),
		checks = survivalChecks(),
		sidebar = collectSidebar(),
		warnings = warnings,
		breakdowns = collectBreakdowns(actor),
		sources = collectSources(actor),
		items = collectItems(),
	}
end

-- ---------------------------------------------------------------------------
-- Export to the official PoE2 Build Planner format (*.build, JSON)
-- Spec: https://www.pathofexile.com/developer/docs/game (Build Planner, version 1)
-- ID mapping: passive `stringId` (tree.lua), gem `gameId` (Gems.lua), ascendancy `internalId`.
-- The format has no item data and no gem levels, so those go into additional_text hints.
-- ---------------------------------------------------------------------------

-- PoB slot name -> { id = game Inventories id, slot_x } comes from PoB's generated
-- data.buildFileInventorySlotMap (Data/InventorySlots.lua), the same table PoB's own exporter uses.

-- Escape text for the planner's {...} markup.
local function markupText(s)
	return (tostring(s):gsub("[{}]", ""))
end

local function stripPobCodes(s)
	return (tostring(s):gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", ""))
end

local function exportPassives(warnings)
	local passives = {}
	local spec = build.spec
	local missing = 0
	local ids = {}
	for id in pairs(spec.allocNodes or {}) do ids[#ids + 1] = id end
	table.sort(ids)
	for _, id in ipairs(ids) do
		local node = spec.allocNodes[id]
		if node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then
			-- Overridden attribute nodes are replacement tables; the original carries the stringId.
			local orig = spec.tree.nodes[id] or node
			local sid = orig.stringId
			if not sid then
				missing = missing + 1
			else
				local entry = { id = sid }
				-- "+5 to any Attribute" nodes: tell the player which attribute this build picks.
				local override = spec.hashOverrides and spec.hashOverrides[id]
				if override and override.isAttribute then
					local stat = (override.sd and override.sd[1]) or override.dn
					if stat then entry.additional_text = "<b>{" .. markupText(stat) .. "}" end
				end
				if node.allocMode and node.allocMode ~= 0 then
					entry.weapon_set = node.allocMode
				end
				if entry.additional_text or entry.weapon_set then
					passives[#passives + 1] = entry
				else
					passives[#passives + 1] = sid
				end
			end
		end
	end
	if missing > 0 then
		warnings[#warnings + 1] = L(missing .. " 個天賦點找不到遊戲內 ID，已略過", missing .. " passive(s) have no in-game ID and were skipped")
	end
	return passives
end

local function gemHint(gem)
	local parts = {}
	if gem.level then parts[#parts + 1] = "Lv " .. gem.level end
	if gem.quality and gem.quality > 0 then parts[#parts + 1] = "Q " .. gem.quality .. "%" end
	if #parts == 0 then return nil end
	return table.concat(parts, " / ")
end

local function exportSkills(warnings)
	local skills = {}
	for _, group in ipairs(build.skillsTab.socketGroupList or {}) do
		-- Item-granted skills come from gear, not gems; disabled groups aren't part of the plan.
		if group.enabled ~= false and not group.source then
			local actives, supports, skip = {}, {}, false
			for _, gem in ipairs(group.gemList or {}) do
				local gd = gem.gemData
				if gem.enabled ~= false then
					if not gd then
						if gem.nameSpec and gem.nameSpec ~= "" then
							warnings[#warnings + 1] = L("寶石「" .. gem.nameSpec .. "」PoB 無法識別，已略過", "Gem \"" .. gem.nameSpec .. "\" is not recognised by PoB and was skipped")
						end
					elseif gd.tags and gd.tags.meta then
						warnings[#warnings + 1] = L("元寶石「" .. (gd.name or "?") .. "」官方格式暫不支援，整組已略過", "Meta gem \"" .. (gd.name or "?") .. "\" is not supported by the official format; its group was skipped")
						skip = true
					elseif not gd.gameId then
						warnings[#warnings + 1] = L("寶石「" .. (gd.name or "?") .. "」沒有遊戲內 ID，已略過", "Gem \"" .. (gd.name or "?") .. "\" has no in-game ID and was skipped")
					elseif gd.grantedEffect and gd.grantedEffect.support then
						local s = { id = gd.gameId, additional_text = gemHint(gem) }
						supports[#supports + 1] = s.additional_text and s or gd.gameId
					else
						actives[#actives + 1] = { id = gd.gameId, additional_text = gemHint(gem) }
					end
				end
			end
			if not skip then
				for i, a in ipairs(actives) do
					-- Supports belong to the group's first active gem.
					if i == 1 and #supports > 0 then a.support_skills = supports end
					skills[#skills + 1] = a
				end
				if #actives == 0 and #supports > 0 then
					warnings[#warnings + 1] = L("有一組技能只有輔助寶石，沒有主動寶石，已略過", "A skill group has only support gems and no active gem; it was skipped")
				end
			end
		end
	end
	return skills
end

local function exportInventory(warnings)
	local slots = {}
	local jewels, skipped = 0, 0
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		local item = slot.selItemId and slot.selItemId ~= 0 and build.itemsTab.items[slot.selItemId]
		if item then
			local inv = data.buildFileInventorySlotMap[slot.slotName]
			if slot.nodeId then
				jewels = jewels + 1
			elseif not inv then
				skipped = skipped + 1
			else
				local entry = { inventory_id = inv.id }
				if inv.slot_x and inv.slot_x > 0 then entry.slot_x = inv.slot_x end
				local lines = { "<b>{" .. markupText(item.name or "") .. "}" }
				for _, ml in ipairs(item.explicitModLines or {}) do
					if #lines >= 9 then break end
					lines[#lines + 1] = markupText(stripPobCodes(ml.line))
				end
				entry.additional_text = table.concat(lines, "\n")
				if item.rarity == "UNIQUE" or item.rarity == "RELIC" then
					entry.unique_name = item.title
				end
				slots[#slots + 1] = entry
			end
		end
	end
	if jewels > 0 then warnings[#warnings + 1] = L(jewels .. " 顆珠寶的內容無法寫入官方格式（只保留插槽位置）", jewels .. " jewel(s) cannot be written to the official format (only the socket is kept)") end
	if skipped > 0 then warnings[#warnings + 1] = L(skipped .. " 個欄位不在官方格式內，已略過", skipped .. " slot(s) are not in the official format and were skipped") end
	warnings[#warnings + 1] = L("官方格式不含裝備詞綴，裝備只會以提示文字顯示", "The official format has no item mods; gear is only exported as hint text")
	return slots
end

local function exportPlan(meta)
	meta = meta or {}
	local warnings = {}
	local info = buildInfo()
	local main = build.skillsTab.socketGroupList[build.mainSocketGroup]
	local plan = {
		name = (meta.name and meta.name ~= "") and meta.name
			or ((info.ascendancy ~= "None" and info.ascendancy or info.class or "Build") .. (main and main.displayLabel and (" " .. main.displayLabel) or "")),
	}
	if meta.author and meta.author ~= "" then plan.author = meta.author end
	if meta.link and meta.link ~= "" then plan.link = meta.link end
	local desc = {}
	if meta.description and meta.description ~= "" then desc[#desc + 1] = meta.description end
	desc[#desc + 1] = "Exported by Poe2Auto from Path of Building (level " .. tostring(info.level) .. ")."
	plan.description = table.concat(desc, "\n\n")
	local ascend = build.spec.curAscendClass
	if ascend and ascend.internalId and build.spec.curAscendClassId ~= 0 then
		plan.ascendancy = ascend.internalId
	end
	local passives = exportPassives(warnings)
	if #passives > 0 then plan.passives = passives end
	local skills = exportSkills(warnings)
	if #skills > 0 then plan.skills = skills end
	local inv = exportInventory(warnings)
	if #inv > 0 then plan.inventory_slots = inv end
	return {
		plan = plan,
		warnings = warnings,
		counts = { passives = #passives, skills = #skills, items = #inv },
	}
end

-- ---------------------------------------------------------------------------
-- Import from the official PoE2 Build Planner format (*.build) into a PoB build.
-- The plan only carries tree + gems + ascendancy; items stay as text hints
-- ("target gear"), so a base build can supply the real equipment.
-- ---------------------------------------------------------------------------

-- "<b>{Storm Song}\n<rgb(1,2,3)>{+5 Life}" -> "Storm Song\n+5 Life"
local function stripMarkup(s)
	if type(s) ~= "string" then return nil end
	return (s:gsub("<[^<>{}]*>{", ""):gsub("[{}]", ""))
end

local ATTRIBUTE_INDEX = { Strength = 1, Dexterity = 2, Intelligence = 3 }

local function parseGemHint(text)
	text = stripMarkup(text) or ""
	local level = tonumber(text:match("[Ll][Vv]%.?%s*(%d+)") or text:match("Level%s+(%d+)"))
	local quality = tonumber(text:match("Q%s*(%d+)%s*%%") or text:match("(%d+)%%%s*Quality"))
	return level, quality
end

local function planEntry(e)
	if type(e) == "string" then return { id = e } end
	if type(e) == "table" and type(e.id) == "string" then return e end
	return nil
end

-- Which class does this set of nodes hang off? Flood-fill from each class start through plan nodes.
-- preferId (the base build's class) wins whenever it is among the best candidates.
-- Returns classId, ambiguous (several classes fit equally and none was preferred).
local function inferClass(tree, nodeSet, preferId)
	local counts, best = {}, -1
	for classId, class in pairs(tree.classes) do
		local start = class.startNodeId and tree.nodes[class.startNodeId]
		if start then
			local seen, queue, count = { [start.id] = true }, { start.id }, 0
			while #queue > 0 do
				local id = table.remove(queue)
				for _, other in ipairs(tree.nodes[id].linkedId or {}) do
					if nodeSet[other] and not seen[other] then
						seen[other] = true
						count = count + 1
						queue[#queue + 1] = other
					end
				end
			end
			counts[classId] = count
			if count > best then best = count end
		end
	end
	local candidates = {}
	for classId, count in pairs(counts) do
		if count == best then candidates[#candidates + 1] = classId end
	end
	table.sort(candidates)
	for _, classId in ipairs(candidates) do
		if classId == preferId then return classId, false end
	end
	return candidates[1], #candidates > 1
end

local function importTree(plan, warnings, keepClassId)
	local spec = build.spec
	local tree = spec.tree
	local byStringId = {}
	for id, node in pairs(tree.nodes) do
		if node.stringId then byStringId[node.stringId] = id end
	end

	local hashList, weaponSets, attributes, nodeSet, unknown = {}, {}, {}, {}, {}
	for _, raw in ipairs(plan.passives or {}) do
		local e = planEntry(raw)
		local id = e and byStringId[e.id]
		if not id then
			unknown[#unknown + 1] = e and e.id or "?"
		elseif not nodeSet[id] then
			nodeSet[id] = true
			hashList[#hashList + 1] = id
			if tonumber(e.weapon_set) and e.weapon_set > 0 then weaponSets[id] = e.weapon_set end
			local node = tree.nodes[id]
			if node.isAttribute and e.additional_text then
				local text = stripMarkup(e.additional_text)
				for name, idx in pairs(ATTRIBUTE_INDEX) do
					if text:find(name) then attributes[id] = idx end
				end
			end
		end
	end
	if #unknown > 0 then
		warnings[#warnings + 1] = L(#unknown .. " 個天賦點在目前的天賦樹版本找不到，已略過（" .. table.concat(unknown, ", ", 1, math.min(#unknown, 5)) .. "）", #unknown .. " passive(s) are not in the current tree version and were skipped (" .. table.concat(unknown, ", ", 1, math.min(#unknown, 5)) .. ")")
	end

	local className, classId
	local asc = type(plan.ascendancy) == "string" and plan.ascendancy ~= "" and plan.ascendancy
	if asc and tree.internalAscendNameMap[asc] then
		className = asc
	else
		if asc then warnings[#warnings + 1] = L("昇華「" .. asc .. "」無法識別，已改用天賦樹推測職業", "Ascendancy \"" .. asc .. "\" was not recognised; the class was inferred from the tree") end
		local tie
		classId, tie = inferClass(tree, nodeSet, keepClassId)
		if tie and #hashList > 0 then
			warnings[#warnings + 1] = L("沒有昇華資訊，職業是從天賦樹推測的（" .. tree.classes[classId].name .. "），可能和原作者不同", "No ascendancy given; the class was inferred from the tree (" .. tree.classes[classId].name .. ") and may differ from the author's")
		end
	end

	spec:ImportFromNodeList(className, classId, 0, 0, hashList, weaponSets, {}, {}, latestTreeVersion)
	for id, idx in pairs(attributes) do
		spec:SwitchAttributeNode(id, idx)
		local node = spec.nodes[id]
		if node and spec.hashOverrides[id] then spec:ReplaceNode(node, spec.hashOverrides[id]) end
	end
	spec:BuildAllDependsAndPaths()

	-- Nodes that don't connect to the class start stay unallocated in PoB.
	local dropped = 0
	for _, id in ipairs(hashList) do
		if not spec.allocNodes[id] then dropped = dropped + 1 end
	end
	if dropped > 0 then
		warnings[#warnings + 1] = L(dropped .. " 個天賦點沒有連到起點，PoB 不會計算它們", dropped .. " passive(s) are not connected to the start; PoB does not count them")
	end
	return #hashList - #unknown
end

local function makeGem(gemData, level, quality)
	return {
		nameSpec = gemData.nameSpec or gemData.name,
		gemId = gemData.id,
		skillId = gemData.grantedEffectId,
		level = level,
		quality = quality or 0,
		enabled = true,
		enableGlobal1 = true,
		enableGlobal2 = false,
		count = 1,
		corruptLevel = 0,
		statSet = {}, statSetCalcs = {},
		skillMinionSkillStatSetIndexLookup = {}, skillMinionSkillStatSetIndexLookupCalcs = {},
	}
end

local function findGem(gameId)
	local variants = gameId and data.gemsByGameId[gameId]
	if not variants then return nil end
	if variants[gameId] then return variants[gameId] end
	local first
	for vid, gem in pairs(variants) do
		if not first or tostring(vid) < tostring(first.variantId) then first = gem end
	end
	return first
end

local function importSkills(plan, warnings)
	local list = build.skillsTab.socketGroupList
	-- Replace gem-based groups; item-granted groups (group.source) are regenerated from gear.
	for i = #list, 1, -1 do
		if not list[i].source then table.remove(list, i) end
	end
	local unknown, count, best, bestSupports = {}, 0, nil, -1
	for _, raw in ipairs(plan.skills or {}) do
		local e = planEntry(raw)
		local active = e and findGem(e.id)
		if not active then
			unknown[#unknown + 1] = e and e.id or "?"
		else
			local level, quality = parseGemHint(e.additional_text)
			local group = { label = "", enabled = true, mainActiveSkill = 1, mainActiveSkillCalcs = 1,
				gemList = { makeGem(active, level or 20, quality) } }
			for _, rawSup in ipairs(e.support_skills or {}) do
				local s = planEntry(rawSup)
				local sup = s and findGem(s.id)
				if not sup then
					unknown[#unknown + 1] = s and s.id or "?"
				else
					local sl, sq = parseGemHint(s.additional_text)
					group.gemList[#group.gemList + 1] = makeGem(sup, sl or 1, sq)
				end
			end
			build.skillsTab:ProcessSocketGroup(group)
			list[#list + 1] = group
			count = count + 1
			if #group.gemList - 1 > bestSupports then best, bestSupports = #list, #group.gemList - 1 end
		end
	end
	if #unknown > 0 then
		warnings[#warnings + 1] = L(#unknown .. " 個寶石 PoB 無法識別，已略過（" .. table.concat(unknown, ", ", 1, math.min(#unknown, 5)) .. "）", #unknown .. " gem(s) are not recognised by PoB and were skipped (" .. table.concat(unknown, ", ", 1, math.min(#unknown, 5)) .. ")")
	end
	if best then build.mainSocketGroup = best end
	return count
end

-- Planner inventory ids -> PoB slot names (from PoB's generated InventorySlots table).
local function slotNameFor(inventoryId, slotX)
	for name, m in pairs(data.buildFileInventorySlotMap) do
		if m.id == inventoryId and (m.slot_x or 0) == (slotX or 0) then return name end
	end
	return nil
end

local function importTargets(plan)
	local targets = {}
	for _, s in ipairs(plan.inventory_slots or {}) do
		if type(s) == "table" and type(s.inventory_id) == "string" then
			local text = stripMarkup(s.additional_text) or ""
			targets[#targets + 1] = {
				inventoryId = s.inventory_id,
				slot = slotNameFor(s.inventory_id, s.slot_x) or s.inventory_id,
				uniqueName = type(s.unique_name) == "string" and s.unique_name or nil,
				text = text,
			}
		end
	end
	return targets
end

local function importPlan(plan, baseCode)
	if type(plan) ~= "table" then error("!" .. L("不是有效的 .build 檔", "Not a valid .build file"), 0) end
	local warnings = {}
	if baseCode and baseCode ~= "" then
		loadBuildFromXML(decodeBuildCode(baseCode), plan.name)
	else
		newBuild()
		build.characterLevelAutoMode = true
	end
	-- On top of a base build, keep its class unless the plan says otherwise.
	local keepClassId = baseCode and baseCode ~= "" and build.spec.curClassId or nil
	local passives = importTree(plan, warnings, keepClassId)
	local skills = importSkills(plan, warnings)
	build.buildFlag = true
	build.modFlag = true
	recalc()
	if build.characterLevelAutoMode then
		build:EstimatePlayerProgress()
		build.configTab:BuildModList()
		build.buildFlag = true
		recalc()
	end
	if not baseCode or baseCode == "" then
		warnings[#warnings + 1] = L("官方格式不含裝備，傷害與防禦只算天賦和寶石；可以「套用到我的裝備」再看完整數字", "The official format has no gear, so damage and defences count only passives and gems; use \"Apply to my gear\" for full numbers")
	end
	return {
		code = encodeBuildCode(build:SaveDB("code")),
		name = type(plan.name) == "string" and plan.name or nil,
		author = type(plan.author) == "string" and plan.author or nil,
		description = type(plan.description) == "string" and stripMarkup(plan.description) or nil,
		link = type(plan.link) == "string" and plan.link or nil,
		targets = importTargets(plan),
		warnings = warnings,
		counts = { passives = passives, skills = skills },
		level = build.characterLevel,
	}
end

-- ---------------------------------------------------------------------------
-- In-game guide: the build as an ordered checklist (for the always-on-top window).
-- Passives come as steps: the small nodes on the way, then the notable/keystone they lead to,
-- always picking the nearest remaining notable so every step is takeable in order.
-- ---------------------------------------------------------------------------
local MAJOR = { Notable = true, Keystone = true, Socket = true }

local function guideNode(spec, id)
	local n = spec.allocNodes[id] or spec.nodes[id]
	local stats = {}
	for _, s in ipairs(n.sd or {}) do stats[#stats + 1] = stripPobCodes(s) end
	local entry = { id = id, name = n.dn or ("#" .. id), stats = stats, kind = (n.type or "Normal"):lower() }
	if n.isAttribute or (spec.hashOverrides and spec.hashOverrides[id]) then entry.kind = "attribute" end
	if n.allocMode and n.allocMode ~= 0 then entry.weaponSet = n.allocMode end
	return entry
end

-- ---------------------------------------------------------------------------
-- Passive tree view: node positions and connections (static per tree version and ascendancy)
-- plus what this build has allocated. Arcs follow PoB's own connector rules.
-- ---------------------------------------------------------------------------
local function treeNodeKind(n)
	if n.isAttribute then return "attribute" end
	local t = (n.type or "Normal"):lower()
	if t == "classstart" then return "classStart" elseif t == "ascendclassstart" then return "ascStart" end
	return t
end

local function round1(v) return math.floor(v * 10 + 0.5) / 10 end

local function treeLayout(spec)
	local tree = spec.tree
	local ascName = spec.curAscendClassId ~= 0 and spec.curAscendClassName or nil
	local include, nodes, edges = {}, {}, {}
	local minX, minY, maxX, maxY = math.huge, math.huge, -math.huge, -math.huge
	for id, n in pairs(tree.nodes) do
		if n.x and n.y and n.group and not n.isProxy and not n.group.isProxy and n.type ~= "OnlyImage" and not n.isMastery
			and (not n.ascendancyName or ascNodeOf(n, ascName, spec.tree)) then
			include[id] = true
			-- Switchable nodes (alternate ascendancies such as Abyssal Lich) show the spec's swapped-in version.
			local d = n.isSwitchable and spec.nodes[id] or n
			local ov = type(d.overlay) == "table" and d.overlay.unalloc and d.overlay or n.overlay
			local stats = {}
			for _, s in ipairs(d.sd or {}) do stats[#stats + 1] = stripPobCodes(s) end
			nodes[#nodes + 1] = {
				id = id, x = round1(n.x), y = round1(n.y), kind = treeNodeKind(n), name = d.dn or ("#" .. id),
				stats = stats, asc = n.ascendancyName and true or nil,
				icon = type(d.icon) == "string" and d.icon:match("^Art/(.+)%.dds$") or nil,
				-- Frame art per state (unallocated, can allocate, allocated), as in-game.
				frames = type(ov) == "table" and ov.unalloc and { ov.unalloc, ov.path, ov.alloc } or nil,
				ascMid = n.isAscendancyStart or nil,
			}
			if not n.ascendancyName then
				minX, minY, maxX, maxY = math.min(minX, n.x), math.min(minY, n.y), math.max(maxX, n.x), math.max(maxY, n.y)
			end
		end
	end
	local seen = {}
	local radii = tree.orbitRadii or {}
	local scale = tree.scaleImage or 1
	for id in pairs(include) do
		local a = tree.nodes[id]
		for _, c in ipairs(a.connections or {}) do
			local b = tree.nodes[c.id]
			local key = math.min(id, c.id) .. ":" .. math.max(id, c.id)
			if b and include[c.id] and c.id ~= id and not seen[key] and a.ascendancyName == b.ascendancyName
				and not a.classesStart and not b.classesStart then
				seen[key] = true
				local edge = { id, c.id }
				local orbit = math.abs(c.orbit or 0)
				local dx, dy = b.x - a.x, b.y - a.y
				local dist = math.sqrt(dx * dx + dy * dy)
				if orbit ~= 0 and radii[orbit + 1] then
					local r = radii[orbit + 1] * scale
					if dist < r * 2 and dist > 0 then
						local perp = math.sqrt(r * r - (dist * dist) / 4) * ((c.orbit or 0) > 0 and 1 or -1)
						edge = { id, c.id, round1(a.x + dx / 2 + perp * (dy / dist)), round1(a.y + dy / 2 - perp * (dx / dist)), round1(r) }
					end
				elseif a.g == b.g and a.o == b.o and a.o and a.o ~= 0 and radii[a.o + 1] then
					edge = { id, c.id, round1(a.group.x * scale), round1(a.group.y * scale), round1(radii[a.o + 1] * scale) }
				end
				edges[#edges + 1] = edge
			end
		end
	end
	-- The ascendancy's background picture (drawn behind its nodes).
	local ascBg
	if ascName and tree.ascendNameMap and tree.ascendNameMap[ascName] then
		local b = tree.ascendNameMap[ascName].ascendClass.background
		if b then ascBg = { image = b.image, x = round1(b.x * scale), y = round1(b.y * scale), w = b.width, h = b.height } end
	end
	return {
		key = tostring(spec.treeVersion or tree.treeVersion) .. "|" .. tostring(ascName),
		nodes = nodes, edges = edges, ascBackground = ascBg,
		bounds = { minX = round1(minX), minY = round1(minY), maxX = round1(maxX), maxY = round1(maxY) },
	}
end

-- What the build has taken (attribute picks show the chosen attribute's name and stats).
local function treeState(spec)
	local alloc, overrides = {}, {}
	for id, n in pairs(spec.allocNodes) do
		alloc[#alloc + 1] = id
		local o = spec.hashOverrides and spec.hashOverrides[id]
		if o or (n.allocMode and n.allocMode ~= 0) then
			local stats = {}
			for _, s in ipairs((o or n).sd or {}) do stats[#stats + 1] = stripPobCodes(s) end
			overrides[#overrides + 1] = { id = id, name = (o or n).dn, stats = stats, weaponSet = n.allocMode ~= 0 and n.allocMode or nil }
		end
	end
	table.sort(alloc)
	-- Centre artwork: the class (or chosen ascendancy) picture, the tree ring, and its lit part
	-- turned towards the class's start node — as PoB / the game draw it.
	local classArt
	local tree = spec.tree
	local class = tree.classes and tree.classes[spec.curClassId]
	if class and class.background then
		local b = class.background
		local image = b.image
		local asc = spec.curAscendClassId ~= 0 and class.classes and class.classes[spec.curAscendClassId]
		if asc and asc.background then image = asc.background.image end
		local scale = tree.scaleImage or 1
		local sn = spec.nodes[class.startNodeId]
		classArt = {
			image = image, x = round1(b.x * scale), y = round1(b.y * scale), w = b.width, h = b.height,
			ring = b.bg and b.bg.width or nil, active = b.active and b.active.width or nil,
			angle = sn and (math.pi / 2 + math.atan2(sn.y - b.y * scale, sn.x - b.x * scale)) or nil,
		}
	end
	return {
		alloc = alloc, overrides = overrides, classArt = classArt, jewels = collectJewels(spec),
		classStart = spec.curClass and spec.curClass.startNodeId,
		class = spec.curClassName, ascendancy = spec.curAscendClassId ~= 0 and spec.curAscendClassName or nil,
	}
end

local function sortedKeys(t)
	local keys = {}
	for k in pairs(t) do keys[#keys + 1] = k end
	table.sort(keys)
	return keys
end

local function passiveSteps(spec, start, set)
	local tree = spec.tree
	local steps, taken, remaining = {}, {}, 0
	for _ in pairs(set) do remaining = remaining + 1 end
	-- start: a node id, or a set of already-taken node ids.
	if type(start) == "table" then for id in pairs(start) do taken[id] = true end elseif start then taken[start] = true end
	while remaining > 0 do
		-- Multi-source BFS from everything taken so far, through not-yet-taken plan nodes.
		local prev, queue, head, found = {}, {}, 1, nil
		for _, id in ipairs(sortedKeys(taken)) do queue[#queue + 1] = id; prev[id] = false end
		while head <= #queue and not found do
			local id = queue[head]; head = head + 1
			local links = {}
			for _, o in ipairs(tree.nodes[id] and tree.nodes[id].linkedId or {}) do links[#links + 1] = o end
			table.sort(links)
			for _, o in ipairs(links) do
				if set[o] and not taken[o] and prev[o] == nil then
					prev[o] = id
					queue[#queue + 1] = o
					if MAJOR[spec.nodes[o].type] then found = o; break end
				end
			end
		end
		local step
		if found then
			local path, cur = {}, found
			while cur and not taken[cur] do
				table.insert(path, 1, cur)
				cur = prev[cur]
			end
			step = { target = guideNode(spec, found), path = {} }
			for i = 1, #path - 1 do step.path[#step.path + 1] = guideNode(spec, path[i]) end
			for _, id in ipairs(path) do taken[id] = true end
			remaining = remaining - #path
			step.key = tostring(found)
		else
			-- Only small nodes left: take everything still reachable as one step (BFS order).
			local reach = {}
			for i = 1, #queue do if not taken[queue[i]] then reach[#reach + 1] = queue[i] end end
			step = { path = {} }
			if #reach == 0 then
				-- Disconnected from the start (PoB won't count these either).
				step.disconnected = true
				reach = {}
				for _, id in ipairs(sortedKeys(set)) do if not taken[id] then reach[#reach + 1] = id end end
			end
			for _, id in ipairs(reach) do
				step.path[#step.path + 1] = guideNode(spec, id)
				taken[id] = true
			end
			remaining = remaining - #reach
			step.key = "s" .. tostring(reach[1])
		end
		steps[#steps + 1] = step
	end
	return steps
end

local function guide()
	local spec = build.spec
	local mainSet, ascSet = {}, {}
	for id, node in pairs(spec.allocNodes) do
		if node.type ~= "ClassStart" and node.type ~= "AscendClassStart" and node.type ~= "Mastery" then
			if node.ascendancyName then ascSet[id] = true else mainSet[id] = true end
		end
	end
	local class = spec.tree.classes[spec.curClassId]
	local ascend = spec.curAscendClassId ~= 0 and spec.curAscendClass or nil

	local skills = {}
	for i, group in ipairs(build.skillsTab.socketGroupList or {}) do
		if group.enabled ~= false and not group.source then
			local g = { index = i, main = i == build.mainSocketGroup, supports = {} }
			for _, gem in ipairs(group.gemList or {}) do
				if gem.enabled ~= false then
					local gd = gem.gemData
					local e = { name = gd and gd.name or gem.nameSpec or "?", gameId = gd and gd.gameId, level = gem.level, quality = gem.quality }
					if gd and gd.grantedEffect and gd.grantedEffect.support then
						g.supports[#g.supports + 1] = e
					elseif not g.name then
						g.name, g.gameId, g.level, g.quality = e.name, e.gameId, e.level, e.quality
					else
						g.supports[#g.supports + 1] = e
					end
				end
			end
			if g.name then skills[#skills + 1] = g end
		end
	end

	local passiveCount = 0
	for _ in pairs(mainSet) do passiveCount = passiveCount + 1 end
	return {
		class = class and class.name,
		ascendancy = ascend and ascend.name or nil,
		level = build.characterLevel,
		passiveCount = passiveCount,
		steps = passiveSteps(spec, class and class.startNodeId, mainSet),
		ascendancySteps = passiveSteps(spec, ascend and ascend.startNodeId, ascSet),
		skills = skills,
		gear = importTargets({ inventory_slots = exportInventory({}) }),
	}
end

-- ---------------------------------------------------------------------------
-- Upgrade ranking (sensitivity analysis) with PoB's what-if calculator — the same
-- one PoB's tree "Node Power" uses. Every candidate is one calc against the current build:
--   passives : nearby unallocated notables/keystones (+ path), gain per passive point
--   stats    : one generic mod added to the belt (what is +X worth to this build?)
--   gear     : each equipped item removed (how much is it carrying? lowest = upgrade first)
-- ---------------------------------------------------------------------------
local STAT_PROBES = {
	{ group = "offence", mod = "30% increased Attack Damage" },
	{ group = "offence", mod = "30% increased Spell Damage" },
	{ group = "offence", mod = "30% increased Physical Damage" },
	{ group = "offence", mod = "30% increased Elemental Damage" },
	{ group = "offence", mod = "30% increased Lightning Damage" },
	{ group = "offence", mod = "30% increased Cold Damage" },
	{ group = "offence", mod = "30% increased Fire Damage" },
	{ group = "offence", mod = "30% increased Chaos Damage" },
	{ group = "offence", mod = "30% increased Projectile Damage" },
	{ group = "offence", mod = "Adds 10 to 20 Physical Damage to Attacks" },
	{ group = "offence", mod = "Adds 5 to 30 Lightning Damage to Attacks" },
	{ group = "offence", mod = "15% increased Attack Speed" },
	{ group = "offence", mod = "15% increased Cast Speed" },
	{ group = "offence", mod = "40% increased Critical Hit Chance" },
	{ group = "offence", mod = "+30% to Critical Damage Bonus" },
	{ group = "offence", mod = "+200 to Accuracy Rating" },
	-- Gem levels, minions, damage over time: often the most valuable affix for casters and summoners.
	{ group = "offence", mod = "+1 to Level of all Spell Skills" },
	{ group = "offence", mod = "+1 to Level of all Minion Skills" },
	{ group = "offence", mod = "+1 to Level of all Projectile Skills" },
	{ group = "offence", mod = "+1 to Level of all Melee Skills" },
	{ group = "offence", mod = "Minions deal 30% increased Damage" },
	{ group = "offence", mod = "Minions have 15% increased Attack and Cast Speed" },
	{ group = "offence", mod = "30% increased Damage over Time" },
	{ group = "defence", mod = "+60 to maximum Life" },
	{ group = "defence", mod = "+60 to maximum Energy Shield" },
	{ group = "defence", mod = "+400 to Armour" },
	{ group = "defence", mod = "+400 to Evasion Rating" },
	{ group = "defence", mod = "+20% to all Elemental Resistances" },
	{ group = "defence", mod = "+20% to Chaos Resistance" },
	{ group = "attribute", mod = "+30 to Strength" },
	{ group = "attribute", mod = "+30 to Dexterity" },
	{ group = "attribute", mod = "+30 to Intelligence" },
}

local function num(v) return type(v) == "number" and v == v and v or 0 end

-- DPS used for comparisons: PoB's "Full DPS" (all skills ticked "Include in Full DPS", e.g. the
-- spells a Cast on Critical setup triggers) when the build uses it, otherwise the main skill.
-- Minion builds: the player deals nothing, their minions do (PoB keeps those numbers in output.Minion).
function minionDps(o) return type(o) == "table" and type(o.Minion) == "table" and num(o.Minion.CombinedDPS) or 0 end
-- ===========================================================================
-- Damage that needs enemies to die (heralds, explode-on-death supports, corpse explosions).
-- PoB adds it to Full DPS as if it fired all the time; a pinnacle boss is one enemy that dies
-- once, so against bosses it is left out (it still counts for clearing maps).
-- ===========================================================================
ON_KILL_IDS = {
	HeraldOfIcePlayer = true, HeraldOfThunderPlayer = true, HeraldOfAshPlayer = true, HeraldOfBloodPlayer = true,
	HeraldOfPlaguePlayer = true, UniqueAtziriHeraldPlayer = true, TriggeredFieryDeathPlayer = true,
	TriggeredXibaquasRendingPlayer = true, InfernalCryCorpseExplosionPlayer = true, TriggeredSplinterExplosionHardyTotems = true,
}
ON_KILL_CACHE = {}
function isOnKillSkill(ge)
	if not ge or not ge.id then return false end
	local c = ON_KILL_CACHE[ge.id]
	if c ~= nil then return c end
	c = ON_KILL_IDS[ge.id] or false
	if not c then
		for _, set in ipairs(ge.statSets or {}) do
			for _, st in ipairs(set.constantStats or {}) do
				local n = st[1] or ""
				if n:find("corpse_explosion", 1, true) or n:find("on_kill", 1, true) or n:find("_on_death", 1, true) or n:find("triggered_on_death", 1, true) then c = true end
			end
			for _, n in ipairs(set.stats or {}) do
				if type(n) == "string" and (n:find("corpse_explosion", 1, true) or n:find("triggered_on_death", 1, true)) then c = true end
			end
		end
	end
	ON_KILL_CACHE[ge.id] = c
	return c
end

-- Is the enemy configured as a boss right now?
function enemyIsBossNow()
	local tab = build.configTab
	local input = tab and (tab.configSets and tab.configSets[tab.activeConfigSetId] and tab.configSets[tab.activeConfigSetId].input or tab.input)
	local v = input and input.enemyIsBoss
	if v == nil then v = "Pinnacle" end -- PoB's default
	return v == "Pinnacle" or v == "Uber" or v == "Boss"
end

-- On-kill damage inside the numbers of the current calculation: { total, list = {name, dps} },
-- and whether the main skill itself is one.
function onKillDamage(o)
	local env = build.calcsTab and build.calcsTab.mainEnv
	local names, mainIs = {}, false
	for _, s in ipairs(env and env.player and env.player.activeSkillList or {}) do
		local ge = s.activeEffect and s.activeEffect.grantedEffect
		if isOnKillSkill(ge) then
			names[ge.name] = true
			if s == env.player.mainSkill then mainIs = true end
		end
	end
	local total, list = 0, {}
	for _, s in ipairs(type(o.SkillDPS) == "table" and o.SkillDPS or {}) do
		local base = s.name and (s.name:gsub(" %(.*%)$", "")) or ""
		local src = type(s.source) == "string" and (s.source:gsub(" %(.*%)$", "")) or nil
		if names[s.name] or names[base] or (src and names[src]) then
			local d = (tonumber(s.dps) or 0) * (tonumber(s.count) or 1)
			total = total + d
			list[#list + 1] = { name = s.name, dps = d }
		end
	end
	return total, list, mainIs
end

-- Damage per second as the build is scored. Against a boss, damage that needs kills is left out.
local function dpsOf(o, full)
	local v = num(full and o.FullDPS or o.CombinedDPS)
	if v <= 0 and not full then v = minionDps(o) end
	if enemyIsBossNow() then
		local ok, kill, _, mainIs = pcall(onKillDamage, o)
		if ok then
			if full then v = math.max(0, v - kill)
			elseif mainIs then v = 0 end
		end
	end
	return v
end

-- Defence numbers reported next to EHP changes, and the smallest change worth showing.
DEF_KEYS = { "Life", "EnergyShield", "Mana", "Armour", "Evasion", "FireResist", "ColdResist", "LightningResist", "ChaosResist",
	"BlockChance", "SpellBlockChance", "DeflectChance", "EvadeChance", "PhysicalDamageReduction",
	"PhysicalMaximumHitTaken", "FireMaximumHitTaken", "ColdMaximumHitTaken", "LightningMaximumHitTaken", "ChaosMaximumHitTaken" }
DEF_STEP = { Life = 1, EnergyShield = 1, Mana = 1, Armour = 5, Evasion = 5, PhysicalMaximumHitTaken = 10, FireMaximumHitTaken = 10,
	ColdMaximumHitTaken = 10, LightningMaximumHitTaken = 10, ChaosMaximumHitTaken = 10 }
for _, k in ipairs({ "FireResist", "ColdResist", "LightningResist", "ChaosResist", "BlockChance", "SpellBlockChance", "DeflectChance", "EvadeChance", "PhysicalDamageReduction" }) do DEF_STEP[k] = 0.5 end

local function delta(base, out)
	local full = num(base.FullDPS) > 0
	local b = dpsOf(base, full)
	local d = {
		dps = dpsOf(out, full) - b,
		ehp = num(out.TotalEHP) - num(base.TotalEHP),
		life = num(out.Life) - num(base.Life),
	}
	d.dpsPct = b > 0 and d.dps / b * 100 or 0
	d.ehpPct = num(base.TotalEHP) > 0 and d.ehp / base.TotalEHP * 100 or 0
	-- What actually changed on the defence side, so "EHP +3%" can say why (life, a resistance, armour…).
	local def
	for _, k in ipairs(DEF_KEYS) do
		local a, z = num(base[k]), num(out[k])
		local step = DEF_STEP[k] or 1
		if math.abs(z - a) >= step then
			def = def or {}
			def[#def + 1] = { key = k, from = a, to = z }
		end
	end
	d.def = def
	return d
end

-- Gear contribution is "with" minus "without": swap the ends so it reads without → with.
function flipDef(def)
	if not def then return nil end
	local r = {}
	for i, c in ipairs(def) do r[i] = { key = c.key, from = c.to, to = c.from } end
	return r
end

-- ---------------------------------------------------------------------------
-- Survival and playability checks: what this build lacks, in plain numbers (not just "EHP").
-- Targets are rough guides for mapping at the build's level, scaled down for lower levels.
-- ---------------------------------------------------------------------------
-- Mana regen vs cost while casting all the time; seconds until empty when it doesn't keep up.
-- ok: keeps up or lasts 15 s; warn: 6 s.
function manaSustain(out)
	local cost = num(out.ManaPerSecondCost)
	local sustain = num(out.ManaRegenRecovery) + num(out.ManaLeechGainRate)
	local pool = num(out.ManaUnreserved) > 0 and num(out.ManaUnreserved) or num(out.Mana)
	-- Eldritch Battery: energy shield pays for skills too.
	local modDB = build.calcsTab.mainEnv and build.calcsTab.mainEnv.modDB
	if modDB and modDB:Flag(nil, "EnergyShieldProtectsMana") then
		sustain = sustain + num(out.EnergyShieldRegenRecovery) + num(out.EnergyShieldRecharge)
		pool = pool + num(out.EnergyShield)
	end
	local seconds = sustain >= cost and math.huge or pool / (cost - sustain)
	local status = (cost <= 0 or seconds >= 15) and "ok" or (seconds >= 6 and "warn" or "bad")
	return { cost = cost, sustain = sustain, pool = pool, seconds = seconds ~= math.huge and seconds or nil, status = status }
end

function survivalChecks(out)
	out = out or build.calcsTab.mainOutput or {}
	local level = build.characterLevel or 90
	local scale = math.min(1, math.max(0.15, level / 90))
	local checks = {}
	local function add(c) checks[#checks + 1] = c end
	-- Elemental resistances at their cap.
	for _, el in ipairs({ "Fire", "Cold", "Lightning" }) do
		local res, cap = num(out[el .. "Resist"]), num(out[el .. "ResistMax"]) > 0 and num(out[el .. "ResistMax"]) or 75
		add({ id = el:lower() .. "Resist", group = "survival", status = res >= cap and "ok" or (res >= cap - 15 and "warn" or "bad"), value = res, target = cap })
	end
	local chaos = num(out.ChaosResist)
	add({ id = "chaosResist", group = "survival", status = chaos >= 0 and "ok" or (chaos >= -30 and "warn" or "bad"), value = chaos, target = 0 })
	-- Biggest single hit you survive, weakest damage type.
	local weakest, minHit
	for _, dt in ipairs({ "Physical", "Fire", "Cold", "Lightning", "Chaos" }) do
		local v = num(out[dt .. "MaximumHitTaken"])
		if v > 0 and (not minHit or v < minHit) then weakest, minHit = dt, v end
	end
	if minHit then
		local target = math.floor(4500 * scale)
		add({ id = "maxHit", group = "survival", status = minHit >= target and "ok" or (minHit >= target * 0.6 and "warn" or "bad"), value = minHit, target = target, type = weakest })
	end
	-- Pool: what a physical hit has to get through (PoB counts Mind over Matter, Eldritch Battery…).
	local pool = num(out.PhysicalTotalPool) > 0 and num(out.PhysicalTotalPool) or (num(out.Life) + num(out.EnergyShield))
	local poolTarget = math.floor(3000 * scale)
	add({ id = "pool", group = "survival", status = pool >= poolTarget and "ok" or (pool >= poolTarget * 0.7 and "warn" or "bad"), value = pool, target = poolTarget, life = num(out.Life), es = num(out.EnergyShield) })
	-- A way to take less physical damage: armour, evasion, block or deflection.
	local layers = {
		armour = num(out.PhysicalDamageReduction), evade = num(out.EvadeChance),
		block = num(out.BlockChance), deflect = num(out.DeflectChance),
	}
	local mitigated = layers.armour >= 25 or layers.evade >= 35 or layers.block >= 25 or layers.deflect >= 25
	local some = layers.armour >= 10 or layers.evade >= 15 or layers.block >= 10 or layers.deflect >= 10
	-- A big enough pool (e.g. energy shield casters) can stand in for it: then it is only a warning.
	local bigPool = minHit and minHit >= 4500 * scale
	add({ id = "mitigation", group = "survival", status = mitigated and "ok" or ((some or bigPool) and "warn" or "bad"), armour = layers.armour, evade = layers.evade, block = layers.block, deflect = layers.deflect })
	-- Recovery per second (regeneration, leech, energy shield recharge) as a share of the pool.
	local rec = num(out.LifeRegenRecovery) + num(out.LifeLeechGainRate) + num(out.EnergyShieldRegenRecovery)
	local recharge = num(out.EnergyShieldRecharge)
	local recPct = pool > 0 and (rec + recharge * 0.5) / pool * 100 or 0
	add({ id = "recovery", group = "survival", status = recPct >= 2 and "ok" or (recPct >= 0.7 and "warn" or "bad"), value = recPct, regen = num(out.LifeRegenRecovery), leech = num(out.LifeLeechGainRate), esRecharge = recharge })
	-- Playability: can the build actually use its skills? Nobody casts non-stop, and flasks refill
	-- mana, so the question is how long the mana lasts while casting all the time.
	local m = manaSustain(out)
	if m.cost > 0 then
		add({ id = "mana", group = "play", status = m.status, value = m.sustain, target = m.cost, seconds = m.seconds, pool = m.pool })
	end
	add({ id = "spirit", group = "play", status = num(out.SpiritUnreserved) >= 0 and "ok" or "bad", value = num(out.SpiritUnreserved) })
	local short = {}
	for _, a in ipairs({ "Str", "Dex", "Int" }) do
		local s = num(out["Req" .. a]) - num(out[a])
		if s > 0 then short[a] = s end
	end
	add({ id = "attributes", group = "play", status = next(short) and "bad" or "ok", short = next(short) and short or nil })
	local env = build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	local flags = skill and skill.skillFlags or {}
	local types = skill and skill.skillTypes or {}
	if (flags.attack or types[SkillType.Attack]) and not flags.minion and not types[SkillType.Minion] then
		local hit = num(out.HitChance)
		if hit > 0 then add({ id = "hitChance", group = "play", status = hit >= 90 and "ok" or (hit >= 75 and "warn" or "bad"), value = hit, target = 90 }) end
	end
	return checks
end

-- Concrete stats compared before / after (gear listings, support gems). Missing keys are skipped.
local GEAR_KEYS = {
	"Life", "EnergyShield", "Mana", "Spirit", "Armour", "Evasion", "FireResist", "ColdResist", "LightningResist", "ChaosResist",
	"BlockChance", "Str", "Dex", "Int", "MovementSpeedMod", "Speed", "CritChance", "CritMultiplier", "HitChance", "SpiritUnreserved",
}
local SKILL_KEYS = {
	"Speed", "CritChance", "CritMultiplier", "HitChance", "AreaOfEffectRadiusMetres", "Duration", "ProjectileCount", "ChainMax",
	"PierceCount", "Cooldown", "ManaCost", "SkillTriggerRate", "TotalDot", "BleedChanceOnHit", "PoisonChanceOnHit", "IgniteChanceOnHit",
	"ShockChanceOnHit", "FreezeChanceOnHit", "KnockbackChance", "CullPercent", "ImpaleChance", "TotalEHP", "Life", "EnergyShield",
	"SpiritUnreserved", "ManaUnreserved",
}
local LOWER_IS_BETTER = { Cooldown = true, ManaCost = true }

local function finite(v) return type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge end

local function changes(base, out, keys)
	local list = {}
	for _, k in ipairs(keys) do
		local a, b = base[k], out[k]
		if finite(a) and finite(b) and math.abs(b - a) > math.max(1e-4, math.abs(a) * 0.002) then
			local better = b > a
			if LOWER_IS_BETTER[k] then better = not better end
			list[#list + 1] = { key = k, before = a, after = b, better = better }
		end
	end
	return list
end

-- Sum of attribute shortfalls (gear or gems whose requirement is not met do not work).
local function attrShort(o)
	local s = 0
	for _, a in ipairs({ "Str", "Dex", "Int" }) do s = s + math.max(0, num(o["Req" .. a]) - num(o[a])) end
	return s
end

-- Copy of the keys we compare (PoB reuses output tables between calculations).
local function snap(o, keys)
	local t = { CombinedDPS = o.CombinedDPS, FullDPS = o.FullDPS }
	-- Minion skills: their damage is on the minion's output.
	if type(o.Minion) == "table" then t.Minion = { CombinedDPS = o.Minion.CombinedDPS } end
	for _, k in ipairs(keys) do t[k] = o[k] end
	return t
end

local function significant(d)
	return math.abs(d.dpsPct) >= 0.1 or math.abs(d.ehpPct) >= 0.1
end

local function rankPassives(calcFunc, base, maxDist, limit)
	local spec = build.spec
	local out, cache = {}, {}
	for id, node in pairs(spec.nodes) do
		local dist = node.pathDist or 1000
		if not node.alloc and (node.type == "Notable" or node.type == "Keystone") and not node.ascendancyName
			and node.modKey and node.modKey ~= "" and node.path and dist >= 1 and dist <= maxDist then
			local addNodes = {}
			for _, n in ipairs(node.path) do addNodes[n] = true end
			addNodes[node] = true
			local key = node.modKey .. "|" .. dist
			local d = cache[key]
			if not d then
				d = delta(base, calcFunc({ addNodes = addNodes }))
				cache[key] = d
			end
			if significant(d) then
				local stats = {}
				for _, s in ipairs(node.sd or {}) do stats[#stats + 1] = stripPobCodes(s) end
				out[#out + 1] = {
					id = id, name = node.dn, kind = node.type:lower(), stats = stats, cost = dist,
					dps = d.dps, dpsPct = d.dpsPct, ehp = d.ehp, ehpPct = d.ehpPct, life = d.life, def = d.def,
				}
			end
		end
	end
	-- Best value per point first (offence and defence each normalised to %).
	local function score(e) return (math.max(e.dpsPct, 0) + math.max(e.ehpPct, 0)) / e.cost end
	table.sort(out, function(a, b) return score(a) > score(b) end)
	while #out > limit do table.remove(out) end
	return out
end

local function probeItem(extraLine)
	local slot = build.itemsTab.slots["Belt"]
	local current = slot and slot.selItemId ~= 0 and build.itemsTab.items[slot.selItemId]
	local raw = current and current:BuildRaw() or "Rarity: RARE\nProbe\nRawhide Belt"
	local item = construct("Item", extraLine and (raw .. "\n" .. extraLine) or raw)
	item:BuildModList()
	return item
end

local function rankStats(calcFunc)
	local out = {}
	-- Baseline is the re-parsed belt without the probe line, so only the added mod is measured
	-- (also correct when no belt is equipped and the probe brings its own base).
	local okBase, plain = pcall(probeItem, nil)
	if not okBase then print("probe baseline failed: " .. tostring(plain)); return out end
	local base = calcFunc({ repSlotName = "Belt", repItem = plain })
	for _, p in ipairs(STAT_PROBES) do
		local ok, item = pcall(probeItem, p.mod)
		if not ok then print("probe failed: " .. tostring(item)) end
		if ok and item then
			local d = delta(base, calcFunc({ repSlotName = "Belt", repItem = item }))
			if significant(d) then
				out[#out + 1] = { group = p.group, mod = p.mod, dps = d.dps, dpsPct = d.dpsPct, ehp = d.ehp, ehpPct = d.ehpPct, life = d.life, def = d.def }
			end
		end
	end
	return out
end

local function rankGear(calcFunc, base)
	local out = {}
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		local item = not slot.nodeId and slot.selItemId and slot.selItemId ~= 0 and build.itemsTab.items[slot.selItemId]
		if item and data.buildFileInventorySlotMap[slot.slotName] and not slot.slotName:match("Swap") then
			-- Removing the item: the loss is what it currently contributes.
			local d = delta(base, calcFunc({ repSlotName = slot.slotName, repItem = nil }))
			out[#out + 1] = {
				slot = slot.slotName, name = item.name, rarity = item.rarity, base = item.baseName, title = item.title,
				dps = -d.dps, dpsPct = -d.dpsPct, ehp = -d.ehp, ehpPct = -d.ehpPct, life = -d.life, def = flipDef(d.def),
			}
		end
	end
	return out
end

local function upgrades(opts)
	local t0 = os.clock()
	local calcFunc, base = build.calcsTab:GetMiscCalculator()
	local res = {
		base = { dps = dpsOf(base, num(base.FullDPS) > 0), ehp = num(base.TotalEHP), life = num(base.Life), fullDps = num(base.FullDPS) > 0 },
		passives = rankPassives(calcFunc, base, tonumber(opts.maxDistance) or 10, tonumber(opts.limit) or 40),
		stats = rankStats(calcFunc),
		gear = rankGear(calcFunc, base),
	}
	res.seconds = os.clock() - t0
	return res
end

-- ---------------------------------------------------------------------------
-- Trade search: builds a query for the official trade site (the app opens it in the
-- user's browser; nothing is sent from here). Rares use PoB's own weighted-sum generator:
-- every trade mod that can roll on the slot is tried on a blank item and weighted by how
-- much it raises DPS / EHP. Uniques are searched by name.
-- ---------------------------------------------------------------------------
local tradeHelpers, tradeGen, tradeModText, uniqueBases

local function tradeGenerator()
	if not tradeGen then
		tradeHelpers = LoadModule("Classes/TradeHelpers")
		tradeGen = construct("TradeQueryGenerator", { itemsTab = build.itemsTab })
		tradeModText = {}
		for _, group in pairs(tradeGen.modData) do
			for _, entry in pairs(group) do
				if type(entry) == "table" and entry.tradeMod then tradeModText[entry.tradeMod.id] = entry.tradeMod.text end
			end
		end
	end
	tradeGen.queryTab = { itemsTab = build.itemsTab }
	tradeGen.itemsTab = build.itemsTab
	return tradeGen
end

-- Unique name -> base type, from PoB's unique list (first two lines of each entry).
local function uniqueBase(name)
	if not uniqueBases then
		uniqueBases = {}
		for _, list in pairs(data.uniques or {}) do
			for _, raw in pairs(list) do
				local title, base = raw:match("^%s*([^\n]-)%s*\n%s*([^\n]-)%s*\n")
				if title and base and not uniqueBases[title] then uniqueBases[title] = base end
			end
		end
	end
	return uniqueBases[name]
end

local TRADE_WEIGHTS = {
	balanced = { { stat = "FullDPS", weightMult = 1.0 }, { stat = "TotalEHP", weightMult = 0.5 } },
	dps = { { stat = "FullDPS", weightMult = 1.0 } },
	defence = { { stat = "TotalEHP", weightMult = 1.0 } },
}
-- Trade site listing status; "available" = instant buyout or in person while online.
local TRADE_STATUS = { securable = 1, available = 2, online = 4, any = 5 }

local function tradeUniqueQuery(name, base, status)
	return {
		status = { option = status },
		name = name,
		type = base,
		stats = { { type = "and", filters = {} } },
	}
end

-- opts: slot (PoB slot name), unique (name, searches that unique instead), focus
-- (balanced|dps|defence), status, levelCap (default true: items you can equip now).
local function tradeQuery(opts)
	local t0 = os.clock()
	local status = TRADE_STATUS[opts.status] and opts.status or "available"
	if opts.unique then
		local name = tostring(opts.unique)
		return { kind = "unique", query = tradeUniqueQuery(name, opts.base or uniqueBase(name), status), name = name, mods = {}, seconds = os.clock() - t0 }
	end
	local slotName = tostring(opts.slot or "")
	local slot = build.itemsTab.slots[slotName]
	if not slot then error("!" .. L("找不到裝備欄位：", "Unknown gear slot: ") .. slotName, 0) end
	local existing = build.itemsTab.items[slot.selItemId]
	if existing and existing.rarity == "UNIQUE" and opts.sameUnique then
		return { kind = "unique", query = tradeUniqueQuery(existing.title, existing.baseName, status), name = existing.title, mods = {}, seconds = os.clock() - t0 }
	end

	local gen = tradeGenerator()
	local categoryStr, category = tradeHelpers.getTradeCategory(slotName, existing)
	if category == "Jewel" then category = "BaseJewel" end
	if not category or not categoryStr then
		error("!" .. L("這個欄位（" .. slotName .. "）無法用加權方式搜尋", "This slot (" .. slotName .. ") can't be searched by weights"), 0)
	end
	local statWeights = TRADE_WEIGHTS[opts.focus] or TRADE_WEIGHTS.balanced
	local testItem = construct("Item", "Rarity: RARE\nStat Tester\n" .. (existing and existing.baseName or "Diamond"))
	local calcFunc, baseOutput = build.calcsTab:GetMiscCalculator()
	local blankOutput = calcFunc({ repSlotName = slotName, repItem = testItem })
	gen.modWeights = {}
	gen.alreadyWeightedMods = {}
	gen.tradeTypeIndex = TRADE_STATUS[status]
	gen.calcContext = {
		itemCategoryQueryStr = categoryStr,
		itemCategory = category,
		special = {},
		testItem = testItem,
		baseOutput = baseOutput,
		baseStatValue = gen.WeightedRatioOutputs(baseOutput, blankOutput, statWeights) * 1000,
		calcFunc = calcFunc,
		options = {
			statWeights = statWeights,
			includeCorrupted = opts.corrupted ~= false,
			includeMirrored = true,
			includeRunes = false,
			maxLevel = opts.levelCap ~= false and build.characterLevel or nil,
		},
		slot = slot,
		requiredMods = {},
		blockedMods = {},
	}
	-- ExecuteQuery yields now and then (it was written for PoB's frame loop): drive it to the end.
	local co = coroutine.create(gen.ExecuteQuery)
	repeat
		local ok, err = coroutine.resume(co, gen)
		if not ok then error(err, 0) end
	until coroutine.status(co) == "dead"
	local query, queryErr
	gen.requesterCallback = function(_, q, e) query, queryErr = q, e end
	gen.requesterContext = {}
	local closePopup = main.ClosePopup
	main.ClosePopup = function() end
	local ok, err = pcall(gen.FinishQuery, gen)
	main.ClosePopup = closePopup
	if not ok then error(err, 0) end
	if queryErr or not query then
		error("!" .. L("找不到能提升這個欄位的詞綴", "No mods were found that improve this slot"), 0)
	end
	local weightGroup = query.stats[1]
	local mods = {}
	for i, f in ipairs(weightGroup.filters) do
		if i > 10 then break end
		mods[i] = { id = f.id, text = (tradeModText[f.id] or f.id):gsub("\n", " / "), weight = f.value.weight }
	end
	return {
		kind = "weighted",
		query = query,
		slot = slotName,
		category = categoryStr,
		current = existing and existing.name or nil,
		currentItem = existing and itemInfo(slotName, existing) or nil,
		mods = mods,
		filterCount = #weightGroup.filters,
		minWeight = weightGroup.value and weightGroup.value.min or 0,
		-- What the item now in the slot is worth to this build (with it vs a blank item): the
		-- market compares listings against it ("how close to the goal's item").
		slotValue = {
			baseDps = dpsOf(baseOutput, num(baseOutput.FullDPS) > 0), blankDps = dpsOf(blankOutput, num(blankOutput.FullDPS) > 0),
			baseEhp = num(baseOutput.TotalEHP), blankEhp = num(blankOutput.TotalEHP),
		},
		maxLevel = gen.calcContext.options.maxLevel,
		seconds = os.clock() - t0,
	}
end

-- ---------------------------------------------------------------------------
-- "What am I missing": diff my build against a target build (e.g. an imported plan).
-- Missing passives come as takeable steps starting from my current tree.
-- ---------------------------------------------------------------------------
local function snapshot()
	local spec = build.spec
	local s = { passives = {}, skills = {}, class = spec.curClassName, ascendancy = spec.curAscendClassId ~= 0 and spec.curAscendClassName or nil }
	for id, n in pairs(spec.allocNodes) do
		if n.type ~= "ClassStart" and n.type ~= "AscendClassStart" and n.type ~= "Mastery" then s.passives[id] = true end
	end
	for _, group in ipairs(build.skillsTab.socketGroupList or {}) do
		if group.enabled ~= false and not group.source then
			local g
			for _, gem in ipairs(group.gemList or {}) do
				local gd = gem.gemData
				if gem.enabled ~= false and gd then
					if not (gd.grantedEffect and gd.grantedEffect.support) and not g then
						g = { name = gd.name, gameId = gd.gameId, level = gem.level or 0, supports = {}, supportList = {} }
					elseif g then
						g.supports[gd.name] = gem.level or 0
						g.supportList[#g.supportList + 1] = { name = gd.name, gameId = gd.gameId }
					end
				end
			end
			if g then s.skills[#s.skills + 1] = g end
		end
	end
	return s
end

local function compareBuilds(myXml, targetXml)
	loadBuildFromXML(targetXml, "target")
	local t = snapshot()
	loadBuildFromXML(myXml, "mine")
	local m = snapshot()
	local spec = build.spec
	local warnings = {}
	if t.class ~= m.class then
		warnings[#warnings + 1] = L("職業不同（你：" .. tostring(m.class) .. "，目標：" .. tostring(t.class) .. "），天賦差異只能參考", "Different class (you: " .. tostring(m.class) .. ", target: " .. tostring(t.class) .. "); the passive diff is only a rough guide")
	elseif t.ascendancy and t.ascendancy ~= m.ascendancy then
		warnings[#warnings + 1] = L("昇華不同（你：" .. tostring(m.ascendancy or "未昇華") .. "，目標：" .. t.ascendancy .. "）", "Different ascendancy (you: " .. tostring(m.ascendancy or "none") .. ", target: " .. t.ascendancy .. ")")
	end

	local missingMain, missingAsc, extra = {}, {}, {}
	local missingCount = 0
	for id in pairs(t.passives) do
		if not m.passives[id] and spec.nodes[id] then
			missingCount = missingCount + 1
			if spec.nodes[id].ascendancyName then missingAsc[id] = true else missingMain[id] = true end
		end
	end
	for id in pairs(m.passives) do
		if not t.passives[id] then extra[#extra + 1] = guideNode(spec, id) end
	end
	table.sort(extra, function(a, b) return a.name < b.name end)
	local taken = {}
	for id in pairs(spec.allocNodes) do taken[id] = true end

	-- Skills: match target groups to mine by active gem name.
	local mine = {}
	for _, g in ipairs(m.skills) do mine[g.name] = mine[g.name] or g end
	local skills = {}
	for _, tg in ipairs(t.skills) do
		local mg = mine[tg.name]
		local entry = { name = tg.name, gameId = tg.gameId, targetLevel = tg.level, have = mg ~= nil, level = mg and mg.level or nil, missingSupports = {}, extraSupports = {} }
		for _, sup in ipairs(tg.supportList) do
			if not (mg and mg.supports[sup.name]) then entry.missingSupports[#entry.missingSupports + 1] = sup end
		end
		if mg then
			for _, sup in ipairs(mg.supportList) do
				if not tg.supports[sup.name] then entry.extraSupports[#entry.extraSupports + 1] = sup end
			end
		end
		entry.ok = entry.have and #entry.missingSupports == 0 and (entry.level or 0) >= (tg.level or 0)
		skills[#skills + 1] = entry
	end

	local targetCount = 0
	for _ in pairs(t.passives) do targetCount = targetCount + 1 end
	return {
		warnings = warnings,
		targetPassives = targetCount,
		matchedPassives = targetCount - missingCount,
		missingSteps = passiveSteps(spec, taken, missingMain),
		missingAscendancy = passiveSteps(spec, taken, missingAsc),
		extraPassives = extra,
		skills = skills,
	}
end

-- ---------------------------------------------------------------------------
-- Commands
-- ---------------------------------------------------------------------------
local commands = {}

-- req.code: my build; req.targetCode: the build I'm working towards.
function commands.compare(req)
	return compareBuilds(decodeBuildCode(req.code), decodeBuildCode(req.targetCode))
end

function commands.upgrades(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	if req.mainSkill then
		build.mainSocketGroup = tonumber(req.mainSkill)
		build.buildFlag = true
	end
	recalc()
	return upgrades(req)
end

-- ---------------------------------------------------------------------------
-- Unique ideas: every unique that fits a gear slot, tried in place of the current item.
-- Uniques are often worn for one special line rather than their stats, and PoB doesn't model
-- every special line, so each one also reports which lines are "special" (conditional,
-- converts, triggers, grants…), which ones PoB ignores, and whether a special line mentions
-- something this build uses (its skill's tags, element, minions…).
-- ---------------------------------------------------------------------------
local uniqueItems -- parsed once: { item, type }

local function allUniques()
	if uniqueItems then return uniqueItems end
	uniqueItems = {}
	for kind, list in pairs(data.uniques or {}) do
		if kind ~= "race" then
			for _, raw in pairs(list) do
				local ok, item = pcall(construct, "Item", raw, "UNIQUE", true)
				if ok and item and item.base and item.name then
					uniqueItems[#uniqueItems + 1] = { item = item, raw = raw, kind = kind }
				end
			end
		end
	end
	table.sort(uniqueItems, function(a, b) return a.item.name < b.item.name end)
	return uniqueItems
end

-- Plain stat lines ("+70 to maximum Life", "30% increased Armour") vs special effects.
local PLAIN_STAT = {
	"^[+-]?[%d%.]+%%? to ", "^[%d%.]+%% increased ", "^[%d%.]+%% reduced ", "^Adds [%d%.]+ to [%d%.]+ ",
	"^[%d%.]+ Life Regeneration per second", "^[%d%.]+%% of .- Leeched as ", "^[+-][%d%.]+%% to ",
}
local SPECIAL_WORDS = {
	" per ", " while ", "^while ", " if ", " when ", "^when ", " for each", " during ", " on kill", " on hit",
	"recently", "instead", "cannot", "can't", "chance to", "^gain", " gain ", "grants", "trigger", "convert",
	"as extra", " lose ", "your ", "^you ", " you ", "enemies", "allies", "presence", "skills? ", "%% more ",
	"%% less ",
}
local function isSpecialLine(line)
	local l = line:lower():gsub(" per second", "")
	for _, w in ipairs(SPECIAL_WORDS) do if l:find(w) then return true end end
	for _, p in ipairs(PLAIN_STAT) do if line:find(p) then return false end end
	return true
end

-- Gem tags too broad to say anything about a unique ("attack" is on half of all lines).
local GENERIC_TAGS = {
	grants_active_skill = true, support = true, attack = true, spell = true, area = true, duration = true,
	dexterity = true, strength = true, intelligence = true, repeatable = true, payoff = true, buff = true,
	persistent = true, barrageable = true, travel = true,
}
-- Words describing this build: its main skill's gem tags, damage element, archetype.
local function buildWords()
	local words = {}
	local env = build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	local gd = skill and skill.activeEffect and skill.activeEffect.gemData
	for tag in pairs(gd and gd.tags or {}) do
		if type(tag) == "string" and #tag > 3 and not GENERIC_TAGS[tag] then
			words[#words + 1] = tag:gsub("_", " ")
		end
	end
	local out = build.calcsTab.mainOutput or {}
	-- Damage types that make up at least a fifth of the hit.
	local src = out.MainHand or out
	local avg, total = {}, 0
	for _, el in ipairs({ "Physical", "Lightning", "Cold", "Fire", "Chaos" }) do
		avg[el] = num(src[el .. "StoredCombinedAvg"] or out[el .. "StoredCombinedAvg"])
		total = total + avg[el]
	end
	for el, v in pairs(avg) do
		if total > 0 and v >= total * 0.2 then words[#words + 1] = el:lower() end
	end
	local flags = skill and skill.skillFlags or {}
	if flags.minion then words[#words + 1] = "minion" end
	if flags.totem then words[#words + 1] = "totem" end
	if num(out.CritChance) >= 25 then words[#words + 1] = "critical" end
	local seen, uniq = {}, {}
	for _, w in ipairs(words) do if not seen[w] then seen[w] = true; uniq[#uniq + 1] = w end end
	return uniq
end

local function uniqueIdeas(opts)
	local t0 = os.clock()
	local slotName = tostring(opts.slot or "")
	local slot = build.itemsTab.slots[slotName]
	if not slot or slot.nodeId then error("!" .. L("找不到裝備欄位：", "Unknown gear slot: ") .. slotName, 0) end
	-- A build on its second weapon set fights with the "Swap" slots.
	local set = build.itemsTab.activeItemSet
	if slotName:match("^Weapon %d$") and set and set.useSecondWeaponSet and build.itemsTab.slots[slotName .. " Swap"] then
		slotName = slotName .. " Swap"
		slot = build.itemsTab.slots[slotName]
	end
	local current = slot.selItemId and slot.selItemId ~= 0 and build.itemsTab.items[slot.selItemId] or nil
	local calcFunc, base = build.calcsTab:GetMiscCalculator()
	local level = build.characterLevel or 100
	local words = buildWords()
	local limit = tonumber(opts.limit) or 25
	local out = {}
	for _, u in ipairs(allUniques()) do
		local item = u.item
		local fits = build.itemsTab:IsItemValidForSlot(item, slotName)
		-- Weapons: keep the weapon type, or the skills that need it stop working.
		if fits and current and current.base and slotName:match("^Weapon") and item.base.type ~= current.base.type then fits = false end
		if fits and (not current or item.name ~= current.name) then
			local ok, res = pcall(function()
				local fresh = construct("Item", u.raw, "UNIQUE", true)
				fresh:BuildModList()
				local d = delta(base, calcFunc({ repSlotName = slotName, repItem = fresh }))
				local mods, special, unsupported, hits = {}, {}, {}, {}
				local noEffect, ruled = {}, {}
				for gi, group in ipairs({ fresh.implicitModLines or {}, fresh.explicitModLines or {} }) do
					for _, ml in ipairs(group) do
						if ml.line and ml.line ~= "" and fresh:CheckModLineVariant(ml) then
							local line = ml.line:gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")
							local rolled = itemLib.applyRange(line, ml.range or 0.5, ml.valueScalar)
							mods[#mods + 1] = line
							-- Not calculated by PoB: a continuation of the previous line joins it; lines with no
							-- DPS / EHP effect are labelled as such. Lines our own rules calculate are marked.
							if ml.extra then
								if modFragment and modFragment(line) and #unsupported > 0 then
									unsupported[#unsupported] = unsupported[#unsupported] .. " " .. line
								elseif modNoEffect and modNoEffect(line) then
									noEffect[#noEffect + 1] = line
								else
									unsupported[#unsupported + 1] = line
								end
							elseif MOD_RULED and MOD_RULED[rolled:lower()] then
								ruled[#ruled + 1] = { line = line, estimate = MOD_RULED[rolled:lower()] == "estimate" or nil }
							end
							-- Base implicits (e.g. every spear grants Spear Throw) are not the unique's own effect.
							if gi == 2 and (ml.extra or isSpecialLine(rolled)) then
								if ml.extra and modFragment and modFragment(line) and #special > 0 then special[#special] = special[#special] .. " " .. line
								else special[#special + 1] = line end
								local l = line:lower()
								for _, w in ipairs(words) do
									if l:find(w, 1, true) then hits[w] = true end
								end
							end
						end
					end
				end
				local matched = {}
				for w in pairs(hits) do matched[#matched + 1] = w end
				table.sort(matched)
				local req = fresh.requirements and fresh.requirements.level or 0
				return {
					name = fresh.name, title = fresh.title, base = fresh.baseName, kind = u.kind, reqLevel = req > 0 and req or nil,
					tooHigh = req > level or nil, league = fresh.league,
					dps = d.dps, dpsPct = d.dpsPct, ehp = d.ehp, ehpPct = d.ehpPct, life = d.life, def = d.def,
					mods = mods, special = special, unsupported = #unsupported > 0 and unsupported or nil,
					noEffect = #noEffect > 0 and noEffect or nil, ruled = #ruled > 0 and ruled or nil,
					matches = #matched > 0 and matched or nil,
				}
			end)
			if ok then out[#out + 1] = res else print("unique " .. tostring(item.name) .. ": " .. tostring(res)) end
		end
	end
	-- What PoB can measure, plus a bonus for special lines that mention this build's words
	-- (often exactly the effect it is worn for, even when PoB shows ~0%).
	local function score(e)
		return e.dpsPct + 0.5 * e.ehpPct + (e.matches and 5 * #e.matches or 0) - (e.tooHigh and 1000 or 0)
	end
	for _, e in ipairs(out) do e.score = score(e) end
	table.sort(out, function(a, b) return a.score > b.score end)
	local total = #out
	while #out > limit do table.remove(out) end
	return {
		slot = slotName, current = current and { name = current.name, rarity = current.rarity } or nil,
		words = words, tried = total, uniques = out, seconds = os.clock() - t0,
	}
end

function commands.unique_ideas(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	if req.mainSkill then
		build.mainSocketGroup = tonumber(req.mainSkill)
		build.buildFlag = true
	end
	recalc()
	return uniqueIdeas(req)
end

-- ---------------------------------------------------------------------------
-- Trade listings -> PoB items -> what they would change in this build.
-- Items come normalised from the app (desktop/src/tradeApi.ts). Mods from the Taiwan site are
-- in Chinese: with translate = true each one is rebuilt from the English trade stat text of its
-- stat id, filled with the numbers from the Chinese line.
-- ---------------------------------------------------------------------------
local tradeStatText
local function englishMod(mod, translate)
	if not translate or not mod.id then return escapeGGGString(mod.text or "") end
	if not tradeStatText then
		tradeStatText = {}
		for _, cat in ipairs(LoadModule("Classes/TradeHelpers").getTradeStats() or {}) do
			for _, e in ipairs(cat.entries or {}) do tradeStatText[e.id] = e.text end
		end
	end
	local template = tradeStatText[mod.id]
	if not template then return nil end
	local nums = {}
	for n in tostring(mod.text or ""):gmatch("[+-]?%d+%.?%d*") do nums[#nums + 1] = n end
	local i = 0
	-- Keep the sign from the listing ("+120"), unless the template already has one ("+#").
	local line = template:gsub("([+-]?)#", function(sign)
		i = i + 1
		local n = nums[i] or "0"
		if sign ~= "" then return sign .. n:gsub("^[+-]", "") end
		return n
	end)
	return (line:gsub("\n.*", ""))
end

local function tradeItemRaw(it, translate)
	local lines = { "Rarity: " .. tostring(it.rarity or "RARE"):upper() }
	local rarity = tostring(it.rarity or "RARE"):upper()
	if it.name and it.name ~= "" then lines[#lines + 1] = it.name
	elseif rarity == "RARE" or rarity == "UNIQUE" then lines[#lines + 1] = "Trade Item" end
	lines[#lines + 1] = it.base
	for _, p in ipairs({ { "spirit", "Spirit" }, { "armour", "Armour" }, { "evasion", "Evasion" }, { "es", "Energy Shield" } }) do
		if it[p[1]] then lines[#lines + 1] = p[2] .. ": " .. it[p[1]] end
	end
	if it.ilvl then lines[#lines + 1] = "Item Level: " .. it.ilvl end
	if it.quality then lines[#lines + 1] = "Quality: " .. it.quality end
	if it.sockets and it.sockets > 0 then lines[#lines + 1] = "Sockets: " .. string.rep("S ", it.sockets):gsub(" $", "") end
	if it.levelReq then lines[#lines + 1] = "LevelReq: " .. it.levelReq end
	local mods = it.mods or {}
	local function add(list, prefix)
		local n = 0
		for _, m in ipairs(list or {}) do
			local line = englishMod(m, translate)
			if line and line ~= "" then
				for part in line:gmatch("[^\n]+") do lines[#lines + 1] = prefix .. part; n = n + 1 end
			end
		end
		return n
	end
	local implicitAt = #lines + 1
	lines[implicitAt] = "Implicits: 0"
	local count = add(mods.enchant, "{enchant}") + add(mods.rune, "{enchant}{rune}") + add(mods.implicit, "")
	lines[implicitAt] = "Implicits: " .. count
	add(mods.explicit, "")
	if it.mirrored then lines[#lines + 1] = "Mirrored" end
	if it.corrupted then lines[#lines + 1] = "Corrupted" end
	return table.concat(lines, "\n")
end

-- req.slot, req.items (normalised listings), req.translate. Returns one entry per item, same order.
function commands.trade_evaluate(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	if req.mainSkill then
		build.mainSocketGroup = tonumber(req.mainSkill)
		build.buildFlag = true
	end
	recalc()
	local slotName = tostring(req.slot or "")
	if not build.itemsTab.slots[slotName] then error("!" .. L("找不到裝備欄位：", "Unknown gear slot: ") .. slotName, 0) end
	local calcFunc, base = build.calcsTab:GetMiscCalculator()
	local out = {}
	for i, it in ipairs(req.items or {}) do
		local ok, res = pcall(function()
			if (not it.base or it.base == "") and it.name then it.base = uniqueBase(it.name) end
			if not it.base or it.base == "" then error(L("無法辨識底材", "unknown base")) end
			local item = construct("Item", tradeItemRaw(it, req.translate))
			if not item.base then error("PoB does not know the base \"" .. tostring(it.base) .. "\"") end
			local out = calcFunc({ repSlotName = slotName, repItem = item })
			local d = delta(base, out)
			return {
				ok = true, dps = d.dps, dpsPct = d.dpsPct, ehp = d.ehp, ehpPct = d.ehpPct, life = d.life, def = d.def,
				changes = changes(base, out, GEAR_KEYS), attrShort = { attrShort(base), attrShort(out) },
			}
		end)
		out[i] = ok and res or { ok = false, error = tostring(res):gsub("^.-:%d+: ", "") }
	end
	return { results = out }
end

-- ---------------------------------------------------------------------------
-- Support gem suggestions for one skill group: what each current support adds, which
-- compatible supports would add the most, and the best swap for the weakest current one.
-- ---------------------------------------------------------------------------
-- Recalculates and returns a copy of the main skill's numbers we compare.
local function groupOutput()
	build.buildFlag = true
	recalc()
	return snap(build.calcsTab.mainOutput or {}, SKILL_KEYS)
end

-- Short description of a support from PoB's gem data (English; the game's own text).
local function supportDescription(gd)
	local ge = gd and gd.grantedEffect
	return ge and ge.description and stripPobCodes(ge.description) or nil
end

-- Support families of a gem ("Rapid Attacks" for Rapid Attacks I/II/III); PoB's gemFamily, else the
-- name without its tier number.
function supportFamilies(gd)
	local ge = gd and gd.grantedEffect
	local fam = ge and ge.gemFamily
	if type(fam) == "table" and #fam > 0 then return fam end
	if type(gd.gemFamily) == "string" and gd.gemFamily ~= "" then
		local out = {}
		for part in gd.gemFamily:gmatch("[^,]+") do out[#out + 1] = part:match("^%s*(.-)%s*$") end
		return out
	end
	return { (gd.name or ""):gsub("%s+[IVX]+$", "") }
end

-- Optional filter set by the composer (e.g. no lineage supports).
SUPPORT_EXCLUDE = nil

-- Supports that only work under a condition the player has to meet (e.g. Hit and Run: only after
-- moving a distance). PoB counts them as always on, so they are flagged rather than trusted.
local function supportConditional(gd)
	local d = gd and gd.grantedEffect and gd.grantedEffect.description or ''
	if d:find('[Oo]nly be used') ~= nil or d:find('can only') ~= nil then return true end
	-- Glory requirement (Zerphi's Infamy): usable only as often as Life spent builds Glory.
	for _, set in ipairs(gd and gd.grantedEffect and gd.grantedEffect.statSets or {}) do
		for _, c in ipairs(set.constantStats or {}) do if c[1] == 'active_skill_requires_X_glory' then return true end end
	end
	return false
end

local function supportSuggestions(groupIndex, limit)
	local t0 = os.clock()
	limit = tonumber(limit) or 12
	local list = build.skillsTab.socketGroupList
	local orig = build.mainSocketGroup
	local index = tonumber(groupIndex) or orig
	local group = list[index]
	if not group then error("!" .. L("找不到這個技能組", "Skill group not found"), 0) end
	build.mainSocketGroup = index
	local baseOut = groupOutput()
	-- Full DPS when this group is part of it (e.g. Cast on Critical: the triggered spells count).
	local full = num(baseOut.FullDPS) > 0 and group.includeInFullDPS
	local base = dpsOf(baseOut, full)
	local activeSkill = build.calcsTab.mainEnv.player.mainSkill
	local out = { group = index, base = base, fullDps = full or nil, supports = {}, candidates = {}, utility = {}, upgrades = {} }
	-- Trying Inexorable Critical runs its correction, which stores the time between crits in the
	-- combat settings: put the build's own value back afterwards, or it leaks into later steps.
	local ctab = build.configTab
	local cinput = ctab.configSets and ctab.configSets[ctab.activeConfigSetId] and ctab.configSets[ctab.activeConfigSetId].input or ctab.input
	local savedInex, savedInexAuto = cinput.SecondsSinceInevitableCrit, INEX_AUTO
	local function resetInex()
		if cinput.SecondsSinceInevitableCrit ~= savedInex or INEX_AUTO ~= savedInexAuto then
			cinput.SecondsSinceInevitableCrit, INEX_AUTO = savedInex, savedInexAuto
			ctab:BuildModList()
		end
	end
	local function finish()
		resetInex()
		build.mainSocketGroup = orig
		groupOutput()
		out.seconds = os.clock() - t0
		return out
	end
	if not activeSkill then out.reason = "noSkill"; return finish() end
	if base <= 0 then
		-- Why there is nothing to rank: damage that only happens on kills (left out against a boss), or
		-- a skill with no damage of its own (aura, curse, buff, movement).
		local raw = num(full and baseOut.FullDPS or baseOut.CombinedDPS)
		if raw <= 0 then raw = minionDps(baseOut) end
		out.reason = raw > 0 and enemyIsBossNow() and "onKill" or "noDamage"
		return finish()
	end
	local function pct(v) return base > 0 and v / base * 100 or 0 end
	-- Improvements other than damage (speed, crit… already show up in DPS).
	local DAMAGE_KEYS = { Speed = true, CritChance = true, CritMultiplier = true, HitChance = true, TotalDot = true, SkillTriggerRate = true }
	-- Build-wide numbers: they move for reasons unrelated to what the support does to the skill
	-- (e.g. Gemling Legionnaire gains life per socketed support), so they don't make a support useful.
	local GLOBAL_KEYS = { TotalEHP = true, Life = true, EnergyShield = true, SpiritUnreserved = true, ManaUnreserved = true }
	local function improved(list)
		local n = 0
		for _, c in ipairs(list) do if c.better and not DAMAGE_KEYS[c.key] and not GLOBAL_KEYS[c.key] then n = n + 1 end end
		return n
	end

	-- Fast screening, as PoB's own gem picker does: one calculator for the build, the gem put straight
	-- into the group (no socket-group rebuild), tree / gear / requirements carried over between calls,
	-- no EHP and none of Poe2Auto's own corrections. Changes are measured against the same calculator
	-- and scaled to the corrected base; the best ones are measured again exactly below.
	local FAST = { nodeAlloc = true, requirementsItems = true, requirementsGems = true, skipEHP = true }
	local calcFunc = build.calcsTab:GetMiscCalculator()
	local function fast()
		local o = calcFunc(nil, full and true or false, FAST)
		local s = snap(o, SKILL_KEYS)
		s.SkillDPS = o.SkillDPS
		return s
	end
	local okBase, fastBaseOut = pcall(fast)
	local fastBase = okBase and dpsOf(fastBaseOut, full) or 0
	-- The corrected number may come only from Poe2Auto's own additions (e.g. Infernal Legion ignite):
	-- then every gem is measured exactly, as before.
	local exactOnly = fastBase <= 0
	local function measure()
		if exactOnly then return groupOutput(), base, baseOut end
		return fast(), fastBase, fastBaseOut
	end
	-- Put `gd` in slot `slot` (nil: as an extra gem), measure, put the old gem back.
	local function withGem(gd, slot)
		local i = slot or #group.gemList + 1
		local old = group.gemList[i]
		local g = makeGem(gd, gd.naturalMaxLevel or 1, 0)
		g.gemData = gd
		group.gemList[i] = g
		if exactOnly then build.skillsTab:ProcessSocketGroup(group) end
		local ok, res, b, bOut = pcall(measure)
		group.gemList[i] = old
		if exactOnly then build.skillsTab:ProcessSocketGroup(group) end
		if not ok then return nil end
		return (dpsOf(res, full) - b) / b * base, changes(bOut, res, SKILL_KEYS)
	end

	-- Supports already socketed in an enabled gem of an enabled group (each support gem can only be
	-- used once), and where each support family of this group sits (Rapid Attacks I / II / III: only
	-- one of a family applies, so a higher tier is tried in its place).
	local used, familySlot = {}, {}
	for _, g in ipairs(list) do
		for i, gem in ipairs(g.gemList or {}) do
			if gem.gemData and (g == group or (g.enabled ~= false and gem.enabled ~= false)) then
				used[gem.gemData.name] = true
				if g == group then for _, f in ipairs(supportFamilies(gem.gemData)) do familySlot[f] = i end end
			end
		end
	end

	-- What each current support does: the numbers that change when it is turned off. A support
	-- that adds area, duration, chains... is kept even when it adds little DPS.
	local weakest
	for i, gem in ipairs(group.gemList) do
		local gd = gem.gemData
		if gem.enabled and gd and gd.grantedEffect and gd.grantedEffect.support then
			-- Measured exactly: only a handful, and they set the swap target.
			gem.enabled = false
			local ok, without = pcall(groupOutput)
			gem.enabled = true
			resetInex()
			if ok then
				local dps = base - dpsOf(without, full)
				local effects = changes(without, baseOut, SKILL_KEYS)
				local s = {
					slot = i, name = gd.name, gameId = gd.gameId, dps = dps, pct = pct(dps),
					changes = effects, utility = improved(effects) > 0 or nil, description = supportDescription(gd),
				}
				out.supports[#out.supports + 1] = s
				-- Swap target: the weakest pure-damage support; utility supports only when nothing else is left.
				local key = s.pct + (s.utility and 1e6 or 0)
				if not weakest or key < weakest.key then weakest = { key = key, s = s } end
			end
		end
	end
	weakest = weakest and weakest.s
	groupOutput()

	-- Every compatible support not used yet, tried as an extra gem; a higher / other tier of a family
	-- already in the group is tried in that gem's place instead.
	local tried, damage, utility, upgrades = {}, {}, {}, {}
	local excluded = { used = 0, incompatible = 0 }
	local groupSkills = {}
	for _, s in ipairs(build.calcsTab.mainEnv.player.activeSkillList or {}) do
		if s.socketGroup == group then groupSkills[#groupSkills + 1] = s end
	end
	if #groupSkills == 0 then groupSkills[1] = activeSkill end
	for _, gd in pairs(data.gems) do
		local ge = gd.grantedEffect
		if ge and ge.support and not tried[gd.name] and not gd.name:match("^%[") and not UNOBTAINABLE[gd.name] and not (SUPPORT_EXCLUDE and SUPPORT_EXCLUDE(gd)) then
			tried[gd.name] = true
			local famSlot
			for _, f in ipairs(supportFamilies(gd)) do if familySlot[f] then famSlot = familySlot[f] end end
			if used[gd.name] then
				excluded.used = excluded.used + 1
			else
				-- Compatible with any active skill of the group (a Cast on Critical group: the triggered spell).
				local compatible = false
				for _, s in ipairs(groupSkills) do
					local ok, yes = pcall(calcLib.canGrantedEffectSupportActiveSkill, ge, s)
					if ok and yes then compatible = true; break end
				end
				if not compatible then
					excluded.incompatible = excluded.incompatible + 1
				else
					local dps, effects = withGem(gd, famSlot)
					if dps then
						local c = {
							name = gd.name, gameId = gd.gameId, gem = gd, dps = dps, pct = pct(dps),
							changes = effects, description = supportDescription(gd),
							lineage = gd.tags and gd.tags.lineage and true or nil,
							conditional = supportConditional(gd) or nil,
						}
						if famSlot then
							c.replace = group.gemList[famSlot].gemData and group.gemList[famSlot].gemData.name or nil
							c.slot = famSlot
							if c.pct >= 0.1 then upgrades[#upgrades + 1] = c end
						elseif c.pct >= 0.1 then damage[#damage + 1] = c
						elseif not exactOnly and (gd.name:find("Infernal Legion") or gd.name:find("Apparition") or gd.name:find("Zerphi")) then
							-- Their damage comes from Poe2Auto's own additions (PoB has none), which the fast
							-- screen leaves out: always measured exactly.
							c.forced, c.dps = c.dps, math.huge
							damage[#damage + 1] = c
						elseif c.pct > -1 and improved(effects) > 0 then utility[#utility + 1] = c end
					end
				end
			end
		end
	end
	table.sort(damage, function(a, b) return a.dps > b.dps end)
	table.sort(utility, function(a, b) return improved(a.changes) > improved(b.changes) end)
	table.sort(upgrades, function(a, b) return a.dps > b.dps end)

	-- The best ones measured again exactly (with Poe2Auto's corrections: minion skill sustain,
	-- trigger rates, damage that needs kills…), then re-ranked on those numbers. `fastDps` keeps the
	-- screening number so the swap estimate below can be corrected the same way.
	local function exact(list, n)
		for k = 1, math.min(n, #list) do list[k].fastDps = list[k].forced or list[k].dps end
		if exactOnly then return end
		for k = 1, math.min(n, #list) do
			local c = list[k]
			local i = c.slot or #group.gemList + 1
			local old = group.gemList[i]
			group.gemList[i] = makeGem(c.gem, c.gem.naturalMaxLevel or 1, 0)
			build.skillsTab:ProcessSocketGroup(group)
			local ok, res = pcall(groupOutput)
			group.gemList[i] = old
			build.skillsTab:ProcessSocketGroup(group)
			resetInex()
			if ok then
				c.dps = dpsOf(res, full) - base
				-- PoE2 1.0 data can give an infinite/NaN number for a support PoB can't model yet: keep
				-- the screening number instead of ranking it first (or crashing below).
				if c.dps ~= c.dps or c.dps == math.huge or c.dps == -math.huge then c.dps = c.fastDps end
				c.pct = pct(c.dps)
				c.changes = changes(baseOut, res, SKILL_KEYS)
			end
		end
		for _, c in ipairs(list) do if c.dps == math.huge then c.dps = c.forced or c.fastDps or 0; c.pct = pct(c.dps) end; c.forced = nil end
		-- Near-ties (within 0.05% of the base) by name, so the order never depends on table iteration.
		local step = base * 0.0005
		local function key(c) return math.floor(c.dps / step + 0.5) end
		table.sort(list, function(a, b)
			local ka, kb = key(a), key(b)
			if ka ~= kb then return ka > kb end
			return a.name < b.name
		end)
		-- Anything that no longer helps once measured exactly is dropped.
		for k = #list, 1, -1 do if list[k].pct < 0.1 then table.remove(list, k) end end
	end
	exact(damage, limit + 10)
	exact(upgrades, 3)

	-- One gem per family (the best tier), and rare (lineage) or conditional supports in their own list.
	local seenFamily = {}
	local function firstOfFamily(c)
		local fams = supportFamilies(c.gem)
		for _, f in ipairs(fams) do if seenFamily[f] then return false end end
		for _, f in ipairs(fams) do seenFamily[f] = true end
		return true
	end
	local plain, rare = {}, {}
	for _, c in ipairs(damage) do
		if firstOfFamily(c) then
			if c.lineage or c.conditional then rare[#rare + 1] = c else plain[#plain + 1] = c end
		end
	end
	local util = {}
	for _, c in ipairs(utility) do
		-- A chance to inflict a damaging ailment the skill can't deal (bleed with no physical damage…)
		-- shows up as "better" without doing anything; damaging ailments that work add DPS instead.
		local real = 0
		for _, ch in ipairs(c.changes) do
			if ch.better and not DAMAGE_KEYS[ch.key] and not GLOBAL_KEYS[ch.key] and ch.key ~= "BleedChanceOnHit" and ch.key ~= "PoisonChanceOnHit" and ch.key ~= "IgniteChanceOnHit" then real = real + 1 end
		end
		if real > 0 and not c.lineage and firstOfFamily(c) then util[#util + 1] = c end
	end
	damage, utility = plain, util

	while #damage > limit do table.remove(damage) end
	while #utility > 10 do table.remove(utility) end
	while #rare > 6 do table.remove(rare) end
	while #upgrades > 6 do table.remove(upgrades) end
	out.candidates, out.utility, out.rare, out.upgrades = damage, utility, rare, upgrades

	-- Swap: replace the weakest current support with each candidate.
	if weakest then
		for _, l in ipairs({ damage, utility, rare }) do
			for _, c in ipairs(l) do
				local dps = withGem(c.gem, weakest.slot)
				-- Same correction as the exact measurement made to the candidate on its own.
				if dps and c.fastDps then dps = dps + (c.dps - c.fastDps) end
				if dps then c.swap = { replace = weakest.name, dps = dps, pct = pct(dps), losesUtility = weakest.utility } end
			end
		end
	end
	for _, l in ipairs({ damage, utility, rare, upgrades }) do for _, c in ipairs(l) do c.gem = nil; c.slot = nil; c.fastDps = nil end end
	table.sort(out.supports, function(a, b) return a.dps > b.dps end)
	for _, s in ipairs(out.supports) do s.slot = nil end
	out.tried = 0
	for _ in pairs(tried) do out.tried = out.tried + 1 end
	out.excluded = excluded
	out.exactOnly = exactOnly or nil
	return finish()
end

function commands.support_suggestions(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	return supportSuggestions(req.group, req.limit)
end

-- ---------------------------------------------------------------------------
-- Passive path planner: spend `points` passive points greedily, each time taking the reachable
-- notable / keystone (or a small node right next to the tree) with the best value per point.
-- The build is reloaded afterwards, so nothing stays allocated.
-- ---------------------------------------------------------------------------
local PLAN_WEIGHTS = { balanced = { 1, 0.5 }, dps = { 1, 0 }, defence = { 0, 1 } }

local function planPassives(xml, name, points, focus)
	local t0 = os.clock()
	local w = PLAN_WEIGHTS[focus] or PLAN_WEIGHTS.balanced
	local spec = build.spec
	local remaining = math.max(1, math.min(60, math.floor(tonumber(points) or 10)))
	local _, start = build.calcsTab:GetMiscCalculator()
	local startOut = { CombinedDPS = num(start.CombinedDPS), TotalEHP = num(start.TotalEHP), Life = num(start.Life) }
	local steps, added = {}, {}
	while remaining > 0 do
		local calcFunc, base = build.calcsTab:GetMiscCalculator()
		local best, bestScore, cache = nil, 0, {}
		local spiritOk = num(base.SpiritUnreserved) >= 0
		for _, node in pairs(spec.nodes) do
			local dist = node.pathDist or 1000
			local big = node.type == "Notable" or node.type == "Keystone"
			if not node.alloc and not node.ascendancyName and not node.isAttribute and node.path and node.modKey and node.modKey ~= ""
				and dist >= 1 and dist <= remaining and (big or dist <= 2) then
				local addNodes = {}
				for _, n in ipairs(node.path) do addNodes[n] = true end
				addNodes[node] = true
				local key = node.modKey .. "|" .. dist
				local d = cache[key]
				if not d then
					d = delta(base, calcFunc({ addNodes = addNodes }))
					cache[key] = d
				end
				local score = (w[1] * d.dpsPct + w[2] * d.ehpPct) / dist
				if score > bestScore then best, bestScore = { node = node, d = d, cost = dist }, score end
			end
		end
		if not best then break end
		local path = {}
		for _, n in ipairs(best.node.path) do path[#path + 1] = n.id end
		spec:AllocNode(best.node)
		spec:BuildAllDependsAndPaths()
		for _, id in ipairs(path) do added[#added + 1] = id end
		local stats = {}
		for _, s in ipairs(best.node.sd or {}) do stats[#stats + 1] = stripPobCodes(s) end
		steps[#steps + 1] = {
			id = best.node.id, name = best.node.dn, kind = best.node.type:lower(), stats = stats, cost = best.cost,
			path = path, dpsPct = best.d.dpsPct, ehpPct = best.d.ehpPct, life = best.d.life, def = best.d.def,
		}
		remaining = remaining - best.cost
		build.buildFlag = true
		recalc()
	end
	local _, final = build.calcsTab:GetMiscCalculator()
	local total = delta(startOut, final)
	-- Put the build back the way it was.
	loadBuildFromXML(xml, name)
	return {
		steps = steps, added = added, used = math.max(0, math.floor(tonumber(points) or 10) - remaining),
		dps = total.dps, dpsPct = total.dpsPct, ehp = total.ehp, ehpPct = total.ehpPct, life = total.life, def = total.def,
		seconds = os.clock() - t0,
	}
end

function commands.plan_passives(req)
	local xml = decodeBuildCode(req.code)
	loadBuildFromXML(xml, req.name)
	return planPassives(xml, req.name, req.points, req.focus)
end

function commands.trade_query(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	if req.mainSkill then
		build.mainSocketGroup = tonumber(req.mainSkill)
		build.buildFlag = true
	end
	recalc()
	return tradeQuery(req)
end

-- Click-to-allocate preview: apply req.toggle (node ids, in click order) to the build's tree — an
-- unallocated node is taken with its shortest path, an allocated one is removed with everything that
-- hangs on it — and report the stats before and after plus the edited build code.
local EDIT_KEYS = {
	"CombinedDPS", "TotalEHP", "Life", "EnergyShield", "Mana", "Spirit", "Armour", "Evasion",
	"FireResist", "ColdResist", "LightningResist", "ChaosResist", "Str", "Dex", "Int", "MovementSpeedMod",
}
local function editStats()
	local o = build.calcsTab.mainOutput or {}
	local s = {}
	for _, k in ipairs(EDIT_KEYS) do s[k] = num(o[k]) end
	-- "DPS" is Full DPS when the build uses it (trigger builds: the triggered skills count too).
	s.CombinedDPS = dpsOf(o, num(o.FullDPS) > 0)
	local used, ascUsed = build.spec:CountAllocNodes()
	s.points, s.ascPoints = used, ascUsed
	return s
end

function commands.tree_edit(req)
	loadBuildFromXML(decodeBuildCode(req.code), req.name)
	if req.mainSkill then
		build.mainSocketGroup = tonumber(req.mainSkill)
		build.buildFlag = true
	end
	recalc()
	local before = editStats()
	local spec = build.spec
	local skipped = {}
	for _, id in ipairs(type(req.toggle) == "table" and req.toggle or {}) do
		local node = spec.nodes[tonumber(id)]
		if not node or node.type == "ClassStart" or node.type == "AscendClassStart" then
			skipped[#skipped + 1] = id
		elseif node.alloc then
			spec:DeallocNode(node)
		elseif node.path then
			spec:AllocNode(node)
			spec:BuildAllDependsAndPaths()
		else
			skipped[#skipped + 1] = id -- no path from the tree (e.g. another ascendancy)
		end
	end
	spec:BuildAllDependsAndPaths()
	build.buildFlag = true
	recalc()
	local state = treeState(spec)
	return {
		code = encodeBuildCode(build:SaveDB("code")),
		alloc = state.alloc, overrides = state.overrides,
		before = before, after = editStats(), skipped = skipped,
	}
end

-- req.layoutKey: the layout the caller already has; it is only sent again when it differs.
function commands.tree(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	local spec = build.spec
	local state = treeState(spec)
	local layoutKey = tostring(spec.treeVersion or spec.tree.treeVersion) .. "|" .. tostring(state.ascendancy)
	state.layoutKey = layoutKey
	if req.layoutKey ~= layoutKey then state.layout = treeLayout(spec) end
	return state
end

function commands.guide(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	if req.mainSkill then
		build.mainSocketGroup = tonumber(req.mainSkill)
		build.buildFlag = true
		recalc()
	end
	return guide()
end

-- req.plan: parsed *.build JSON (or req.json: its text). req.baseCode: keep this build's gear/config.
function commands.import_plan(req)
	local plan = req.plan
	if type(req.json) == "string" then
		local decoded, _, err = dkjson.decode((req.json:gsub("^\239\187\191", "")))
		if type(decoded) ~= "table" then error("!" .. L("不是有效的 .build 檔（JSON 解析失敗：" .. tostring(err) .. "）", "Not a valid .build file (JSON error: " .. tostring(err) .. ")"), 0) end
		plan = decoded
	end
	return importPlan(plan, req.baseCode)
end

-- Load a build and convert it to an official *.build plan. req.meta = { name, author, description, link }
function commands.export_plan(req)
	if req.code then
		loadBuildFromXML(decodeBuildCode(req.code), req.name)
	elseif req.xml then
		loadBuildFromXML(req.xml, req.name)
	end
	if req.mainSkill then
		build.mainSocketGroup = tonumber(req.mainSkill)
		build.buildFlag = true
		recalc()
	end
	return exportPlan(req.meta)
end

-- One-shot: load a build (code or xml), optionally pick the main skill, return everything.
function commands.analyze(req)
	if req.code then
		loadBuildFromXML(decodeBuildCode(req.code), req.name)
	elseif req.xml then
		loadBuildFromXML(req.xml, req.name)
	end
	if req.mainSkill then
		build.mainSocketGroup = tonumber(req.mainSkill)
		build.buildFlag = true
		recalc()
	end
	return analyze(req.mainSkill == nil)
end

function commands.ping() return { pong = true } end

function commands.new_build(req)
	newBuild()
	return summary(req.keys)
end

function commands.load_xml(req)
	loadBuildFromXML(req.xml, req.name)
	return summary(req.keys)
end

function commands.load_code(req)
	loadBuildFromXML(decodeBuildCode(req.code), req.name)
	return summary(req.keys)
end

-- req.json: character JSON from the official PoE API (string or object).
function commands.load_character(req)
	local json = type(req.json) == "string" and req.json or dkjson.encode(req.json)
	loadBuildFromJSON(json)
	recalc()
	return summary(req.keys)
end

function commands.set_level(req)
	build.characterLevel = math.min(math.max(tonumber(req.level) or 1, 1), 100)
	build.characterLevelAutoMode = false
	build.configTab:BuildModList()
	build.modFlag = true
	build.buildFlag = true
	recalc()
	return summary(req.keys)
end

-- req.text: item in the same raw text format as copying an item in game.
function commands.add_item(req)
	build.itemsTab:CreateDisplayItemFromRaw(req.text)
	if not build.itemsTab.displayItem then error("could not parse item") end
	build.itemsTab:AddDisplayItem()
	recalc()
	return summary(req.keys)
end

-- req.text: socket group text, e.g. "Fireball 20/0  1"
function commands.add_skill(req)
	build.skillsTab:PasteSocketGroup(req.text)
	if req.main ~= false then build.mainSocketGroup = #build.skillsTab.socketGroupList end
	build.buildFlag = true
	recalc()
	return summary(req.keys)
end

function commands.set_main_skill(req)
	build.mainSocketGroup = tonumber(req.index)
	build.buildFlag = true
	recalc()
	return summary(req.keys)
end

function commands.stats(req) return summary(req.keys) end

function commands.export_xml() return { xml = build:SaveDB("code") } end

function commands.export_code() return { code = encodeBuildCode(build:SaveDB("code")) } end

function commands.decode_code(req) return { xml = decodeBuildCode(req.code) } end

-- ---------------------------------------------------------------------------
-- Game data catalog and fingerprints (for the archetype library and change detection).
-- ---------------------------------------------------------------------------
local function gemSkill(gem)
	return gem and gem.grantedEffectId and data.skills and data.skills[gem.grantedEffectId] or nil
end

local function keyList(t)
	local out = {}
	for k, v in pairs(t or {}) do if v then out[#out + 1] = tostring(k) end end
	table.sort(out)
	return out
end

-- Classes, ascendancies and every gem the optimizer can use.
function commands.catalog(req)
	if not build then newBuild() end
	local tree = build.spec.tree
	local classes = {}
	for id, class in pairs(tree.classes or {}) do
		local asc = {}
		for aid, a in pairs(class.classes or {}) do
			if aid ~= 0 then asc[#asc + 1] = { id = aid, name = a.name, internalId = a.internalId } end
		end
		table.sort(asc, function(a, b) return a.id < b.id end)
		classes[#classes + 1] = { id = id, name = class.name, ascendancies = asc }
	end
	table.sort(classes, function(a, b) return a.id < b.id end)
	local gems = {}
	for gameId, gem in pairs(data.gems or {}) do
		local s = gemSkill(gem)
		gems[#gems + 1] = {
			name = gem.name, gameId = gameId, gemType = gem.gemType, tags = keyList(gem.tags),
			support = gem.tags and gem.tags.support and true or false,
			reqStr = gem.reqStr, reqDex = gem.reqDex, reqInt = gem.reqInt, maxLevel = gem.naturalMaxLevel,
			weaponTypes = s and s.weaponTypes and keyList(s.weaponTypes) or nil,
			skillTypes = s and s.skillTypes and (function()
				local names = {}
				for k, v in pairs(SkillType or {}) do if s.skillTypes[v] then names[#names + 1] = k end end
				table.sort(names)
				return names
			end)() or nil,
		}
	end
	-- Same-name gems (Mace Strike: one-hand, two-hand…): lowest gameId first, the one gemByName() uses.
	table.sort(gems, function(a, b) if a.name ~= b.name then return a.name < b.name end return tostring(a.gameId) < tostring(b.gameId) end)
	return { pobVersion = launch and launch.versionNumber or "?", classes = classes, gems = gems }
end

-- FNV-1a 32-bit over a deterministic serialisation (sorted keys, functions skipped).
local function fnv(str, h)
	h = h or 2166136261
	for i = 1, #str do
		h = bit.bxor(h, str:byte(i))
		h = bit.tobit(bit.lshift(h, 24) + h * 403)
	end
	return h
end
local function serialize(v, depth, path, out)
	local t = type(v)
	if t == "table" then
		if depth > 12 or path[v] then out[#out + 1] = "~"; return end
		path[v] = true
		local keys = {}
		for k, x in pairs(v) do
			if type(x) ~= "function" and type(x) ~= "userdata" and type(k) ~= "table" then keys[#keys + 1] = k end
		end
		table.sort(keys, function(a, b)
			local ta, tb = type(a), type(b)
			if ta ~= tb then return ta < tb end
			return a < b
		end)
		out[#out + 1] = "{"
		for _, k in ipairs(keys) do
			out[#out + 1] = tostring(k); out[#out + 1] = "="
			serialize(v[k], depth + 1, path, out)
			out[#out + 1] = ","
		end
		out[#out + 1] = "}"
		path[v] = nil
	elseif t == "number" then
		out[#out + 1] = string.format("%.10g", v)
	elseif t == "string" or t == "boolean" then
		out[#out + 1] = tostring(v)
	end
end
local function hashOf(...)
	local out = {}
	for i = 1, select("#", ...) do serialize(select(i, ...), 0, {}, out); out[#out + 1] = "|" end
	return string.format("%08x", bit.tobit(fnv(table.concat(out))) % 4294967296)
end
local ENGINE_FILES = {
	"Modules/Calcs.lua", "Modules/CalcSetup.lua", "Modules/CalcPerform.lua", "Modules/CalcOffence.lua",
	"Modules/CalcDefence.lua", "Modules/CalcActiveSkill.lua", "Modules/CalcTriggers.lua", "Modules/CalcMirages.lua",
	"Modules/CalcTools.lua", "Modules/CalcBreakdown.lua", "Modules/ModParser.lua", "Data/ModCache.lua",
}
local function fileHash(names)
	local h = 2166136261
	for _, name in ipairs(names) do
		local f = io.open(name, "rb")
		if f then
			h = fnv(f:read("*a"), fnv(name, h))
			f:close()
		end
	end
	return string.format("%08x", h % 4294967296)
end

-- Hashes of each part of the game data, so a new PoB version only reruns what it changed.
-- gems: per gem name (the gem, its granted skill and stat sets); the rest: one hash each.
-- Gem fingerprints. Computed once at start-up: PoB caches derived fields on a gem's tables once a
-- build uses it, which would change the hash although the game data did not.
function gemFingerprints()
	-- Several gems can share a name (variants): combine them in gameId order.
	local byName = {}
	for gameId, gem in pairs(data.gems or {}) do
		local sets = {}
		for i = 1, 4 do
			local id = gem["additionalStatSet" .. i]
			if id then sets[#sets + 1] = data.skills[id] end
		end
		byName[gem.name] = byName[gem.name] or {}
		table.insert(byName[gem.name], gameId .. "=" .. hashOf(gem, gemSkill(gem), sets))
	end
	local gems = {}
	for name, list in pairs(byName) do
		table.sort(list)
		gems[name] = #list == 1 and list[1]:match("=(.+)$") or hashOf(list)
	end
	return gems
end

-- Fingerprints are taken once at start-up, before any build is loaded: loading builds can change
-- PoB's data tables in place (cached fields, a 1.0 choice notable's picked option on the shared tree
-- nodes), which made the app see every library result as out of date although nothing changed.
local FINGERPRINTS
function commands.fingerprints(req)
	if FINGERPRINTS then return FINGERPRINTS end
	if not build then newBuild() end
	local gems = GEM_FINGERPRINTS or gemFingerprints()
	local nodes = {}
	-- The newest tree, not the loaded build's: an Early Access build (0_x tree) loaded before must not
	-- change the fingerprint (it did once PoE2 1.0 made 1_0 the default while old builds keep 0_5).
	local okTree, fpTree = pcall(function() return _G.main:LoadTree(latestTreeVersion) end)
	local tree = okTree and fpTree or build.spec.tree
	for id, n in pairs(tree.nodes or {}) do
		local links = {}
		for _, o in ipairs(n.linked or {}) do links[#links + 1] = o.id end
		table.sort(links)
		nodes[id] = { n.dn or n.name, n.type, n.sd, n.ascendancyName, links }
	end
	return {
		pobVersion = launch and launch.versionNumber or "?",
		engine = fileHash(ENGINE_FILES),
		tree = hashOf(nodes),
		uniques = hashOf(data.uniques),
		bases = hashOf(data.itemBases),
		global = hashOf(data.misc, data.characterConstants, data.monsterConstants, data.gameConstants),
		gems = gems,
	}
end

-- ---------------------------------------------------------------------------
-- Main loop
-- ---------------------------------------------------------------------------
local function respond(tbl)
	rawStdout:write(dkjson.encode(tbl), "\n")
	rawStdout:flush()
end

-- ---------------------------------------------------------------------------
-- Combat settings from the app (enemy and your own conditions), applied on top of every build
-- that is loaded. Only these PoB config options can be set; anything not given keeps the
-- build's own value.
-- ---------------------------------------------------------------------------
CONFIG_VARS = {
	enemyIsBoss = "list", enemyLevel = "count", enemyFireResist = "countAllowZero", enemyColdResist = "countAllowZero",
	enemyLightningResist = "countAllowZero", enemyChaosResist = "countAllowZero", enemyPhysicalReduction = "integer",
	conditionEnemyShocked = "check", conditionEnemyIgnited = "check", conditionEnemyChilled = "check",
	conditionEnemyFrozen = "check", conditionEnemyElectrocuted = "check", conditionEnemyPoisoned = "check",
	conditionEnemyBleeding = "check", conditionEnemyCursed = "check", conditionEnemyStunned = "check",
	conditionEnemyArmourBroken = "check", conditionEnemyFullLife = "check", conditionEnemyLowLife = "check",
	conditionEnemyRareOrUnique = "check", conditionEnemyMoving = "check",
	usePowerCharges = "check", useFrenzyCharges = "check", useEnduranceCharges = "check",
	conditionFullLife = "check", conditionLowLife = "check", buffOnslaught = "check", conditionLeeching = "check",
	conditionUsingFlask = "check", conditionMoving = "check", conditionKilledRecently = "check",
	conditionHitRecently = "check", conditionCritRecently = "check", conditionUsedSkillRecently = "check",
	conditionOnConsecratedGround = "check", multiplierRage = "count",
}
CONFIG = nil

local function applyConfig(cfg)
	if type(cfg) ~= "table" or next(cfg) == nil or not build or not build.configTab then return end
	local tab = build.configTab
	local input = tab.configSets and tab.configSets[tab.activeConfigSetId] and tab.configSets[tab.activeConfigSetId].input or tab.input
	local changed = false
	for var, value in pairs(cfg) do
		local kind = CONFIG_VARS[var]
		if kind == "check" then
			input[var] = value == true or nil
			changed = true
		elseif kind == "list" then
			if type(value) == "string" then input[var] = value; changed = true end
		elseif kind then
			local n = tonumber(value)
			if n then input[var] = n; changed = true end
		end
	end
	if changed then
		tab:BuildModList()
		build.buildFlag = true
		recalc()
	end
end

-- The build's own values for the settings above (shown as "build default" in the app).
function commands.config_options(req)
	if req.code then loadBuildFromXMLRaw(decodeBuildCode(req.code), req.name) end
	local tab = build.configTab
	local input = tab.configSets and tab.configSets[tab.activeConfigSetId] and tab.configSets[tab.activeConfigSetId].input or tab.input
	local out = {}
	for var, kind in pairs(CONFIG_VARS) do
		local v = input[var]
		if v == nil and kind == "list" then v = tab:GetDefaultState(var, kind) end
		out[var] = v
	end
	return { values = out }
end

-- Trigger builds (Cast on Critical, Cast on Shock…): most of the damage comes from the triggered
-- skills, which PoB only adds up in "Full DPS". When the build ticks no group "Include in Full
-- DPS", tick the main group and every group with a triggered skill, so every number and every
-- comparison (gear, passives, supports) includes the triggered damage at its simulated rate.
AUTO_FULL_DPS = nil
local function isTriggerGem(gem)
	local name = gem.gemData and gem.gemData.name or gem.nameSpec or ""
	return gem.enabled ~= false and (name:match("^Cast on ") or name:match("^Trigger ")) and true or false
end
local function autoFullDps()
	AUTO_FULL_DPS = nil
	AUTO_FULL_GROUPS = nil
	if not build or not build.skillsTab then return end
	local list = build.skillsTab.socketGroupList or {}
	for _, g in ipairs(list) do if g.includeInFullDPS then return end end
	local pick = {}
	for _, g in ipairs(list) do
		if g.enabled ~= false then
			for _, gem in ipairs(g.gemList or {}) do
				if isTriggerGem(gem) then pick[g] = true; break end
			end
		end
	end
	-- Skills PoB itself marks as triggered (item-granted triggers and the like).
	local env = build.calcsTab and build.calcsTab.mainEnv
	for _, s in ipairs(env and env.player and env.player.activeSkillList or {}) do
		if s.socketGroup and s.socketGroup.enabled ~= false and (s.triggeredBy or (s.skillData and s.skillData.triggered)) then pick[s.socketGroup] = true end
	end
	if next(pick) == nil then return end
	local main = list[build.mainSocketGroup]
	if main then pick[main] = true end
	local n = 0
	AUTO_FULL_GROUPS = {}
	for g in pairs(pick) do g.includeInFullDPS = true; n = n + 1; AUTO_FULL_GROUPS[#AUTO_FULL_GROUPS + 1] = g end
	build.buildFlag = true
	recalc()
	AUTO_FULL_DPS = n
end

-- ---------------------------------------------------------------------------
-- Build composer: turns an archetype template (shared/archetypes.json) into a full PoB build.
-- Class + ascendancy, level, standard gear for the archetype, the template's skill groups,
-- supports picked one by one by what PoB calculates, ascendancy and passive points spent
-- greedily. Every template gets the same gear quality, so results compare fairly.
-- ---------------------------------------------------------------------------
local ELEMENT_WORD = { fire = "Fire", cold = "Cold", lightning = "Lightning", chaos = "Chaos", physical = "Physical" }

-- PoB-PoE2 1.0 keys data.itemBases by metadata id (display name in base.name); earlier PoB keyed it by
-- name. These two work with both (the auto-updater can run either). Globals: main chunk local limit.
function itemBaseByName(name)
	if not name then return nil end
	if data.getItemBase then return data.getItemBase(name) end
	return data.itemBases[name]
end

local function pickBase(kind, subType, noImplicit)
	local best
	for key, b in pairs(data.itemBases) do
		local name = b.name or key
		local subOk = subType == "*" or (subType == nil and not b.subType) or b.subType == subType
		if b.type == kind and subOk and not b.hidden and not name:match("^Runemastered") and not name:match("^Runeforged") then
			local lvl = b.req and b.req.level or 0
			if lvl <= 80 then
				local def = 0
				for _, v in pairs(b.armour or {}) do if type(v) == "number" and v > 1 then def = def + v end end
				for k, v in pairs(b.weapon or {}) do if k:match("Max$") then def = def + v end end
				local score = lvl * 10000 + def - ((noImplicit and b.implicit) and 1e7 or 0)
				if not best or score > best.score then best = { name = name, score = score } end
			end
		end
	end
	return best and best.name
end

-- Mod lines per slot for an archetype (values are a solid mid-endgame rare, not a mirror item).
local function gearPlan(t)
	local el = ELEMENT_WORD[t.element or ""] or "Physical"
	local defence = t.defence or "Armour/Evasion"
	-- Chaos Inoculation sets life to 1: life lines are wasted, so the same slots roll energy shield instead.
	local ci = false
	for _, k in ipairs(t.keystones or {}) do if k == "Chaos Inoculation" then ci = true end end
	if ci and not defence:find("Energy Shield") then defence = defence .. "/Energy Shield" end
	local es = defence:find("Energy Shield") ~= nil
	local function lifeOr(n) return ci and ("+" .. math.floor(n * 0.6) .. " to maximum Energy Shield") or ("+" .. n .. " to maximum Life") end
	local function defMods(flat)
		local m = {}
		if defence:find("Armour") then m[#m + 1] = "80% increased Armour" end
		if defence:find("Evasion") then m[#m + 1] = "80% increased Evasion Rating" end
		if es then m[#m + 1] = "80% increased Energy Shield"; m[#m + 1] = "+" .. flat .. " to maximum Energy Shield" end
		return m
	end
	local damage = t.damage or "attack"
	local w = t.weapon or {}
	local ranged = w.type == "Bow" or w.type == "Crossbow"
	local plan = {}
	local weaponMods
	if damage == "spell" then
		weaponMods = { "+3 to Level of all Spell Skills", "100% increased Spell Damage", "60% increased " .. el .. " Damage",
			"80% increased Critical Hit Chance for Spells", "20% increased Cast Speed" }
	elseif damage == "minion" then
		weaponMods = { "+3 to Level of all Minion Skills", "Minions deal 80% increased Damage", "Minions have 20% increased Attack and Cast Speed" }
	else
		weaponMods = { "120% increased Physical Damage", "Adds 25 to 45 Physical Damage", "20% increased Attack Speed", "+4% to Critical Hit Chance",
			ranged and "+2 to Level of all Projectile Skills" or "+2 to Level of all Melee Skills" }
		if el ~= "Physical" then weaponMods[#weaponMods + 1] = "Adds 25 to 75 " .. el .. " Damage" end
	end
	for _, m in ipairs(t.weaponMods or {}) do weaponMods[#weaponMods + 1] = m end
	plan[#plan + 1] = { slot = "Weapon 1", kind = w.type or "Wand", subType = w.subType, mods = weaponMods }
	if t.offhand then
		local o = t.offhand
		local mods = { lifeOr(80), "+30% to Cold Resistance" }
		if o.type == "Focus" then mods = { "100% increased Energy Shield", "80% increased Spell Damage", "+30% to Cold Resistance" }
		elseif o.type == "Quiver" then mods = { "Adds 8 to 15 Physical Damage to Attacks", "30% increased Critical Damage Bonus", "+30% to Cold Resistance" }
		elseif damage == "attack" and o.type == w.type then
			-- Dual wielding (PoE2 1.0 DualWieldOnly skills): the off-hand weapon gets the same weapon mods.
			mods = {}
			for _, m in ipairs(weaponMods) do mods[#mods + 1] = m end
		end
		plan[#plan + 1] = { slot = "Weapon 2", kind = o.type, subType = o.subType, mods = mods }
	end
	local life = lifeOr(90)
	local function armour(slot, kind, flat, extra, res)
		local mods = { life }
		for _, m in ipairs(defMods(flat)) do mods[#mods + 1] = m end
		for _, m in ipairs(extra or {}) do mods[#mods + 1] = m end
		for _, r in ipairs(res) do mods[#mods + 1] = "+30% to " .. r .. " Resistance" end
		plan[#plan + 1] = { slot = slot, kind = kind, subType = defence, mods = mods }
	end
	local attack = damage == "attack"
	armour("Helmet", "Helmet", 50, attack and { "+300 to Accuracy Rating" } or nil, { "Fire", "Cold" })
	armour("Body Armour", "Body Armour", 120, { "+40 to Spirit" }, { "Fire", "Cold" })
	armour("Gloves", "Gloves", 40, attack and { "Adds 6 to 12 Physical Damage to Attacks", "10% increased Attack Speed" } or nil, { "Cold", "Lightning" })
	armour("Boots", "Boots", 40, { "30% increased Movement Speed" }, { "Fire", "Lightning" })
	local jewel = attack and { "Adds 5 to 10 Physical Damage to Attacks", "+150 to Accuracy Rating" }
		or damage == "minion" and { "Minions deal 20% increased Damage" } or { "20% increased " .. el .. " Damage" }
	local function ringMods(res)
		local m = { lifeOr(60) }
		for _, x in ipairs(jewel) do m[#m + 1] = x end
		for _, r in ipairs(res) do m[#m + 1] = "+30% to " .. r .. " Resistance" end
		return m
	end
	plan[#plan + 1] = { slot = "Ring 1", kind = "Ring", mods = ringMods({ "Cold", "Lightning" }), base = "Gold Ring" }
	plan[#plan + 1] = { slot = "Ring 2", kind = "Ring", mods = ringMods({ "Fire", "Cold" }), base = "Gold Ring" }
	plan[#plan + 1] = { slot = "Belt", kind = "Belt", mods = { lifeOr(80), "+30% to Lightning Resistance", "+30% to Fire Resistance" }, noImplicit = true }
	local amulet = { lifeOr(60), "+30% to Lightning Resistance", "30% increased Critical Damage Bonus" }
	if ci then amulet[#amulet + 1] = "20% increased maximum Energy Shield" end
	if damage == "spell" then amulet[#amulet + 1] = "+1 to Level of all Spell Skills"
	elseif damage == "minion" then amulet[#amulet + 1] = "+1 to Level of all Minion Skills" end
	plan[#plan + 1] = { slot = "Amulet", kind = "Amulet", mods = amulet, base = "Gold Amulet", fixer = true }
	return plan
end

local function equipRaw(slotName, raw)
	local tab = build.itemsTab
	local item = construct("Item", raw)
	if not item.base then return nil, "unknown base" end
	item:NormaliseQuality()
	local slot = tab.slots[slotName]
	if not slot then return nil, "no slot " .. slotName end
	local old = slot.selItemId ~= 0 and tab.items[slot.selItemId]
	tab:AddItem(item, true)
	slot:SetSelItemId(item.id)
	if old then tab:DeleteItem(old) end
	tab:PopulateSlots()
	build.buildFlag = true
	local unparsed = {}
	for _, l in ipairs(item.explicitModLines or {}) do
		if l.extra then unparsed[#unparsed + 1] = l.line end
	end
	return item, nil, unparsed
end

local function itemRaw(name, base, mods)
	return "Rarity: RARE\n" .. name .. "\n" .. base .. "\nItem Level: 82\nQuality: 20\nImplicits: 0\n" .. table.concat(mods, "\n")
end

local function gemByName(name, wantSupport)
	local best
	for gameId, gem in pairs(data.gems) do
		-- wantSupport: a support and an active skill can share a name (Unleash); the caller says which it needs.
		local okKind = not wantSupport or (gem.grantedEffect and gem.grantedEffect.support)
		if gem.name == name and okKind and (not best or gameId < best.gameId) then best = { gameId = gameId, gem = gem } end
	end
	return best and best.gem
end

local function mainOut()
	build.buildFlag = true
	recalc()
	return build.calcsTab.mainOutput or {}
end

-- Score of the current build: DPS (Full DPS when present) with defence weighted in.
local function composeScore(o, weights)
	local dps = dpsOf(o, num(o.FullDPS) > 0)
	return dps, num(o.TotalEHP)
end

-- Greedy support picking for one group: add the best support until the group is full.
local function fillSupports(index, slots, warnings)
	local group = build.skillsTab.socketGroupList[index]
	local picked = {}
	for _ = 1, slots do
		local ok, res = pcall(supportSuggestions, index, 3)
		if not ok then warnings[#warnings + 1] = "supports: " .. tostring(res); break end
		local best = res.candidates and res.candidates[1]
		-- Lineage supports (when the composer allows them) are listed apart; take one if it is better.
		local r = res.rare and res.rare[1]
		if r and (not best or r.dps > best.dps) then best = r end
		if not best or best.pct < 0.5 then
			-- Nothing adds damage: take a utility support (area, duration…) if there is one.
			best = res.utility and res.utility[1]
			if not best then break end
		end
		local gd = gemByName(best.name)
		if not gd then break end
		group.gemList[#group.gemList + 1] = makeGem(gd, gd.naturalMaxLevel or 20, 0)
		build.skillsTab:ProcessSocketGroup(group)
		picked[#picked + 1] = best.name
	end
	return picked
end

-- Spend `points` on the tree (ascendancy nodes when `ascendancy` is set), best value per point first.
-- Smallest "biggest hit you survive" over the damage types (0 when PoB has none).
local function minMaxHit(o)
	local m
	for _, dt in ipairs({ "Physical", "Fire", "Cold", "Lightning", "Chaos" }) do
		local v = num(o[dt .. "MaximumHitTaken"])
		if v > 0 and (not m or v < m) then m = v end
	end
	return m or 0
end

-- `floor`: while the weakest damage type's max hit is below it, defence counts far more
-- (survive first, then scale damage).
-- Whether a tree node belongs to `ascendancy`. Alternate ascendancies (Abyssal Lich) reuse the
-- base ascendancy's nodes: PoB swaps their text but keeps ascendancyName = the base ("Lich").
function ascNodeOf(node, ascendancy, tree)
	local n = node.ascendancyName
	if not n or not ascendancy then return false end
	if n == ascendancy then return true end
	tree = tree or build.spec.tree
	local m = tree.ascendNameMap and tree.ascendNameMap[ascendancy]
	return m ~= nil and m.ascendClass ~= nil and m.ascendClass.replace == n
end

-- Ascendancy combos from the Day-0 probe (every legal 8-point path was searched there on a generic
-- build): try each on the finished build in place of its own ascendancy nodes and keep the one that
-- scores best by the build's weights. The build's own choice stays unless a combo beats it by 0.5%.
-- Returns the chosen combo's label and score, or nil.
function tryAscCombos(asc, combos, points, weights)
	if type(combos) ~= "table" or #combos == 0 then return nil end
	local spec = build.spec
	local base = mainOut()
	local spiritBase = num(base.SpiritUnreserved)
	local save = jwSave()
	local keep = {}
	for _, id in ipairs(save.ids) do
		local n = spec.nodes[id]
		if not (n and ascNodeOf(n, asc)) or n.isAscendancyStart then keep[#keep + 1] = id end
	end
	local best, bestScore, bestLabel = nil, 0.5, nil
	for _, c in ipairs(combos) do
		local ids, seen, cost, ok = {}, {}, 0, type(c.nodeIds) == "table"
		for _, id in ipairs(keep) do ids[#ids + 1] = id; seen[id] = true end
		for _, id in ipairs(ok and c.nodeIds or {}) do
			local n = spec.nodes[id]
			if not (n and ascNodeOf(n, asc)) then ok = false; break end
			if not seen[id] then
				seen[id] = true
				ids[#ids + 1] = id
				if not n.isAscendancyStart then cost = cost + 1 end
			end
		end
		if ok and cost <= points then
			jwRestore({ ids = ids, modes = save.modes, masteries = save.masteries, class = save.class, asc = save.asc, sec = save.sec })
			local o = mainOut()
			local d = delta(base, o)
			local score = weights[1] * d.dpsPct + weights[2] * d.ehpPct
			if spiritBase >= 0 and num(o.SpiritUnreserved) < 0 then score = -math.huge end
			if score > bestScore then best, bestScore, bestLabel = ids, score, tostring(c.label) end
		end
	end
	if best then
		jwRestore({ ids = best, modes = save.modes, masteries = save.masteries, class = save.class, asc = save.asc, sec = save.sec })
	else
		jwRestore(save)
	end
	mainOut()
	return bestLabel and { label = bestLabel, score = bestScore } or nil
end

-- `fill` (ascendancy only): once nothing raises the score, keep spending on nodes that cost
-- nothing in PoB's numbers (utility PoB does not model) instead of leaving points unspent.
local function allocGreedy(points, ascendancy, weights, maxSteps, floor, fill)
	local spec = build.spec
	local remaining, steps = points, 0
	while remaining > 0 and steps < (maxSteps or 1000) do
		local calcFunc, base = build.calcsTab:GetMiscCalculator()
		local baseHit = minMaxHit(base)
		local low = floor and baseHit > 0 and baseHit < floor
		local wDps, wEhp = weights[1], weights[2]
		if low then wDps, wEhp = weights[1] * 0.3, math.max(1, weights[2]) * 1.5 end
		local best, bestScore, cache, filler = nil, 0, {}, nil
		for _, node in pairs(spec.nodes) do
			local dist = node.pathDist or 1000
			local okKind
			if ascendancy then
				okKind = ascNodeOf(node, ascendancy) and not node.isAscendancyStart
			else
				local big = node.type == "Notable" or node.type == "Keystone"
				okKind = not node.ascendancyName and not node.isAttribute and (big or dist <= 2)
			end
			if okKind and not node.alloc and node.path and node.modKey and node.modKey ~= "" and dist >= 1 and dist <= remaining then
				local addNodes = {}
				for _, n in ipairs(node.path) do addNodes[n] = true end
				addNodes[node] = true
				local key = node.modKey .. "|" .. dist
				local d = cache[key]
				if not d then
					local o2 = calcFunc({ addNodes = addNodes })
					d = delta(base, o2)
					d.hitPct = baseHit > 0 and (minMaxHit(o2) - baseHit) / baseHit * 100 or 0
					d.noSpirit = num(o2.SpiritUnreserved) < 0
					cache[key] = d
				end
				local score = (wDps * d.dpsPct + wEhp * d.ehpPct + (low and 2 * d.hitPct or 0)) / dist
				if spiritOk and d.noSpirit then score = 0 end
				if score > bestScore then best, bestScore = node, score
				elseif fill and not d.noSpirit and score > -1e-6 and score <= 0 and (not filler
					or dist < filler.pathDist or (dist == filler.pathDist and node.id < filler.id)) then filler = node end
			end
		end
		best = best or filler
		if not best then break end
		remaining = remaining - (best.pathDist or 1)
		spec:AllocNode(best)
		spec:BuildAllDependsAndPaths()
		build.buildFlag = true
		recalc()
		steps = steps + 1
	end
	return points - remaining
end

-- Persistent buffs (auras, heralds…) that fit in the spirit left over: each one is tried as its
-- own skill group and kept when it raises the build's score.
local function spiritCandidates(minion)
	local list, seen = {}, {}
	for _, gd in pairs(data.gems) do
		local ge = gd.grantedEffect
		local st = ge and ge.skillTypes
		if st and not ge.support and st[SkillType.HasReservation] and st[SkillType.Persistent]
			and (minion or not st[SkillType.Minion]) and not (gd.tags and gd.tags.lineage) and not seen[gd.name] then
			seen[gd.name] = true
			list[#list + 1] = gd.name
		end
	end
	table.sort(list)
	return list
end

local function fillSpirit(weights, deps, minion, maxBuffs)
	local list = build.skillsTab.socketGroupList
	local used, added = {}, {}
	for _, g in ipairs(list) do
		for _, gem in ipairs(g.gemList or {}) do if gem.gemData then used[gem.gemData.name] = true end end
	end
	local candidates = spiritCandidates(minion)
	local groups = {}
	-- PoB allows 9 gem groups of your own (item-granted ones don't count).
	local own = 0
	for _, g in ipairs(list) do if not g.source and g.gemList and #g.gemList > 0 then own = own + 1 end end
	maxBuffs = math.min(maxBuffs or 3, math.max(0, 9 - own))
	-- Some gems make PoB add more groups (granted skills, e.g. Thorns): undo back to this length.
	local function truncate(n) for i = #list, n + 1, -1 do table.remove(list, i) end end
	for _ = 1, maxBuffs do
		local o = mainOut()
		if num(o.SpiritUnreserved) <= 0 then break end
		local baseDps, baseEhp = composeScore(o)
		local best, bestScore
		for _, name in ipairs(candidates) do
			local gd = not used[name] and gemByName(name)
			if gd then
				local group = { label = "", enabled = true, mainActiveSkill = 1, mainActiveSkillCalcs = 1, gemList = { makeGem(gd, gd.naturalMaxLevel or 20, 0) } }
				local n0 = #list
				build.skillsTab:ProcessSocketGroup(group)
				list[#list + 1] = group
				local o2 = mainOut()
				if num(o2.SpiritUnreserved) >= 0 then
					local d2, e2 = composeScore(o2)
					local score = weights[1] * (baseDps > 0 and (d2 - baseDps) / baseDps * 100 or 0) + weights[2] * (baseEhp > 0 and (e2 - baseEhp) / baseEhp * 100 or 0)
					if score > 0.5 and (not bestScore or score > bestScore) then best, bestScore = gd, score end
				end
				truncate(n0)
				build.buildFlag = true
			end
		end
		if not best then break end
		local group = { label = "", enabled = true, mainActiveSkill = 1, mainActiveSkillCalcs = 1, gemList = { makeGem(best, best.naturalMaxLevel or 20, 0) } }
		local n0 = #list
		build.skillsTab:ProcessSocketGroup(group)
		list[#list + 1] = group
		mainOut()
		local mine = {}
		for i = n0 + 1, #list do mine[#mine + 1] = list[i] end
		groups[#groups + 1] = mine
		used[best.name] = true
		deps[best.name] = true
		added[#added + 1] = best.name
	end
	mainOut()
	return added, groups
end

-- Playability and recovery: mana that keeps up with the skill, some life recovery, accuracy for
-- attacks. Lines are added to standard rares (one kind per slot) and reported like the resist fixes.
local SUSTAIN = {
	mana = { slot = { "Ring 1", "Ring 2", "Amulet" }, lines = { "Leeches 5% of Physical Damage as Mana", "50% increased Mana Regeneration Rate", "+80 to maximum Mana", "50% increased Mana Regeneration Rate" } },
	recovery = { slot = { "Belt", "Ring 2", "Amulet" }, lines = { "Leeches 6% of Physical Damage as Life", "40 Life Regeneration per second", "40 Life Regeneration per second" } },
	accuracy = { slot = { "Gloves", "Helmet", "Ring 1" }, lines = { "+300 to Accuracy Rating", "+300 to Accuracy Rating", "+300 to Accuracy Rating" } },
}
local function sustainOk(kind, o, attack)
	if kind == "mana" then
		return manaSustain(o).status == "ok"
	elseif kind == "recovery" then
		local pool = num(o.Life) + num(o.EnergyShield)
		local rec = num(o.LifeRegenRecovery) + num(o.LifeLeechGainRate) + num(o.EnergyShieldRegenRecovery) + num(o.EnergyShieldRecharge) * 0.5
		return pool <= 0 or rec / pool * 100 >= 2
	else
		return not attack or num(o.HitChance) >= 90
	end
end

local function fixSustain(rares, attack, warnings)
	local added = {}
	for _, kind in ipairs({ "mana", "recovery", "accuracy" }) do
		local spec = SUSTAIN[kind]
		local target
		for _, s in ipairs(spec.slot) do if rares[s] then target = rares[s]; break end end
		if target then
			for _, line in ipairs(spec.lines) do
				local o = mainOut()
				if sustainOk(kind, o, attack) then break end
				-- Physical leech only helps builds that deal physical damage.
				local useful = true
				if line:find("Physical Damage as") then useful = num(o.PhysicalHitAverage or (o.MainHand and o.MainHand.PhysicalHitAverage)) > 0 or num(o.PhysicalStoredCombinedAvg) > 0 end
				if useful then
					target.mods[#target.mods + 1] = line
					equipRaw(target.slot, itemRaw("Composed " .. target.slot, target.base, target.mods))
					added[#added + 1] = line
				end
			end
		end
	end
	return added
end

-- Resists to the cap, attributes and spirit for the gems: added to the amulet ("fixer").
-- Returns what had to be added, so the result says how much the gear was stretched.
-- Attribute lines go where real gear has them, at most ATTR_CAP per item; what can't be covered
-- stays visible as a failed "attributes" check instead of an impossible +250 on one amulet.
local ATTR_CAP = 35
local ATTR_SLOTS = { "Amulet", "Ring 1", "Ring 2", "Belt", "Gloves", "Boots", "Helmet", "Body Armour", "Weapon 1", "Weapon 2" }
local SPIRIT_CAP = 60

local function fixRequirements(fixer, warnings, rares)
	local added = {}
	local given, spiritGiven = {}, 0
	for _ = 1, 3 do
		local o = mainOut()
		local extra = {}
		for _, el in ipairs({ "Fire", "Cold", "Lightning" }) do
			local over = num(o[el .. "ResistOverCap"])
			local res = num(o[el .. "Resist"])
			local cap = num(o[el .. "ResistMax"]) > 0 and num(o[el .. "ResistMax"]) or 75
			if res < cap and over <= 0 then extra[#extra + 1] = string.format("+%d%% to %s Resistance", math.ceil(cap - res), el) end
		end
		local spread = {}
		for _, a in ipairs({ { "Str", "Strength" }, { "Dex", "Dexterity" }, { "Int", "Intelligence" } }) do
			local short = math.ceil(num(o["Req" .. a[1]]) - num(o[a[1]]))
			for _, slot in ipairs(ATTR_SLOTS) do
				if short <= 0 then break end
				local item = (slot == fixer.slot and fixer) or (rares and rares[slot])
				local key = slot .. a[1]
				local room = ATTR_CAP - (given[key] or 0)
				if item and room > 0 then
					local n = math.min(room, short)
					given[key] = (given[key] or 0) + n
					short = short - n
					spread[item] = spread[item] or {}
					table.insert(spread[item], string.format("+%d to %s", n, a[2]))
				end
			end
		end
		local spiritShort = math.ceil(-num(o.SpiritUnreserved))
		if spiritShort > 0 and spiritGiven < SPIRIT_CAP then
			local n = math.min(spiritShort, SPIRIT_CAP - spiritGiven)
			spiritGiven = spiritGiven + n
			extra[#extra + 1] = string.format("+%d to Spirit", n)
		end
		if #extra == 0 and not next(spread) then break end
		for _, l in ipairs(extra) do fixer.mods[#fixer.mods + 1] = l; added[#added + 1] = l end
		spread[fixer] = spread[fixer] or {}
		for item, lines in pairs(spread) do
			for _, l in ipairs(lines) do
				item.mods[#item.mods + 1] = l
				added[#added + 1] = l
			end
			equipRaw(item.slot, itemRaw("Composed " .. item.slot, item.base, item.mods))
		end
	end
	return added
end

-- Template uniques name a slot loosely ("Ring", "Shield"…).
local UNIQUE_SLOT = {
	Weapon = "Weapon 1", ["Weapon 1"] = "Weapon 1", ["Weapon 2"] = "Weapon 2", Offhand = "Weapon 2", Shield = "Weapon 2",
	Quiver = "Weapon 2", Focus = "Weapon 2", Helmet = "Helmet", ["Body Armour"] = "Body Armour", Gloves = "Gloves",
	Boots = "Boots", Amulet = "Amulet", Belt = "Belt", Ring = "Ring", ["Ring 1"] = "Ring 1", ["Ring 2"] = "Ring 2",
}
local function findUnique(name)
	for _, u in ipairs(allUniques()) do
		if u.item.title == name or u.item.name == name then return u end
	end
end

-- Passives the template asks for by name (keystones, key notables), each by the shortest path
-- from what is allocated; `ascendancy` limits it to that ascendancy's nodes. Returns points spent.
local function allocNamed(names, budget, ascendancy, warnings)
	local spec, spent = build.spec, 0
	for _, name in ipairs(names or {}) do
		local target, exists
		for _, node in pairs(spec.nodes) do
			if node.dn == name then exists = true end
			if node.dn == name and (ascendancy and ascNodeOf(node, ascendancy) or node.ascendancyName == ascendancy) and not node.isAscendancyStart
				and (not target or (node.pathDist or 1e9) < (target.pathDist or 1e9)) then target = node end
		end
		if target and not target.alloc then
			local cost = target.pathDist or 1e9
			if target.path and cost <= budget - spent then
				spec:AllocNode(target)
				spec:BuildAllDependsAndPaths()
				spent = spent + cost
			else
				warnings[#warnings + 1] = "not enough points for " .. name
			end
		elseif not exists then
			warnings[#warnings + 1] = "passive not found: " .. name
		end
	end
	if spent > 0 then build.buildFlag = true; recalc() end
	return spent
end

local COMPOSE_WEIGHTS = { balanced = { 1, 0.5 }, dps = { 1, 0.15 }, defence = { 0.3, 1 } }

-- Pets the player captures. Tame Beast only captures a beast; in play the gem then becomes
-- "Companion: <beast>" (PoB: "Tamed Companion"), and that is what deals the damage. Summon
-- Spectre likewise needs a monster bound to it. PoB needs the pet picked (build.beastList /
-- build.spectreList), or no minion exists and the build computes 0 DPS. Pick the pet that deals
-- the most damage in this build; petOptions() later lists the best few on the finished build,
-- with where to find each, because which pet you can catch changes the damage a lot.
PET_CANDIDATES = 80
PET_MOD_TRIES = 4
PET_KINDS = {
	companion = { list = "beastList", reservation = "companionReservation", gem = "Metadata/Items/Gems/SkillGemSummonBeast", names = { ["Tamed Companion"] = true, ["Companion: {0}"] = true } },
	spectre = { list = "spectreList", reservation = "spectreReservation", names = { ["Summon Spectre"] = true, ["Spectre: {0}"] = true } },
}
-- ===========================================================================
-- Rare monster modifiers on a captured companion (Tame Beast keeps up to four of the rare's mods).
-- PoB computes companions without them; each mod is turned into lines PoB parses ("Minions …" for
-- the companion, plain lines for auras that also reach the player) and put in a custom-mods block.
-- Values: the game's PlayerMonster* mods (official game data, patch 0.5.5.10).
-- ===========================================================================
PET_MOD_MAX = 4
PET_MOD_BLOCK = "Poe2Auto companion mods"
PET_MODS = {
	{ id = "DamageGainedAsFire", zh = "之煉獄", en = "of the Inferno", lines = { "Minions gain 40% of Damage as Extra Fire Damage" } },
	{ id = "DamageGainedAsCold", zh = "之凍傷", en = "of Frostbite", lines = { "Minions gain 40% of Damage as Extra Cold Damage" } },
	{ id = "DamageGainedAsLightning", zh = "之雷鳴", en = "of Thunder", lines = { "Minions gain 40% of Damage as Extra Lightning Damage" } },
	{ id = "DamageGainedAsChaos", zh = "之末日", en = "of Armageddon", lines = { "Minions gain 40% of Damage as Extra Chaos Damage" } },
	{ id = "IncreasedSpeed", zh = "之即逝", en = "of Fleeting", lines = { "Minions have 30% increased Attack and Cast Speed", "Minions have 30% increased Movement Speed" } },
	{ id = "CriticalStrikeChance", zh = "之手術", en = "of Incision", lines = { "Minions have 300% increased Critical Hit Chance" } },
	{ id = "IncreasedAccuracy", zh = "之精密", en = "of Precision", lines = { "Minions have 200% increased Accuracy Rating" } },
	{ id = "AreaOfEffect", zh = "之巨人", en = "of Giants", lines = { "Minions have 100% more Area of Effect" } },
	{ id = "IgniteChanceIncrease", zh = "之點燃", en = "of Ignition", lines = { "Minions have 100% chance to Ignite" } },
	{ id = "ShockChanceIncrease", zh = "之導電", en = "of Shocking", lines = { "Minions have 100% chance to Shock" } },
	{ id = "AlwaysPoison", zh = "之猛毒", en = "of Venom", lines = { "Minions have 100% chance to Poison on Hit" } },
	{ id = "AlwaysBleed", zh = "之放血", en = "of Bloodletting", lines = { "Minions have 100% chance to Bleed on Hit" } },
	{ id = "FireResistance", zh = "之火山", en = "of the Volcano", lines = { "Minions have +50% to Fire Resistance", "Minions have +10% to Maximum Fire Resistance" } },
	{ id = "ColdResistance", zh = "之冰", en = "of the Ice", lines = { "Minions have +50% to Cold Resistance", "Minions have +10% to Maximum Cold Resistance" } },
	{ id = "LightningResistance", zh = "之暴風雨", en = "of the Tempest", lines = { "Minions have +50% to Lightning Resistance", "Minions have +10% to Maximum Lightning Resistance" } },
	{ id = "ChaosResistance", zh = "之流亡", en = "of Exile", lines = { "Minions have +50% to Chaos Resistance" } },
	{ id = "ExtraEnergyShield", zh = "之緩衝", en = "of Buffering", lines = { "Minions gain 25% of Maximum Life as Extra Maximum Energy Shield" } },
	{ id = "LifeRegenerationRatePercentage", zh = "之九頭蛇", en = "of the Hydra", lines = { "Minions Regenerate 2% of Life per second" } },
	-- Auras: the companion's allies are you and your minions.
	{ id = "PhysicalDamageAura", zh = "物理傷害光環", en = "Physical damage aura", aura = true, lines = { "40% increased Physical Damage", "Minions have 40% increased Physical Damage" } },
	{ id = "IncreasedSpeedAura", zh = "加速光環", en = "Haste aura", aura = true, lines = { "25% increased Attack and Cast Speed", "25% increased Movement Speed", "Minions have 25% increased Attack and Cast Speed", "Minions have 25% increased Movement Speed" } },
	{ id = "EnergyShieldAura", zh = "能量護盾光環", en = "Energy shield aura", aura = true, lines = { "Gain 30% of Maximum Life as Extra Maximum Energy Shield", "Minions gain 30% of Maximum Life as Extra Maximum Energy Shield" } },
	{ id = "ResistanceAura", zh = "抗性光環", en = "Resistance aura", aura = true, lines = { "+35% to all Elemental Resistances", "Minions have +35% to all Elemental Resistances" } },
}

function petModsSet(list)
	local tab = build.configTab
	local cs = tab.configSets and tab.configSets[tab.activeConfigSetId]
	if not cs then return end
	cs.customModsList = cs.customModsList or {}
	for i = #cs.customModsList, 1, -1 do
		if cs.customModsList[i].title == PET_MOD_BLOCK then table.remove(cs.customModsList, i) end
	end
	local lines = {}
	for _, m in ipairs(list or {}) do
		for _, l in ipairs(m.lines) do lines[#lines + 1] = l end
	end
	if #lines > 0 then table.insert(cs.customModsList, { title = PET_MOD_BLOCK, enabled = true, text = table.concat(lines, "\n") }) end
	tab:BuildModList()
	build.buildFlag = true
end

-- Score with the companion's mods: the build's DPS, the player's EHP a little (auras).
function petModsScore()
	local o = build.calcsTab.mainOutput or {}
	build.buildFlag = true
	recalc()
	o = build.calcsTab.mainOutput or {}
	return dpsOf(o, num(o.FullDPS) > 0), num(o.TotalEHP)
end

-- Greedy: add the mod that helps most until four (or nothing helps). Returns the mods and the DPS.
function petModsPick()
	local picked = {}
	local baseDps, baseEhp = petModsScore()
	local function sc(d, e) return math.log(math.max(d, 1)) + 0.5 * math.log(math.max(e, 1)) end
	local cur = sc(baseDps, baseEhp)
	local curDps = baseDps
	for _ = 1, PET_MOD_MAX do
		local best
		for _, m in ipairs(PET_MODS) do
			local used = false
			for _, p in ipairs(picked) do if p == m then used = true end end
			if not used then
				local trial = {}
				for _, p in ipairs(picked) do trial[#trial + 1] = p end
				trial[#trial + 1] = m
				petModsSet(trial)
				local d, e = petModsScore()
				local s = sc(d, e)
				if s > cur + 0.005 and (not best or s > best.s) then best = { m = m, s = s, d = d } end
			end
		end
		if not best then break end
		picked[#picked + 1] = best.m
		best.m.gain = curDps > 0 and (best.d / curDps - 1) * 100 or 0
		cur, curDps = best.s, best.d
	end
	petModsSet(picked)
	local out = {}
	for _, m in ipairs(picked) do out[#out + 1] = { id = m.id, name = L(m.zh, m.en), aura = m.aura or nil, dpsPct = m.gain } end
	return out, curDps, baseDps, picked
end

function petSet(state, id)
	local list = build[PET_KINDS[state.kind].list]
	wipeTable(list)
	list[1] = id
	for _, gem in ipairs(state.gems) do gem.skillMinion, gem.skillMinionCalcs = id, id end
	build.buildFlag = true
	-- The whole build's damage with this pet (Full DPS when the build uses it), as ranked.
	local o = mainOut()
	return dpsOf(o, num(o.FullDPS) > 0)
end
function pickPets(warnings)
	local spec = data.spectres or {}
	local companionGem = data.gems[PET_KINDS.companion.gem]
	local state = { gems = {} }
	for _, group in ipairs(build.skillsTab.socketGroupList) do
		for i, gem in ipairs(group.gemList) do
			local name = gem.gemData and gem.gemData.name or gem.nameSpec
			if name == "Tame Beast" and companionGem then
				group.gemList[i] = makeGem(companionGem, companionGem.naturalMaxLevel or 20, 0)
				build.skillsTab:ProcessSocketGroup(group)
				state.kind = state.kind or "companion"
				if state.kind == "companion" then state.gems[#state.gems + 1] = group.gemList[i] end
			else
				for kind, k in pairs(PET_KINDS) do
					if k.names[name] and (not state.kind or state.kind == kind) then
						state.kind = kind
						state.gems[#state.gems + 1] = gem
					end
				end
			end
		end
	end
	if #state.gems == 0 then return nil end
	local k = PET_KINDS[state.kind]
	-- Tamable: rare Beasts. Spectres: any monster with a spectre reservation. Rough strength
	-- first (damage per attack time), then measure the best few in this build.
	local cands = {}
	for id, m in pairs(spec) do
		-- Only monsters PoB knows a spawn area for: bosses and event monsters (no area) are not
		-- something you can go and catch, and the list can then say where to find each.
		if m[k.reservation] and data.minions[id] and m.spawnLocation and m.spawnLocation[1] and (state.kind ~= "companion" or m.monsterCategory == "Beast") then
			cands[#cands + 1] = { id = id, name = m.name, est = num(m.damage) / math.max(0.2, num(m.attackTime)) * (1 + num(m.life) * 0.1) }
		end
	end
	table.sort(cands, function(a, b) return a.est > b.est end)
	-- The same monster can be in the data more than once (one id per area): keep one per name.
	local seen, unique = {}, {}
	for _, c in ipairs(cands) do if not seen[c.name] then seen[c.name] = true; unique[#unique + 1] = c end end
	cands = unique
	-- Every candidate is measured: a rough estimate misses pets whose value is not their attacks
	-- (Infernal Legion burns with the companion's life, so a slow, sturdy beast can win).
	local measured = {}
	petModsSet({})
	for i = 1, math.min(PET_CANDIDATES, #cands) do
		local c = cands[i]
		c.dps = petSet(state, c.id)
		measured[#measured + 1] = c
	end
	table.sort(measured, function(a, b) return a.dps > b.dps end)
	if not measured[1] then return nil end
	state.cands = measured
	state.best = measured[1]
	if state.kind == "companion" then
		-- Captured rares keep their mods: pick the best four for the strongest few beasts.
		local bestMods
		for i = 1, math.min(PET_MOD_TRIES, #measured) do
			local c = measured[i]
			petSet(state, c.id)
			petModsSet({})
			local mods, dps, _, objs = petModsPick()
			c.mods, c.modObjs, c.modDps = mods, objs, dps
			if not bestMods or dps > bestMods then bestMods = dps; state.best = c end
		end
	end
	petSet(state, state.best.id)
	if state.best.modObjs then petModsSet(state.best.modObjs) end
	petSet(state, state.best.id)
	if state.kind == "companion" then
		warnings[#warnings + 1] = L("同伴：" .. state.best.name .. "（Tame Beast 抓到後的野獸）", "Companion: " .. state.best.name .. " (the beast Tame Beast captures)")
		if state.best.mods and #state.best.mods > 0 then
			local names = {}
			for _, m in ipairs(state.best.mods) do names[#names + 1] = m.name end
			warnings[#warnings + 1] = L("同伴詞綴：" .. table.concat(names, "、") .. "（抓稀有野獸時找這些）", "Companion mods: " .. table.concat(names, ", ") .. " (look for these on the rare you capture)")
		end
	else
		warnings[#warnings + 1] = L("幽魂：" .. state.best.name .. "（Summon Spectre 綁定的怪物）", "Spectre: " .. state.best.name .. " (the monster bound to Summon Spectre)")
	end
	return state
end
-- On the finished build: the best few pets (DPS, Spirit reserved, where they spawn), then the
-- build is put back on the picked one.
function petOptions(state, count)
	if not state then return nil end
	local k = PET_KINDS[state.kind]
	local opts = {}
	for i = 1, math.min(count or 6, #state.cands) do
		local c = state.cands[i]
		local m = data.spectres[c.id] or {}
		local where = {}
		for j, loc in ipairs(m.spawnLocation or {}) do if j <= 3 then where[#where + 1] = loc end end
		local o = { name = c.name, id = c.id, reservation = num(m[k.reservation]), category = m.monsterCategory, where = where }
		if state.kind == "companion" then
			petModsSet({})
			o.baseDps = petSet(state, c.id)
			local mods, dps, _, objs = petModsPick()
			o.dps, o.mods, o.modObjs = dps, mods, objs
		else
			o.dps = petSet(state, c.id)
		end
		opts[#opts + 1] = o
	end
	table.sort(opts, function(a, b) return a.dps > b.dps end)
	if state.kind == "companion" then
		for _, o in ipairs(opts) do
			if o.name == state.best.name then state.best.modObjs = o.modObjs; state.best.mods = o.mods end
		end
	end
	petModsSet(state.best.modObjs or {})
	petSet(state, state.best.id)
	-- The pet actually used may have lost first place once the tree and supports were picked.
	if opts[1] and opts[1].name ~= state.best.name then
		for _, c in ipairs(state.cands) do if c.name == opts[1].name then state.best = c end end
		state.best.modObjs, state.best.mods = opts[1].modObjs, opts[1].mods
		petModsSet(state.best.modObjs or {})
		petSet(state, state.best.id)
	end
	for _, o in ipairs(opts) do o.modObjs = nil; o.id = nil end
	return { kind = state.kind, picked = state.best.name, mods = state.best.mods, options = opts }
end

-- When the main skill computes no damage, the damage is often in another skill of the same gem
-- (Artillery Ballista: placing the totem vs the bolts it fires), another part or stat set of the
-- skill. Try those and keep the one that deals the most.
-- Can PoB's DPS of this minion skill be kept up? A commanded / cooldown skill fires only when told
-- to; with a cooldown in the data PoB caps its rate at one per cooldown (used whenever ready), but
-- without one it would count a use every cast time, which the game does not allow.
-- Does the minion use this skill on its own (not only when commanded)?
function minionSkillAutonomous(ge)
	if not ge then return false end
	for _, set in ipairs(ge.statSets or {}) do
		for _, n in ipairs(set.stats or {}) do if n == "is_commandable_skill" then return false end end
	end
	return true
end

function minionSkillSustained(ge)
	if not ge then return false end
	local limited = ge.skillTypes and ge.skillTypes[SkillType.Cooldown]
	for _, set in ipairs(ge.statSets or {}) do
		for _, n in ipairs(set.stats or {}) do
			if n == "is_commandable_skill" or n == "base_skill_show_average_damage_instead_of_dps" then limited = true end
		end
	end
	if not limited then return true end
	for _, lv in pairs(ge.levels or {}) do
		if type(lv) == "table" and num(lv.cooldown) > 0 then return true end
	end
	return false
end

-- A minion skill whose rate PoB cannot bound (commanded, no cooldown in the data) is not used for
-- the minion's damage: the best skill of the same minion that can be kept up replaces it, and with
-- none the minion counts no damage. Runs before the other adjustments (it changes the selection).
function sustainAugment()
	if SUSTAIN_BUSY then return end
	local env = build.calcsTab and build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	local minion = skill and skill.minion
	if not minion or not minion.activeSkillList or #minion.activeSkillList == 0 then return end
	local src = skill.activeEffect and skill.activeEffect.srcInstance
	if not src then return end
	local sel = src.skillMinionSkill or 1
	local cur = minion.activeSkillList[sel]
	local ge = cur and cur.activeEffect and cur.activeEffect.grantedEffect
	if not ge or minionSkillSustained(ge) then return end
	SUSTAIN_BUSY = true
	local best, bestDps = nil, 0
	for i, ms in ipairs(minion.activeSkillList) do
		local g2 = ms.activeEffect and ms.activeEffect.grantedEffect
		if i ~= sel and g2 and g2.id ~= "InfernalLegion" and minionSkillSustained(g2) then
			src.skillMinionSkill, src.skillMinionSkillCalcs = i, i
			build.buildFlag = true
			runCallback("OnFrame")
			local d = minionDps(build.calcsTab.mainOutput or {})
			if d > bestDps then best, bestDps = i, d end
		end
	end
	local pick = best or sel
	src.skillMinionSkill, src.skillMinionSkillCalcs = pick, pick
	build.buildFlag = true
	runCallback("OnFrame")
	SUSTAIN_BUSY = false
	SUSTAIN_NOTE = { src = src, fromIndex = sel, from = ge.name, to = best and minion.activeSkillList[best].activeEffect.grantedEffect.name or nil }
end

-- A minion with several commanded skills on their own cooldowns (djinns) can use them all, each
-- whenever it is ready (assumes you command them on cooldown); its own attack fills the time left.
-- DPS = Σ commanded skills (PoB caps each at one use per cooldown) + own attack × share of time
-- not spent on commanded skills (cast time × uses per second). Measured per skill with PoB.
function rotationAugment()
	ROT_RESULT = nil
	if ROT_BUSY or SUSTAIN_BUSY then return end
	local env = build.calcsTab and build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	local minion = skill and skill.minion
	local list = minion and minion.activeSkillList
	if not list or #list < 2 then return end
	local src = skill.activeEffect and skill.activeEffect.srcInstance
	if not src then return end
	local cmd = 0
	for _, ms in ipairs(list) do
		local ge = ms.activeEffect and ms.activeEffect.grantedEffect
		if ge and ge.id ~= "InfernalLegion" and not minionSkillAutonomous(ge) and minionSkillSustained(ge) then cmd = cmd + 1 end
	end
	if cmd < 1 then return end
	ROT_BUSY = true
	local sel = src.skillMinionSkill or 1
	local rows = {}
	for i, ms in ipairs(list) do
		local ge = ms.activeEffect and ms.activeEffect.grantedEffect
		if ge and ge.id ~= "InfernalLegion" and minionSkillSustained(ge) then
			src.skillMinionSkill, src.skillMinionSkillCalcs = i, i
			build.buildFlag = true
			runCallback("OnFrame")
			local mo = (build.calcsTab.mainOutput or {}).Minion or {}
			local d = num(mo.CombinedDPS)
			if d > 0 then
				rows[#rows + 1] = { name = ge.name, dps = d, rate = num(mo.Speed), castTime = tonumber(ge.castTime) or 1, auto = minionSkillAutonomous(ge) }
			end
		end
	end
	src.skillMinionSkill, src.skillMinionSkillCalcs = sel, sel
	build.buildFlag = true
	runCallback("OnFrame")
	ROT_BUSY = false
	local cmdDps, busy, basic = 0, 0, nil
	for _, r in ipairs(rows) do
		if r.auto then
			if not basic or r.dps > basic.dps then basic = r end
		else
			cmdDps = cmdDps + r.dps
			busy = busy + r.rate * r.castTime
		end
	end
	local scale = busy > 1 and 1 / busy or 1
	local total = cmdDps * scale + (basic and basic.dps * math.max(0, 1 - busy) or 0)
	local selDps = minionDps(build.calcsTab.mainOutput or {})
	if total <= selDps * 1.01 then return end
	ROT_RESULT = { src = src, total = total, busy = busy, basic = basic and basic.name or nil, skills = rows }
end

function rotationFinish()
	local r = ROT_RESULT
	local env = build.calcsTab and build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	local src = skill and skill.activeEffect and skill.activeEffect.srcInstance
	local o = build.calcsTab and build.calcsTab.mainOutput
	if not r or not o or r.src ~= src or type(o.Minion) ~= "table" then return end
	local old = num(o.Minion.CombinedDPS)
	if num(o.FullDPS) > 0 and old > 0 then
		for _, sd in ipairs(type(o.SkillDPS) == "table" and o.SkillDPS or {}) do
			local v = num(sd.dps) * math.max(1, num(sd.count))
			if v > 0 and math.abs(v - old) <= old * 0.02 then o.FullDPS = num(o.FullDPS) - v + r.total; break end
		end
	end
	o.Minion.CombinedDPS = r.total
	local skills = {}
	for _, s in ipairs(r.skills) do skills[#skills + 1] = { name = s.name, dps = s.dps, rate = s.rate, auto = s.auto or nil } end
	o.MinionRotation = { total = r.total, busy = r.busy, basic = r.basic, skills = skills }
end

function sustainFinish()
	local env = build.calcsTab and build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	local src = skill and skill.activeEffect and skill.activeEffect.srcInstance
	local o = build.calcsTab and build.calcsTab.mainOutput
	if not SUSTAIN_NOTE or not o or SUSTAIN_NOTE.src ~= src then return end
	o.MinionSustain = { from = SUSTAIN_NOTE.from, to = SUSTAIN_NOTE.to }
	if SUSTAIN_NOTE.to or type(o.Minion) ~= "table" then return end
	local old = num(o.Minion.CombinedDPS)
	if old <= 0 then return end
	-- Full DPS holds the minion's damage as one of its skills: take that part out too.
	if num(o.FullDPS) > 0 then
		for _, sd in ipairs(type(o.SkillDPS) == "table" and o.SkillDPS or {}) do
			local v = num(sd.dps) * math.max(1, num(sd.count))
			if v > 0 and math.abs(v - old) <= old * 0.02 then o.FullDPS = math.max(0, num(o.FullDPS) - v); break end
		end
	end
	o.MinionSustain.before = old
	o.Minion.CombinedDPS, o.Minion.TotalDPS, o.Minion.TotalDot = 0, 0, 0
end

-- PoB's own number for the main skill and what each of Poe2Auto's corrections changes, measured:
-- every correction off (PoB as is), then switched on one at a time; the last step is the damage
-- that needs kills (left out against a boss). Leaves the build recalculated as normal.
AUG_STEPS = { "sustain", "rotation", "meta", "inex", "glory", "il", "apparition" }
function dpsBreakdown()
	local o = mainOut()
	local full = num(o.FullDPS) > 0
	local function val(x)
		local v = num(full and x.FullDPS or x.CombinedDPS)
		if v <= 0 and not full then v = minionDps(x) end
		return v
	end
	local tab = build.configTab
	local input = tab.configSets and tab.configSets[tab.activeConfigSetId] and tab.configSets[tab.activeConfigSetId].input or tab.input
	local inexSaved = input.SecondsSinceInevitableCrit
	local inexAuto = INEX_AUTO ~= nil and inexSaved == INEX_AUTO
	local env = build.calcsTab.mainEnv
	local src = env and env.player and env.player.mainSkill and env.player.mainSkill.activeEffect and env.player.mainSkill.activeEffect.srcInstance
	local note = SUSTAIN_NOTE
	local ok, res = pcall(function()
		AUG_OFF = {}
		for _, k in ipairs(AUG_STEPS) do AUG_OFF[k] = true end
		metaStatMap(false)
		if inexAuto then input.SecondsSinceInevitableCrit = nil; INEX_AUTO = nil; tab:BuildModList() end
		if note and note.src == src and note.fromIndex then src.skillMinionSkill, src.skillMinionSkillCalcs = note.fromIndex, note.fromIndex end
		-- What PoB / poe.ninja show: the build's own Full DPS ticks, without the ones Poe2Auto added.
		local auto = AUTO_FULL_DPS and AUTO_FULL_GROUPS or nil
		local raw
		if auto then
			for _, g in ipairs(auto) do g.includeInFullDPS = false end
			local ok2, ro = pcall(mainOut)
			if ok2 then raw = num(ro.FullDPS) > 0 and num(ro.FullDPS) or math.max(num(ro.CombinedDPS), minionDps(ro)) end
			for _, g in ipairs(auto) do g.includeInFullDPS = true end
		end
		local prev = val(mainOut())
		local pob, steps = prev, {}
		if raw and math.abs(prev - raw) > math.max(1, raw * 0.002) then
			pob = raw
			steps[1] = { key = "autoFull", delta = prev - raw }
		end
		for _, k in ipairs(AUG_STEPS) do
			AUG_OFF[k] = nil
			if k == "meta" then metaStatMap(true) end
			if k == "inex" and inexAuto then input.SecondsSinceInevitableCrit = inexSaved; INEX_AUTO = inexSaved; tab:BuildModList() end
			local v = val(mainOut())
			if math.abs(v - prev) > math.max(1, prev * 0.002) then steps[#steps + 1] = { key = k, delta = v - prev } end
			prev = v
		end
		AUG_OFF = nil
		local fin = dpsOf(mainOut(), full)
		if math.abs(fin - prev) > math.max(1, prev * 0.002) then steps[#steps + 1] = { key = "onKill", delta = fin - prev } end
		return { pob = pob, final = fin, steps = steps, full = full }
	end)
	AUG_OFF = nil
	metaStatMap(true)
	if inexAuto then input.SecondsSinceInevitableCrit = inexSaved; INEX_AUTO = inexSaved; tab:BuildModList() end
	if not ok then mainOut(); return nil end
	return res
end

function pickDamagingSkill(warnings)
	local list = build.skillsTab.socketGroupList
	local function dmg() local o = mainOut(); return math.max(num(o.CombinedDPS), minionDps(o)) end
	if dmg() > 0 then return nil end
	-- Only the main group: another group (a weapon's built-in attack, a secondary skill) is not what
	-- the build is about, and ranking it by that would mislead.
	local order = { build.mainSocketGroup }
	local best, bestDps = nil, 0
	local tries = 0
	for _, gi in ipairs(order) do
		local g = list[gi]
		build.mainSocketGroup = gi
		mainOut()
		for si = 1, g.source and 0 or #(g.displaySkillList or {}) do
			local skill = g.displaySkillList[si]
			local effect = skill and skill.activeEffect
			local ge = effect and effect.grantedEffect
			local inst = effect and effect.srcInstance
			if ge and inst and tries < 60 then
				for part = 1, math.max(1, #(ge.parts or {})) do
					for set = 1, math.max(1, #(ge.statSets or {})) do
						tries = tries + 1
						g.mainActiveSkill, g.mainActiveSkillCalcs = si, si
						inst.skillPart, inst.skillPartCalcs = part, part
						inst.statSet = inst.statSet or {}; inst.statSetCalcs = inst.statSetCalcs or {}
						inst.statSet[ge.id], inst.statSetCalcs[ge.id] = set, set
						local d = dmg()
						if d > bestDps then best, bestDps = { gi = gi, si = si, part = part, set = set, inst = inst, ge = ge, name = ge.name }, d end
						-- A minion's damage may be in another of its own skills (a companion's commanded
						-- attack): PoB measures only the selected one.
						local ms = build.calcsTab.mainEnv and build.calcsTab.mainEnv.player.mainSkill
						local nMs = ms and ms.minion and #(ms.minion.activeSkillList or {}) or 0
						if nMs > 1 then
							local savedMs = inst.skillMinionSkill
							for mi = 1, math.min(nMs, 8) do
								inst.skillMinionSkill, inst.skillMinionSkillCalcs = mi, mi
								-- Commanded / cooldown skills fire only when told to, and PoB has no cooldown
								-- for most of them (it would count one every cast time): not sustained DPS.
								local dm = minionSkillSustained(ms.minion.activeSkillList[mi].activeEffect.grantedEffect) and dmg() or 0
								if dm > bestDps then best, bestDps = { gi = gi, si = si, part = part, set = set, inst = inst, ge = ge, name = ge.name .. "：" .. ms.minion.activeSkillList[mi].activeEffect.grantedEffect.name, minionSkill = mi }, dm end
							end
							inst.skillMinionSkill, inst.skillMinionSkillCalcs = savedMs, savedMs
						end
					end
				end
			end
		end
	end
	if not best then build.mainSocketGroup = order[1]; mainOut(); return nil end
	local g = list[best.gi]
	build.mainSocketGroup = best.gi
	g.mainActiveSkill, g.mainActiveSkillCalcs = best.si, best.si
	best.inst.skillPart, best.inst.skillPartCalcs = best.part, best.part
	best.inst.statSet[best.ge.id], best.inst.statSetCalcs[best.ge.id] = best.set, best.set
	if best.minionSkill then best.inst.skillMinionSkill, best.inst.skillMinionSkillCalcs = best.minionSkill, best.minionSkill end
	mainOut()
	warnings[#warnings + 1] = L("主技能改算「" .. best.name .. "」（原本的技能本身沒有傷害）", "Main skill set to \"" .. best.name .. "\" (the first one deals no damage itself)")
	return best.name
end

function commands.compose(req)
	local t0 = os.clock()
	local t = req.template
	if type(t) ~= "table" then error("!template missing", 0) end
	local warnings = {}
	newBuild()
	local tree = build.spec.tree
	-- Class and ascendancy.
	local ascInternal, classId
	for id, class in pairs(tree.classes) do
		if class.name == t.class then
			classId = id
			for aid, a in pairs(class.classes or {}) do
				if aid ~= 0 and a.name == t.ascendancy then ascInternal = a.internalId end
			end
		end
	end
	if not classId or (t.ascendancy and not ascInternal) then error("!unknown class/ascendancy: " .. tostring(t.class) .. "/" .. tostring(t.ascendancy), 0) end
	-- No ascendancy (skill baseline): class only.
	build.spec:ImportFromNodeList(ascInternal, not ascInternal and classId or nil, 0, 0, {}, {}, {}, {}, latestTreeVersion)
	build.spec:BuildAllDependsAndPaths()
	local level = math.min(math.max(tonumber(req.level) or 90, 1), 100)
	build.characterLevel = level
	build.characterLevelAutoMode = false
	CONFIG = nil
	applyConfig(req.config)
	build.configTab:BuildModList()

	-- Gear.
	local fixer
	local items, rares = {}, {}
	for _, p in ipairs(gearPlan(t)) do
		local base = p.base or pickBase(p.kind, p.subType, p.noImplicit)
		if not base and p.subType then base = pickBase(p.kind, "*", p.noImplicit) end
		if not base then
			warnings[#warnings + 1] = "no base for " .. p.slot .. " (" .. tostring(p.kind) .. ")"
		else
			local _, err, unparsed = equipRaw(p.slot, itemRaw("Composed " .. p.slot, base, p.mods))
			if err then warnings[#warnings + 1] = p.slot .. ": " .. err end
			for _, l in ipairs(unparsed or {}) do warnings[#warnings + 1] = p.slot .. " mod not understood: " .. l end
			items[#items + 1] = { slot = p.slot, base = base }
			if p.fixer then fixer = { slot = p.slot, base = base, mods = p.mods } end
			rares[p.slot] = { slot = p.slot, base = base, mods = p.mods }
		end
	end

	-- Uniques the template names (often worn for one special effect) replace the standard rares.
	local uniquesUsed, ringNext, forcedJewels = {}, 1, {}
	for _, u in ipairs(t.uniques or {}) do
		local name = type(u) == "table" and u.name or tostring(u)
		for _, j in ipairs(SPECIAL_JEWELS) do if j == name then forcedJewels[name] = true end end
		if not forcedJewels[name] then
		local found = findUnique(name)
		-- The item's own type decides; the template's slot only picks between Weapon 1 / 2.
		local kind = found and found.item.type
		local slotName = kind and (UNIQUE_SLOT[kind] or (kind ~= "Jewel" and kind ~= "Flask" and kind ~= "Charm" and found.item.base.weapon and "Weapon 1"))
			or UNIQUE_SLOT[type(u) == "table" and u.slot or ""]
		if slotName == "Weapon 1" and type(u) == "table" and UNIQUE_SLOT[u.slot or ""] == "Weapon 2" then slotName = "Weapon 2" end
		if not found then
			warnings[#warnings + 1] = "unknown unique: " .. name
		elseif not slotName then
			warnings[#warnings + 1] = "unique skipped (slot " .. tostring(type(u) == "table" and u.slot) .. "): " .. name
		else
			if slotName == "Ring" then slotName = "Ring " .. ringNext; ringNext = ringNext + 1 end
			local _, err = equipRaw(slotName, "Rarity: UNIQUE\n" .. found.raw)
			if err then
				warnings[#warnings + 1] = name .. ": " .. err
			else
				uniquesUsed[#uniquesUsed + 1] = name
				rares[slotName] = nil
				local listed = false
				for _, it in ipairs(items) do if it.slot == slotName then it.unique = name; listed = true end end
				if not listed then items[#items + 1] = { slot = slotName, unique = name } end
				if fixer and fixer.slot == slotName then fixer = nil end
			end
		end
		end
	end
	-- The amulet became a unique: resists / attributes go on another rare.
	if not fixer then
		for _, s in ipairs({ "Belt", "Ring 2", "Ring 1", "Boots", "Gloves", "Helmet" }) do
			if rares[s] then fixer = rares[s]; break end
		end
	end

	-- Skill groups: gems the template names, then supports picked by the engine.
	local list = build.skillsTab.socketGroupList
	local groups, deps = {}, {}
	for gi, g in ipairs(t.skills or {}) do
		local group = { label = g.label or "", enabled = true, mainActiveSkill = 1, mainActiveSkillCalcs = 1, gemList = {} }
		for _, name in ipairs(g.gems or {}) do
			local gd = gemByName(name)
			if gd then
				group.gemList[#group.gemList + 1] = makeGem(gd, gd.naturalMaxLevel or 20, 0)
				deps[name] = true
			else
				warnings[#warnings + 1] = "unknown gem: " .. name
			end
		end
		local fixedCount = 0
		if #group.gemList > 0 then
			for _, name in ipairs(g.fixedSupports or {}) do
				local gd = not UNOBTAINABLE[name] and gemByName(name, true)
				if UNOBTAINABLE[name] then
					warnings[#warnings + 1] = L("輔助寶石「" .. name .. "」在 1.0 已無法取得，改由自動挑選", "Support " .. name .. " can no longer be obtained in 1.0; picked automatically instead")
				elseif gd and gd.grantedEffect and gd.grantedEffect.support then
					group.gemList[#group.gemList + 1] = makeGem(gd, gd.naturalMaxLevel or 20, 0)
					deps[name] = true
					fixedCount = fixedCount + 1
				else
					warnings[#warnings + 1] = "unknown support: " .. name
				end
			end
		end
		if #group.gemList > 0 then
			group.includeInFullDPS = g.fullDps or nil
			build.skillsTab:ProcessSocketGroup(group)
			list[#list + 1] = group
			groups[#groups + 1] = { index = #list, spec = g, fixed = fixedCount }
			if g.main then build.mainSocketGroup = #list end
		end
	end
	if not build.mainSocketGroup or not list[build.mainSocketGroup] then build.mainSocketGroup = 1 end
	local pets = pickPets(warnings)
	if pets and pets.kind == "companion" then deps["Tamed Companion"] = true end
	pickDamagingSkill(warnings)
	do
		local ms = (build.calcsTab.mainOutput or {}).MinionSustain
		if ms and ms.to then
			warnings[#warnings + 1] = L("召喚物技能改算「" .. ms.to .. "」（「" .. ms.from .. "」要下指令且沒有冷卻資料，無法算持續 DPS）", "Minion skill set to \"" .. ms.to .. "\" (\"" .. ms.from .. "\" is commanded with no cooldown data, so it has no sustained DPS)")
		elseif ms then
			warnings[#warnings + 1] = L("召喚物的「" .. ms.from .. "」要下指令且沒有冷卻資料，無法算持續 DPS，傷害以 0 計", "The minion's \"" .. ms.from .. "\" is commanded with no cooldown data: no sustained DPS, counted as 0")
		end
	end
	-- Trigger setups count the triggered spells (Full DPS), like loaded builds do.
	local anyFull = false
	for _, g in ipairs(list) do if g.includeInFullDPS then anyFull = true end end
	if not anyFull then autoFullDps() else mainOut() end

	local weights = COMPOSE_WEIGHTS[req.focus or t.focus or "balanced"] or COMPOSE_WEIGHTS.balanced
	local quick = req.quick == true
	local function dbg(phase) if req.debug then local o = mainOut(); warnings[#warnings + 1] = "DBG " .. phase .. " spirit " .. num(o.SpiritUnreserved) .. "/" .. num(o.Spirit) end end
	dbg("gems")
	-- Ascendancy first (it changes which supports and passives are best), then supports, then tree.
	local ascPoints = tonumber(req.ascendancyPoints) or 8
	local ascSpent = 0
	if t.ascendancy then
		ascSpent = allocNamed(t.notables, ascPoints, t.ascendancy, {})
		ascSpent = ascSpent + allocGreedy(ascPoints - ascSpent, t.ascendancy, weights)
	end
	dbg("ascendancy")
	local supportsPicked = {}
	local lineage = req.allowLineage == true
	SUPPORT_EXCLUDE = function(gd) return (not lineage and gd.tags and gd.tags.lineage) or supportConditional(gd) end
	for _, g in ipairs(groups) do
		local slots = math.max(0, (tonumber(g.spec.supports) or 0) - (g.fixed or 0))
		if quick then slots = math.min(slots, 2) end
		-- The template's own supports count too (a build with only fixed supports showed none).
		local all = {}
		for _, name in ipairs(g.spec.fixedSupports or {}) do
			local gd = not UNOBTAINABLE[name] and gemByName(name, true)
			if gd and gd.grantedEffect and gd.grantedEffect.support then all[#all + 1] = name end
		end
		if slots > 0 then
			local picked = fillSupports(g.index, slots, warnings)
			for _, n in ipairs(picked) do deps[n] = true; all[#all + 1] = n end
		end
		if #all > 0 then supportsPicked[#supportsPicked + 1] = { group = g.index, supports = all } end
	end
	SUPPORT_EXCLUDE = nil
	dbg("supports")
	local buffs, buffGroups = {}, {}
	if not quick and not req.noBuffs then buffs, buffGroups = fillSpirit(weights, deps, t.damage == "minion", 3) end
	local points = tonumber(req.points) or ((level - 1) + (build.acts and build.acts[build.maxActs] and build.acts[build.maxActs].questPoints or 0))
	local named = {}
	for _, n in ipairs(t.keystones or {}) do named[#named + 1] = n end
	for _, n in ipairs(t.notables or {}) do named[#named + 1] = n end
	dbg("buffs")
	local namedSpent = allocNamed(named, points, nil, warnings)
	dbg("named")
	-- Survive first: the weakest damage type's max hit should reach about 4500 at level 90.
	local floor = math.floor(4500 * math.min(1, level / 90))
	local treeSpent = namedSpent + allocGreedy(points - namedSpent, nil, weights, quick and 3 or nil, floor)
	dbg("tree")
	-- Polish the tree (re-plan the weakest points), then special jewels (each re-plans around itself).
	-- The template's named passives stay.
	local jewels, refine = {}, nil
	if not quick and not req.noJewels then
		JW_KEEP = {}
		for _, node in pairs(build.spec.allocNodes) do
			for _, n in ipairs(named) do if node.dn == n then JW_KEEP[node.id] = true end end
		end
		local jw = { weights[1], weights[2], floor = floor, ehpMin = 0.95 * num(mainOut().TotalEHP) }
		refine = jwRefine(jw, 3, 10)
		jewels = jwPlan(jw, 2, forcedJewels, warnings)
		JW_KEEP = nil
		treeSpent = jwTreePoints()
	end
	-- Lineage supports (Atalui's Bloodletting…) are rare drops, so not part of the normal picks; on
	-- the finished build, swap one in for the main skill's weakest support when it clearly pays
	-- (+5% or more), and say which one and what it replaced.
	local lineagePick
	if not quick and not req.noLineage then
		local okS, res = pcall(supportSuggestions, build.mainSocketGroup, 3)
		local best
		-- The guide's own supports (fixedSupports) are what the build is about: never swapped out.
		local fixed = {}
		for _, g in ipairs(t.skills or {}) do
			for _, n in ipairs(g.fixedSupports or {}) do fixed[n] = true end
		end
		for _, c in ipairs(okS and res.rare or {}) do
			if c.lineage and not c.conditional and c.swap and c.swap.pct >= 5 and not fixed[c.swap.replace] and (not best or c.swap.pct > best.swap.pct) then best = c end
		end
		local group = best and build.skillsTab.socketGroupList[build.mainSocketGroup]
		local gd = best and gemByName(best.name)
		if group and gd then
			for i, gem in ipairs(group.gemList) do
				if gem.gemData and gem.gemData.name == best.swap.replace then
					local o0 = mainOut()
					local before = dpsOf(o0, num(o0.FullDPS) > 0)
					local old = gem
					group.gemList[i] = makeGem(gd, gd.naturalMaxLevel or 20, 0)
					build.skillsTab:ProcessSocketGroup(group)
					local o1 = mainOut()
					local after = dpsOf(o1, num(o1.FullDPS) > 0)
					-- Checked with the boss-scored number too (on-kill damage left out).
					if after < before * 1.05 then
						group.gemList[i] = old
						build.skillsTab:ProcessSocketGroup(group)
						mainOut()
						break
					end
					best.swap.pct = before > 0 and (after / before - 1) * 100 or best.swap.pct
					deps[best.name] = true
					lineagePick = { name = best.name, replaced = best.swap.replace, dpsPct = best.swap.pct }
					warnings[#warnings + 1] = L(string.format("血統輔助：%s 取代 %s（DPS +%.0f%%）", best.name, best.swap.replace, best.swap.pct),
						string.format("Lineage support: %s replaces %s (DPS +%.0f%%)", best.name, best.swap.replace, best.swap.pct))
					mainOut()
					break
				end
			end
		end
	end
	local sustain = fixSustain(rares, t.damage == "attack", warnings)
	local fixed = fixer and fixRequirements(fixer, warnings, rares) or {}
	for _, l in ipairs(sustain) do table.insert(fixed, 1, l) end
	-- Buffs we added must still fit after the tree and gear changes: drop the last ones if not.
	while #buffGroups > 0 and num(mainOut().SpiritUnreserved) < 0 do
		local mine = table.remove(buffGroups)
		local list = build.skillsTab.socketGroupList
		for _, g in ipairs(mine) do
			for i = #list, 1, -1 do if list[i] == g then table.remove(list, i) end end
		end
		warnings[#warnings + 1] = L("精魂不夠，拿掉 ", "Not enough spirit, dropped ") .. tostring(table.remove(buffs))
		build.buildFlag = true
	end
	local keep = {}
	for _, g in ipairs(groups) do if g.spec.main or g.spec.fullDps then keep[build.skillsTab.socketGroupList[g.index]] = true end end
	-- Still short (the template's own auras / minions): switch off the persistent skill that costs
	-- the least damage and defence, like a player would, and say so.
	for _ = 1, 4 do
		local o = mainOut()
		if num(o.SpiritUnreserved) >= 0 then break end
		local d0, e0 = composeScore(o)
		local list = build.skillsTab.socketGroupList
		local best, bestLoss
		for i, g in ipairs(list) do
			local gd = g.enabled ~= false and not g.source and i ~= build.mainSocketGroup and not g.includeInFullDPS and not keep[g] and g.gemList and g.gemList[1] and g.gemList[1].gemData
			-- Triggers and meta gems (Cast on Critical…) are the build itself, never switched off.
			if gd and (gd.grantedEffect.skillTypes[SkillType.Meta] or (gd.tags and gd.tags.meta)) then gd = nil end
			local st = gd and gd.grantedEffect and gd.grantedEffect.skillTypes
			if st and st[SkillType.HasReservation] and st[SkillType.Persistent] then
				g.enabled = false
				local o2 = mainOut()
				local d2, e2 = composeScore(o2)
				local loss = weights[1] * (d0 > 0 and (d0 - d2) / d0 * 100 or 0) + weights[2] * (e0 > 0 and (e0 - e2) / e0 * 100 or 0)
				g.enabled = true
				if not bestLoss or loss < bestLoss then best, bestLoss = g, loss end
			end
		end
		if not best then break end
		best.enabled = false
		warnings[#warnings + 1] = L("精魂不夠，關閉 ", "Not enough spirit, disabled ") .. tostring(best.gemList[1].gemData.name)
	end
	-- Best few capturable pets on the finished build (may switch to a better one).
	local petInfo = petOptions(pets, 6)
	mainOut()
	-- Ascendancy points still unspent (nothing raised the score on the bare build): spend them on the
	-- finished build, where a node is only taken if it does not lower the numbers (utility PoB does not
	-- model). Done last so these picks cannot steer the supports, gear and tree chosen above.
	if t.ascendancy and ascSpent < ascPoints then
		ascSpent = ascSpent + allocGreedy(ascPoints - ascSpent, t.ascendancy, weights, nil, nil, true)
		mainOut()
	end
	-- Day-0 ascendancy combos, tried against the build's own (now complete) choice.
	local ascCombo = t.ascendancy and tryAscCombos(t.ascendancy, req.ascCombos, ascPoints, weights)
	if ascCombo then
		ascSpent = 0
		for _, node in pairs(build.spec.allocNodes) do
			if ascNodeOf(node, t.ascendancy) and not node.isAscendancyStart then ascSpent = ascSpent + 1 end
		end
	end

	-- Final numbers in each scenario (the build's own config set is restored afterwards).
	local scenarios = {}
	local SCEN = req.scenarios or { mapping = { enemyIsBoss = "None" }, boss = { enemyIsBoss = "Pinnacle" } }
	local tab = build.configTab
	local input = tab.configSets and tab.configSets[tab.activeConfigSetId] and tab.configSets[tab.activeConfigSetId].input or tab.input
	local saved = input.enemyIsBoss
	for name, cfg in pairs(SCEN) do
		applyConfig(cfg)
		local o = mainOut()
		local dps, ehp = composeScore(o)
		local bd = dpsBreakdown()
		scenarios[name] = { dps = dps, fullDps = num(o.FullDPS) > 0, ehp = ehp, life = num(o.Life), es = num(o.EnergyShield),
			pobDps = bd and bd.pob or nil, steps = bd and #bd.steps > 0 and bd.steps or nil }
	end
	input.enemyIsBoss = saved
	tab:BuildModList()
	local o = mainOut()

	local depList = {}
	for n in pairs(deps) do depList[#depList + 1] = n end
	table.sort(depList)
	return {
		id = t.id,
		code = encodeBuildCode(build:SaveDB("code")),
		level = level,
		scenarios = scenarios,
		stats = {
			Life = num(o.Life), EnergyShield = num(o.EnergyShield), TotalEHP = num(o.TotalEHP), Spirit = num(o.Spirit),
			FireResist = num(o.FireResist), ColdResist = num(o.ColdResist), LightningResist = num(o.LightningResist), ChaosResist = num(o.ChaosResist),
			CritChance = num(o.CritChance), Speed = num(o.Speed), CombinedDPS = num(o.CombinedDPS), FullDPS = num(o.FullDPS),
			PoisonDPS = num(o.TotalPoisonDPS), BleedDPS = num(o.TotalBleedDPS), IgniteDPS = num(o.TotalIgniteDPS), DotDPS = num(o.TotalDotDPS),
			MinionDPS = minionDps(o),
		},
		supports = supportsPicked,
		passivesSpent = treeSpent, ascendancySpent = ascSpent, ascendancyCombo = ascCombo,
		items = items,
		gearFixes = fixed,
		uniques = uniquesUsed,
		jewels = jewels,
		pets = petInfo,
		lineage = lineagePick,
		treeRefine = refine,
		damageSources = damageSources(10),
		buffs = buffs,
		checks = survivalChecks(o),
		deps = { gems = depList, bases = true, uniques = (#uniquesUsed > 0 or #jewels > 0) or nil },
		warnings = (function()
			local w = incompleteAttackWarning(incompleteAttackSkills())
			if w then warnings[#warnings + 1] = w end
			return warnings
		end)(),
		incompleteSkills = (function() local n = incompleteAttackSkills() return #n > 0 and n or nil end)(),
		seconds = os.clock() - t0,
	}
end

loadBuildFromXMLRaw = loadBuildFromXML
-- ===========================================================================
-- Item check, custom items, mod pools, waystone check, build sets, levelling plan and
-- charm / flask / jewel advice.
-- ===========================================================================

local function loadReq(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	if req.mainSkill then
		build.mainSocketGroup = tonumber(req.mainSkill)
		build.buildFlag = true
	end
	recalc()
end

-- ===========================================================================
-- Special unique jewels: Split Personality (another class's start), From Nothing (a keystone's
-- radius), Controlled Metamorphosis (a ring around the socket) let the tree reach passives without
-- walking to them; Megalomaniac grants notables; Prism of Belief raises the main skill's level.
-- They are planned with the tree: socket the jewel, give back the weakest points, spend them again.
-- (Globals: the main chunk is at Lua's local-variable limit.)
-- ===========================================================================
SPECIAL_JEWELS = { "Split Personality", "From Nothing", "Controlled Metamorphosis", "Megalomaniac", "Prism of Belief" }
JW_RINGS = { "Very Small", "Small", "Medium-Small", "Medium", "Medium-Large", "Large", "Very Large", "Massive" }
JW_RING_INDEX = 5 -- data.jewelRadius index of "Very Small Ring"; the others follow in order
JW_SPLIT_CLASSES = { "Mercenary", "Ranger", "Shadow", "Sorceress", "Templar", "Warrior" }

function jwSave()
	local spec = build.spec
	local ids, modes, m = {}, {}, {}
	for id, n in pairs(spec.allocNodes) do
		ids[#ids + 1] = id
		if (n.allocMode or 0) ~= 0 then modes[id] = n.allocMode end
	end
	for k, v in pairs(spec.masterySelections or {}) do m[k] = v end
	-- Node overrides too (the attribute picked on each attribute node, 1.0 choice notables): restoring
	-- with the overrides of the moment changed nodes on the path, and PoB then cut the tree off there
	-- (a library build ended with 11 of 113 points after the tree polish undid a round).
	local ov = {}
	for k, v in pairs(spec.hashOverrides or {}) do ov[k] = v end
	return { ids = ids, modes = modes, masteries = m, overrides = ov, class = spec.curClassId, asc = spec.curAscendClassId, sec = spec.curSecondaryAscendClassId or 0 }
end

function jwRestore(s)
	local spec = build.spec
	local m = {}
	for k, v in pairs(s.masteries) do m[k] = v end
	local ov = {}
	for k, v in pairs(s.overrides or spec.hashOverrides or {}) do ov[k] = v end
	spec:ImportFromNodeList(nil, s.class, s.asc, s.sec, s.ids, s.modes, ov, m)
	build.buildFlag = true
	recalc()
end

function jwUnequip(socketId)
	local tab = build.itemsTab
	local slot = tab.slots["Jewel " .. socketId]
	if slot and slot.selItemId and slot.selItemId ~= 0 then
		local it = tab.items[slot.selItemId]
		slot:SetSelItemId(0)
		if it then tab:DeleteItem(it) end
		tab:PopulateSlots()
	end
	build.buildFlag = true
end

function jwHasJewel(id)
	local j = build.spec.jewels[id]
	return j and j ~= 0
end

-- Allocated tree points outside the ascendancy (what the jewel plan must keep constant).
function jwTreePoints()
	local n = 0
	for _, node in pairs(build.spec.allocNodes) do
		if not node.ascendancyName and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then n = n + 1 end
	end
	return n
end

-- Score change from base to out: DPS and EHP by the weights; while the weakest damage type"s max
-- hit is under w.floor, surviving counts first (as in the tree greedy).
function jwCopy(o)
	local t = {}
	for k, v in pairs(o) do if type(v) == "number" then t[k] = v end end
	if type(o.Minion) == "table" then t.Minion = { CombinedDPS = o.Minion.CombinedDPS } end
	return t
end
function jwScoreOf(base, out, w)
	local d = delta(base, out)
	local g = w[1] * d.dpsPct + w[2] * d.ehpPct
	if w.floor and w.floor > 0 then
		local h0, h1 = minMaxHit(base), minMaxHit(out)
		if h0 > 0 then g = g + 2 * (math.min(h1, w.floor) - math.min(h0, w.floor)) / w.floor * 100 end
	end
	-- w.ehpMin: the EHP the build had before re-planning (less a little slack). Going under it
	-- costs far more than any DPS gain, so trading defence for damage stops there.
	if w.ehpMin and w.ehpMin > 0 then
		local e0, e1 = num(base.TotalEHP), num(out.TotalEHP)
		local under = math.max(0, w.ehpMin - e1) - math.max(0, w.ehpMin - e0)
		if under ~= 0 then g = g - 20 * under / w.ehpMin * 100 end
		-- Never let a capped elemental resistance fall under the cap for damage.
		for _, k in ipairs({ "FireResist", "ColdResist", "LightningResist" }) do
			local r0, r1 = math.min(num(base[k]), 75), math.min(num(out[k]), 75)
			if r1 < r0 then g = g - 10 * (r0 - r1) end
		end
	end
	return g, d
end

-- Socket for a jewel: an allocated empty one if there is one, else the nearest. Returns node, cost.
function jwSocket()
	local spec = build.spec
	local best, cost
	for id, node in pairs(spec.nodes) do
		if node.type == "Socket" and not node.ascendancyName and not node.expansionJewel and not jwHasJewel(id) then
			local c = node.alloc and 0 or (node.path and node.pathDist) or nil
			if c and c < 1000 and (not cost or c < cost) then best, cost = node, c end
		end
	end
	return best, cost
end

-- Allocated branches that could be given back (at most `maxPoints` long each), weakest per point
-- first: { node, loss, n, set }.
function jwBranches(maxPoints, keep, w)
	local spec = build.spec
	local calcFunc, base = build.calcsTab:GetMiscCalculator()
	local list = {}
	for id, node in pairs(spec.allocNodes) do
		local n = node.depends and #node.depends or 0
		if n >= 1 and n <= maxPoints and not keep[id] and not (JW_KEEP and JW_KEEP[id]) and not node.ascendancyName and node.type ~= "ClassStart"
			and node.type ~= "AscendClassStart" and node.type ~= "Mastery" then
			local set, ok = {}, true
			for _, d in ipairs(node.depends) do
				-- Keystones define the build: never given back.
				if keep[d.id] or (JW_KEEP and JW_KEEP[d.id]) or jwHasJewel(d.id) or d.ascendancyName or d.type == "ClassStart" or d.type == "Keystone" then ok = false; break end
				set[d] = true
			end
			if ok then
				list[#list + 1] = { node = node, n = n, set = set, loss = -jwScoreOf(base, calcFunc({ removeNodes = set }), w) / n }
			end
		end
	end
	table.sort(list, function(a, b) return a.loss < b.loss end)
	return list
end

function jwWeakest(maxPoints, keep, w)
	local b = jwBranches(maxPoints, keep, w)[1]
	if b then return b.node, b.loss, b.n end
end

-- Give back about `want` points from the weakest branches. One evaluation pass removes several
-- branches that do not overlap; a second pass only if still short. Returns points freed, names removed.
function jwPrune(want, keep, w)
	local spec = build.spec
	local freed, removed = 0, {}
	for _ = 1, 4 do
		if freed >= want then break end
		local list = jwBranches(want - freed, keep, w)
		if #list == 0 then break end
		local taken = {}
		for _, b in ipairs(list) do
			if freed >= want then break end
			if b.n <= want - freed then
				local clash = false
				for d in pairs(b.set) do if taken[d.id] or not d.alloc then clash = true; break end end
				if not clash then
					for d in pairs(b.set) do
						taken[d.id] = true
						if d.type == "Notable" or d.type == "Keystone" then removed[#removed + 1] = d.dn end
					end
					spec:DeallocNode(b.node)
					freed = freed + b.n
				end
			end
		end
		spec:BuildAllDependsAndPaths()
	end
	build.buildFlag = true
	recalc()
	return freed, removed
end

-- Passives the jewel lets the tree reach without a path: allocate one alone (cost 1).
function jwLeapNodes()
	local out = {}
	for _, node in pairs(build.spec.nodes) do
		if not node.alloc and node.intuitiveLeapLikesAffecting and #node.intuitiveLeapLikesAffecting > 0 and not node.ascendancyName then
			out[#out + 1] = node
		end
	end
	return out
end

-- Spend `points` best value per point first, counting passives a jewel lets us take on their own.
-- JW_LAZY (set by the special-jewel ideas only): "lazy greedy". A passive's gain from the previous
-- step is kept as an estimate and only the passives whose estimate could still beat the best fresh
-- value are recalculated; every 4th step everything is recalculated so synergies are not missed.
-- Same picks in nearly all cases at a fraction of the calculations.
JW_LAZY = false
function jwSpend(points, w)
	local spec = build.spec
	local spent = 0
	local lastGain, lastCost = {}, {}
	for step = 1, 200 do
		if spent >= points then break end
		local calcFunc, base = build.calcsTab:GetMiscCalculator()
		local best, bestScore, bestCost, cache = nil, 0, 0, {}
		local lazy = JW_LAZY and step % 3 ~= 1
		local queue = lazy and {} or nil
		local function eval(node, nodes, cost)
			local key = (node.modKey or node.id) .. "|" .. cost
			local d = cache[key]
			if not d then
				local add = {}
				for _, n in ipairs(nodes) do add[n] = true end
				d = jwScoreOf(base, calcFunc({ addNodes = add }), w)
				cache[key] = d
			end
			lastGain[node.id], lastCost[node.id] = d, cost
			local s = d / cost
			if s > bestScore then best, bestScore, bestCost = { node = node, alone = #nodes == 1 and cost == 1 and node.path == nil }, s, cost end
		end
		local function try(node, nodes, cost)
			if cost < 1 or cost > points - spent then return end
			if queue then
				-- A changed path (the last pick was on it or next to it) is always recalculated.
				local g = lastCost[node.id] == cost and lastGain[node.id] or nil
				queue[#queue + 1] = { node = node, nodes = nodes, cost = cost, est = g and g / cost or math.huge }
			else
				eval(node, nodes, cost)
			end
		end
		for _, node in pairs(spec.nodes) do
			local big = node.type == "Notable" or node.type == "Keystone"
			local dist = node.pathDist or 1000
			if not node.alloc and not node.ascendancyName and not node.isAttribute and node.modKey and node.modKey ~= "" and node.type ~= "Socket" then
				if node.intuitiveLeapLikesAffecting and #node.intuitiveLeapLikesAffecting > 0 then
					try(node, { node }, 1)
				elseif node.path and dist >= 1 and (big or dist <= 2) then
					local nodes = { node }
					for _, n in ipairs(node.path) do nodes[#nodes + 1] = n end
					try(node, nodes, dist)
				end
			end
		end
		if queue then
			table.sort(queue, function(a, b) if a.est ~= b.est then return a.est > b.est end return a.node.id < b.node.id end)
			for i, q in ipairs(queue) do
				-- The 30 best estimates are always rechecked (values move as stats stack up).
				if best and i > 30 and q.est <= bestScore * 1.1 then break end
				eval(q.node, q.nodes, q.cost)
			end
		end
		if not best then break end
		spec:AllocNode(best.node)
		spec:BuildAllDependsAndPaths()
		spent = spent + bestCost
	end
	build.buildFlag = true
	recalc()
	return spent
end

-- Item text of a candidate.
function jwRaw(c)
	if c.name == "Split Personality" then
		return "Rarity: UNIQUE\nSplit Personality\nRuby\nLimited to: 1\nCan Allocate Passive Skills from the " .. c.variant .. "'s starting point\nCorrupted"
	elseif c.name == "From Nothing" then
		return "Rarity: UNIQUE\nFrom Nothing\nDiamond\nLimited to: 1\nRadius: Small\nPassives in radius of " .. c.variant .. " can be Allocated without being connected to your tree\nCorrupted"
	elseif c.name == "Controlled Metamorphosis" then
		return "Rarity: UNIQUE\nControlled Metamorphosis\nDiamond\nLimited to: 1\nRadius: Variable\nOnly affects Passives in " .. c.variant .. " Ring\nPassives in Radius can be Allocated without being connected to your tree\n-12% to all Elemental Resistances"
	elseif c.name == "Megalomaniac" then
		local lines = {}
		for _, n in ipairs(c.notables) do lines[#lines + 1] = "Allocates " .. n end
		return "Rarity: UNIQUE\nMegalomaniac\nDiamond\nLimited to: 1\n" .. table.concat(lines, "\n") .. "\nCorrupted"
	elseif c.name == "Prism of Belief" then
		return "Rarity: UNIQUE\nPrism of Belief\nDiamond\nLimited to: 1\n+2 to Level of all " .. c.variant .. " Skills\nCorrupted"
	end
end

-- Try one candidate on the current build. Keeps it when the score rises by more than `minGain`
-- (or always, when `force`), otherwise puts the build back. `replan`: tree points to re-spend.
function jwApply(c, w, replan, minGain, force)
	local spec = build.spec
	local saved = jwSave()
	local before = jwCopy(mainOut())
	local beforePoints = jwTreePoints()
	local beforeAlloc = {}
	for id in pairs(spec.allocNodes) do beforeAlloc[id] = true end
	local socket = c.socket
	local cost
	if socket then
		cost = socket.alloc and 0 or (socket.path and socket.pathDist) or nil
	else
		socket, cost = jwSocket()
	end
	if not socket or not cost or cost >= 1000 then return nil, "no socket" end
	if not socket.alloc then spec:AllocNode(socket); spec:BuildAllDependsAndPaths() end
	local item, err = equipRaw("Jewel " .. socket.id, jwRaw(c))
	if not item then jwRestore(saved); return nil, "equip: " .. tostring(err) end
	spec:BuildAllDependsAndPaths()
	build.buildFlag = true
	recalc()
	local keep = { [socket.id] = true }
	for _, n in ipairs(c.keep or {}) do keep[n] = true end
	local freed = jwPrune(cost + replan, keep, w)
	jwSpend(freed - cost, w)
	-- Points must not grow (pruning can free a little more than asked; greedy may leave some).
	local after = mainOut()
	local gain, d = jwScoreOf(before, after, w)
	local ok = jwTreePoints() <= beforePoints and (force or gain > (minGain or 0.5))
	if not ok then
		jwUnequip(socket.id)
		jwRestore(saved)
		return nil, "gain " .. string.format("%.2f", gain) .. " pts " .. jwTreePoints() .. "/" .. beforePoints
	end
	local added, removed = {}, {}
	for id, node in pairs(spec.allocNodes) do
		if not beforeAlloc[id] and (node.type == "Notable" or node.type == "Keystone") then added[#added + 1] = node.dn end
	end
	for id in pairs(beforeAlloc) do
		local node = spec.nodes[id]
		if node and not node.alloc and (node.type == "Notable" or node.type == "Keystone") then removed[#removed + 1] = node.dn end
	end
	table.sort(added); table.sort(removed)
	return {
		name = c.name, variant = c.variant, notables = c.notables, socket = socket.id, socketCost = cost,
		added = added, removed = removed,
		dps = d.dps, dpsPct = d.dpsPct, ehp = d.ehp, ehpPct = d.ehpPct, def = d.def, gain = gain,
	}
end

-- Single-passive values (no path), cached by node id: what a "leap" or a granted notable is worth.
function jwNodeValues(nodes, w)
	local calcFunc, base = build.calcsTab:GetMiscCalculator()
	local out = {}
	for _, node in ipairs(nodes) do
		out[node.id] = jwScoreOf(base, calcFunc({ addNodes = { [node] = true } }), w)
	end
	return out
end

-- Candidates worth a full try, best estimate first. Estimates: value per point of what the jewel
-- reaches, against `floor` (what the weakest allocated points are worth per point).
function jwCandidates(w, only, valueCache)
	local spec = build.spec
	local tree = spec.tree
	local want = function(name) return not only or only[name] end
	local cands = {}
	local _, floor = jwWeakest(6, {}, w)
	floor = math.max(floor or 0, 0)
	local unallocBig = {}
	for _, node in pairs(spec.nodes) do
		if not node.alloc and not node.ascendancyName and (node.type == "Notable" or node.type == "Keystone") and node.modKey and node.modKey ~= "" then
			unallocBig[#unallocBig + 1] = node
		end
	end
	-- Single-passive values: the slowest part, so callers trying several jewels pass a cache.
	local value = valueCache and valueCache.value
	if not value then
		value = jwNodeValues(unallocBig, w)
		if valueCache then valueCache.value = value end
	end
	local function topSum(nodes, k)
		local vals = {}
		for _, n in ipairs(nodes) do
			local v = value[n.id]
			if v and v > 0 and (n.pathDist or 1000) > 2 then vals[#vals + 1] = v end
		end
		table.sort(vals, function(a, b) return a > b end)
		local s, cnt = 0, 0
		for i = 1, math.min(k, #vals) do s = s + vals[i]; cnt = cnt + 1 end
		return s, cnt
	end
	local _, socketCost = jwSocket()
	socketCost = socketCost or 99

	-- Split Personality: notables near another class's start.
	if want("Split Personality") then
		local own = tree.classStartNodeNameMap[spec.curClassName]
		for _, cls in ipairs(JW_SPLIT_CLASSES) do
			local startId = tree.classStartNodeNameMap[cls]
			local start = startId and spec.nodes[startId]
			if start and startId ~= own then
				-- Notables within 6 steps of that start (breadth-first over the links).
				local seen, frontier, near = { [startId] = 0 }, { start }, {}
				for depth = 1, 6 do
					local nextF = {}
					for _, n in ipairs(frontier) do
						for _, o in ipairs(n.linked or {}) do
							if not seen[o.id] and not o.ascendancyName and o.type ~= "ClassStart" then
								seen[o.id] = depth
								nextF[#nextF + 1] = o
								if value[o.id] then near[#near + 1] = o end
							end
						end
					end
					frontier = nextF
				end
				local vals = {}
				for _, n in ipairs(near) do
					if (value[n.id] or 0) > 0 and (n.pathDist or 1000) > seen[n.id] + 2 then vals[#vals + 1] = value[n.id] / (seen[n.id]) end
				end
				table.sort(vals, function(a, b) return a > b end)
				local est = (vals[1] or 0) + (vals[2] or 0) * 0.5
				cands[#cands + 1] = { name = "Split Personality", variant = cls, est = est, replan = 14 }
			end
		end
	end
	-- From Nothing: the radius of a keystone (the keystone itself still needs a path).
	if want("From Nothing") then
		local radiusIndex = 1 -- Small
		for keyName, keyNode in pairs(tree.keystoneMap or {}) do
			local inR = keyNode.nodesInRadius and keyNode.nodesInRadius[radiusIndex]
			if inR and not keyNode.ascendancyName and keyName == keyNode.dn then
				local nodes = {}
				for id in pairs(inR) do
					local n = spec.nodes[id]
					if n and not n.alloc then nodes[#nodes + 1] = n end
				end
				local s, cnt = topSum(nodes, 4)
				if cnt > 0 then cands[#cands + 1] = { name = "From Nothing", variant = keyName, est = s / (cnt + socketCost), replan = 8 } end
			end
		end
	end
	-- Controlled Metamorphosis: a ring around a socket (the socket needs a path).
	if want("Controlled Metamorphosis") then
		for id, socket in pairs(spec.nodes) do
			if socket.type == "Socket" and not socket.ascendancyName and not socket.expansionJewel and not jwHasJewel(id) and socket.nodesInRadius then
				local c = socket.alloc and 0 or (socket.path and socket.pathDist) or 1000
				if c <= 12 then
					for r, ring in ipairs(JW_RINGS) do
						local inR = socket.nodesInRadius[JW_RING_INDEX + r - 1]
						if inR then
							local nodes = {}
							for nid in pairs(inR) do
								local n = spec.nodes[nid]
								if n and not n.alloc then nodes[#nodes + 1] = n end
							end
							local s, cnt = topSum(nodes, 5)
							if cnt > 0 then cands[#cands + 1] = { name = "Controlled Metamorphosis", variant = ring, socket = socket, est = s / (cnt + c), replan = 10 } end
						end
					end
				end
			end
		end
	end
	-- Megalomaniac: the three best anointable notables we do not have.
	if want("Megalomaniac") then
		local list = {}
		for _, n in ipairs(unallocBig) do
			if n.recipe and (value[n.id] or 0) > 0 then list[#list + 1] = n end
		end
		table.sort(list, function(a, b) return value[a.id] > value[b.id] end)
		if #list > 0 then
			local names, s = {}, 0
			for i = 1, math.min(3, #list) do names[#names + 1] = list[i].dn; s = s + value[list[i].id] end
			cands[#cands + 1] = { name = "Megalomaniac", notables = names, est = s / math.max(1, socketCost), replan = 0 }
		end
	end
	-- Prism of Belief: +levels to the main skill.
	if want("Prism of Belief") then
		local g = build.skillsTab.socketGroupList[build.mainSocketGroup]
		local gem = g and g.gemList and g.gemList[1]
		local gd = gem and gem.gemData
		if gd and gd.name and not (gd.grantedEffect and gd.grantedEffect.support) then
			cands[#cands + 1] = { name = "Prism of Belief", variant = gd.name, est = 1e6, replan = 0 }
		end
	end
	-- Best few per jewel, and only those that beat what the weakest points are worth.
	table.sort(cands, function(a, b) return a.est > b.est end)
	local out, per = {}, {}
	for _, c in ipairs(cands) do
		per[c.name] = (per[c.name] or 0) + 1
		if per[c.name] <= 2 and (c.est > floor * 1.15 or (only and only[c.name])) then out[#out + 1] = c end
	end
	return out, floor
end

-- Compose: put the best special jewels in (up to `max`), each kept only when it helps.
-- `forced`: jewel names the template asks for (kept if they do not cost score).
function jwPlan(w, max, forced, warnings)
	local list, usedName, cache = {}, {}, {}
	-- Measure the cheap ones (no re-plan) and the most promising tree-changing one, then apply
	-- the best; each further jewel is re-measured when applied (kept only when it still helps).
	local tries, structural = {}, 0
	for _, c in ipairs(jwCandidates(w, nil, cache)) do
		if c.replan == 0 then tries[#tries + 1] = c
		elseif structural < 1 then structural = structural + 1; tries[#tries + 1] = c end
	end
	local measured = {}
	for _, c in ipairs(tries) do
		local saved = jwSave()
		local res = jwApply(c, w, c.replan, 0.5, false)
		if res then
			jwUnequip(res.socket)
			jwRestore(saved)
			measured[#measured + 1] = { c = c, gain = res.gain }
		end
	end
	table.sort(measured, function(x, y) return x.gain > y.gain end)
	for i, m in ipairs(measured) do
		if #list >= (max or 2) then break end
		local res = jwApply(m.c, w, m.c.replan, i == 1 and 0 or 0.5, i == 1)
		if res then usedName[res.name] = true; list[#list + 1] = res end
	end
	-- Jewels the guide names that the search did not pick: their best variant, if it costs little.
	for _, name in ipairs(SPECIAL_JEWELS) do
		if forced and forced[name] and not usedName[name] then
			local res
			for i, c in ipairs(jwCandidates(w, { [name] = true }, cache)) do
				if i > 2 then break end
				res = jwApply(c, w, c.replan, -0.5, false)
				if res then break end
			end
			if res then usedName[name] = true; list[#list + 1] = res
			elseif warnings then warnings[#warnings + 1] = "jewel not used (no gain): " .. name end
		end
	end
	return list
end

-- What the build's damage comes from: each support of the main skill, ascendancy notable, keystone,
-- big tree notable, unique / jewel and buff, measured by taking it away (share of DPS lost).
function damageSources(limit)
	local o0 = jwCopy(mainOut())
	local full = num(o0.FullDPS) > 0
	local b = dpsOf(o0, full)
	if b <= 0 then return {} end
	local out = {}
	local function add(kind, name, o, extra)
		local pct = (b - dpsOf(o, full)) / b * 100
		if pct >= 3 then
			local e = { kind = kind, name = name, pct = math.floor(pct * 10 + 0.5) / 10 }
			for k, v in pairs(extra or {}) do e[k] = v end
			out[#out + 1] = e
		end
	end
	local list = build.skillsTab.socketGroupList
	local main = list[build.mainSocketGroup]
	for _, gem in ipairs(main and main.gemList or {}) do
		local gd = gem.gemData
		if gem.enabled ~= false and gd and gd.grantedEffect and gd.grantedEffect.support then
			gem.enabled = false
			add("support", gd.name, jwCopy(mainOut()))
			gem.enabled = true
		end
	end
	-- Buffs and auras (their own skill groups, not the main one, not triggered spells).
	for i, g in ipairs(list) do
		local gd = g.gemList and g.gemList[1] and g.gemList[1].gemData
		local st = gd and gd.grantedEffect and gd.grantedEffect.skillTypes
		if i ~= build.mainSocketGroup and g.enabled ~= false and not g.includeInFullDPS and st and st[SkillType.Persistent] then
			g.enabled = false
			add("buff", gd.name, jwCopy(mainOut()))
			g.enabled = true
		end
	end
	mainOut()
	local calcFunc, base = build.calcsTab:GetMiscCalculator()
	for _, node in pairs(build.spec.allocNodes) do
		local kind = node.ascendancyName and not node.isAscendancyStart and (node.type == "Notable" or node.type == "Keystone") and "ascendancy"
			or (not node.ascendancyName and node.type == "Keystone" and "keystone")
			or (not node.ascendancyName and node.type == "Notable" and "notable")
		if kind then add(kind, node.dn, calcFunc({ removeNodes = { [node] = true } }), { id = node.id }) end
	end
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		local item = slot.selItemId and slot.selItemId ~= 0 and build.itemsTab.items[slot.selItemId]
		if item and item.rarity == "UNIQUE" and not slot.slotName:match("Swap") then
			add(slot.nodeId and "jewel" or "unique", item.title or item.name, calcFunc({ repSlotName = slot.slotName, repItem = nil }))
		end
	end
	-- Tree notables: only the few biggest (there are many small ones).
	table.sort(out, function(a, b2) return a.pct > b2.pct end)
	local res, notables = {}, 0
	for _, e in ipairs(out) do
		if e.kind ~= "notable" or notables < 3 then
			if e.kind == "notable" then notables = notables + 1 end
			res[#res + 1] = e
		end
		if #res >= (limit or 10) then break end
	end
	return res
end

-- Notables / keystones gained and lost since `start` (a set of node ids, or a jwSave()).
function jwDiff(start)
	if start.ids then local set = {} for _, id in ipairs(start.ids) do set[id] = true end start = set end
	local spec, added, removed = build.spec, {}, {}
	for id, node in pairs(spec.allocNodes) do
		if not start[id] and (node.type == "Notable" or node.type == "Keystone") then added[#added + 1] = node.dn end
	end
	for id in pairs(start) do
		local node = spec.nodes[id]
		if node and not node.alloc and (node.type == "Notable" or node.type == "Keystone") then removed[#removed + 1] = node.dn end
	end
	table.sort(added); table.sort(removed)
	return added, removed
end

-- Re-plan part of the tree: give back the `size` weakest points and spend them again, while it
-- helps (the greedy tree's early picks are often not the best use of those points).
function jwRefine(w, rounds, size)
	local total, removed, added = 0, {}, {}
	local start = {}
	for id in pairs(build.spec.allocNodes) do start[id] = true end
	local first = jwCopy(mainOut())
	for _ = 1, rounds or 3 do
		local saved = jwSave()
		local before = jwCopy(mainOut())
		local points = jwTreePoints()
		local freed = jwPrune(size or 10, {}, w)
		jwSpend(freed, w)
		local gain = jwScoreOf(before, mainOut(), w)
		if gain < 0.3 or jwTreePoints() > points then jwRestore(saved); break end
		total = total + gain
	end
	local spec = build.spec
	for id, node in pairs(spec.allocNodes) do
		if not start[id] and (node.type == "Notable" or node.type == "Keystone") then added[#added + 1] = node.dn end
	end
	for id in pairs(start) do
		local node = spec.nodes[id]
		if node and not node.alloc and (node.type == "Notable" or node.type == "Keystone") then removed[#removed + 1] = node.dn end
	end
	table.sort(added); table.sort(removed)
	local gain, d = jwScoreOf(first, mainOut(), w)
	return { gain = gain, dps = d.dps, dpsPct = d.dpsPct, ehp = d.ehp, ehpPct = d.ehpPct, def = d.def, added = added, removed = removed }
end

-- The user's build: what each special jewel would do. Each is tried alone and compared with the
-- same number of points simply re-planned without it (so the jewel is not credited for that).
function commands.jewel_ideas(req)
	loadReq(req)
	JW_LAZY = req.lazy ~= false
	local ok, res = pcall(jewelIdeasRun, req)
	JW_LAZY = false
	if not ok then error(res, 0) end
	return res
end

function jewelIdeasRun(req)
	local level = tonumber(build.characterLevel) or 90
	local w = { 1, 0.5, floor = math.floor(4500 * math.min(1, level / 90)), ehpMin = 0.95 * num(mainOut().TotalEHP) }
	local saved = jwSave()
	local base = jwCopy(mainOut())
	-- Re-plan only, per size (cached): the reference each jewel is measured against.
	local replans = {}
	local function replanOnly(size)
		if replans[size] then return replans[size] end
		local r
		if size == 0 then
			r = { out = base, gain = 0 }
		else
			local before = jwTreePoints()
			local freed = jwPrune(size, {}, w)
			jwSpend(freed, w)
			local out = jwCopy(mainOut())
			local gain, d = jwScoreOf(base, out, w)
			r = { out = out, gain = gain, d = d, points = freed, ok = jwTreePoints() <= before }
			jwRestore(saved)
		end
		replans[size] = r
		return r
	end
	local ideas, valueCache = {}, {}
	-- req.jewels: only these special jewels; req.extras == false: skip the re-plan and Time-Lost parts.
	-- (The app splits the work over its workers this way: each jewel re-plans the tree and takes a while.)
	local only
	if type(req.jewels) == "table" then
		only = {}
		for _, n in ipairs(req.jewels) do only[tostring(n)] = true end
	end
	for _, name in ipairs(SPECIAL_JEWELS) do
		local best
		local cands = (not only or only[name]) and jwCandidates(w, { [name] = true }, valueCache) or {}
		for i, c in ipairs(cands) do
			if i > 2 then break end
			local ref = replanOnly(c.replan)
			local res = jwApply(c, w, c.replan, -1000, false)
			if res then
				local out = jwCopy(mainOut())
				jwUnequip(res.socket)
				jwRestore(saved)
				-- Net effect against the re-plan without the jewel.
				local gain, d = jwScoreOf(ref.out, out, w)
				res.gain, res.dps, res.dpsPct, res.ehp, res.ehpPct, res.def = gain, d.dps, d.dpsPct, d.ehp, d.ehpPct, d.def
				res.replan = c.replan
				if not best or res.gain > best.gain then best = res end
			end
		end
		if best and best.gain > 0.5 then ideas[#ideas + 1] = best end
	end
	table.sort(ideas, function(a, b) return a.gain > b.gain end)
	if req.extras == false then return { ideas = ideas } end
	-- What re-planning alone does (shown first: it needs no jewel at all).
	local r = replanOnly(14)
	local replan
	if r.gain > 1 and r.ok then
		local freed = jwPrune(14, {}, w)
		jwSpend(freed, w)
		local rr = {}
		rr.added, rr.removed = jwDiff(saved)
		replan = { points = freed, gain = r.gain, dps = r.d.dps, dpsPct = r.d.dpsPct, ehp = r.d.ehp, ehpPct = r.d.ehpPct, def = r.d.def, added = rr.added, removed = rr.removed }
		jwRestore(saved)
	end
	local okT, timeLost = pcall(timeLostIdeas, 12)
	return { ideas = ideas, replan = replan, timeLost = okT and timeLost or nil }
end

-- Number fields of a calculator output (PoB reuses those tables between calculations).
local function copyOut(o)
	local t = {}
	for k, v in pairs(o or {}) do if type(v) == "number" then t[k] = v end end
	if type(o and o.Minion) == "table" then t.Minion = { CombinedDPS = o.Minion.CombinedDPS } end
	return t
end

local function slotShown(slot)
	local s = slot.shown
	if type(s) == "function" then
		local ok, v = pcall(s, slot)
		return ok and v ~= false and v ~= nil
	end
	return s ~= false
end

local function equippedIn(slotName)
	local slot = build.itemsTab.slots[slotName]
	local id = slot and slot.selItemId
	return id and id ~= 0 and build.itemsTab.items[id] or nil
end

-- Gear slots (and allocated jewel sockets) an item can go in.
local function slotsForItem(item)
	local list = {}
	local items = build.itemsTab
	for _, slot in ipairs(items.orderedSlots or {}) do
		local name = slot.slotName
		if not name:match("Swap") and not name:match("Jewel Socket") then
			local ok, valid = pcall(items.IsItemValidForSlot, items, item, name)
			if ok and valid then
				if slot.nodeId then
					if build.spec.allocNodes[slot.nodeId] then list[#list + 1] = name end
				elseif slotShown(slot) then
					list[#list + 1] = name
				end
			end
		end
	end
	return list
end

-- Checks whose status changed (✖ → ✔ …).
local function checkDiff(before, after)
	local byId = {}
	for _, c in ipairs(before or {}) do byId[c.id] = c end
	local list = {}
	for _, c in ipairs(after or {}) do
		local b = byId[c.id]
		if b and b.status ~= c.status then
			list[#list + 1] = { id = c.id, from = b.status, to = c.status, before = b.value, after = c.value, type = c.type }
		end
	end
	return list
end

local function unsupportedLines(item, noEffectOut)
	local list = {}
	for _, key in ipairs({ "enchantModLines", "runeModLines", "implicitModLines", "explicitModLines" }) do
		for _, ml in ipairs(item[key] or {}) do
			if ml.extra and ml.line and not ml.line:match("^%s*$") then
				local line = stripPobCodes(ml.line)
				if modFragment and modFragment(line) and #list > 0 then list[#list] = list[#list] .. " " .. line
				elseif modNoEffect and modNoEffect(line) then if noEffectOut then noEffectOut[#noEffectOut + 1] = line end
				else list[#list + 1] = line end
			end
		end
	end
	return list
end

local function parseItem(text)
	local ok, item = pcall(construct, "Item", text)
	if not ok or not item or not item.base then
		local baseName = ok and item and (item.baseName or item.name) or "?"
		error("!" .. L("PoB 認不得這件物品（底材：" .. tostring(baseName) .. "）。", "PoB can't read this item (base: " .. tostring(baseName) .. ")."), 0)
	end
	pcall(item.BuildModList, item)
	return item
end

local function itemLevelReq(item)
	local lvl = item.requirements and item.requirements.level or 0
	local baseLvl = item.base and item.base.req and item.base.req.level or 0
	return math.max(tonumber(lvl) or 0, tonumber(baseLvl) or 0)
end

-- One item tried in each slot (best first), with the survival checks it changes.
local function evaluateItem(item, slots)
	local calcFunc, base = build.calcsTab:GetMiscCalculator()
	local baseChecks = survivalChecks(base)
	local baseShort = attrShort(base)
	local results = {}
	for _, slotName in ipairs(slots) do
		local cur = equippedIn(slotName)
		local out = calcFunc({ repSlotName = slotName, repItem = item })
		local d = delta(base, out)
		local after = survivalChecks(out)
		results[#results + 1] = {
			slot = slotName, current = cur and (cur.title or cur.name) or nil, currentRarity = cur and cur.rarity or nil, currentBase = cur and cur.baseName or nil,
			dps = d.dps, dpsPct = d.dpsPct, ehp = d.ehp, ehpPct = d.ehpPct, life = d.life, def = d.def,
			changes = changes(base, out, GEAR_KEYS), attrShort = { baseShort, attrShort(out) },
			checkChanges = checkDiff(baseChecks, after),
		}
	end
	table.sort(results, function(a, b) return (a.dpsPct + a.ehpPct) > (b.dpsPct + b.ehpPct) end)
	return results, baseChecks
end

-- req.text: item text (game copy format or PoB raw, English); req.slot: optional.
function commands.item_evaluate(req)
	loadReq(req)
	local item = parseItem(tostring(req.text or ""))
	local slots
	if req.slot and req.slot ~= "" then
		if not build.itemsTab.slots[req.slot] then error("!" .. L("找不到裝備欄位：", "Unknown gear slot: ") .. tostring(req.slot), 0) end
		slots = { req.slot }
	else
		slots = slotsForItem(item)
	end
	local results, baseChecks = evaluateItem(item, slots)
	local noEffect = {}
	local unsupported = unsupportedLines(item, noEffect)
	return {
		name = item.title or item.name, base = item.baseName, rarity = item.rarity, type = item.type,
		levelReq = itemLevelReq(item), characterLevel = build.characterLevel,
		unsupported = unsupported, noEffect = #noEffect > 0 and noEffect or nil, slots = results, checks = baseChecks,
		raw = item:BuildRaw(),
	}
end

-- ---------------------------------------------------------------------------
-- Mod pool of a base: which prefixes / suffixes can roll at an item level, the best tier
-- of each, and what that tier is worth to this build in the slot. GGG doesn't publish real
-- spawn weights for PoE2 (every weight in the game data is 1), so chances are only a rough
-- "every group equally likely" estimate, and the app says so.
-- ---------------------------------------------------------------------------
local SLOT_TYPE = {
	["Helmet"] = "Helmet", ["Body Armour"] = "Body Armour", ["Gloves"] = "Gloves", ["Boots"] = "Boots",
	["Amulet"] = "Amulet", ["Ring 1"] = "Ring", ["Ring 2"] = "Ring", ["Ring 3"] = "Ring", ["Belt"] = "Belt",
}

local function basesForSlot(slotName)
	local list = {}
	local want = SLOT_TYPE[slotName]
	local isJewel = slotName:match("^Jewel")
	for key, b in pairs(data.itemBases) do
		local name = b.name or key
		local ok = false
		if b.hidden or (b.tags and b.tags.not_for_sale) then
			ok = false
		elseif want then
			ok = b.type == want
		elseif isJewel then
			ok = b.type == "Jewel" and not name:match("Timeless")
		elseif slotName == "Weapon 1" then
			ok = b.weapon ~= nil and b.type ~= "Quiver"
		elseif slotName == "Weapon 2" then
			ok = b.type == "Shield" or b.type == "Quiver" or b.type == "Focus" or (b.weapon ~= nil and b.tags and b.tags.onehand)
		elseif slotName:match("^Charm") then
			ok = b.type == "Charm"
		elseif slotName == "Flask 1" then
			ok = b.type == "Flask" and name:match("Life Flask") ~= nil
		elseif slotName == "Flask 2" then
			ok = b.type == "Flask" and name:match("Mana Flask") ~= nil
		end
		if ok then
			list[#list + 1] = { name = name, type = b.type, subType = b.subType, level = b.req and b.req.level or 0, implicit = b.implicit and stripPobCodes(b.implicit) or nil }
		end
	end
	table.sort(list, function(a, b) if a.level ~= b.level then return a.level > b.level end return a.name < b.name end)
	return list
end

local function modSource(base)
	if base.type == "Jewel" then return data.itemMods.Jewel end
	if base.type == "Charm" then return data.itemMods.Charm end
	if base.type == "Flask" then return data.itemMods.Flask end
	return data.itemMods.Item
end

local function modWeight(mod, tags)
	for i, key in ipairs(mod.weightKey or {}) do
		if tags[key] then return mod.weightVal and mod.weightVal[i] or 0 end
	end
	return 0
end

local function modLines(mod, best)
	local lines = {}
	for _, line in ipairs(mod) do
		lines[#lines + 1] = best and (line:gsub("%((%-?[%d%.]+)%-(%-?[%d%.]+)%)", "%2")) or line
	end
	return lines
end

-- Time-Lost jewels: their mods work on the passives in radius ("Notable Passive Skills in Radius
-- also grant …"), so what they are worth depends on the socket. Try every radius mod (best tier)
-- of each Time-Lost base in each free allocated socket; keep the best socket per mod.
TIME_LOST_BASES = { "Time-Lost Ruby", "Time-Lost Emerald", "Time-Lost Sapphire" }
TIME_LOST_RADIUS = "Medium"
function timeLostIdeas(limit)
	local sockets = {}
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		if slot.nodeId and build.spec.allocNodes[slot.nodeId] and (slot.selItemId or 0) == 0 then sockets[#sockets + 1] = slot end
	end
	if #sockets == 0 then return { sockets = 0, mods = {} } end
	while #sockets > 4 do table.remove(sockets) end
	local calcFunc = build.calcsTab:GetMiscCalculator()
	local base = calcFunc({})
	local byLine = {}
	for _, baseName in ipairs(TIME_LOST_BASES) do
		local tags = itemBaseByName(baseName) and itemBaseByName(baseName).tags or {}
		local best = {}
		for id, mod in pairs(data.itemMods.Jewel or {}) do
			if (mod.type == "Prefix" or mod.type == "Suffix") and modWeight(mod, tags) > 0 then
				local g = (mod.group or id) .. ":" .. tostring(mod.nodeType or 0)
				if not best[g] or (mod.level or 0) > (best[g].level or 0) then best[g] = mod end
			end
		end
		for _, mod in pairs(best) do
			local lines = modLines(mod, true)
			local prefix = mod.nodeType == 1 and "Small Passive Skills in Radius also grant " or mod.nodeType == 2 and "Notable Passive Skills in Radius also grant " or ""
			local text = {}
			for _, l in ipairs(lines) do text[#text + 1] = prefix .. l end
			local key = table.concat(text, "|")
			if not byLine[key] then
				local raw = "Rarity: MAGIC\nTime-Lost Probe\n" .. baseName .. "\nRadius: " .. TIME_LOST_RADIUS .. "\n" .. table.concat(text, "\n")
				local ok, item = pcall(construct, "Item", raw)
				if ok and item then
					item:BuildModList()
					local top
					for _, slot in ipairs(sockets) do
						local d = delta(base, calcFunc({ repSlotName = slot.slotName, repItem = item }))
						if not top or d.dpsPct + d.ehpPct > top.dpsPct + top.ehpPct then
							top = { socket = slot.nodeId, dps = d.dps, dpsPct = d.dpsPct, ehp = d.ehp, ehpPct = d.ehpPct, def = d.def }
						end
					end
					if top and significant(top) then
						top.lines, top.bases, top.radius = text, { baseName }, TIME_LOST_RADIUS
						byLine[key] = top
					end
				end
			else
				table.insert(byLine[key].bases, baseName)
			end
		end
	end
	local list = {}
	for _, v in pairs(byLine) do list[#list + 1] = v end
	table.sort(list, function(a, b) return a.dpsPct + a.ehpPct > b.dpsPct + b.ehpPct end)
	while #list > (limit or 12) do table.remove(list) end
	return { sockets = #sockets, radius = TIME_LOST_RADIUS, mods = list }
end

local function blankItemText(baseName, ilvl, extra)
	local t = "Rarity: RARE\nCustom Item\n" .. baseName .. "\nItem Level: " .. ilvl
	if extra and extra ~= "" then t = t .. "\n" .. extra end
	return t
end

-- req.slot, req.base (default: the equipped item's base), req.ilvl (default 82).
function commands.item_mods(req)
	loadReq(req)
	local slotName = tostring(req.slot or "")
	if not build.itemsTab.slots[slotName] then error("!" .. L("找不到裝備欄位：", "Unknown gear slot: ") .. slotName, 0) end
	local cur = equippedIn(slotName)
	local bases = basesForSlot(slotName)
	local baseName = req.base and itemBaseByName(req.base) and req.base or (cur and itemBaseByName(cur.baseName) and cur.baseName) or (bases[1] and bases[1].name)
	if not baseName then error("!" .. L("這個欄位沒有可用的底材。", "No bases fit this slot."), 0) end
	local base = itemBaseByName(baseName)
	local ilvl = math.max(1, math.min(100, math.floor(tonumber(req.ilvl) or 82)))
	local groups = {}
	for id, mod in pairs(modSource(base) or {}) do
		if (mod.type == "Prefix" or mod.type == "Suffix") and (mod.level or 1) <= ilvl and modWeight(mod, base.tags or {}) > 0 then
			local key = mod.type .. "|" .. tostring(mod.group or id)
			local g = groups[key]
			if not g then g = { group = mod.group or id, type = mod.type, tiers = {} }; groups[key] = g end
			g.tiers[#g.tiers + 1] = { id = id, level = mod.level or 1, affix = mod.affix, lines = modLines(mod, false), best = modLines(mod, true), tags = mod.modTags }
		end
	end
	-- Value of each group's best tier on a blank item of this base, in this slot.
	local calcFunc = build.calcsTab:GetMiscCalculator()
	local blank = parseItem(blankItemText(baseName, ilvl))
	local base0 = copyOut(calcFunc({ repSlotName = slotName, repItem = blank }))
	local prefixes, suffixes = {}, {}
	for _, g in pairs(groups) do
		table.sort(g.tiers, function(a, b) return a.level > b.level end)
		for i, t in ipairs(g.tiers) do t.tier = i end
		local top = g.tiers[1]
		local ok, item = pcall(parseItem, blankItemText(baseName, ilvl, table.concat(top.best, "\n")))
		if ok then
			local d = delta(base0, calcFunc({ repSlotName = slotName, repItem = item }))
			g.dps, g.dpsPct, g.ehp, g.ehpPct, g.life, g.def = d.dps, d.dpsPct, d.ehp, d.ehpPct, d.life, d.def
			g.unsupported = #unsupportedLines(item) > 0 or nil
		end
		g.score = (g.dpsPct or 0) + (g.ehpPct or 0)
		if g.type == "Prefix" then prefixes[#prefixes + 1] = g else suffixes[#suffixes + 1] = g end
	end
	local function byScore(a, b) if a.score ~= b.score then return a.score > b.score end return tostring(a.group) < tostring(b.group) end
	table.sort(prefixes, byScore)
	table.sort(suffixes, byScore)
	return {
		slot = slotName, base = baseName, ilvl = ilvl, bases = bases, prefixes = prefixes, suffixes = suffixes,
		implicit = base.implicit and stripPobCodes(base.implicit) or nil,
		current = cur and cur:BuildRaw() or nil, currentBase = cur and cur.baseName or nil,
	}
end

-- ---------------------------------------------------------------------------
-- Crafting plan for one item of a build (usually the goal build): each explicit mod matched to its
-- mod group on the base, the lowest tier that reaches the item's value, the item level that needs,
-- and the essences (official essence data) that guarantee it. GGG does not publish PoE2's mod
-- weights (the client data has only 0/1), so per-roll chances are an equal-weight estimate and
-- the app says so.
-- ---------------------------------------------------------------------------
local function craftKey(line)
	local s = tostring(line):gsub("%(%-?[%d%.]+%-%-?[%d%.]+%)", "#"):gsub("%-?%d+%.?%d*", "#"):gsub("%s+", " ")
	return s:lower()
end
local function craftNums(line)
	local t = {}
	for n in tostring(line):gmatch("%-?%d+%.?%d*") do t[#t + 1] = tonumber(n) end
	return t
end
local function craftRanges(line)
	local out, i = {}, 1
	line = tostring(line)
	while true do
		local s, e, a, b = line:find("%((%-?[%d%.]+)%-(%-?[%d%.]+)%)", i)
		local s2, e2, n = line:find("(%-?%d+%.?%d*)", i)
		if not s and not s2 then break end
		if s and (not s2 or s <= s2) then out[#out + 1] = { tonumber(a), tonumber(b) }; i = e + 1
		else out[#out + 1] = { tonumber(n), tonumber(n) }; i = e2 + 1 end
	end
	return out
end
-- True if the tier line can roll at least the item line's numbers.
local function craftReaches(tierLine, itemLine)
	local r, v = craftRanges(tierLine), craftNums(itemLine)
	for j, x in ipairs(v) do
		local rr = r[j]
		if not rr then return false end
		local hi = math.max(rr[1], rr[2])
		if math.abs(x) > math.abs(hi) + 1e-9 then return false end
	end
	return true
end

function commands.craft_plan(req)
	loadReq(req)
	local slotName = tostring(req.slot or "")
	if not build.itemsTab.slots[slotName] then error("!" .. L("找不到裝備欄位：", "Unknown gear slot: ") .. slotName, 0) end
	local item = equippedIn(slotName)
	if not item then error("!" .. L("這個欄位沒有裝備可以參考。", "Nothing equipped in this slot to plan from."), 0) end
	if item.rarity == "UNIQUE" or item.rarity == "RELIC" then
		return { slot = slotName, name = item.title or item.name, base = item.baseName, rarity = item.rarity, unique = true, mods = {}, unmatched = {} }
	end
	local base = itemBaseByName(item.baseName)
	if not base then error("!" .. L("不認得這件裝備的底材。", "Unknown base for this item."), 0) end
	local maxIlvl = 82
	-- Every tier on this base (any item level), grouped.
	local groups, all = {}, {}
	for id, mod in pairs(modSource(base) or {}) do
		if (mod.type == "Prefix" or mod.type == "Suffix") and modWeight(mod, base.tags or {}) > 0 then
			local key = mod.type .. "|" .. tostring(mod.group or id)
			local g = groups[key]
			if not g then g = { key = key, group = mod.group or id, type = mod.type, tiers = {} }; groups[key] = g end
			local tier = { id = id, level = mod.level or 1, lines = modLines(mod, false), essenceOnly = mod.essenceOnly or nil }
			g.tiers[#g.tiers + 1] = tier
			all[#all + 1] = { g = g, t = tier }
		end
	end
	for _, g in pairs(groups) do table.sort(g.tiers, function(a, b) return a.level > b.level end) end
	-- Explicit mod lines of the item.
	local lines = {}
	for _, ml in ipairs(item.explicitModLines or {}) do
		if ml.line and ml.line ~= "" and not ml.crafted then lines[#lines + 1] = { line = ml.line, used = false } end
	end
	-- Essences for this base type: mod id -> essences.
	local essByMod = {}
	for _, e in pairs(data.essences or {}) do
		local id = e.mods and e.mods[base.type]
		if id then
			essByMod[id] = essByMod[id] or {}
			table.insert(essByMod[id], { name = e.name, tierLevel = e.tierLevel })
		end
	end
	local mods, unmatched = {}, {}
	for _, L1 in ipairs(lines) do
		if not L1.used then
			local k = craftKey(L1.line)
			-- Groups with a tier line of the same text; prefer multi-line (hybrid) groups whose lines all appear.
			local best
			for _, g in pairs(groups) do
				local t0 = g.tiers[1]
				local hit = false
				for _, tl in ipairs(t0.lines) do if craftKey(tl) == k then hit = true end end
				if hit then
					local need = {}
					local okAll = true
					for _, tl in ipairs(t0.lines) do
						local found
						for _, L2 in ipairs(lines) do if not L2.used and craftKey(L2.line) == craftKey(tl) then found = L2 end end
						if not found then okAll = false break end
						need[#need + 1] = { tier = tl, item = found }
					end
					if okAll and (not best or #need > #best.need) then best = { g = g, need = need } end
				end
			end
			if best then
				for _, n in ipairs(best.need) do n.item.used = true end
				-- Tiers (any level) that reach every line's value; the lowest such tier sets the item level.
				local reach, needLevel = {}, nil
				for i, t in ipairs(best.g.tiers) do
					local ok = true
					for j, n in ipairs(best.need) do
						local tl = t.lines[j] or t.lines[1]
						if not craftReaches(tl, n.item.line) then ok = false end
					end
					if ok then reach[#reach + 1] = t; needLevel = math.min(needLevel or 999, t.level) end
				end
				local itemLines = {}
				for _, n in ipairs(best.need) do itemLines[#itemLines + 1] = n.item.line end
				local ess = {}
				for _, t in ipairs(reach) do
					for _, e in ipairs(essByMod[t.id] or {}) do ess[#ess + 1] = { name = e.name, tierLevel = e.tierLevel, modLevel = t.level } end
				end
				-- Also essences of the same group that roll lower (still a guaranteed start, then improve).
				local essLow = {}
				for _, t in ipairs(best.g.tiers) do
					local inReach = false
					for _, r in ipairs(reach) do if r == t then inReach = true end end
					if not inReach then for _, e in ipairs(essByMod[t.id] or {}) do essLow[#essLow + 1] = { name = e.name, tierLevel = e.tierLevel, modLevel = t.level } end end
				end
				mods[#mods + 1] = {
					lines = itemLines, type = best.g.type, group = tostring(best.g.group), needLevel = needLevel,
					reachTiers = #reach, tiers = #best.g.tiers, bestLevel = best.g.tiers[1].level,
					essences = #ess > 0 and ess or nil, essencesLower = #essLow > 0 and essLow or nil,
					essenceOnly = (reach[1] and reach[1].essenceOnly) or nil, impossible = (#reach == 0) or nil,
				}
			else
				L1.used = true
				unmatched[#unmatched + 1] = L1.line
			end
		end
	end
	-- Equal-weight chance of one random affix of each type being a reaching tier, at the plan's item level.
	local ilvl = 1
	for _, m in ipairs(mods) do if m.needLevel and m.needLevel > ilvl then ilvl = m.needLevel end end
	ilvl = math.max(ilvl, math.min(maxIlvl, tonumber(req.ilvl) or ilvl))
	local total = { Prefix = 0, Suffix = 0 }
	for _, a in ipairs(all) do if a.t.level <= ilvl and not a.t.essenceOnly then total[a.g.type] = total[a.g.type] + 1 end end
	for _, m in ipairs(mods) do
		local g = groups[m.type .. "|" .. m.group]
		local ok = 0
		for _, t in ipairs(g and g.tiers or {}) do
			if t.level <= ilvl and not t.essenceOnly then
				local reaches = true
				for j, l in ipairs(m.lines) do if not craftReaches(t.lines[j] or t.lines[1], l) then reaches = false end end
				if reaches then ok = ok + 1 end
			end
		end
		m.chanceType = total[m.type] > 0 and ok / total[m.type] or 0
		m.chanceAny = (total.Prefix + total.Suffix) > 0 and ok / (total.Prefix + total.Suffix) or 0
	end
	table.sort(mods, function(a, b) return (a.chanceType or 0) < (b.chanceType or 0) end)
	return {
		slot = slotName, name = item.title or item.name, base = item.baseName, rarity = item.rarity, ilvl = ilvl,
		baseType = base.type, mods = mods, unmatched = unmatched, poolPrefixes = total.Prefix, poolSuffixes = total.Suffix,
		itemText = item:BuildRaw(),
	}
end

-- ---------------------------------------------------------------------------
-- Waystone check: each mod line against this build's weak spots. Player-side mods PoB can
-- parse are applied to the build (so "less recovery" or "-max resistances" show up in the
-- checks); monster-side mods are judged by rules from the build's numbers.
-- ---------------------------------------------------------------------------
local AILMENTS = {
	{ key = "freeze", out = "Freeze", charm = "Thawing Charm", zh = "冰凍", deadly = true },
	{ key = "shock", out = "Shock", charm = "Grounding Charm", zh = "感電" },
	{ key = "ignite", out = "Ignite", charm = "Dousing Charm", zh = "點燃" },
	{ key = "chill", out = "Chill", charm = "Thawing Charm", zh = "冰緩" },
	{ key = "poison", out = "Poison", charm = "Antidote Charm", zh = "中毒" },
	{ key = "bleed", out = "Bleed", charm = "Staunching Charm", zh = "流血" },
	{ key = "stun", out = "Stun", charm = "Stone Charm", zh = "暈眩" },
}
local DMG_ZH = { physical = "物理", fire = "火焰", cold = "冰冷", lightning = "閃電", chaos = "混沌" }

local function waystoneLines(text)
	local lines, seenSep = {}, false
	for line in tostring(text):gmatch("[^\n]+") do
		line = line:gsub("%s+$", ""):gsub("^%s+", "")
		if line == "--------" then
			seenSep = true
		elseif seenSep and line ~= "" and not line:match("^[%a' ]+: ") and not line:match("^Requires") and line ~= "Corrupted"
			and line ~= "Unidentified" and not line:match("^{") and not line:match("Map Device") and not line:match("^Right click")
			and not line:match("^Travel to") and not line:match("^Can be used") then
			line = line:gsub(" %(implicit%)$", ""):gsub(" %(enchant%)$", ""):gsub(" %(rune%)$", "")
			lines[#lines + 1] = line
		end
	end
	return lines
end

local function mapContext(out)
	local ctx = { out = out, minHit = nil, weakest = nil, target = math.floor(4500 * math.min(1, math.max(0.15, (build.characterLevel or 90) / 90))) }
	for _, dt in ipairs({ "Physical", "Fire", "Cold", "Lightning", "Chaos" }) do
		local v = num(out[dt .. "MaximumHitTaken"])
		if v > 0 and (not ctx.minHit or v < ctx.minHit) then ctx.minHit, ctx.weakest = v, dt end
	end
	ctx.minHit = ctx.minHit or 0
	local pool = num(out.PhysicalTotalPool) > 0 and num(out.PhysicalTotalPool) or (num(out.Life) + num(out.EnergyShield))
	ctx.regen = num(out.LifeRegenRecovery) + num(out.EnergyShieldRegenRecovery)
	ctx.leech = num(out.LifeLeechGainRate)
	ctx.recharge = num(out.EnergyShieldRecharge) * 0.5
	ctx.recovery = ctx.regen + ctx.leech + ctx.recharge
	ctx.pool = pool
	ctx.evade = num(out.EvadeChance)
	ctx.armour = num(out.PhysicalDamageReduction)
	ctx.block = num(out.BlockChance)
	return ctx
end

local function sev(v, danger, warn) if v < danger then return "danger" elseif v < warn then return "warn" end return "ok" end

-- Rules: Lua pattern on the lower-cased line -> function(captures..., ctx) returning level, zh, en.
local MAP_RULES = {
	{ "monsters deal (%d+)%% of damage as extra (%a+)", function(n, dt, ctx)
		local Dt = dt:sub(1, 1):upper() .. dt:sub(2)
		local mh = num(ctx.out[Dt .. "MaximumHitTaken"])
		local res = num(ctx.out[Dt .. "Resist"])
		local lvl = sev(mh, ctx.target * 0.6, ctx.target)
		if Dt == ctx.weakest and lvl == "ok" then lvl = "warn" end
		return lvl, string.format("怪物多打 %s%% %s傷害：你的%s抗性 %d%%，最多扛 %s 的%s一擊。", n, DMG_ZH[dt] or dt, DMG_ZH[dt] or dt, res, math.floor(mh), DMG_ZH[dt] or dt),
			string.format("Monsters add %s%% %s damage: your %s resistance is %d%%, biggest %s hit you survive %s.", n, dt, dt, res, dt, math.floor(mh))
	end },
	{ "(%d+)%% increased monster damage", function(n, ctx)
		local eff = ctx.minHit / (1 + tonumber(n) / 100)
		return sev(eff, ctx.target * 0.6, ctx.target), string.format("怪物傷害提高 %s%%：最弱的%s一擊實際只扛得住約 %d（目標 %d）。", n, DMG_ZH[(ctx.weakest or ""):lower()] or "", math.floor(eff), ctx.target),
			string.format("%s%% more monster damage: against %s hits you effectively survive about %d (target %d).", n, (ctx.weakest or ""):lower(), math.floor(eff), ctx.target)
	end },
	{ "critical", function(ctx)
		if not tostring(ctx.line):match("^monsters") then return nil end
		return ctx.minHit < ctx.target * 1.5 and "warn" or "info", "怪物暴擊變強：暴擊一下的傷害比平常大很多，最大可承受一擊偏低時要小心。",
			"Monsters crit harder: a crit hits much harder than usual; careful when your max hit is low."
	end },
	{ "additional projectile", function(ctx)
		return ctx.minHit < ctx.target and "warn" or "info", "怪物多射投射物：同時中好幾發，最大可承受一擊偏低時危險。", "Monsters fire extra projectiles: several can hit at once."
	end },
	{ "increased monster attack speed", function(ctx) return ctx.minHit < ctx.target and "warn" or "info", "怪物攻擊變快：受傷頻率變高。", "Faster monster attacks: you get hit more often." end },
	{ "increased monster cast speed", function(ctx) return ctx.minHit < ctx.target and "warn" or "info", "怪物施法變快：受傷頻率變高。", "Faster monster casts: you get hit more often." end },
	{ "accuracy", function(ctx)
		if not tostring(ctx.line):match("^monsters") then return nil end
		return ctx.evade >= 35 and "warn" or "info", string.format("怪物命中提高：你靠閃避（%d%%）時，被打中的次數會變多。", math.floor(ctx.evade)),
			string.format("Monsters are more accurate: with evasion as your defence (%d%%) you get hit more.", math.floor(ctx.evade))
	end },
	{ "cannot be leeched", function(ctx)
		local share = ctx.recovery > 0 and ctx.leech / ctx.recovery or 0
		return share > 0.5 and "danger" or (share > 0.2 and "warn" or "ok"), string.format("怪物不能被吸取：你的回復有 %d%% 來自吸血。", math.floor(share * 100)),
			string.format("Monsters can't be leeched from: %d%% of your recovery is leech.", math.floor(share * 100))
	end },
	{ "cannot regenerate", function(ctx)
		local share = ctx.recovery > 0 and ctx.regen / ctx.recovery or 0
		return share > 0.5 and "danger" or (share > 0.2 and "warn" or "ok"), string.format("不能再生：你的回復有 %d%% 來自再生。", math.floor(share * 100)),
			string.format("No regeneration: %d%% of your recovery is regeneration.", math.floor(share * 100))
	end },
	{ "break armour", function(ctx)
		return ctx.armour >= 25 and "warn" or "info", "怪物會破甲：靠護甲減傷的配裝會越打越痛。", "Monsters break armour: armour builds take more damage over time."
	end },
	{ "flask", function(ctx)
		local pct = ctx.pool > 0 and ctx.recovery / ctx.pool * 100 or 0
		return pct < 2 and "warn" or "info", "藥劑變弱或充能變少：回復主要靠藥劑時會很吃力。", "Weaker flasks / fewer charges: hard if you recover mostly with flasks."
	end },
	{ "cursed with", function(ctx)
		return "warn", "玩家被詛咒：抗性或防禦會被降低，看下方套用後的檢查。", "You are cursed: resistances or defences drop; see the checks below."
	end },
	{ "monster elemental resistances", function(ctx) return "info", "怪物元素抗性提高：元素傷害會打得比較慢。", "Higher monster elemental resistances: elemental damage kills slower." end },
	{ "more monster life", function(ctx) return "info", "怪物血量變多：清怪變慢，但不影響生存。", "More monster life: slower clears, no survival risk." end },
	{ "less effect of curses on monsters", function(ctx) return "info", "對怪物的詛咒效果降低。", "Curses are weaker on monsters." end },
	{ "steal", function(ctx) return "info", "怪物會偷充能球。", "Monsters steal charges." end },
	{ "cooldown recovery", function(ctx) return "info", "冷卻變慢：有冷卻的技能用得比較少。", "Slower cooldowns." end },
}

local function ailmentRule(line, ctx)
	for _, a in ipairs(AILMENTS) do
		local hit = line:find(a.key, 1, true) or (a.key == "bleed" and line:find("bleeding", 1, true))
		if hit and (line:match("^monsters") or line:match("ground") or line:match("inflict")) then
			local avoid = num(ctx.out[a.out .. "AvoidChance"])
			local lvl = avoid >= 100 and "ok" or (a.deadly and avoid < 50 and "danger" or "warn")
			return lvl, string.format("會被%s：你的%s免疫率 %d%%。%s", a.zh, a.zh, math.floor(avoid), avoid < 100 and ("帶「" .. a.charm .. "」護符。") or ""),
				string.format("You get %s: your avoid chance is %d%%.%s", a.key, math.floor(avoid), avoid < 100 and (" Bring a " .. a.charm .. ".") or "")
		end
	end
end

function commands.map_check(req)
	loadReq(req)
	local lines = req.lines or waystoneLines(req.text or "")
	local calcFunc, base = build.calcsTab:GetMiscCalculator()
	local baseChecks = survivalChecks(base)
	local ctx = mapContext(base)
	local playerLines, mods = {}, {}
	for _, line in ipairs(lines) do
		local low = line:lower()
		ctx.line = low
		local entry = { line = line, level = "unknown" }
		-- Player-side mods PoB understands are applied to the build below.
		if low:match("^players? ") then
			local probe = line:gsub("^[Pp]layers? [Hh]ave ", ""):gsub("^[Pp]layers? [Aa]re ", "You are "):gsub("^[Pp]layers? ", "")
			local modList, extra = modLib.parseMod(probe)
			if modList and #modList > 0 and not extra then
				playerLines[#playerLines + 1] = probe
				entry.applied = true
				entry.level = "info"
			end
		end
		local done = false
		for _, rule in ipairs(MAP_RULES) do
			local caps = { low:match(rule[1]) }
			if caps[1] ~= nil then
				-- Patterns without captures return the whole match: pass only ctx then.
				if not rule[1]:find("(", 1, true) then caps = {} end
				caps[#caps + 1] = ctx
				local lvl, zh, en = rule[2](unpack(caps))
				if lvl then
					entry.level, entry.reason = lvl, L(zh, en)
					done = true
					break
				end
			end
		end
		if not done then
			local lvl, zh, en = ailmentRule(low, ctx)
			if lvl then entry.level, entry.reason = lvl, L(zh, en) end
		end
		mods[#mods + 1] = entry
	end
	local res = { mods = mods, checks = baseChecks }
	if #playerLines > 0 then
		local okP, plain = pcall(probeItem, nil)
		local okM, withMods = pcall(probeItem, table.concat(playerLines, "\n"))
		if okP and okM then
			local b = copyOut(calcFunc({ repSlotName = "Belt", repItem = plain }))
			local bChecks = survivalChecks(b)
			local out = calcFunc({ repSlotName = "Belt", repItem = withMods })
			local after = survivalChecks(out)
			local d = delta(b, out)
			res.after = after
			res.afterChanges = checkDiff(bChecks, after)
			res.ehpPct, res.dpsPct, res.def = d.ehpPct, d.dpsPct, d.def
			-- Player mods take the worst status they cause.
			local worst = "info"
			for _, c in ipairs(res.afterChanges) do
				if c.to == "bad" then worst = "danger" elseif c.to == "warn" and worst ~= "danger" then worst = "warn" end
			end
			for _, m in ipairs(mods) do
				if m.applied and (m.level == "info" or m.level == "unknown") then
					m.level = worst
					m.reason = m.reason or L("已套用到你的配裝，影響見下方檢查。", "Applied to your build; see the checks below.")
				end
			end
		end
	end
	local rank = { danger = 3, warn = 2, info = 1, ok = 0, unknown = 0 }
	local verdict = "ok"
	for _, m in ipairs(mods) do if rank[m.level] > rank[verdict] then verdict = m.level end end
	res.verdict = verdict == "info" and "ok" or verdict
	return res
end

-- ---------------------------------------------------------------------------
-- Several item sets, skill sets, passive trees and the second weapon set in one PoB save.
-- ---------------------------------------------------------------------------
local function setsInfo()
	local it, sk, tr = build.itemsTab, build.skillsTab, build.treeTab
	local res = { itemSets = {}, skillSets = {}, trees = {} }
	for _, id in ipairs(it.itemSetOrderList or {}) do
		local s = it.itemSets[id]
		res.itemSets[#res.itemSets + 1] = { id = id, title = s and s.title or nil, active = it.activeItemSetId == id }
	end
	for _, id in ipairs(sk.skillSetOrderList or {}) do
		local s = sk.skillSets and sk.skillSets[id]
		res.skillSets[#res.skillSets + 1] = { id = id, title = s and s.title or nil, active = sk.activeSkillSetId == id }
	end
	for i, spec in ipairs(tr.specList or {}) do
		res.trees[#res.trees + 1] = { id = i, title = spec.title, active = tr.activeSpec == i }
	end
	res.hasSwap = equippedIn("Weapon 1 Swap") ~= nil or equippedIn("Weapon 2 Swap") ~= nil
	res.weaponSet2 = it.activeItemSet and it.activeItemSet.useSecondWeaponSet or false
	return res
end

function commands.build_sets(req)
	loadReq(req)
	return setsInfo()
end

-- Switches sets and returns the new build code (the app then analyses that code).
function commands.select_sets(req)
	loadReq(req)
	local it, sk, tr = build.itemsTab, build.skillsTab, build.treeTab
	if req.tree and tr.specList[tonumber(req.tree)] then tr:SetActiveSpec(tonumber(req.tree)) end
	if req.itemSet and it.itemSets[tonumber(req.itemSet)] then it:SetActiveItemSet(tonumber(req.itemSet)) end
	if req.skillSet and sk.skillSets and sk.skillSets[tonumber(req.skillSet)] then sk:SetActiveSkillSet(tonumber(req.skillSet)) end
	if req.weaponSet2 ~= nil and it.activeItemSet then it.activeItemSet.useSecondWeaponSet = req.weaponSet2 == true end
	build.buildFlag = true
	recalc()
	return { code = encodeBuildCode(build:SaveDB("code")), sets = setsInfo() }
end

-- ---------------------------------------------------------------------------
-- Levelling plan: the build's final tree in the order to take it while levelling, with the
-- character level each step needs, when the ascendancy points come, and when each gem can be
-- used. Points and trial levels are approximate (quest points vary with the route).
-- ---------------------------------------------------------------------------
local QUEST_POINTS = 24          -- passive points from campaign quests (approx.)
local CAMPAIGN_END_LEVEL = 66    -- around where the campaign (and its quest points) ends
local ASC_LEVELS = { 22, 38, 55, 72 }
local SUPPORT_TIER_LEVEL = { 1, 8, 20, 35, 50 }

local function pointsAt(level)
	return math.max(0, level - 1) + math.min(QUEST_POINTS, math.floor(level * QUEST_POINTS / CAMPAIGN_END_LEVEL + 0.5))
end

local function levelFor(points)
	for lvl = 1, 100 do if pointsAt(lvl) >= points then return lvl end end
	return 100
end

local function gemUnlock(gem)
	local gd = gem.gemData
	if not gd then return nil end
	local ge = gd.grantedEffect
	local levels = ge and ge.levels or {}
	local tier = tonumber(gd.Tier) or 1
	local support = ge and ge.support
	local at
	if support then
		at = SUPPORT_TIER_LEVEL[math.max(1, math.min(5, tier))] or 1
	else
		local l = levels[math.max(1, math.min(#levels, tier))]
		at = math.max(1, l and l.levelRequirement or 1)
	end
	local want = levels[math.max(1, math.min(#levels, tonumber(gem.level) or 1))]
	return at, math.max(at, want and want.levelRequirement or at), support
end

function commands.leveling_plan(req)
	local t0 = os.clock()
	local xml = decodeBuildCode(req.code)
	loadBuildFromXML(xml, req.name)
	if req.mainSkill then build.mainSocketGroup = tonumber(req.mainSkill) end
	build.buildFlag = true
	recalc()
	local spec = build.spec
	local final, ascIds, ascStart = {}, {}, nil
	for id, node in pairs(spec.allocNodes) do
		if node.type == "AscendClassStart" then ascStart = id
		elseif node.type ~= "ClassStart" then
			if node.ascendancyName then ascIds[id] = true else final[id] = true end
		end
	end
	-- Ascendancy nodes in path order from the ascendancy start, two points per trial.
	local ascOrder = {}
	do
		local seen, queue, head = {}, {}, 1
		if ascStart then queue[1] = ascStart; seen[ascStart] = true end
		while head <= #queue do
			local id = queue[head]; head = head + 1
			if ascIds[id] then ascOrder[#ascOrder + 1] = id end
			local links = {}
			for _, o in ipairs(spec.tree.nodes[id] and spec.tree.nodes[id].linkedId or {}) do links[#links + 1] = o end
			table.sort(links)
			for _, o in ipairs(links) do if ascIds[o] and not seen[o] then seen[o] = true; queue[#queue + 1] = o end end
		end
		for id in pairs(ascIds) do
			local found = false
			for _, x in ipairs(ascOrder) do if x == id then found = true end end
			if not found then ascOrder[#ascOrder + 1] = id end
		end
	end
	local ascendancy = {}
	for i, id in ipairs(ascOrder) do
		local trial = math.min(#ASC_LEVELS, math.floor((i - 1) / 2) + 1)
		local e = ascendancy[trial]
		if not e then e = { level = ASC_LEVELS[trial], trial = trial, nodes = {} }; ascendancy[trial] = e end
		e.nodes[#e.nodes + 1] = guideNode(spec, id)
	end
	-- Start from the class start; ascendancy stays allocated so the order reflects the final build.
	for id in pairs(final) do
		local n = spec.nodes[id]
		n.alloc = false
		spec.allocNodes[id] = nil
	end
	spec:BuildAllDependsAndPaths()
	build.buildFlag = true
	recalc()
	local w = PLAN_WEIGHTS[req.focus] or PLAN_WEIGHTS.balanced
	local steps, spent, remaining = {}, 0, 0
	for _ in pairs(final) do remaining = remaining + 1 end
	local guard = 0
	while remaining > 0 and guard < 400 do
		guard = guard + 1
		-- BFS from allocated nodes through not-yet-taken nodes of the final tree.
		local prev, queue, head = {}, {}, 1
		for id in pairs(spec.allocNodes) do
			if not spec.nodes[id].ascendancyName then queue[#queue + 1] = id; prev[id] = false end
		end
		table.sort(queue)
		while head <= #queue do
			local id = queue[head]; head = head + 1
			local links = {}
			for _, o in ipairs(spec.tree.nodes[id] and spec.tree.nodes[id].linkedId or {}) do links[#links + 1] = o end
			table.sort(links)
			for _, o in ipairs(links) do
				if final[o] and not spec.allocNodes[o] and prev[o] == nil then prev[o] = id; queue[#queue + 1] = o end
			end
		end
		local function pathTo(id)
			local path, cur = {}, id
			while cur and not spec.allocNodes[cur] do table.insert(path, 1, cur); cur = prev[cur] end
			return path
		end
		local calcFunc, base = build.calcsTab:GetMiscCalculator()
		local best, bestScore, shortest
		for i = 1, #queue do
			local id = queue[i]
			local n = spec.nodes[id]
			if not spec.allocNodes[id] and MAJOR[n.type] then
				local path = pathTo(id)
				local add = {}
				for _, p in ipairs(path) do add[spec.nodes[p]] = true end
				local d = delta(base, calcFunc({ addNodes = add }))
				local score = (w[1] * d.dpsPct + w[2] * d.ehpPct) / #path
				if not best or score > bestScore then best, bestScore = { id = id, path = path, d = d }, score end
				if not shortest or #path < #shortest.path then shortest = { id = id, path = path, d = d } end
			end
		end
		if best and bestScore <= 0 then best = shortest end
		local step
		if best then
			step = { target = guideNode(spec, best.id), path = {}, cost = #best.path, dpsPct = best.d.dpsPct, ehpPct = best.d.ehpPct, def = best.d.def }
			for i = 1, #best.path - 1 do step.path[#step.path + 1] = guideNode(spec, best.path[i]) end
			for _, id in ipairs(best.path) do spec.nodes[id].alloc = true; spec.allocNodes[id] = spec.nodes[id] end
		else
			-- Only small nodes left (or unreachable ones): take them as one step.
			local rest = {}
			for i = 1, #queue do if not spec.allocNodes[queue[i]] then rest[#rest + 1] = queue[i] end end
			if #rest == 0 then for id in pairs(final) do if not spec.allocNodes[id] then rest[#rest + 1] = id end end; table.sort(rest) end
			step = { path = {}, cost = #rest, small = true }
			for _, id in ipairs(rest) do
				step.path[#step.path + 1] = guideNode(spec, id)
				spec.nodes[id].alloc = true
				spec.allocNodes[id] = spec.nodes[id]
			end
		end
		spent = spent + step.cost
		remaining = remaining - step.cost
		step.points = spent
		step.level = levelFor(spent)
		steps[#steps + 1] = step
		spec:BuildAllDependsAndPaths()
		build.buildFlag = true
		recalc()
	end
	-- Gems: when each can be used, and when at the level the build has.
	local gems = {}
	for gi, group in ipairs(build.skillsTab.socketGroupList or {}) do
		if group.enabled ~= false then
			for _, gem in ipairs(group.gemList or {}) do
				if gem.enabled ~= false and gem.gemData then
					local at, full, support = gemUnlock(gem)
					if at then
						gems[#gems + 1] = { name = gem.gemData.name or gem.nameSpec, group = gi, support = support or false, level = gem.level, availableAt = at, fullAt = full, tier = gem.gemData.Tier }
					end
				end
			end
		end
	end
	table.sort(gems, function(a, b) if a.availableAt ~= b.availableAt then return a.availableAt < b.availableAt end return tostring(a.name) < tostring(b.name) end)
	loadBuildFromXML(xml, req.name)
	return {
		steps = steps, ascendancy = ascendancy, gems = gems, totalPoints = spent, finalLevel = levelFor(spent),
		characterLevel = build.characterLevel, seconds = os.clock() - t0,
	}
end

-- ---------------------------------------------------------------------------
-- Charms, flasks and jewels: what to bring against this build's weak spots, and which jewel
-- mods are worth the most.
-- ---------------------------------------------------------------------------
local RES_CHARM = { Fire = "Ruby Charm", Cold = "Sapphire Charm", Lightning = "Topaz Charm", Chaos = "Amethyst Charm" }

function commands.gear_advice(req)
	loadReq(req)
	local calcFunc, base = build.calcsTab:GetMiscCalculator()
	local out = copyOut(base)
	local ctx = mapContext(out)
	local charms, flasks = {}, {}
	local function add(list, prio, name, zh, en) list[#list + 1] = { priority = prio, name = name, reason = L(zh, en) } end
	-- Ailments you aren't immune to (freeze is the dangerous one: it stops you from acting).
	for _, a in ipairs(AILMENTS) do
		if a.key ~= "chill" then
			local avoid = num(out[a.out .. "AvoidChance"])
			if avoid < 100 then
				local prio = a.deadly and 3 or (a.key == "stun" and 1 or 2)
				add(charms, prio, a.charm, string.format("%s免疫率只有 %d%%，被%s時自動解除。", a.zh, math.floor(avoid), a.zh),
					string.format("Only %d%% %s avoidance; removes it when it happens.", math.floor(avoid), a.key))
			end
		end
	end
	if ctx.weakest and RES_CHARM[ctx.weakest] then
		add(charms, 2, RES_CHARM[ctx.weakest], string.format("最弱的是%s傷害（只扛得住 %d），受到%s傷害時提高抗性。", DMG_ZH[ctx.weakest:lower()], math.floor(ctx.minHit), DMG_ZH[ctx.weakest:lower()]),
			string.format("Your weakest damage type is %s (max hit %d); raises that resistance when hit.", ctx.weakest:lower(), math.floor(ctx.minHit)))
	end
	table.sort(charms, function(a, b) return a.priority > b.priority end)
	-- Two or three charm slots: the most important ones.
	while #charms > 3 do table.remove(charms) end
	-- Flasks: life flask unless the build has no life (Chaos Inoculation), mana flask when mana runs dry.
	local ci = num(out.Life) <= 1
	local m = manaSustain(base)
	local pct = ctx.pool > 0 and ctx.recovery / ctx.pool * 100 or 0
	if ci then
		add(flasks, 1, "Mana Flask", "Chaos Inoculation：生命藥劑沒用，兩個欄位都可以換成魔力藥劑。", "Chaos Inoculation: life flasks do nothing; use mana flasks in both slots.")
	else
		add(flasks, pct < 2 and 3 or 2, "Life Flask", pct < 2 and string.format("自然回復很少（每秒 %.1f%% 生命池），主要靠生命藥劑；找「立即回復」「充能」詞綴。", pct) or "標準配置。", pct < 2 and string.format("Little natural recovery (%.1f%% of pool per second): you rely on the life flask; look for instant recovery and charge mods.", pct) or "Standard.")
	end
	if m.cost > 0 then
		add(flasks, m.status == "ok" and 1 or 3, "Mana Flask", m.status == "ok" and "魔力夠用，魔力藥劑當備用。" or string.format("一直施放只撐 %d 秒，魔力藥劑很重要；找「充能」「回復量」詞綴。", math.floor(m.seconds or 0)),
			m.status == "ok" and "Mana is fine; the mana flask is a backup." or string.format("Mana lasts only %d s casting non-stop: the mana flask matters; look for charges and recovery.", math.floor(m.seconds or 0)))
	end
	table.sort(flasks, function(a, b) return a.priority > b.priority end)
	-- Jewel mods: best tier of every jewel mod, added to the belt (jewel mods are global).
	local jewels = {}
	local okP, plain = pcall(probeItem, nil)
	if okP then
		local b0 = copyOut(calcFunc({ repSlotName = "Belt", repItem = plain }))
		local seen = {}
		for _, jb in ipairs({ "Ruby", "Emerald", "Sapphire" }) do
			local tags = itemBaseByName(jb) and itemBaseByName(jb).tags or {}
			local best = {}
			for id, mod in pairs(data.itemMods.Jewel or {}) do
				if (mod.type == "Prefix" or mod.type == "Suffix") and modWeight(mod, tags) > 0 and not (mod.group or ""):match("Radius") then
					local g = mod.group or id
					if not best[g] or (mod.level or 0) > (best[g].level or 0) then best[g] = mod end
				end
			end
			for g, mod in pairs(best) do
				local lines = modLines(mod, true)
				local key = table.concat(lines, "|")
				local ok, item = pcall(probeItem, table.concat(lines, "\n"))
				if ok then
					local d = delta(b0, calcFunc({ repSlotName = "Belt", repItem = item }))
					if significant(d) then
						if not seen[key] then
							seen[key] = { group = g, lines = lines, jewels = { jb }, type = mod.type, dps = d.dps, dpsPct = d.dpsPct, ehp = d.ehp, ehpPct = d.ehpPct, def = d.def }
							jewels[#jewels + 1] = seen[key]
						else
							table.insert(seen[key].jewels, jb)
						end
					end
				end
			end
		end
		table.sort(jewels, function(a, b) return a.dpsPct + a.ehpPct > b.dpsPct + b.ehpPct end)
		while #jewels > 15 do table.remove(jewels) end
	end
	-- What is in the flask / charm slots now.
	local equipped = {}
	for _, s in ipairs({ "Flask 1", "Flask 2", "Charm 1", "Charm 2", "Charm 3" }) do
		local item = equippedIn(s)
		if item then equipped[#equipped + 1] = { slot = s, name = item.title or item.name, base = item.baseName } end
	end
	local sockets = 0
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		if slot.nodeId and build.spec.allocNodes[slot.nodeId] then sockets = sockets + 1 end
	end
	return { charms = charms, flasks = flasks, jewels = jewels, equipped = equipped, jewelSockets = sockets }
end

-- Analysis also lists the save's sets.
do
	local analyzeCmd = commands.analyze
	commands.analyze = function(req)
		local res = analyzeCmd(req)
		local ok, sets = pcall(setsInfo)
		if ok then res.sets = sets end
		return res
	end
end

-- ===========================================================================
-- Transition: from the user's build to a target build, one piece at a time.
-- The target's tree (with its jewels), its skill set and every gear slot are pieces; each round
-- tries every remaining piece on top of what was already moved over and keeps the one that helps
-- most against a pinnacle boss (DPS and EHP both count). Tree and skills are also tried together:
-- switching to another skill usually needs both at once. (Globals: main chunk local limit.)
-- ===========================================================================
TR_GEAR_SLOTS = { "Weapon 1", "Weapon 2", "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt",
	"Weapon 1 Swap", "Weapon 2 Swap" }

function trItemName(item)
	if not item then return nil end
	local n = item.title or item.name or ""
	if item.baseName and item.rarity ~= "UNIQUE" and n ~= item.baseName then return n .. ", " .. item.baseName end
	return n
end

-- Pieces of the build currently loaded.
function trCapture()
	local tab = build.itemsTab
	local cap = { gear = {}, jewels = {}, tree = jwSave(), overrides = {}, main = build.mainSocketGroup }
	for k, v in pairs(build.spec.hashOverrides or {}) do cap.overrides[k] = v end
	for _, s in ipairs(TR_GEAR_SLOTS) do
		local slot = tab.slots[s]
		local it = slot and slot.selItemId ~= 0 and tab.items[slot.selItemId]
		if it then cap.gear[s] = { raw = it:BuildRaw(), name = trItemName(it), rarity = it.rarity } end
	end
	for name, slot in pairs(tab.slots) do
		local it = slot.nodeId and slot.selItemId ~= 0 and tab.items[slot.selItemId]
		if it then cap.jewels[#cap.jewels + 1] = { slot = name, raw = it:BuildRaw(), name = trItemName(it) } end
	end
	local node = { elem = "Skills" }
	build.skillsTab:Save(node)
	cap.skills = node
	cap.skillNames = {}
	for _, g in ipairs(build.skillsTab.socketGroupList or {}) do
		for _, gem in ipairs(g.gemList or {}) do
			local gd = gem.gemData
			if gd and not (gd.grantedEffect and gd.grantedEffect.support) and not g.source then cap.skillNames[#cap.skillNames + 1] = gd.name; break end
		end
	end
	cap.mainName = nil
	local mg = build.skillsTab.socketGroupList[build.mainSocketGroup or 1]
	if mg then
		for _, gem in ipairs(mg.gemList or {}) do
			if gem.gemData and not (gem.gemData.grantedEffect and gem.gemData.grantedEffect.support) then cap.mainName = gem.gemData.name; break end
		end
	end
	return cap
end

function trApplyTree(t)
	local spec = build.spec
	local tab = build.itemsTab
	-- Jewels on the old tree go; the target's jewels come with its tree.
	for name, slot in pairs(tab.slots) do
		if slot.nodeId and slot.selItemId ~= 0 then
			local it = tab.items[slot.selItemId]
			slot:SetSelItemId(0)
			if it then tab:DeleteItem(it) end
		end
	end
	local m = {}
	for k, v in pairs(t.tree.masteries) do m[k] = v end
	local ov = {}
	for k, v in pairs(t.overrides) do ov[k] = v end
	spec:ImportFromNodeList(nil, t.tree.class, t.tree.asc, t.tree.sec, t.tree.ids, t.tree.modes, ov, m)
	tab:PopulateSlots()
	for _, j in ipairs(t.jewels) do
		local item = construct("Item", j.raw)
		if item.base and tab.slots[j.slot] then
			tab:AddItem(item, true)
			tab.slots[j.slot]:SetSelItemId(item.id)
		end
	end
	tab:PopulateSlots()
	build.buildFlag = true
end

function trApplySkills(t)
	build.skillsTab:Load(t.skills, "target")
	build.mainSocketGroup = t.main or 1
	for _, g in ipairs(build.skillsTab.socketGroupList or {}) do build.skillsTab:ProcessSocketGroup(g) end
	build.buildFlag = true
end

function trApply(piece, t)
	if piece.kind == "tree" then trApplyTree(t)
	elseif piece.kind == "skills" then trApplySkills(t)
	elseif piece.kind == "treeSkills" then trApplyTree(t); trApplySkills(t)
	elseif piece.kind == "gear" then
		local tab = build.itemsTab
		local slot = tab.slots[piece.slot]
		local g = t.gear[piece.slot]
		if g then
			local item = construct("Item", g.raw)
			if item.base and slot then
				local old = slot.selItemId ~= 0 and tab.items[slot.selItemId]
				tab:AddItem(item, true)
				slot:SetSelItemId(item.id)
				if old then tab:DeleteItem(old) end
				tab:PopulateSlots()
			end
		elseif slot and slot.selItemId ~= 0 then
			-- The target leaves this slot empty (e.g. a two-handed weapon).
			local old = tab.items[slot.selItemId]
			slot:SetSelItemId(0)
			if old then tab:DeleteItem(old) end
			tab:PopulateSlots()
		end
		build.buildFlag = true
	end
end

-- Numbers against a pinnacle boss for the build loaded now.
function trMeasure()
	local tab = build.configTab
	local input = tab.configSets and tab.configSets[tab.activeConfigSetId] and tab.configSets[tab.activeConfigSetId].input or tab.input
	input.enemyIsBoss = "Pinnacle"
	tab:BuildModList()
	build.buildFlag = true
	recalc()
	local o = build.calcsTab.mainOutput or {}
	local full = num(o.FullDPS) > 0
	local dps = dpsOf(o, full)
	local bad = {}
	for _, c in ipairs(survivalChecks(o)) do
		if c.status == "bad" then bad[#bad + 1] = c.id end
	end
	local warnings = 0
	for _ in ipairs(build.controls and build.controls.warnings and build.controls.warnings.lines or {}) do warnings = warnings + 1 end
	return { dps = dps, ehp = num(o.TotalEHP), life = num(o.Life), es = num(o.EnergyShield), bad = bad, warnings = warnings }
end

function trScore(m, base)
	local function ln(a, b) return math.log(math.max(a, 1) / math.max(b, 1)) end
	return ln(m.dps, base.dps) + ln(m.ehp, base.ehp) - 0.25 * (#m.bad - #base.bad)
end

-- req.code: the user's build; req.targetCode: the build to move to.
-- Boss readiness: the build against a pinnacle boss (boss DPS without on-kill parts, EHP, the
-- smallest max hit over damage types, failing checks). The app ranks it against the library.
function commands.boss_check(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	if req.mainSkill then build.mainSocketGroup = tonumber(req.mainSkill); build.buildFlag = true end
	local m = trMeasure()
	local o = build.calcsTab.mainOutput or {}
	local maxHit, maxHitType
	for _, dt in ipairs({ "Physical", "Fire", "Cold", "Lightning", "Chaos" }) do
		local v = num(o[dt .. "MaximumHitTaken"])
		if v > 0 and (not maxHit or v < maxHit) then maxHit, maxHitType = v, dt end
	end
	m.maxHit, m.maxHitType = maxHit, maxHitType
	return m
end

function commands.transition(req)
	local ownXml, targetXml = decodeBuildCode(req.code), decodeBuildCode(req.targetCode)
	loadBuildFromXML(targetXml, "target")
	local t = trCapture()
	local targetNow = trMeasure()
	local targetPassives = {}
	for _, id in ipairs(t.tree.ids) do targetPassives[id] = true end

	loadBuildFromXML(ownXml, "mine")
	local own = trCapture()
	local start = trMeasure()
	local level = build.characterLevel

	-- Pieces that differ.
	local pieces = {}
	local sameTree = #own.tree.ids == #t.tree.ids and own.tree.asc == t.tree.asc
	if sameTree then
		local mine = {}
		for _, id in ipairs(own.tree.ids) do mine[id] = true end
		for _, id in ipairs(t.tree.ids) do if not mine[id] then sameTree = false; break end end
	end
	if not sameTree then pieces[#pieces + 1] = { kind = "tree" } end
	local sameSkills = table.concat(own.skillNames, "|") == table.concat(t.skillNames, "|")
	if not sameSkills or own.mainName ~= t.mainName then pieces[#pieces + 1] = { kind = "skills" } end
	local kept = {}
	for _, s in ipairs(TR_GEAR_SLOTS) do
		local a, b = own.gear[s], t.gear[s]
		if b and (not a or a.raw ~= b.raw) then
			pieces[#pieces + 1] = { kind = "gear", slot = s, name = b.name, rarity = b.rarity, from = a and a.name or nil }
		elseif a and not b and t.gear["Weapon 1"] and s == "Weapon 2" then
			-- Target uses a two-handed weapon: the off-hand goes with it (handled by the weapon piece).
		elseif a and b then kept[#kept + 1] = { slot = s, name = a.name }
		end
	end

	-- Respec: passives you have that the target does not.
	local refund, add = 0, 0
	for _, id in ipairs(own.tree.ids) do
		local n = build.spec.nodes[id]
		if not targetPassives[id] and n and n.type ~= "ClassStart" and n.type ~= "AscendClassStart" then refund = refund + 1 end
	end
	local mineIds = {}
	for _, id in ipairs(own.tree.ids) do mineIds[id] = true end
	for _, id in ipairs(t.tree.ids) do
		local n = build.spec.nodes[id]
		if not mineIds[id] and n and n.type ~= "ClassStart" and n.type ~= "AscendClassStart" then add = add + 1 end
	end

	local steps, applied = {}, {}
	local cur = start
	local budget = tonumber(req.maxEvals) or 160
	local function stateWith(extra)
		loadBuildFromXML(ownXml, "mine")
		for _, p in ipairs(applied) do trApply(p, t) end
		if extra then trApply(extra, t) end
	end
	local remaining = {}
	for _, p in ipairs(pieces) do remaining[#remaining + 1] = p end
	while #remaining > 0 and budget > 0 do
		local cands = {}
		for i, p in ipairs(remaining) do cands[#cands + 1] = { piece = p, idx = { i } } end
		-- Tree and skills together.
		local ti, si
		for i, p in ipairs(remaining) do
			if p.kind == "tree" then ti = i elseif p.kind == "skills" then si = i end
		end
		if ti and si then cands[#cands + 1] = { piece = { kind = "treeSkills" }, idx = { ti, si } } end
		local best
		for _, c in ipairs(cands) do
			if budget <= 0 then break end
			budget = budget - 1
			local ok, m = pcall(function() stateWith(c.piece); return trMeasure() end)
			if ok then
				-- Safe steps first: the build should not get easier to kill on the way.
				local safe = m.ehp >= cur.ehp * 0.95 and #m.bad <= #cur.bad
				local sc = trScore(m, cur)
				if not best or (safe and not best.safe) or (safe == best.safe and sc > best.score) then best = { c = c, m = m, score = sc, safe = safe } end
			end
		end
		if not best then break end
		local p = best.c.piece
		local m = best.m
		steps[#steps + 1] = {
			kind = p.kind, slot = p.slot, name = p.name, from = p.from, rarity = p.rarity,
			dps = m.dps, ehp = m.ehp, life = m.life, es = m.es,
			dpsPct = cur.dps > 0 and (m.dps / cur.dps - 1) * 100 or nil,
			ehpPct = cur.ehp > 0 and (m.ehp / cur.ehp - 1) * 100 or nil,
			bad = m.bad, warnings = m.warnings, worse = best.score < 0, risky = not best.safe,
		}
		applied[#applied + 1] = p
		table.sort(best.c.idx, function(a, b) return a > b end)
		for _, i in ipairs(best.c.idx) do table.remove(remaining, i) end
		cur = m
	end
	local finalCode
	if #applied > 0 then
		pcall(stateWith)
		finalCode = encodeBuildCode(build:SaveDB("code"))
	end
	return {
		start = start, target = targetNow, final = cur, steps = steps, kept = kept,
		unfinished = #remaining,
		respec = { refund = refund, add = add, sameClass = own.tree.class == t.tree.class, sameAscendancy = own.tree.asc == t.tree.asc },
		sameMainSkill = own.mainName == t.mainName, mainSkill = own.mainName, targetMainSkill = t.mainName,
		level = level, finalCode = finalCode,
	}
end

-- Which lines PoB's mod parser understands (debug / data checks).
function commands.parse_mods(req)
	local out = {}
	for _, line in ipairs(req.lines or {}) do
		local mods, extra = modLib.parseMod(line)
		out[#out + 1] = { line = line, ok = mods ~= nil and not extra, extra = extra, n = mods and #mods or 0 }
	end
	return out
end

-- Every skill of the main skill's minion, each one's damage (PoB computes one at a time).
function commands.minion_skills(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	if req.mainSkill then build.mainSocketGroup = tonumber(req.mainSkill) end
	recalc()
	local env = build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	local minion = skill and skill.minion
	if not minion then return { skills = {} } end
	local src = skill.activeEffect.srcInstance
	local saved, savedC = src.skillMinionSkill, src.skillMinionSkillCalcs
	local out = {}
	for i, ms in ipairs(minion.activeSkillList or {}) do
		src.skillMinionSkill, src.skillMinionSkillCalcs = i, i
		build.buildFlag = true
		runCallback("OnFrame")
		local o = build.calcsTab.mainOutput or {}
		local mo = o.Minion or {}
		out[#out + 1] = { index = i, id = ms.activeEffect.grantedEffect.id, name = ms.activeEffect.grantedEffect.name,
			dps = num(mo.CombinedDPS), hit = num(mo.TotalDPS), dot = num(mo.TotalDot), ignite = num(mo.IgniteDPS), burning = num(mo.BurningDamage),
			sustained = minionSkillSustained(ms.activeEffect.grantedEffect), cooldown = mo.Cooldown, speed = num(mo.Speed) }
	end
	src.skillMinionSkill, src.skillMinionSkillCalcs = saved, savedC
	build.buildFlag = true
	recalc()
	return { minion = minion.minionData and minion.minionData.name, selected = saved or 1, skills = out, fullDps = num((build.calcsTab.mainOutput or {}).FullDPS) }
end

-- ===========================================================================
-- Audit: stats of the build's skills and supports that PoB has no calculation for (it skips them
-- without a word — Infernal Legion's burn was one). Display-only stats are ignored.
-- ===========================================================================
UNSUP_IGNORE = { "^display_", "^base_skill_show", "show_average", "^quality_display", "^skill_is_not_considered",
	"^active_skill_base_area_of_effect_radius$", "_statset_%d+$", "^is_area_damage$", "^global_always_hit$", "^skill_can_add",
	"^dummy_stat", "^cannot_", "^never_", "^base_deal_no_damage$", "^attack_is_not_melee_override$", "^is_", "^skill_disabled",
	"^gem_display", "_display_", "^virtual_", "^spell_minimum_base", "^spell_maximum_base", "^attack_minimum", "^attack_maximum",
	"^base_cooldown", "^base_skill_effect_duration$", "triggered_by_", "^skill_",
	"^movement_speed_", "^base_is_projectile$", "^projectile_uses_", "^projectile_spread", "^projectile_ballistic", "^check_for_targets", "^disable_visual",
	"^should_use_", "^precise_cursor", "^has_modular", "^monster_projectile_variation$", "^spell_maximum_action_distance", "^use_scaled_contact",
	"^monster_no_life_es_scaling", "^action_attack_or_cast_time_uses_animation", "^main_hand_local_maim", "_visual_", "^visual_", "_animation", "^curse_apply_as_aura$",
	"^curse_supported_by_blasphemy$",
}
function unsupStat(name)
	for _, p in ipairs(UNSUP_IGNORE) do if name:find(p) then return false end end
	return true
end
-- PoE2 1.0: PoB dev's automatic 1.0 export left most new sword / dagger attacks without their
-- attack / melee base flags (statSets[n].baseFlags is empty), so PoB does not apply the weapon's
-- damage, speed or crit to them and their DPS is far too low. Not fixed here (that is PoB's data);
-- the build says so instead. Returns the names of enabled attack skills in that state.
-- PoB #2731 falls back to the skill type in the calculation itself when the data has no attack
-- flag: with that PoB nothing is missing any more.
local POB_ATTACK_FALLBACK
local function pobDerivesAttackFlag()
	if POB_ATTACK_FALLBACK == nil then
		local f = io.open("Modules/CalcActiveSkill.lua", "r")
		local s = f and f:read("*a") or ""
		if f then f:close() end
		POB_ATTACK_FALLBACK = s:find("skillFlags.attack = skillFlags.attack or", 1, true) ~= nil
	end
	return POB_ATTACK_FALLBACK
end
function incompleteAttackSkills()
	if pobDerivesAttackFlag() then return {} end
	local env = build and build.calcsTab and build.calcsTab.mainEnv
	local names, seen = {}, {}
	for _, s in ipairs(env and env.player and env.player.activeSkillList or {}) do
		local g = s.socketGroup
		local ge = s.activeEffect and s.activeEffect.grantedEffect
		if g and g.enabled ~= false and ge and not ge.support and ge.skillTypes and ge.skillTypes[SkillType.Attack] then
			local set = ge.statSets and ge.statSets[s.activeEffect.statSetIndex or 1] or (ge.statSets and ge.statSets[1])
			local bf = set and set.baseFlags
			if bf and not bf.attack and not seen[ge.name] then
				seen[ge.name] = true
				names[#names + 1] = ge.name
			end
		end
	end
	table.sort(names)
	return names
end
function incompleteAttackWarning(names)
	if #names == 0 then return nil end
	local list = table.concat(names, ", ")
	return L("PoB 的 1.0 資料還沒標好「" .. list .. "」的攻擊屬性，武器傷害、速度與暴擊不會算進去，DPS 會嚴重偏低，請勿參考",
		"PoB's 1.0 data does not mark " .. list .. " as an attack yet, so weapon damage, speed and crit are not applied; its DPS is far too low")
end

function unsupportedOf(activeSkill)
	local out = {}
	for _, eff in ipairs(activeSkill.effectList or {}) do
		local ge = eff.grantedEffect
		local set = ge and ge.statSets and ge.statSets[eff.statSetIndex or 1] or (ge and ge.statSets and ge.statSets[1])
		if set then
			local function check(n)
				if type(n) == "string" and unsupStat(n) and set.statMap[n] == nil then
					out[#out + 1] = { gem = ge.name, stat = n }
				end
			end
			for _, st in ipairs(set.constantStats or {}) do check(st[1]) end
			for _, n in ipairs(set.stats or {}) do check(n) end
		end
	end
	return out
end

-- Debug: every companion / spectre candidate measured in this build (no mods), plus mods for named ones.
function commands.pet_list(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	local saveTries = PET_MOD_TRIES
	PET_MOD_TRIES = 0
	local state = pickPets({})
	PET_MOD_TRIES = saveTries
	local out = {}
	for _, c in ipairs(state and state.cands or {}) do
		local row = { name = c.name, dps = c.dps }
		for _, n in ipairs(req.names or {}) do
			if n == c.name then
				petSet(state, c.id); petModsSet({})
				local mods, dps = petModsPick()
				row.modDps = dps; row.mods = mods
				petModsSet({})
			end
		end
		out[#out + 1] = row
	end
	return out
end

-- Debug: main-skill output values whose key matches a Lua pattern.
function commands.out_keys(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	if req.mainSkill then build.mainSocketGroup = tonumber(req.mainSkill) end
	local o = mainOut()
	local r = {}
	for k, v in pairs(o) do if type(k) == "string" and k:match(req.pattern or ".") and type(v) ~= "table" then r[k] = v end end
	r._main = build.calcsTab.mainEnv.player.mainSkill.activeEffect.grantedEffect.name
	return r
end

function commands.audit_dps(req)
	if req.code then loadBuildFromXML(decodeBuildCode(req.code), req.name) end
	if req.mainSkill then build.mainSocketGroup = tonumber(req.mainSkill) end
	if req.active then
		local g = build.skillsTab.socketGroupList[build.mainSocketGroup]
		g.mainActiveSkill, g.mainActiveSkillCalcs = tonumber(req.active), tonumber(req.active)
		build.buildFlag = true
	end
	if req.augOff then AUG_OFF = { sustain = true, meta = true, inex = true, glory = true, il = true, apparition = true }; metaStatMap(false) end
	local o = mainOut()
	AUG_OFF = nil; metaStatMap(true)
	local env = build.calcsTab.mainEnv
	local skills = {}
	for _, s in ipairs(env.player.activeSkillList or {}) do
		local g = s.socketGroup
		if g and g.enabled ~= false and (s == env.player.mainSkill or g.includeInFullDPS) then
			local u = unsupportedOf(s)
			local ge = s.activeEffect.grantedEffect
			skills[#skills + 1] = { name = ge.name, id = ge.id, main = s == env.player.mainSkill or nil, onKill = isOnKillSkill(ge) or nil, unsupported = u }
		end
		if s.minion and s == env.player.mainSkill then
			for _, ms in ipairs(s.minion.activeSkillList or {}) do
				local u = unsupportedOf(ms)
				if #u > 0 then skills[#skills + 1] = { name = "minion: " .. ms.activeEffect.grantedEffect.name, unsupported = u } end
			end
		end
	end
	local kill, killList = onKillDamage(o)
	return {
		bossDps = dpsOf(o, num(o.FullDPS) > 0), fullDps = num(o.FullDPS), combinedDps = num(o.CombinedDPS), minionDps = minionDps(o),
		averageHit = num(o.AverageHit), speed = num(o.Speed), onKill = killList, onKillDps = kill, skills = skills,
		apparitionDps = num(o.AbyssalApparitionDPS), apparitionFinal = o.AbyssalApparitionFinal, infernalLegionDps = num(o.InfernalLegionDPS),
		meta = o.MetaTriggerInfo or META_INFO, minionSustain = o.MinionSustain, minionRotation = o.MinionRotation, glory = o.GloryLimit, inexSeconds = o.InexorableSeconds,
		triggerRate = o.SkillTriggerRate, critChance = num(o.CritChance), hitChance = num(o.HitChance), skillDps = o.SkillDPS,
		mainName = env.player.mainSkill and env.player.mainSkill.activeEffect.grantedEffect.name,
		minionSkill = (function()
			local m = env.player.mainSkill and env.player.mainSkill.minion
			local s = m and m.mainSkill
			local ge = s and s.activeEffect and s.activeEffect.grantedEffect
			return ge and { id = ge.id, name = ge.name, sustained = minionSkillSustained(ge) } or nil
		end)(),
		triggeredBy = env.player.mainSkill and env.player.mainSkill.triggeredBy and env.player.mainSkill.triggeredBy.grantedEffect and env.player.mainSkill.triggeredBy.grantedEffect.name,
		groups = (function() local t = {} for i, g in ipairs(build.skillsTab.socketGroupList) do t[i] = { label = g.displayLabel or (g.gemList[1] and g.gemList[1].nameSpec), full = g.includeInFullDPS or nil, enabled = g.enabled ~= false } end return t end)(),
	}
end

-- PoE2 1.0 data in PoB dev can give a NaN DPS for a skill it does not fully model yet (seen with
-- Living Bolt from Living Lightning). One NaN turned the whole Full DPS into NaN, so every
-- comparison silently fell back to the main skill. Rebuild the total from the finite parts, the
-- same way Calcs.lua sums it, and remember which skills were left out (reported in analyze).
FULLDPS_NAN_SKILLS = {}
local function finite(v) return type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge end
function installFullDpsGuard()
	-- Calcs.lua is loaded again with every new build (LoadModule), which puts PoB's own
	-- calcFullDPS back on the shared CalcBase table: wrap whatever is there now, once.
	local cb = require("Modules.CalcBase")
	if not cb.calcFullDPS or cb.calcFullDPS == cb.poe2autoFullDpsGuard then return end
	local orig = cb.calcFullDPS
	cb.poe2autoFullDpsGuard = function(...)
		local r = orig(...)
		if r and not finite(r.combinedDPS) then
			local total = 0
			for _, s in ipairs(r.skills or {}) do
				local nm = tostring(s.name or "")
				if not finite(s.dps) then
					FULLDPS_NAN_SKILLS[nm] = true
					s.dps = 0
				elseif not nm:match("^Best ") and not nm:match("^Full ") then
					total = total + s.dps * (s.count or 1)
				end
			end
			if finite(r.impaleDPS) and r.impaleDPS > 0 then total = total + r.impaleDPS end
			if finite(r.TotalDotDPS) then total = total + r.TotalDotDPS end
			if finite(r.cullingMulti) and r.cullingMulti > 0 then total = total * r.cullingMulti end
			r.combinedDPS = total
		end
		return r
	end
	cb.calcFullDPS = cb.poe2autoFullDpsGuard
end

function loadBuildFromXML(xml, name)
	META_RATES = nil; INEX_AUTO = nil; SUSTAIN_NOTE = nil; FULLDPS_NAN_SKILLS = {}
	loadBuildFromXMLRaw(xml, name)
	installFullDpsGuard()
	applyConfig(CONFIG)
	autoFullDps()
end

-- UI language for user-facing messages (set per request from req.lang).
LANG = "zh"
function L(zh, en) return LANG == "en" and en or zh end

-- ===========================================================================
-- Infernal Legion: the support adds a minion skill "InfernalLegion" that PoB's data does not define,
-- so its burning was never counted. Official text: minions "Ignite Enemies within a radius as
-- though dealing Base Fire Damage equal to X% of Minion's Maximum Life" (X = the gem's
-- support_minions_ignite_for_%_max_life). Defined here as a hidden minion skill whose hit carries
-- that fire damage with a 100% ignite chance; only its Ignite counts. PoB's own ignite maths
-- (20% per second for 4 s, the minion's modifiers, enemy resistance) does the rest.
-- The burn runs alongside the minion's attacks, so it is added to the minion's damage.
-- ===========================================================================
function ilInstall()
	if data.skills["InfernalLegion"] then return end
	local pct = 10
	local sup = data.skills["SupportInfernalLegionPlayerTwo"]
	for _, st in ipairs(sup and sup.statSets and sup.statSets[1] and sup.statSets[1].constantStats or {}) do
		if st[1] == "support_minions_ignite_for_%_max_life" then pct = st[2] end
	end
	local function m(name, kind, value) return { name = name, type = kind, value = value, flags = 0, keywordFlags = 0 } end
	local ge = {
		name = "Infernal Legion", hidden = true,
		skillTypes = { [SkillType.Damage] = true, [SkillType.Area] = true, [SkillType.Fire] = true },
		castTime = 1, qualityStats = {}, levels = { [1] = { levelRequirement = 0 } },
		preDamageFunc = function(activeSkill, output)
			local life = output.Life or 0
			activeSkill.skillData.FireBonusMin = life * pct / 100
			activeSkill.skillData.FireBonusMax = life * pct / 100
		end,
		statSets = { [1] = {
			label = "Infernal Legion", incrementalEffectiveness = 0, statDescriptionScope = "skill_stat_descriptions",
			baseFlags = { area = true },
			baseMods = { m("EnemyIgniteChance", "BASE", 100), m("SkillData", "LIST", { key = "showAverage", value = true }) },
			constantStats = {}, stats = {}, levels = { [1] = {} },
		} },
	}
	ge.id, ge.modSource = "InfernalLegion", "Skill:InfernalLegion"
	for _, set in ipairs(ge.statSets) do
		for _, mod in ipairs(set.baseMods) do mod.source = ge.modSource end
		set.statMap = {}
		setmetatable(set.statMap, data.skillStatMapMeta)
		set.statMap._grantedEffect = ge
	end
	data.skills["InfernalLegion"] = ge
	IL_IGNITE_PCT = pct
	-- PoB's Infernal Legion II/III never add the skill to the minion (only level I maps a stat to it).
	for id, sk in pairs(data.skills) do
		if id:match("^SupportInfernalLegion") and sk.statSets and sk.statSets[1] then
			local set = sk.statSets[1]
			set.baseMods = set.baseMods or {}
			local has = false
			for _, mm in ipairs(set.baseMods) do if mm.name == "ExtraMinionSkill" then has = true end end
			if not has then
				local mm = m("ExtraMinionSkill", "LIST", { skillId = "InfernalLegion" })
				mm.source = sk.modSource or ("Skill:" .. id)
				table.insert(set.baseMods, mm)
			end
		end
	end
end

-- After a calculation: the main skill's minion with Infernal Legion gets the burn added.
function ilAugment()
	if IL_BUSY then return end
	local env = build.calcsTab and build.calcsTab.mainEnv
	local skill = env and env.player and env.player.mainSkill
	local minion = skill and skill.minion
	if not minion or not minion.activeSkillList then return end
	local idx
	for i, ms in ipairs(minion.activeSkillList) do
		if ms.activeEffect and ms.activeEffect.grantedEffect and ms.activeEffect.grantedEffect.id == "InfernalLegion" then idx = i end
	end
	if not idx then return end
	local src = skill.activeEffect.srcInstance
	local sel = src.skillMinionSkill or 1
	if sel == idx then return end
	IL_BUSY = true
	local savedC = src.skillMinionSkillCalcs
	src.skillMinionSkill, src.skillMinionSkillCalcs = idx, idx
	build.buildFlag = true
	runCallback("OnFrame")
	local mo = (build.calcsTab.mainOutput or {}).Minion or {}
	local il = tonumber(mo.IgniteDPS) or 0
	src.skillMinionSkill, src.skillMinionSkillCalcs = sel, savedC
	build.buildFlag = true
	runCallback("OnFrame")
	IL_BUSY = false
	local o = build.calcsTab.mainOutput or {}
	if il > 0 and type(o.Minion) == "table" then
		-- Only the strongest Ignite on an enemy deals damage: the burn replaces a weaker one.
		local own = tonumber(o.Minion.IgniteDPS) or 0
		o.Minion.InfernalLegionDPS = il
		o.Minion.CombinedDPS = (tonumber(o.Minion.CombinedDPS) or 0) + math.max(0, il - own)
		o.InfernalLegionDPS = il
		if (tonumber(o.FullDPS) or 0) > 0 then
			local best = 0
			-- A best ignite from damage that needs kills does not exist on a boss.
			local killNames = {}
			for _, sk in ipairs(env.player.activeSkillList or {}) do
				local ge = sk.activeEffect and sk.activeEffect.grantedEffect
				if isOnKillSkill(ge) then killNames[ge.name] = true end
			end
			for _, sd in ipairs(type(o.SkillDPS) == "table" and o.SkillDPS or {}) do
				if sd.name == "Best Ignite DPS" and not killNames[type(sd.source) == "string" and (sd.source:gsub(" %(.*%)$", "")) or ""] then best = tonumber(sd.dps) or 0 end
			end
			o.FullDPS = o.FullDPS + math.max(0, il - math.max(best, own))
		end
	end
end

-- ===========================================================================
-- Abyssal Apparition (Abyssal Lich, "Steward of Kulemak"): a damaging spell cast that consumes a
-- Power Charge triggers an apparition casting the same spell with
-- damage_+%_final_from_lich_apparition_cloned_skill (-60% at level 1 … -40% at 40; level by
-- character level). Does not work with channelling, cooldown, triggered or item-granted spells.
-- PoB has no calculation for it. Assumed: a Power Charge for every cast (APPARITION_UPTIME), as PoB
-- has no charge generation rate; the app says so next to the number.
-- ===========================================================================
APPARITION_UPTIME = 1
function apparitionAugment()
	if APP_BUSY then return end
	local spec = build.spec
	local has = false
	for _, n in pairs(spec and spec.allocNodes or {}) do
		if n.dn == "Steward of Kulemak" or n.name == "Steward of Kulemak" then has = true; break end
		for _, line in ipairs(n.sd or {}) do if type(line) == "string" and line:find("Abyssal Apparition", 1, true) then has = true end end
		if has then break end
	end
	if not has then return end
	local env = build.calcsTab and build.calcsTab.mainEnv
	local s = env and env.player and env.player.mainSkill
	if not s then return end
	local st = s.skillTypes or {}
	local sd = s.skillData or {}
	if not st[SkillType.Spell] or not st[SkillType.Damage] or st[SkillType.Channel] or st[SkillType.Triggered]
		or (sd.cooldown and sd.cooldown > 0) or (s.activeEffect.srcInstance and s.activeEffect.srcInstance.fromItem) then return end
	local ge = data.skills["TriggeredAbyssalApparitionPlayer"]
	if not ge then return end
	local charLevel = build.characterLevel or 90
	local lvl = 1
	-- Same rule as PoB for skills granted by the tree: highest level the character meets, up to the
	-- gem's natural maximum (20).
	for i, l in ipairs(ge.levels or {}) do if i <= 20 and (l.levelRequirement or 0) <= charLevel then lvl = i end end
	local row = ge.statSets[1] and ge.statSets[1].levels and ge.statSets[1].levels[lvl]
	local final = row and tonumber(row[1]) or -50
	local o = build.calcsTab.mainOutput or {}
	local base = tonumber(o.CombinedDPS) or 0
	if base <= 0 then return end
	local add = base * (1 + final / 100) * APPARITION_UPTIME
	o.AbyssalApparitionDPS = add
	o.AbyssalApparitionFinal = final
	o.CombinedDPS = base + add
	if (tonumber(o.FullDPS) or 0) > 0 and s.socketGroup and s.socketGroup.includeInFullDPS then o.FullDPS = o.FullDPS + add end
end

-- ===========================================================================
-- Energy meta gems (Cast on Critical): PoB has no calculation for them; the spells they trigger
-- were counted as if self-cast at their own cast speed, and the gem's "less damage" was ignored.
-- Official stat text (game files):
--   Cast on Critical: "Gains 1 Energy per Power of enemies you Critically Hit with Skills, modified
--   by the percentage of the enemy's Ailment Threshold the Critical Hit will deal" (100 centienergy),
--   energy_generated_+% per gem level (57% at 20).
--   Support: "Has 10 maximum Energy per 0.1 seconds of base cast time of Socketed Spells",
--   triggers at maximum energy, socketed skills deal 20% less damage.
-- Model (boss): energy/s = crits/s of your own non-triggered skill × 1 × Power × (1 + gen%) ×
--   crit damage / enemy ailment threshold; trigger rate = energy/s ÷ maximum energy.
--   Power of a unique (boss) enemy = 20. Assumptions, shown in the app: the damage ratio is used
--   uncapped, and the enemy's ailment threshold is PoB's (by enemy level).
--   Cast on Elemental Ailment (same support rules): "Gains 1 Energy per Power of enemies you Ignite
--   with Hits from Skills, modified by the percentage of the enemy's Ailment Threshold the Ignite
--   will deal", "Gains 1 Energy per Power of enemies you Shock with Hits", "Gains 10 Energy per
--   Power of enemies you Freeze with Hits". Model: per hit of the source skill, ignite chance ×
--   (total ignite damage / threshold) + shock chance, plus freezes/s = hits/s × freeze build-up per
--   hit (PoB's, % of the threshold; build-up decay and freeze immunity ignored, so an upper bound).
-- Other energy meta gems (charms, dodge rolls, minion deaths, blocks): the event rate depends on
--   play, not on the build's numbers, so only the less-damage part is applied and they are flagged.
-- ===========================================================================
META_TRIGGER_SUPPORTS = {
	SupportMetaCastOnCritPlayer = "crit",
	SupportMetaCastOnElementalAilmentPlayer = "ailment",
}
META_GEMS = { MetaCastOnCritPlayer = "crit", MetaCastOnElementalAilmentPlayer = "ailment" }
-- Energy metas whose triggers depend on play (no rate can be worked out from the build).
META_UNMODELLED = {
	MetaCastOnCharmUsePlayer = true, MetaCastOnDodgePlayer = true, MetaCastOnMinionDeathPlayer = true,
	MetaCastOnBlockPlayer = true, MetaCastCurseOnBlockPlayer = true, MetaCastOnMeleeKillPlayer = true, MetaCastOnMeleeStunPlayer = true,
}
META_RATES = nil
META_INFO = nil
BOSS_POWER = 20

META_MAPS = {}
-- Switch the added "-20% final" meta-gem mod off / on (to measure PoB's own number).
function metaStatMap(on)
	for _, m in ipairs(META_MAPS) do m.map["trigger_meta_gem_damage_+%_final"] = on and m.entry or nil end
end
-- PoB-PoE2 added its own energy-trigger calculation (CalcTriggers.lua metaGemConfigs, PRs #2589/#2623,
-- shipped with the 1.0 data). When it is there, Poe2Auto's model above is switched off so the trigger
-- rate and the meta gem's "less damage" are not applied twice; older PoB copies keep using ours.
function pobHasNativeMetaTriggers()
	local f = io.open("Modules/CalcTriggers.lua", "r")
	if not f then return false end
	local s = f:read("*a")
	f:close()
	return s:find("metaGemConfigs", 1, true) ~= nil and s:find("SupportMetaCastOnCritPlayer", 1, true) ~= nil
end
POB_NATIVE_META = false

function metaInstall()
	POB_NATIVE_META = pobHasNativeMetaTriggers()
	if POB_NATIVE_META then return end
	for id, ge in pairs(data.skills) do
		if type(id) == "string" and id:match("^SupportMeta") and ge.statSets then
			for _, set in ipairs(ge.statSets) do
				local has = false
				for _, c in ipairs(set.constantStats or {}) do if c[1] == "trigger_meta_gem_damage_+%_final" then has = true end end
				if has then
					set.statMap = set.statMap or {}
					if not set.statMap["trigger_meta_gem_damage_+%_final"] then
						set.statMap["trigger_meta_gem_damage_+%_final"] = { { name = "Damage", type = "MORE", value = nil, flags = 0, keywordFlags = 0 } }
						META_MAPS[#META_MAPS + 1] = { map = set.statMap, entry = set.statMap["trigger_meta_gem_damage_+%_final"] }
					end
				end
			end
		end
	end
	local calcsBase = require("Modules.CalcBase")
	local orig = calcsBase.buildActiveSkillModList
	calcsBase.buildActiveSkillModList = function(env, activeSkill)
		orig(env, activeSkill)
		local tb = activeSkill.triggeredBy
		local kind = tb and tb.grantedEffect and META_TRIGGER_SUPPORTS[tb.grantedEffect.id]
		if kind and META_RATES and activeSkill.skillData and not (AUG_OFF and AUG_OFF.meta) then
			local g = activeSkill.socketGroup
			local r = META_RATES[tostring(g) .. ":" .. activeSkill.activeEffect.grantedEffect.id]
			if r then
				local rate = math.max(r, 1e-6)
				activeSkill.skillData.triggered = true
				activeSkill.skillData.triggerRate = rate
				-- PoB's reused environments (Full DPS) rebuild skillData from "SkillData" mods only,
				-- so the rate must also be a mod or it is lost there.
				if activeSkill.skillModList then
					activeSkill.skillModList:NewMod("SkillData", "LIST", { key = "triggered", value = true }, "Poe2Auto: Cast on Critical")
					activeSkill.skillModList:NewMod("SkillData", "LIST", { key = "triggerRate", value = rate }, "Poe2Auto: Cast on Critical")
				end
			end
		end
	end
end

-- Stat value of `name` on a granted effect at `level` (stats list ↔ level row, or constantStats).
local function effectStat(ge, level, name)
	local total = 0
	for _, set in ipairs(ge and ge.statSets or {}) do
		for _, c in ipairs(set.constantStats or {}) do if c[1] == name then total = total + (tonumber(c[2]) or 0) end end
		local row = set.levels and (set.levels[level] or set.levels[#set.levels])
		for i, st in ipairs(set.stats or {}) do
			if st == name and row and tonumber(row[i]) then total = total + tonumber(row[i]) end
		end
		break
	end
	return total
end

-- Energy per second from a skill's own critical hits on one enemy of `power`.
local function critEnergyRate(o, power, gen)
	local hit = num(o.AverageHit)
	if hit <= 0 then return 0, nil end
	local c = math.min(1, num(o.CritChance) / 100)
	local m = num(o.CritMultiplier); if m <= 0 then m = 1 end
	local hitsPerSec = num(o.TotalDPS) > 0 and num(o.TotalDPS) / hit or num(o.Speed) * (num(o.HitChance) > 0 and num(o.HitChance) or 100) / 100
	local crit = hit * m / (1 - c + c * m)
	local threshold = num(o.EnemyAilmentThreshold)
	if threshold <= 0 then return 0, nil end
	local ratio = crit / threshold
	return hitsPerSec * c * power * (1 + gen / 100) * ratio, { hitsPerSec = hitsPerSec, critChance = c * 100, critHit = crit, threshold = threshold, ratio = ratio }
end

local function ailmentEnergyRate(o, power, gen, m)
	local hit = num(o.AverageHit)
	local hitsPerSec = (hit > 0 and num(o.TotalDPS) > 0) and num(o.TotalDPS) / hit or num(o.Speed) * (num(o.HitChance) > 0 and num(o.HitChance) or 100) / 100
	local threshold = num(o.EnemyAilmentThreshold)
	if hitsPerSec <= 0 or threshold <= 0 then return 0, nil end
	local ignC, shkC = math.min(1, num(o.IgniteChance) / 100), math.min(1, num(o.ShockChance) / 100)
	local ignRatio = num(o.IgniteDamage) / threshold
	local freezes = hitsPerSec * num(o.FreezeBuildupAvg) / 100
	local perSec = hitsPerSec * (ignC * m.ignite * ignRatio + shkC * m.shock) + freezes * m.freeze
	return perSec * power * (1 + gen / 100), { hitsPerSec = hitsPerSec, igniteChance = ignC * 100, igniteRatio = ignRatio, shockChance = shkC * 100,
		freezesPerSec = freezes, threshold = threshold }
end

function metaAugment()
	if META_BUSY then return end
	if POB_NATIVE_META then META_RATES = nil; META_INFO = nil; return end
	local env = build.calcsTab and build.calcsTab.mainEnv
	if not env or not env.player then return end
	-- Energy meta gems and the spells they trigger.
	local metas, unmodelled = {}, {}
	for _, s in ipairs(env.player.activeSkillList or {}) do
		local g = s.socketGroup
		local mid = s.activeEffect.grantedEffect.id
		if g and g.enabled ~= false and META_GEMS[mid] then
			local gen = 0
			for _, e in ipairs(s.effectList or {}) do gen = gen + effectStat(e.grantedEffect, e.level or 1, "energy_generated_+%") end
			local lv = s.activeEffect.level or 1
			metas[g] = { kind = META_GEMS[mid], name = s.activeEffect.grantedEffect.name, gen = gen, spells = {}, maxEnergy = 0,
				ignite = effectStat(s.activeEffect.grantedEffect, lv, "cast_on_ignite_gain_X_centienergy_per_monster_power_on_ignite") / 100,
				shock = effectStat(s.activeEffect.grantedEffect, lv, "cast_on_shock_gain_X_centienergy_per_monster_power_on_shock") / 100,
				freeze = effectStat(s.activeEffect.grantedEffect, lv, "cast_on_freeze_gain_X_centienergy_per_monster_power_on_freeze") / 100 }
		elseif g and g.enabled ~= false and META_UNMODELLED[mid] then
			unmodelled[#unmodelled + 1] = s.activeEffect.grantedEffect.name
		end
	end
	for _, s in ipairs(env.player.activeSkillList or {}) do
		local tb = s.triggeredBy
		local m = s.socketGroup and metas[s.socketGroup]
		if m and tb and tb.grantedEffect and META_TRIGGER_SUPPORTS[tb.grantedEffect.id] then
			local per = effectStat(tb.grantedEffect, tb.level or 1, "generic_ongoing_trigger_1_maximum_energy_per_Xms_total_cast_time")
			if per <= 0 then per = 10 end
			local ct = tonumber(s.activeEffect.grantedEffect.castTime) or 1
			m.maxEnergy = m.maxEnergy + ct * 1000 / per
			m.spells[#m.spells + 1] = s
		end
	end
	if next(metas) == nil then
		META_RATES = nil
		META_INFO = #unmodelled > 0 and { boss = enemyIsBossNow(), unmodelled = unmodelled, groups = {} } or nil
		local out = build.calcsTab.mainOutput
		if out and META_INFO then out.MetaTriggerInfo = META_INFO end
		return
	end
	if not enemyIsBossNow() then
		META_INFO = { boss = false, unmodelled = #unmodelled > 0 and unmodelled or nil }
		if META_RATES then META_RATES = nil; META_BUSY = true; build.buildFlag = true; runCallback("OnFrame"); META_BUSY = false end
		return
	end
	-- Crit source: the main skill unless it is itself triggered; then the best other skill in Full DPS.
	local o = build.calcsTab.mainOutput or {}
	local main = env.player.mainSkill
	local src = o
	local srcName = main and main.activeEffect.grantedEffect.name
	local orig = build.mainSocketGroup
	local mainTriggered = main and main.triggeredBy and main.triggeredBy.grantedEffect and META_TRIGGER_SUPPORTS[main.triggeredBy.grantedEffect.id]
	if mainTriggered or num(o.AverageHit) <= 0 then
		META_BUSY = true
		local best, bestDps, bestName
		for i, g in ipairs(build.skillsTab.socketGroupList) do
			if i ~= orig and g.enabled ~= false and not metas[g] and (g.includeInFullDPS or not best) then
				build.mainSocketGroup = i
				build.buildFlag = true
				runCallback("OnFrame")
				local oo = build.calcsTab.mainOutput or {}
				local ms = build.calcsTab.mainEnv.player.mainSkill
				local trig = ms and (ms.triggeredBy or (ms.skillData and ms.skillData.triggered))
				if not trig and num(oo.AverageHit) > 0 and num(oo.TotalDPS) > (bestDps or 0) then
					best = { AverageHit = oo.AverageHit, CritChance = oo.CritChance, CritMultiplier = oo.CritMultiplier, TotalDPS = oo.TotalDPS,
						Speed = oo.Speed, HitChance = oo.HitChance, EnemyAilmentThreshold = oo.EnemyAilmentThreshold,
						IgniteChance = oo.IgniteChance, IgniteDamage = oo.IgniteDamage, ShockChance = oo.ShockChance, FreezeBuildupAvg = oo.FreezeBuildupAvg }
					bestDps = num(oo.TotalDPS); bestName = ms.activeEffect.grantedEffect.name
				end
			end
		end
		build.mainSocketGroup = orig
		META_BUSY = false
		META_PROBED = true
		src = best or {}
		srcName = bestName
	end
	local rates, info = {}, { boss = true, power = BOSS_POWER, source = srcName, groups = {}, unmodelled = #unmodelled > 0 and unmodelled or nil }
	for g, m in pairs(metas) do
		local energy, d
		if m.kind == "ailment" then energy, d = ailmentEnergyRate(src, BOSS_POWER, m.gen, m)
		else energy, d = critEnergyRate(src, BOSS_POWER, m.gen) end
		local rate = m.maxEnergy > 0 and energy / m.maxEnergy or 0
		for _, s in ipairs(m.spells) do rates[tostring(g) .. ":" .. s.activeEffect.grantedEffect.id] = rate end
		info.groups[#info.groups + 1] = { kind = m.kind, gem = m.name, gen = m.gen, maxEnergy = m.maxEnergy, energyPerSec = energy, triggersPerSec = rate, detail = d,
			spells = (function() local t = {} for _, s in ipairs(m.spells) do t[#t + 1] = s.activeEffect.grantedEffect.name end return t end)() }
	end
	local same = META_RATES ~= nil
	if same then
		for k, v in pairs(rates) do local w = META_RATES[k]; if not w or math.abs(w - v) > 1e-3 * math.max(v, 1e-6) then same = false end end
		for k in pairs(META_RATES) do if rates[k] == nil then same = false end end
	end
	META_INFO = info
	if not same or META_PROBED then
		META_PROBED = nil
		META_RATES = rates
		META_BUSY = true
		build.buildFlag = true
		runCallback("OnFrame")
		META_BUSY = false
	end
	local out = build.calcsTab.mainOutput
	if out then out.MetaTriggerInfo = info end
end

-- ===========================================================================
-- Zerphi's Infamy (lineage support): "Supported Skills gain a Glory requirement, and build Glory
-- when you spend Life on Skills" (needs 50 Glory, 5% of Life spent becomes Glory). PoB ignores the
-- requirement, so the skill was counted as usable at full speed. Here the skill's uses per second
-- are limited by the Glory its own Life cost builds: factor = Life cost × gen% / required.
-- ===========================================================================
function gloryAugment()
	local env = build.calcsTab and build.calcsTab.mainEnv
	local s = env and env.player and env.player.mainSkill
	if not s then return end
	local req, gen = 0, 0
	for _, e in ipairs(s.effectList or {}) do
		local ge = e.grantedEffect
		if ge and ge.support then
			req = math.max(req, effectStat(ge, e.level or 1, "active_skill_requires_X_glory"))
			gen = gen + effectStat(ge, e.level or 1, "active_skill_generates_%_of_life_spent_as_glory")
		end
	end
	if req <= 0 then return end
	local o = build.calcsTab.mainOutput or {}
	local f = math.max(0, math.min(1, num(o.LifeCost) * gen / 100 / req))
	local base = num(o.CombinedDPS)
	o.GloryLimit = { required = req, genPct = gen, lifeCost = num(o.LifeCost), factor = f }
	o.CombinedDPS = base * f
	if num(o.FullDPS) > 0 and s.socketGroup and s.socketGroup.includeInFullDPS then o.FullDPS = math.max(0, o.FullDPS - base * (1 - f)) end
end

-- ===========================================================================
-- Inexorable Critical: "+10% increased Critical Hit chance per second since the skill last crit,
-- up to 100%". PoB's config default is 10 seconds (the full 100%) for every hit. Here the seconds are
-- set to the expected time between crits (1 / crits per second), unless the build set its own value.
-- ===========================================================================
INEX_AUTO = nil
function inexAugment()
	if INEX_BUSY then return end
	local env = build.calcsTab and build.calcsTab.mainEnv
	local s = env and env.player and env.player.mainSkill
	if not s then return end
	local has = false
	for _, e in ipairs(s.effectList or {}) do
		local n = e.grantedEffect and e.grantedEffect.name or ""
		if n:find("Inexorable Critical", 1, true) then has = true end
	end
	if not has then return end
	local tab = build.configTab
	local input = tab.configSets and tab.configSets[tab.activeConfigSetId] and tab.configSets[tab.activeConfigSetId].input or tab.input
	local cur = input.SecondsSinceInevitableCrit
	if cur ~= nil and cur ~= 10 and cur ~= INEX_AUTO then return end
	INEX_BUSY = true
	for _ = 1, 4 do
		local o = build.calcsTab.mainOutput or {}
		local hit = num(o.AverageHit)
		local hps = hit > 0 and num(o.TotalDPS) / hit or num(o.Speed)
		local p = num(o.CritChance) / 100
		local t = (hps > 0 and p > 0) and math.min(10, 1 / (hps * p)) or 10
		local prev = input.SecondsSinceInevitableCrit or 10
		t = math.floor(((prev + t) / 2) * 10 + 0.5) / 10
		if t == prev then break end
		input.SecondsSinceInevitableCrit = t
		INEX_AUTO = t
		tab:BuildModList()
		build.buildFlag = true
		runCallback("OnFrame")
	end
	INEX_BUSY = false
	local o = build.calcsTab.mainOutput
	if o then o.InexorableSeconds = input.SecondsSinceInevitableCrit end
end

-- ===========================================================================
-- De-inflation ("去水") audit and hardcore risk audit. Ported from poe2brain (GPL-3.0-only).
-- Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
-- Each optimistic setting (boss preset, resistance penalty, custom mods, combat conditions,
-- enemy overrides, active flasks / charms) is switched off alone and measured, then all together
-- to give the sustainable pinnacle-boss numbers. (Globals: the main chunk is at its local limit.)
-- ===========================================================================
AUD_PERMANENT = { resistancePenalty = true, enemyIsBoss = true, enemyLevel = true, detonateDeadCorpseLife = true, ailmentMode = true,
	cooldownMode = true, physMode = true, lifeRegenMode = true, resourceGainMode = true, EHPUnluckyWorstOf = true,
	DisableEHPGainOnBlock = true, armourCalculationMode = true, warcryMode = true, enemySizePreset = true, presetBossSkills = true,
	SecondsSinceInevitableCrit = true } -- the app computes this one itself (inexAugment)
AUD_ENEMY_FAVOURABLE = { enemyPhysicalReduction = true, enemyLightningResist = true, enemyColdResist = true, enemyFireResist = true,
	enemyChaosResist = true, enemyArmour = true, enemyEvasion = true, enemyDamageRollRange = true }
-- Supports whose bonus needs a condition that rarely holds all fight long against a boss.
AUD_CONDITIONAL_SUPPORTS = { "Rageforged", "Minion Pact", "Ambush", "Execute", "Hourglass", "Exploit Weakness", "Close Combat" }
-- Mechanics PoB does not model (the app already corrects Cast on Critical / Elemental Ailment, Glory, Inexorable Critical).
AUD_UNMODELLED = { ["Tempest Bell"] = true, ["Infernal Cry"] = true, ["Fists of Stone"] = true, ["Hollow Palm Technique"] = true }
AUD_CONFIG_META = nil

function audConfigMeta()
	if AUD_CONFIG_META then return AUD_CONFIG_META end
	local meta, section = {}, "General"
	local ok, list = pcall(LoadModule, "Modules/ConfigOptions")
	for _, opt in ipairs(ok and list or {}) do
		if opt.section then section = opt.section
		elseif opt.var then
			meta[opt.var] = { section = section, label = tostring(opt.label or opt.var):gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", ""),
				defaultState = opt.defaultState, defaultIndex = opt.defaultIndex, list = opt.list }
		end
	end
	AUD_CONFIG_META = meta
	return meta
end

function audInput()
	local tab = build.configTab
	return tab.configSets and tab.configSets[tab.activeConfigSetId] and tab.configSets[tab.activeConfigSetId].input or tab.input
end

function audCustomText()
	local tab = build.configTab
	local set = tab.configSets and tab.configSets[tab.activeConfigSetId]
	local parts = {}
	for _, b in ipairs(set and set.customModsList or {}) do
		if b.enabled ~= false and type(b.text) == "string" then
			local s = b.text:match("^%s*(.-)%s*$")
			if s ~= "" then parts[#parts + 1] = s end
		end
	end
	return table.concat(parts, "\n")
end

function audCopy(t)
	local c = {}
	for k, v in pairs(t or {}) do c[k] = type(v) == "table" and audCopy(v) or v end
	return c
end

-- Item lines of every equipped (active weapon set) item, lower-case.
function audItemLines(fn)
	local second = build.itemsTab.activeItemSet and build.itemsTab.activeItemSet.useSecondWeaponSet
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		local n = tostring(slot.slotName or "")
		local inactive = (not second and n:find("Swap")) or (second and (n == "Weapon 1" or n == "Weapon 2"))
		local it = not inactive and (slot.selItemId or 0) ~= 0 and build.itemsTab.items[slot.selItemId]
		if it and it.raw then
			for ln in tostring(it.raw):gmatch("[^\r\n]+") do fn(ln:lower(), n, it) end
		end
	end
	for _, node in pairs(build.spec.allocNodes or {}) do
		for _, sd in ipairs(node.sd or {}) do fn(tostring(sd):lower(), "tree") end
	end
end

-- "N% chance to not remove charges" from gear, tree and the main skill (Power / Frenzy / Endurance).
function audChargeSkip(kind)
	local total = 0
	audItemLines(function(l)
		local p = l:match("(%d+)%%%s+chance to not remove charges") or l:match("(%d+)%%%s+chance to not remove a?n?%s*" .. kind .. " charges?")
		if p then total = total + (tonumber(p) or 0) end
	end)
	local env = build.calcsTab.mainEnv
	local s = env and env.player and env.player.mainSkill
	for _, e in ipairs(s and s.effectList or {}) do
		local ge = e.grantedEffect
		for _, set in pairs(ge and ge.statSets or {}) do
			for _, cs in ipairs(set.constantStats or {}) do
				if cs[1] == "charge_skip_consume_chance_%" then total = total + (tonumber(cs[2]) or 0) end
			end
		end
	end
	return total
end

-- Can the build keep its configured Rage against a boss (regeneration, minimum Rage, on-hit sources)?
function audRageSustained(val, o)
	local regen, drain = num(o.RageRegenRecovery), num(o.RagePerSecondCost) + num(o.RageCost) * math.max(num(o.Speed), 1)
	if regen > drain then return true end
	local env = build.calcsTab.mainEnv
	local minRage = env and env.modDB and env.modDB:Sum("BASE", nil, "MinimumRage") or 0
	if minRage > 0 and (tonumber(val) or 0) <= minRage then return true end
	local perHit, source, killOnly, font = 0, false, false, false
	audItemLines(function(l)
		if not l:find("rage", 1, true) then return end
		if l:find("when you kill", 1, true) or l:find("on kill", 1, true) then killOnly = true return end
		local n = l:match("grants?%s+(%d+)%s+rage%s+on%s+.-hit") or l:match("gain%s+(%d+)%s+rage%s+on%s+.-hit")
		if n then perHit = perHit + (tonumber(n) or 0); source = true
		elseif l:find("rage when you use a warcry", 1, true) or l:find("rage when hit by an enemy", 1, true) then source = true end
	end)
	for _, sk in ipairs(env and env.player and env.player.activeSkillList or {}) do
		for _, e in ipairs(sk.effectList or {}) do
			if e.grantedEffect and tostring(e.grantedEffect.name or ""):find("^Font of Rage") then font = true end
		end
	end
	local can = env and env.modDB and env.modDB:Flag(nil, "Condition:CanGainRage")
	if not (source or font or (can and not killOnly)) then return false end
	if drain <= 0 then return true end
	return regen + perHit * math.max(num(o.Speed), 1) + (font and 3 or 0) >= drain
end

function audSuspect(var, val, o, meta)
	if val == nil or val == false or val == "" or val == "None" then return false end
	if AUD_ENEMY_FAVOURABLE[var] then return true end
	if val == 0 then return false end
	local m = meta[var]
	if var:sub(1, 5) == "quest" or (m and m.section == "Quest Rewards") or AUD_PERMANENT[var] then return false end
	if var == "conditionLowLife" and num(o.LifeUnreservedPercent) > 0 and num(o.LifeUnreservedPercent) <= (num(o.LowLifePercentage) > 0 and num(o.LowLifePercentage) or 35) then return false end
	if var == "conditionFullLife" and num(o.ChaosResist) >= 100 and num(o.Life) == 1 then return false end
	if var == "multiplierRage" and audRageSustained(val, o) then return false end
	for _, k in ipairs({ "Power", "Frenzy", "Endurance" }) do
		if (var == "use" .. k .. "Charges" or var == "override" .. k .. "Charges") and audChargeSkip(k:lower()) >= 100 then return false end
	end
	local tab = build.configTab
	if tab.defaultState and tab.defaultState[var] ~= nil and val == tab.defaultState[var] then return false end
	if m then
		if m.defaultState ~= nil and val == m.defaultState then return false end
		if m.defaultIndex and m.list and m.list[m.defaultIndex] and val == m.list[m.defaultIndex].val then return false end
		local ctrl = tab.varControls and tab.varControls[var]
		if ctrl and type(ctrl.IsShown) == "function" then
			local all = tab.controls and tab.controls.showAllConfigurations
			local saved = all and all.state
			if all then all.state = false end
			local ok, shown = pcall(ctrl.IsShown, ctrl)
			if all then all.state = saved end
			if ok and not shown then return false end
		end
	end
	return true
end

function audStats(o)
	local dps = num(o.FullDPS) > 0 and dpsOf(o, true) or dpsOf(o, false)
	return { dps = dps, ehp = num(o.TotalEHP), life = num(o.Life), es = num(o.EnergyShield) }
end

function audRecalc()
	build.configTab:BuildModList()
	if build.itemsTab.BuildModList then build.itemsTab:BuildModList() end
	build.buildFlag = true
	recalc()
	return build.calcsTab.mainOutput or {}
end

function commands.audit(req)
	loadReq(req)
	local meta = audConfigMeta()
	local o0 = copyOut(build.calcsTab.mainOutput)
	local raw = audStats(build.calcsTab.mainOutput)
	local level = build.characterLevel or 1
	local input = audInput()
	local origInput, origPlaceholder = audCopy(input), audCopy(build.configTab.placeholder)
	local set = build.configTab.configSets and build.configTab.configSets[build.configTab.activeConfigSetId]
	local origCustom = set and audCopy(set.customModsList)
	local origActive = {}
	for n, s in pairs(build.itemsTab.slots or {}) do origActive[n] = s.active end
	local function reset()
		for k in pairs(input) do input[k] = nil end
		for k, v in pairs(origInput) do input[k] = v end
		for k in pairs(build.configTab.placeholder) do build.configTab.placeholder[k] = nil end
		for k, v in pairs(origPlaceholder) do build.configTab.placeholder[k] = v end
		if set then set.customModsList = audCopy(origCustom) or { { title = "Default", enabled = true, text = "" } } end
		for n, a in pairs(origActive) do if build.itemsTab.slots[n] then build.itemsTab.slots[n].active = a end end
	end

	-- 1. The actions.
	local actions = {}
	local function act(a) actions[#actions + 1] = a end
	local boss = origInput.enemyIsBoss
	if boss ~= "Pinnacle" and boss ~= "Uber" then
		act({ id = "config:enemyIsBoss", category = "boss", key = "enemyIsBoss", label = L("敵人改為巔峰首領", "Enemy set to Pinnacle boss"),
			from = boss or "None", to = "Pinnacle", apply = function() input.enemyIsBoss = "Pinnacle" end })
	end
	local pen = tonumber(origInput.resistancePenalty)
	if level >= 65 and pen and pen > -60 then
		act({ id = "config:resistancePenalty", category = "penalty", key = "resistancePenalty", label = L("終局抗性懲罰 −60%", "Endgame resistance penalty −60%"),
			from = pen, to = -60, apply = function() input.resistancePenalty = -60 end })
	end
	local custom = audCustomText()
	if custom ~= "" then
		act({ id = "config:customMods", category = "custom", key = "customMods", label = L("自訂詞綴：", "Custom modifiers: ") .. custom:gsub("\n", "; "),
			from = custom, to = "", apply = function() if set then set.customModsList = { { title = "Default", enabled = true, text = "" } } end end })
	end
	-- Flasks that apply constantly (and Reverie-style "non-unique life flasks apply constantly") stay on.
	local constantLife, constantActive = false, false
	audItemLines(function(l, slot, it)
		if l:find("non-unique life flasks apply their effects constantly", 1, true) then constantLife = true end
		if slot:find("^Flask") and l:find("applies its effect constantly", 1, true) and build.itemsTab.slots[slot] and build.itemsTab.slots[slot].active then constantActive = true end
	end)
	if constantLife then constantActive = true end
	for k, v in pairs(origInput) do
		-- The app sets the Inexorable Critical seconds itself (inexAugment): not a user choice.
		local own = k == "SecondsSinceInevitableCrit" and v == INEX_AUTO
		if k ~= "customMods" and not own and not (k == "conditionUsingFlask" and constantActive) and audSuspect(k, v, o0, meta) then
			local m = meta[k]
			act({ id = "config:" .. k, category = AUD_ENEMY_FAVOURABLE[k] and "enemy" or (m and m.section or "config"), key = k,
				label = m and m.label or k, from = v, to = false, apply = function() input[k] = nil end })
		end
	end
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		local n = slot.slotName
		if slot.active and (slot.selItemId or 0) ~= 0 and (n:find("^Flask") or n:find("^Charm")) then
			local it = build.itemsTab.items[slot.selItemId]
			local rawText = tostring(it and it.raw or ""):lower()
			local lifeFlask = n:find("^Flask") and it and tostring(it.rarity or ""):upper() ~= "UNIQUE" and ((it.base and it.base.subType == "Life") or rawText:find("life flask", 1, true))
			local constant = n:find("^Flask") and (rawText:find("applies its effect constantly", 1, true) or (constantLife and lifeFlask))
			if not constant then
				act({ id = "slot:" .. n, category = n:find("^Flask") and "flask" or "charm", key = n, label = n .. ": " .. tostring(it and it.name or ""),
					from = true, to = false, apply = function() build.itemsTab.slots[n].active = false end })
			end
		end
	end

	-- 2. Each alone.
	local culprits = {}
	for _, a in ipairs(actions) do
		reset(); a.apply()
		local s = audStats(audRecalc())
		local function infl(r, w) return w > 0 and (r - w) / w * 100 or (r > 0 and 100 or 0) end
		culprits[#culprits + 1] = { id = a.id, category = a.category, key = a.key, label = a.label, from = a.from, to = a.to,
			dpsWithout = s.dps, ehpWithout = s.ehp, dpsInflationPct = infl(raw.dps, s.dps), ehpInflationPct = infl(raw.ehp, s.ehp) }
	end
	table.sort(culprits, function(a, b)
		local ma, mb = math.max(math.abs(a.dpsInflationPct), math.abs(a.ehpInflationPct)), math.max(math.abs(b.dpsInflationPct), math.abs(b.ehpInflationPct))
		if ma == mb then return a.id < b.id end
		return ma > mb
	end)

	-- 3. All together: the sustainable numbers, and checks on them.
	reset()
	for _, a in ipairs(actions) do a.apply() end
	local live = audRecalc()
	local sust = audStats(live) -- before copyOut: on-kill damage needs the SkillDPS table
	local so = copyOut(live)
	local env = build.calcsTab.mainEnv
	local rarity = env and env.modDB and env.modDB:Sum("INC", nil, "LootRarity") or 0

	-- Weapon swap: the other weapon set with the same (sustainable) settings.
	local swap
	local ais = build.itemsTab.activeItemSet
	local s1, s2 = build.itemsTab.slots["Weapon 1 Swap"], build.itemsTab.slots["Weapon 2 Swap"]
	if ais and ((s1 and (s1.selItemId or 0) ~= 0) or (s2 and (s2.selItemId or 0) ~= 0)) then
		local orig = ais.useSecondWeaponSet == true
		ais.useSecondWeaponSet = not orig
		local altDps
		local ok, alt = pcall(function() local lo = audRecalc(); altDps = audStats(lo).dps; return copyOut(lo) end)
		ais.useSecondWeaponSet = orig
		if ok then
			local warns = {}
			local short = attrShort(alt)
			if short > 0 then warns[#warns + 1] = L(string.format("另一組武器屬性不夠（差 %d），寶石或裝備會失效", short), string.format("The other weapon set misses %d attribute points: gems or gear stop working", short)) end
			if num(alt.SpiritUnreserved) < 0 then warns[#warns + 1] = L("另一組武器精魂不夠，部分光環／召喚物會關掉", "The other weapon set runs out of Spirit: some auras / minions switch off") end
			for _, el in ipairs({ "Fire", "Cold", "Lightning" }) do
				local cap = num(so[el .. "ResistMax"]) > 0 and num(so[el .. "ResistMax"]) or 75
				if num(so[el .. "Resist"]) >= cap and num(alt[el .. "Resist"]) < cap then warns[#warns + 1] = L(string.format("切武器後%s抗性掉到 %d%%", DMG_ZH[el:lower()] or el, math.floor(num(alt[el .. "Resist"]))), string.format("%s resistance drops to %d%% on swap", el, math.floor(num(alt[el .. "Resist"])))) end
			end
			if sust.ehp > 0 and num(alt.TotalEHP) < sust.ehp * 0.8 then warns[#warns + 1] = L(string.format("切武器後 EHP 少 %d%%", math.floor((1 - num(alt.TotalEHP) / sust.ehp) * 100)), string.format("EHP drops %d%% on swap", math.floor((1 - num(alt.TotalEHP) / sust.ehp) * 100))) end
			swap = { dps = altDps, ehp = num(alt.TotalEHP), warnings = warns }
		end
	end

	-- Another skill group that does far more sustainable damage than the selected main skill.
	local higher = {}
	local mainIdx = build.mainSocketGroup
	for i, g in ipairs(build.skillsTab.socketGroupList or {}) do
		if i ~= mainIdx and g.enabled ~= false and not g.source and g.gemList and #g.gemList > 0 then
			build.mainSocketGroup = i
			local ok, oo = pcall(audRecalc)
			if ok then
				local d = audStats(oo).dps
				if d >= 20000 and d > math.max(sust.dps * 2.5, sust.dps + 25000) then
					local ms = build.calcsTab.mainEnv.player.mainSkill
					higher[#higher + 1] = { group = i, skill = ms and ms.activeEffect and ms.activeEffect.grantedEffect.name or ("#" .. i), dps = d }
				end
			end
		end
	end
	build.mainSocketGroup = mainIdx
	table.sort(higher, function(a, b) return a.dps > b.dps end)

	-- Main skill: conditional supports, unmodelled mechanics, speed padding.
	local warnings = {}
	-- terms: English names inside the text (gems, settings) the app shows in the UI language.
	local function warn(code, zh, en, terms) warnings[#warnings + 1] = { code = code, text = L(zh, en), terms = terms } end
	local function gemTerms(list) local t = {} for _, n in ipairs(list) do t[#t + 1] = { en = n, gem = true } end return t end
	reset(); for _, a in ipairs(actions) do a.apply() end
	audRecalc()
	local ms = build.calcsTab.mainEnv.player.mainSkill
	local cond, unm = {}, {}
	for _, e in ipairs(ms and ms.effectList or {}) do
		local n = e.grantedEffect and e.grantedEffect.name or ""
		for _, c in ipairs(AUD_CONDITIONAL_SUPPORTS) do if n:find(c, 1, true) then cond[#cond + 1] = n end end
		if AUD_UNMODELLED[n] then unm[#unm + 1] = n end
	end
	for _, sk in ipairs(build.calcsTab.mainEnv.player.activeSkillList or {}) do
		local n = sk.activeEffect and sk.activeEffect.grantedEffect and sk.activeEffect.grantedEffect.name
		if n and AUD_UNMODELLED[n] then unm[#unm + 1] = n end
	end
	if #cond > 0 then warn("support_padding", "條件型輔助（" .. table.concat(cond, "、") .. "）：條件打王時不一定一直成立，DPS 可能偏高。", "Conditional supports (" .. table.concat(cond, ", ") .. "): their condition may not hold all fight; DPS may be high.", gemTerms(cond)) end
	if #unm > 0 then warn("unmodelled", "PoB 沒有完整計算：" .. table.concat(unm, "、") .. "。", "Not fully modelled by PoB: " .. table.concat(unm, ", ") .. ".", gemTerms(unm)) end
	local mana = manaSustain(so)
	if num(so.Speed) >= 8 and mana.status ~= "ok" then warn("speed_padding", string.format("每秒 %.1f 次但魔力撐不住，實際打不到這個速度。", num(so.Speed)), string.format("%.1f uses per second but mana cannot keep up; the real rate is lower.", num(so.Speed))) end
	local unparsed = {}
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		local it = build.itemsTab.items[slot.selItemId]
		for _, grp in ipairs(it and { it.enchantModLines or {}, it.runeModLines or {}, it.implicitModLines or {}, it.explicitModLines or {} } or {}) do
			for _, ml in ipairs(grp) do if ml.extra and not ml.disabled then unparsed[#unparsed + 1] = { slot = slot.slotName, line = ml.line } end end
		end
	end
	if #unparsed > 0 then warn("unparsed", string.format("有 %d 條詞綴 PoB 無法解析（沒算進數字）。", #unparsed), string.format("%d mod lines PoB cannot parse (not counted).", #unparsed)) end
	if raw.dps > 0 and sust.dps > 0 and (raw.dps - sust.dps) / sust.dps >= 0.25 then warn("dps_inflated", string.format("PoB 面板 DPS 比可持續的高 %d%%。", math.floor((raw.dps - sust.dps) / sust.dps * 100)), string.format("PoB's panel DPS is %d%% above the sustainable number.", math.floor((raw.dps - sust.dps) / sust.dps * 100))) end
	if raw.ehp > 0 and sust.ehp > 0 and (raw.ehp - sust.ehp) / sust.ehp >= 0.25 then warn("ehp_inflated", string.format("PoB 面板 EHP 比可持續的高 %d%%。", math.floor((raw.ehp - sust.ehp) / sust.ehp * 100)), string.format("PoB's panel EHP is %d%% above the sustainable number.", math.floor((raw.ehp - sust.ehp) / sust.ehp * 100))) end
	if level >= 78 and rarity >= 0 and rarity < 35 then warn("low_rarity", string.format("物品稀有度只有 %d%%：刷圖建議 100–125%%。", math.floor(rarity)), string.format("Only %d%% item rarity: about 100–125%% is the sweet spot for mapping.", math.floor(rarity))) end

	-- Bottlenecks (most important first, at most 6).
	local bn = {}
	local function bottleneck(code, zh, en, terms) if #bn < 6 then bn[#bn + 1] = { code = code, text = L(zh, en), terms = terms } end end
	if swap and #swap.warnings > 0 then bottleneck("weapon_swap", "切武器陷阱：" .. swap.warnings[1], "Weapon swap trap: " .. swap.warnings[1]) end
	local tight = {}
	for _, a in ipairs({ "Str", "Dex", "Int" }) do
		local m = num(so[a]) - num(so["Req" .. a])
		if num(so["Req" .. a]) > 0 and m >= 0 and m <= 10 then tight[#tight + 1] = (LANG == "en" and a or ({ Str = "力量", Dex = "敏捷", Int = "智慧" })[a]) .. " +" .. math.floor(m) end
	end
	if #tight > 0 then bottleneck("thin_attributes", "屬性只剛好夠（" .. table.concat(tight, "、") .. "）：換首飾或武器可能讓寶石或裝備失效。", "Razor-thin attribute margin (" .. table.concat(tight, ", ") .. "): swapping jewellery or weapons may disable gems or gear.") end
	local unc = {}
	for _, el in ipairs({ "Fire", "Cold", "Lightning" }) do
		local cap = num(so[el .. "ResistMax"]) > 0 and num(so[el .. "ResistMax"]) or 75
		if num(so[el .. "Resist"]) < cap then unc[#unc + 1] = string.format("%s %d%%/%d%%", LANG == "en" and el or (DMG_ZH[el:lower()] or el), math.floor(num(so[el .. "Resist"])), cap) end
	end
	if #unc > 0 then bottleneck("uncapped_res", "先補滿元素抗性（" .. table.concat(unc, "、") .. "）：裝備或符文。", "Cap elemental resistances first (" .. table.concat(unc, ", ") .. ") with gear or runes.") end
	local ci = num(so.Life) <= 1 and num(so.ChaosResist) >= 100
	if not ci and level >= 75 and num(so.ChaosResist) < 50 then bottleneck("low_chaos", string.format("混沌抗性只有 %d%%：混沌傷害對能量護盾是兩倍。", math.floor(num(so.ChaosResist))), string.format("Chaos resistance only %d%%: chaos deals double damage to energy shield.", math.floor(num(so.ChaosResist)))) end
	if mana.cost > 0 and mana.status ~= "ok" then bottleneck("mana", string.format("魔力撐不住（回復 %d/秒，花費 %d/秒）。", math.floor(mana.sustain), math.floor(mana.cost)), string.format("Mana is not sustainable (%d/s recovery vs %d/s cost).", math.floor(mana.sustain), math.floor(mana.cost))) end
	if level >= 75 and num(so.PhysicalMaximumHitTaken) > 0 and num(so.PhysicalMaximumHitTaken) < 6000 then bottleneck("low_phys_hit", string.format("物理最大可承受一擊只有 %d（巔峰首領建議 6,000 以上）。", math.floor(num(so.PhysicalMaximumHitTaken))), string.format("Physical max hit only %d (pinnacle bosses want 6,000+).", math.floor(num(so.PhysicalMaximumHitTaken)))) end
	local msm = num(so.MovementSpeedMod)
	if level >= 70 and msm > 0 and msm < 1.2 then bottleneck("slow", string.format("移動速度 %+d%%：鞋子找 30–35%% 移速或加位移技能。", math.floor((msm - 1) * 100 + 0.5)), string.format("Movement speed %+d%%: boots with 30–35%% or a travel skill.", math.floor((msm - 1) * 100 + 0.5))) end
	if level >= 78 and rarity > 165 then bottleneck("over_rarity", string.format("物品稀有度 %d%% 投資過多（約 125–150%% 之後效益很低）。", math.floor(rarity)), string.format("Over-invested item rarity (%d%%; diminishing past ~125–150%%).", math.floor(rarity))) end
	if raw.dps > 0 and sust.dps > 0 and (raw.dps - sust.dps) / sust.dps >= 0.3 then bottleneck("inflation", string.format("PoB 灌水 +%d%%（最大來源：%s）：比較裝備時看可持續的數字。", math.floor((raw.dps - sust.dps) / sust.dps * 100), culprits[1] and culprits[1].label or "-"), string.format("PoB inflation +%d%% (top: %s): compare upgrades on the sustainable number.", math.floor((raw.dps - sust.dps) / sust.dps * 100), culprits[1] and culprits[1].label or "-"), culprits[1] and { { en = culprits[1].label, culprit = culprits[1].id } } or nil) end
	if #cond > 0 then bottleneck("support_padding", warnings[1].text, warnings[1].text) end

	-- Hardcore risk audit (on the sustainable numbers).
	local risks = {}
	local function risk(code, sev, zh, en) risks[#risks + 1] = { code = code, severity = sev, text = L(zh, en) } end
	for _, el in ipairs({ "Fire", "Cold", "Lightning" }) do
		local cap = num(so[el .. "ResistMax"]) > 0 and num(so[el .. "ResistMax"]) or 75
		local r = num(so[el .. "Resist"])
		if r < cap then risk("uncapped_" .. el:lower(), r < 0 and "critical" or "high", string.format("%s抗性 %d%%（上限 %d%%）", DMG_ZH[el:lower()] or el, math.floor(r), cap), string.format("%s resistance %d%% (cap %d%%)", el, math.floor(r), cap)) end
	end
	local life, es = num(so.Life), num(so.EnergyShield)
	if not ci and es >= 400 and (es > num(so.LifeUnreserved) or life < 2000) then
		risk("bleed_poison_es_bypass", (life < 1600 or es >= 2 * life) and "critical" or "high", string.format("流血和中毒會無視能量護盾直接扣生命（生命 %d、護盾 %d）。帶止血／解毒護符。", math.floor(life), math.floor(es)), string.format("Bleed and poison bypass energy shield (life %d, ES %d). Carry Staunching / Antidote charms.", math.floor(life), math.floor(es)))
	end
	local chaosHit = num(so.ChaosMaximumHitTaken)
	if es > 0 and not ci and (num(so.ChaosResist) < 75 or chaosHit < 12000) then
		risk("chaos_es", (chaosHit < 7500 or num(so.ChaosResist) < 30) and "critical" or "high", string.format("混沌傷害對護盾兩倍：混沌最大一擊 %d、抗性 %d%%。", math.floor(chaosHit), math.floor(num(so.ChaosResist))), string.format("Chaos does double to ES: chaos max hit %d, resistance %d%%.", math.floor(chaosHit), math.floor(num(so.ChaosResist))))
	elseif level >= 75 and not ci and (num(so.ChaosResist) < 50 or chaosHit < 8000) then
		risk("low_chaos", num(so.ChaosResist) < 20 and "high" or "medium", string.format("混沌減傷不足：抗性 %d%%、最大一擊 %d。", math.floor(num(so.ChaosResist)), math.floor(chaosHit)), string.format("Low chaos mitigation: %d%% resistance, max hit %d.", math.floor(num(so.ChaosResist)), math.floor(chaosHit)))
	end
	local phys = num(so.PhysicalMaximumHitTaken)
	if level >= 75 and phys > 0 and phys < 12000 then risk("low_pinnacle_phys", phys < 8000 and "critical" or "high", string.format("巔峰首領的物理重擊：最大可承受 %d（建議 12,000）。", math.floor(phys)), string.format("Pinnacle physical slams: max hit %d (aim for 12,000).", math.floor(phys))) end
	if num(so.SpiritUnreserved) < 0 then risk("negative_spirit", "critical", "精魂不夠：有技能實際上開不起來。", "Negative Spirit: some skills cannot actually be active.") end
	if attrShort(so) > 0 then risk("attributes", "critical", "屬性需求不足：有寶石或裝備沒有作用。", "Attribute requirements not met: some gems or gear do nothing.") end
	if num(so.ManaCost) > 0 and num(so.ManaUnreserved) < num(so.ManaCost) then risk("unpayable_mana", "critical", "魔力不夠放一次主技能。", "Not enough mana to cast the main skill once.") end
	if mana.cost > math.max(1.35 * mana.sustain, 25) then risk("mana_deficit", "medium", "持續施放時魔力回復跟不上。", "Mana recovery cannot keep up with non-stop casting.") end
	if num(so.BlockChance) >= 55 then risk("block_overcap", "info", "格擋超過 50% 上限的部分沒有作用。", "Block above the 50% cap does nothing.") end
	local ready = true
	for _, r in ipairs(risks) do if r.severity == "critical" or r.severity == "high" then ready = false end end

	-- Put everything back.
	reset()
	audRecalc()
	return { raw = raw, sustainable = sust, culprits = culprits, weaponSwap = swap, higherGroups = higher, warnings = warnings,
		bottlenecks = bn, hc = { risks = risks, pinnacleReady = ready }, unparsed = unparsed, rarity = rarity, level = level }
end

-- ===========================================================================
-- Rune / soul core optimiser and gap filler. Ported from poe2brain (GPL-3.0-only).
-- Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
-- Every rune socket of the equipped gear is tried with every rune / soul core that fits it
-- (best tier per effect, usable at your level), measured by PoB. Gaps come first: elemental
-- resistances to their cap, chaos resistance to 60%, attribute requirements; then the objective
-- (balanced, damage or defence). Greedy per socket, two passes.
-- ===========================================================================
RUNE_CHAOS_TARGET = 60
-- Sockets assumed on gear that has none (as in poe2brain): what the slot usually gets.
RUNE_FALLBACK_SOCKETS = { ["Body Armour"] = 2, Helmet = 1, Gloves = 1, Boots = 1, ["Weapon 1"] = 2, ["Weapon 1 Swap"] = 2 }

-- The item text with N empty rune sockets added (spec lines go before "Implicits:").
function runeAddSockets(raw, n)
	local s = "Sockets: " .. (string.rep("S ", n):gsub(" $", ""))
	for _ = 1, n do s = s .. "\nRune: None" end
	local out, done = raw:gsub("\n(Implicits: )", function(m) return "\n" .. s .. "\n" .. m end, 1)
	return done > 0 and out or nil
end

-- Rune mods that apply to this item (what PoB's UpdateRunes would add).
function runeModsFor(item, rune)
	local base, specific = item:GetSocketedAugmentTypes()
	local mods = {}
	if rune[base] then mods[#mods + 1] = rune[base] end
	if specific and specific ~= base and rune[specific] then mods[#mods + 1] = rune[specific] end
	for t in pairs(item.socketedSoulCoreTypes or {}) do
		if rune[t] and rune[t].type == "SoulCore" then mods[#mods + 1] = rune[t] end
	end
	return mods
end

-- Candidate runes for an item: best tier (highest level requirement) per effect text.
function runeCandidates(item, level)
	local best = {}
	for name, rune in pairs(data.itemMods.Runes or {}) do
		local mods = runeModsFor(item, rune)
		local ok, lvl, key = #mods > 0, 0, {}
		for _, m in ipairs(mods) do
			if (m.levelReq or 0) > level then ok = false end
			if item.rarity == "UNIQUE" and m.canSocketInUniqueItems == false then ok = false end
			if (item.corrupted or item.sanctified) and not m.canSocketInCorruptedSanctified then ok = false end
			lvl = math.max(lvl, m.levelReq or 0)
			for _, line in ipairs(m) do key[#key + 1] = (tostring(line):gsub("[%d%.]+", "#")) end
		end
		if ok then
			local k = table.concat(key, "|")
			if not best[k] or lvl > best[k].level or (lvl == best[k].level and name < best[k].name) then
				best[k] = { name = name, level = lvl, lines = (function() local t = {} for _, m in ipairs(mods) do for _, l in ipairs(m) do t[#t + 1] = l end end return t end)() }
			end
		end
	end
	local list = {}
	for _, c in pairs(best) do list[#list + 1] = c end
	table.sort(list, function(a, b) return a.name < b.name end)
	return list
end

-- The item with rune i replaced.
function runeSwap(item, i, name)
	local raw = item:BuildRaw()
	local n = 0
	raw = raw:gsub("Rune: [^\r\n]*", function(m)
		n = n + 1
		if n == i then return "Rune: " .. name end
		return m
	end)
	local it = construct("Item", raw)
	it:BuildModList()
	return it
end

function runeGapScore(o)
	local s = 0
	for _, el in ipairs({ "Fire", "Cold", "Lightning" }) do
		local cap = num(o[el .. "ResistMax"]) > 0 and num(o[el .. "ResistMax"]) or 75
		s = s + 2 * math.min(num(o[el .. "Resist"]), cap)
	end
	local ci = num(o.Life) <= 1 and num(o.ChaosResist) >= 100
	if not ci then s = s + math.min(num(o.ChaosResist), RUNE_CHAOS_TARGET) end
	return s - 5 * attrShort(o) - (num(o.SpiritUnreserved) < 0 and 50 or 0)
end

RUNE_WEIGHTS = { balanced = { 0.6, 0.6 }, dps = { 1, 0.15 }, ehp = { 0.15, 1 }, gaps = { 0.02, 0.02 } }

function commands.optimize_runes(req)
	loadReq(req)
	local objective = RUNE_WEIGHTS[req.objective] and req.objective or "balanced"
	local w = RUNE_WEIGHTS[objective]
	local level = build.characterLevel or 1
	local calcFunc, base = build.calcsTab:GetMiscCalculator()
	local function dpsOfOut(o) return num(o.FullDPS) > 0 and num(o.FullDPS) or num(o.CombinedDPS) end
	local start = copyOut(calcFunc({}))
	local d0, e0 = math.max(1, dpsOfOut(start)), math.max(1, num(start.TotalEHP))
	local function score(o) return runeGapScore(o) + w[1] * (dpsOfOut(o) / d0 - 1) * 100 + w[2] * (num(o.TotalEHP) / e0 - 1) * 100 end
	-- Working copies of every socketed, equipped item.
	local slots = {}
	local second = build.itemsTab.activeItemSet and build.itemsTab.activeItemSet.useSecondWeaponSet
	for _, slot in ipairs(build.itemsTab.orderedSlots or {}) do
		local n = slot.slotName
		local inactive = (not second and n:find("Swap")) or (second and (n == "Weapon 1" or n == "Weapon 2"))
		local it = not inactive and not n:find("^Flask") and not n:find("^Charm") and (slot.selItemId or 0) ~= 0 and build.itemsTab.items[slot.selItemId]
		local assumed = false
		local rawText = it and it:BuildRaw()
		if it and (it.itemSocketCount or 0) == 0 and req.assumeSockets ~= false and RUNE_FALLBACK_SOCKETS[n] and not it.corrupted and (it.base and (it.base.armour or it.base.weapon)) then
			rawText = runeAddSockets(rawText, RUNE_FALLBACK_SOCKETS[n])
			assumed = rawText ~= nil
		end
		if it and rawText and ((it.itemSocketCount or 0) > 0 or assumed) then
			local ok, copy = pcall(construct, "Item", rawText)
			if ok then
				copy:BuildModList()
				slots[#slots + 1] = { slot = n, item = copy, orig = {}, assumed = assumed, cands = runeCandidates(copy, level) }
				for i = 1, copy.itemSocketCount do slots[#slots].orig[i] = copy.runes[i] or "None" end
			end
		end
	end
	-- Apply the working items to the build (restored at the end).
	local savedItems = {}
	for _, sl in ipairs(slots) do
		local s = build.itemsTab.slots[sl.slot]
		savedItems[#savedItems + 1] = { slot = s, item = build.itemsTab.items[s.selItemId], id = s.selItemId }
	end
	local function setItem(sl, item)
		local s = build.itemsTab.slots[sl.slot]
		item.id = s.selItemId
		build.itemsTab.items[s.selItemId] = item
	end
	local function measure()
		build.buildFlag = true
		runCallback("OnFrame") -- the misc calculator is rebuilt by the main calculation
		calcFunc = build.calcsTab:GetMiscCalculator()
		return copyOut(calcFunc({}))
	end
	local cur = start
	local curScore = score(cur)
	for _ = 1, 2 do
		local changed = false
		for _, sl in ipairs(slots) do
			for i = 1, sl.item.itemSocketCount do
				local bestItem, bestName, bestOut, bestScore = nil, nil, nil, curScore + 0.05
				for _, c in ipairs(sl.cands) do
					if c.name ~= (sl.item.runes[i] or "None") then
						local ok, cand = pcall(runeSwap, sl.item, i, c.name)
						if ok then
							local o = calcFunc({ repSlotName = sl.slot, repItem = cand })
							local sc = score(o)
							if sc > bestScore then bestItem, bestName, bestOut, bestScore = cand, c.name, copyOut(o), sc end
						end
					end
				end
				if bestItem then
					sl.item = bestItem
					setItem(sl, bestItem)
					cur = measure()
					curScore = score(cur)
					changed = true
				end
			end
		end
		if not changed then break end
	end
	local changes = {}
	for _, sl in ipairs(slots) do
		for i = 1, sl.item.itemSocketCount do
			local now = sl.item.runes[i] or "None"
			if now ~= sl.orig[i] then changes[#changes + 1] = { slot = sl.slot, socket = i, from = sl.orig[i], to = now, assumedSocket = sl.assumed or nil } end
		end
	end
	local final = cur
	-- Restore the original items.
	for _, s in ipairs(savedItems) do build.itemsTab.items[s.id] = s.item end
	build.buildFlag = true
	recalc()
	local function res(o) return { fire = num(o.FireResist), cold = num(o.ColdResist), lightning = num(o.LightningResist), chaos = num(o.ChaosResist) } end
	return { objective = objective, changes = changes,
		before = { dps = dpsOfOut(start), ehp = num(start.TotalEHP), res = res(start), attrShort = attrShort(start), spirit = num(start.SpiritUnreserved) },
		after = { dps = dpsOfOut(final), ehp = num(final.TotalEHP), res = res(final), attrShort = attrShort(final), spirit = num(final.SpiritUnreserved) },
		sockets = (function() local n = 0 for _, sl in ipairs(slots) do n = n + sl.item.itemSocketCount end return n end)() }
end

-- ===========================================================================
-- Contribution ("ablation"), spirit knapsack, tree pruning and weapon-set points.
-- Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
-- Each skill group and each support of the main skill is switched off alone and measured;
-- groups that reserve Spirit then go through an exact 0/1 knapsack (most value within the Spirit
-- you have). Passive branches that can be removed (nothing else hangs on them) are ranked by what
-- they give per point. Weapon-set passives are counted against the 24-point limit.
-- ===========================================================================
INS_WEAPON_SET_POINTS = 24
INS_OBJECTIVE = { dps = { 1.8, 0.55, 0.8 }, ehp = { 0.55, 1.85, 1.25 }, balanced = { 1.15, 1.15, 1.0 } }

function insStats(o)
	local d = num(o.FullDPS) > 0 and dpsOf(o, true) or dpsOf(o, false)
	return { dps = d, ehp = num(o.TotalEHP), spirit = num(o.SpiritUnreserved), manaRegen = num(o.ManaRegenRecovery), lifeRegen = num(o.LifeRegenRecovery) }
end

function insRecalc()
	build.buildFlag = true
	recalc()
	return build.calcsTab.mainOutput or {}
end

function insPct(a, b) return b > 0 and (b - a) / b * 100 or 0 end

-- Exact 0/1 knapsack: most value with total cost <= cap; ties go to more items, then lower cost.
function insKnapsack(items, cap)
	local g = 0
	local function gcd(a, b) while b > 0 do a, b = b, a % b end return a end
	for _, it in ipairs(items) do g = gcd(it.cost, g) end
	g = math.max(1, g)
	local c = math.floor(cap / g)
	local best = { [0] = { v = 0, n = 0, cost = 0, take = {} } }
	for i, it in ipairs(items) do
		local w = math.floor(it.cost / g)
		for s = c, w, -1 do
			local prev = best[s - w]
			if prev then
				local cand = { v = prev.v + math.floor(it.value * 1000 + 0.5), n = prev.n + 1, cost = prev.cost + it.cost }
				local cur = best[s]
				if not cur or cand.v > cur.v or (cand.v == cur.v and (cand.n > cur.n or (cand.n == cur.n and cand.cost < cur.cost))) then
					local take = {}
					for k, v in pairs(prev.take) do take[k] = v end
					take[i] = true
					cand.take = take
					best[s] = cand
				end
			end
		end
	end
	local top
	for s = 0, c do
		local b = best[s]
		if b and (not top or b.v > top.v or (b.v == top.v and (b.n > top.n or (b.n == top.n and b.cost < top.cost)))) then top = b end
	end
	return top and top.take or {}
end

function commands.build_insights(req)
	loadReq(req)
	local objective = INS_OBJECTIVE[req.objective] and req.objective or "balanced"
	local ow = INS_OBJECTIVE[objective]
	local base = insStats(build.calcsTab.mainOutput)
	local spiritMax = num(build.calcsTab.mainOutput.Spirit)
	local mainIdx = build.mainSocketGroup

	-- 1. Skill groups.
	local groups = {}
	for i, g in ipairs(build.skillsTab.socketGroupList or {}) do
		if g.enabled ~= false and g.gemList and #g.gemList > 0 then
			local name
			for _, gem in ipairs(g.gemList) do
				local gd = gem.gemData
				if gem.enabled ~= false and gd and not (gd.grantedEffect and gd.grantedEffect.support) then name = gd.name break end
			end
			if name then
				g.enabled = false
				local s = insStats(insRecalc())
				g.enabled = true
				local entry = { index = i, name = name, main = i == mainIdx, source = g.source,
					dpsPct = insPct(s.dps, base.dps), ehpPct = insPct(s.ehp, base.ehp),
					spiritCost = math.max(0, s.spirit - base.spirit),
					sustainPct = insPct(s.manaRegen + s.lifeRegen, base.manaRegen + base.lifeRegen) }
				groups[#groups + 1] = entry
			end
		end
	end
	insRecalc()

	-- 2. Supports of the main skill.
	local supports = {}
	local mg = build.skillsTab.socketGroupList and build.skillsTab.socketGroupList[mainIdx]
	for _, gem in ipairs(mg and mg.gemList or {}) do
		local gd = gem.gemData
		if gem.enabled ~= false and gd and gd.grantedEffect and gd.grantedEffect.support then
			gem.enabled = false
			local s = insStats(insRecalc())
			gem.enabled = true
			supports[#supports + 1] = { name = gd.name, dpsPct = insPct(s.dps, base.dps), ehpPct = insPct(s.ehp, base.ehp) }
		end
	end
	table.sort(supports, function(a, b) return a.dpsPct < b.dpsPct end)
	insRecalc()

	-- 3. Spirit: groups that reserve Spirit, best set within the Spirit you have.
	local items = {}
	for _, gr in ipairs(groups) do
		if gr.spiritCost > 0 then
			local v = ow[1] * math.min(120, 2.5 * math.max(0, gr.dpsPct)) + ow[2] * math.min(120, 2.5 * math.max(0, gr.ehpPct))
				+ ow[3] * math.min(60, 0.8 * math.max(0, gr.sustainPct)) + 14
			items[#items + 1] = { group = gr, cost = math.floor(gr.spiritCost + 0.5), value = v }
		end
	end
	local spirit
	if #items > 0 then
		local take = insKnapsack(items, spiritMax)
		local list, used = {}, 0
		for i, it in ipairs(items) do
			list[#list + 1] = { name = it.group.name, index = it.group.index, cost = it.cost, value = it.value, keep = take[i] == true,
				dpsPct = it.group.dpsPct, ehpPct = it.group.ehpPct }
			if take[i] then used = used + it.cost end
		end
		table.sort(list, function(a, b) return a.value > b.value end)
		spirit = { max = spiritMax, used = used, objective = objective, groups = list }
	end

	-- 4. Passive branches you could give back (nothing else depends on them), cheapest first.
	local calcFunc = build.calcsTab:GetMiscCalculator()
	local b0 = insStats(calcFunc({}))
	local prune, evals = {}, 0
	for _, node in pairs(build.spec.allocNodes or {}) do
		if evals >= (req.maxEvals or 150) then break end
		if node.type ~= "ClassStart" and node.type ~= "AscendClassStart" and node.type ~= "Mastery" and not node.ascendancyName and node.isFreeAllocate == nil then
			local deps = {}
			local n = 0
			for _, d in ipairs(node.depends or { node }) do if not d.ascendancyName then deps[d] = true; n = n + 1 end end
			if n >= 1 and n <= 6 then
				evals = evals + 1
				local s = insStats(calcFunc({ removeNodes = deps }))
				local dl, el = insPct(s.dps, b0.dps), insPct(s.ehp, b0.ehp)
				-- What the node does, and whether it gives attributes (removing those can break gear / gem requirements,
				-- which PoB's numbers do not show).
				local sd, attr = {}, false
				for dn in pairs(deps) do
					for _, line in ipairs(dn.sd or {}) do
						if dn == node and #sd < 4 then sd[#sd + 1] = line end
						if line:find("to Strength") or line:find("to Dexterity") or line:find("to Intelligence") or line:find("to all Attributes") then attr = true end
					end
				end
				prune[#prune + 1] = { id = node.id, name = node.dn or node.name, points = n, dpsLossPct = dl, ehpLossPct = el,
					lossPerPoint = (math.max(0, dl) + math.max(0, el)) / n, kind = node.type, stats = sd, attributes = attr }
			end
		end
	end
	table.sort(prune, function(a, b) return a.lossPerPoint < b.lossPerPoint end)
	while #prune > 15 do table.remove(prune) end

	-- 5. Weapon-set passives.
	local _, _, _, _, ws1, ws2 = build.spec:CountAllocNodes()
	local weaponSets = { set1 = ws1 or 0, set2 = ws2 or 0, limit = INS_WEAPON_SET_POINTS, notes = {} }
	local function note(zh, en) weaponSets.notes[#weaponSets.notes + 1] = L(zh, en) end
	if (ws1 or 0) < INS_WEAPON_SET_POINTS and (ws2 or 0) < INS_WEAPON_SET_POINTS and ((ws1 or 0) + (ws2 or 0)) > 0 then
		note(string.format("武器組天賦還有沒用完的點（組 1：%d/%d、組 2：%d/%d）。", ws1, INS_WEAPON_SET_POINTS, ws2, INS_WEAPON_SET_POINTS),
			string.format("Unused weapon-set points (set 1: %d/%d, set 2: %d/%d).", ws1, INS_WEAPON_SET_POINTS, ws2, INS_WEAPON_SET_POINTS))
	elseif (ws1 or 0) + (ws2 or 0) == 0 and (build.characterLevel or 1) >= 40 then
		note("沒有使用武器組天賦：兩組各有最多 24 點可以點不同的天賦，切武器時切換。", "No weapon-set passives: each set can hold up to 24 different points, switched with your weapons.")
	end
	if math.abs((ws1 or 0) - (ws2 or 0)) >= 8 and (ws1 or 0) > 0 and (ws2 or 0) > 0 then
		note("兩組武器天賦點數差很多，檢查是不是有一組沒點完。", "The two weapon sets differ a lot in points; check whether one is unfinished.")
	end

	insRecalc()
	return { objective = objective, base = base, groups = groups, supports = supports, spirit = spirit, prune = prune, weaponSets = weaponSets }
end

-- ===========================================================================
-- Day-0 ascendancy probe (core/src/brain/day0): load one synthetic geared build (XML) and return
-- the numbers the probe compares. DPS is Poe2Auto's boss DPS (all corrections applied: meta-gem
-- trigger rates, Inexorable Critical, minion skills, Infernal Legion, Abyssal Apparition, on-kill
-- damage removed against a boss), next to PoB's own FullDPS / CombinedDPS for reference.
-- ===========================================================================
function commands.day0_eval(req)
	loadBuildFromXML(req.xml, req.name or "day0")
	local o = mainOut()
	local env = build.calcsTab.mainEnv
	local modDB = env and env.modDB
	local es = num(o.EnergyShield)
	local pool = num(o.ManaUnreserved) > 0 and num(o.ManaUnreserved) or num(o.Mana)
	local sustain = num(o.ManaRegenRecovery) + num(o.ManaLeechGainRate)
	if modDB and modDB:Flag(nil, "EnergyShieldProtectsMana") then
		pool = pool + es
		sustain = sustain + num(o.EnergyShieldRegenRecovery) + num(o.EnergyShieldRecharge)
	end
	local main = env and env.player and env.player.mainSkill
	local ge = main and main.activeEffect and main.activeEffect.grantedEffect
	local block = o.EffectiveBlockChance
	if type(block) ~= "number" then block = o.BlockChance end
	return {
		dps = dpsOf(o, num(o.FullDPS) > 0),
		fullDps = num(o.FullDPS), combinedDps = num(o.CombinedDPS),
		ehp = num(o.TotalEHP), life = num(o.Life), energyShield = es,
		physMaxHit = num(o.PhysicalMaximumHitTaken), fireMaxHit = num(o.FireMaximumHitTaken),
		coldMaxHit = num(o.ColdMaximumHitTaken), lightningMaxHit = num(o.LightningMaximumHitTaken),
		chaosMaxHit = num(o.ChaosMaximumHitTaken),
		critChance = num(o.CritChance), critMultiplier = num(o.CritMultiplier),
		blockChance = num(block), spirit = num(o.Spirit),
		manaCost = num(o.ManaCost), manaPerSecondCost = num(o.ManaPerSecondCost), manaSustain = sustain, manaPool = pool,
		totem = num(o.ActiveTotemLimit) > 0 and num(o.TotemPlacementTime) > 0,
		skill = ge and ge.name or nil,
		ascendancy = build.spec and build.spec.curAscendClassName or nil,
		ascendancyNodes = (function()
			local n = 0
			for _, node in pairs(build.spec and build.spec.allocNodes or {}) do if node.ascendancyName then n = n + 1 end end
			return n
		end)(),
		-- Allocated ascendancy notables by their effective name (a 1.0 choice notable shows the picked option).
		ascendancyNotables = (function()
			local names = {}
			for _, node in pairs(build.spec and build.spec.allocNodes or {}) do
				if node.ascendancyName and node.isNotable then names[#names + 1] = node.dn end
			end
			table.sort(names)
			return names
		end)(),
	}
end

ilInstall()
metaInstall()
installFullDpsGuard()
GEM_FINGERPRINTS = gemFingerprints()
FINGERPRINTS = commands.fingerprints()
respond({ id = "ready", ok = true, result = { bootSeconds = os.clock() - t0 } })

for line in io.stdin:lines() do
	if line:match("%S") then
		local req, _, err = dkjson.decode(line)
		if not req then
			respond({ ok = false, error = "bad json: " .. tostring(err) })
		elseif req.cmd == "quit" then
			respond({ id = req.id, ok = true })
			break
		else
			local fn = commands[req.cmd]
			LANG = req.lang == "en" and "en" or "zh"
			CONFIG = type(req.config) == "table" and req.config or nil
			SUPPORT_EXCLUDE = nil
			if not fn then
				respond({ id = req.id, ok = false, error = "unknown cmd: " .. tostring(req.cmd) })
			else
				local ok, res = xpcall(fn, debug.traceback, req)
				if ok then
					respond({ id = req.id, ok = true, result = res })
				else
					respond({ id = req.id, ok = false, error = tostring(res) })
				end
			end
		end
	end
end
