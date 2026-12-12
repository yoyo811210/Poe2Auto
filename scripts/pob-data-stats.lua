-- #291 PoB-PoE2 資料統計輔助(唯讀)。由 scripts/pob-1.0-audit.mjs 呼叫。
-- 用法: luajit scripts/pob-data-stats.lua <解出的 PoB 根目錄(含 src/)> <TreeData 資料夾,以逗號分隔>
-- 只讀取 PoB 自己產生的資料表並計數,輸出一行 JSON 到 stdout;不修改任何檔案。

local root = assert(arg[1], "需要 PoB 根目錄")
local folders = arg[2] or ""
local detail = arg[3] == "detail" -- 另輸出 天賦節點 id→名稱、寶石 gameId→名稱(遷移映射表用)
local src = root .. "/src"

-- 極簡 JSON 編碼(只處理本腳本用到的型別)
local function enc(v)
	local t = type(v)
	if t == "nil" then return "null"
	elseif t == "boolean" then return tostring(v)
	elseif t == "number" then return string.format("%.14g", v)
	elseif t == "string" then
		return '"' .. v:gsub('[%c"\\]', function(c)
			if c == '"' then return '\\"' elseif c == "\\" then return "\\\\"
			elseif c == "\n" then return "\\n" else return string.format("\\u%04x", c:byte()) end
		end) .. '"'
	elseif t == "table" then
		if v.__array then
			local out = {}
			for i = 1, #v do out[i] = enc(v[i]) end
			return "[" .. table.concat(out, ",") .. "]"
		end
		local keys = {}
		for k in pairs(v) do if k ~= "__array" then keys[#keys + 1] = tostring(k) end end
		table.sort(keys)
		local out = {}
		for _, k in ipairs(keys) do out[#out + 1] = enc(k) .. ":" .. enc(v[k]) end
		return "{" .. table.concat(out, ",") .. "}"
	end
	return "null"
end
local function arr() return { __array = true } end

local function exists(p) local f = io.open(p, "rb"); if f then f:close(); return true end return false end
local function list(dir, pattern)
	-- 由 node 端寫好的檔案清單讀取(避免依賴 lfs)
	local out = {}
	local f = io.open(dir .. "/.filelist", "r")
	if not f then return out end
	for line in f:lines() do if line:match(pattern) then out[#out + 1] = line end end
	f:close()
	table.sort(out)
	return out
end

local result = { errors = arr() }
local function try(label, fn)
	local ok, err = pcall(fn)
	if not ok then result.errors[#result.errors + 1] = label .. ": " .. tostring(err) end
end

-- 1. 天賦樹:每個版本資料夾的 tree.lua
result.tree = {}
for folder in folders:gmatch("[^,]+") do
	local p = src .. "/TreeData/" .. folder .. "/tree.lua"
	if exists(p) then
		try("tree " .. folder, function()
			local tree = dofile(p)
			local nodes, asc, notable, keystone = 0, 0, 0, 0
			local names = detail and {} or nil
			for id, n in pairs(tree.nodes or {}) do
				nodes = nodes + 1
				if names and n.name and not n.isOnlyImage then
					names[tostring(n.skill or id)] = { name = n.name, notable = n.isNotable or false, keystone = n.isKeystone or false, ascendancy = n.ascendancyName }
				end
				if n.ascendancyName then asc = asc + 1 end
				if n.isNotable then notable = notable + 1 end
				if n.isKeystone then keystone = keystone + 1 end
			end
			local classes, ascendancies, classNames = 0, 0, arr()
			for _, c in pairs(tree.classes or {}) do
				classes = classes + 1
				classNames[#classNames + 1] = c.name or "?"
				for _ in pairs(c.ascendancies or {}) do ascendancies = ascendancies + 1 end
			end
			table.sort(classNames)
			result.tree[folder] = { nodes = nodes, ascendancyNodes = asc, notables = notable, keystones = keystone,
				classes = classes, ascendancies = ascendancies, classNames = classNames, nodeNames = names }
		end)
	end
end

-- 2. 基底:src/Data/Bases/*.lua,每檔 return function(itemBases)
result.bases = { total = 0, byType = {}, names = arr() }
try("bases", function()
	local all = {}
	for _, rel in ipairs(list(root, "^src/Data/Bases/[^/]+%.lua$")) do
		-- 新格式 return function(itemBases);舊格式 local itemBases = ...(以名稱為鍵)
		local chunk = assert(loadfile(root .. "/" .. rel))
		local fn = chunk(all)
		if type(fn) == "function" then fn(all) end
	end
	for key, b in pairs(all) do
		result.bases.total = result.bases.total + 1
		local ty = b.type or "?"
		result.bases.byType[ty] = (result.bases.byType[ty] or 0) + 1
		result.bases.names[#result.bases.names + 1] = b.name or key
	end
	table.sort(result.bases.names)
end)

-- 3. 獨特:src/Data/Uniques/*.lua(不含 Special 子資料夾),每筆字串首行為名稱
result.uniques = { total = 0, names = arr() }
try("uniques", function()
	for _, rel in ipairs(list(root, "^src/Data/Uniques/[^/]+%.lua$")) do
		local t = dofile(root .. "/" .. rel)
		for _, text in ipairs(t or {}) do
			local name = text:match("^%s*([^\r\n]+)")
			result.uniques.total = result.uniques.total + 1
			result.uniques.names[#result.uniques.names + 1] = name or "?"
		end
	end
	table.sort(result.uniques.names)
end)

-- 4. 詞綴:src/Data/ModItem.lua;另抽出「+N to Level of all Spell Skills」供 1.0 改動比對
result.mods = { total = 0, prefix = 0, suffix = 0, spellLevel = arr() }
try("mods", function()
	local mods = dofile(src .. "/Data/ModItem.lua")
	for id, m in pairs(mods) do
		result.mods.total = result.mods.total + 1
		if m.type == "Prefix" then result.mods.prefix = result.mods.prefix + 1 end
		if m.type == "Suffix" then result.mods.suffix = result.mods.suffix + 1 end
		local text = m[1] or ""
		local lv = text:match("^%+(%d+) to Level of all Spell Skills$")
		if lv then
			local w = {}
			for i, k in ipairs(m.weightKey or {}) do
				if (m.weightVal or {})[i] and m.weightVal[i] > 0 then w[#w + 1] = k end
			end
			table.sort(w)
			result.mods.spellLevel[#result.mods.spellLevel + 1] = { id = id, type = m.type, level = tonumber(lv), bases = table.concat(w, "/") }
		end
	end
	table.sort(result.mods.spellLevel, function(a, b) return a.id < b.id end)
end)

-- 5/6. 技能寶石與輔助寶石:src/Data/Gems.lua
result.gems = { total = 0, active = 0, support = 0, other = 0, activeNames = arr(), supportNames = arr() }
try("gems", function()
	local gems = dofile(src .. "/Data/Gems.lua")
	if detail then result.gems.byId = {} end
	for id, g in pairs(gems) do
		if detail then result.gems.byId[id] = { name = g.name or "?", gameId = g.gameId, support = (g.tags or {}).support or false } end
		result.gems.total = result.gems.total + 1
		local tags = g.tags or {}
		if tags.support then
			result.gems.support = result.gems.support + 1
			result.gems.supportNames[#result.gems.supportNames + 1] = g.name or "?"
		elseif tags.grants_active_skill then
			result.gems.active = result.gems.active + 1
			result.gems.activeNames[#result.gems.activeNames + 1] = g.name or "?"
		else
			result.gems.other = result.gems.other + 1
		end
	end
	table.sort(result.gems.activeNames)
	table.sort(result.gems.supportNames)
end)

-- 7. 符文/靈魂核心等鑲嵌物:src/Data/ModRunes.lua,鍵為物品名稱
result.runes = { total = 0, byType = {}, names = arr(), lines = {} }
try("runes", function()
	local runes = dofile(src .. "/Data/ModRunes.lua")
	for name, slots in pairs(runes) do
		result.runes.total = result.runes.total + 1
		result.runes.names[#result.runes.names + 1] = name
		local ty, lines, seen = "?", arr(), {}
		for _, mod in pairs(slots) do
			if type(mod) == "table" then
				ty = mod.type or ty
				for _, l in ipairs(mod) do if type(l) == "string" and not seen[l] then seen[l] = true; lines[#lines + 1] = l end end
			end
		end
		table.sort(lines)
		result.runes.byType[ty] = (result.runes.byType[ty] or 0) + 1
		result.runes.lines[name] = lines
	end
	table.sort(result.runes.names)
end)

io.write(enc(result), "\n")
