-- Generates a sample PoE2 build code for manual/UI testing.
-- Run via: npm run sample (cwd = PathOfBuilding-PoE2/src). Prints the build code to stdout.
local out = io.stdout
print = function(...) end
dofile("HeadlessWrapper.lua")

newBuild()
build.characterLevel = 90
build.characterLevelAutoMode = false
build.configTab:BuildModList()

-- Base names must exist in PoB's PoE2 item data, otherwise the item is silently not equipped.
local items = {
	"Rarity: RARE\nStorm Song\nFanatic Bow\nAdds 12 to 98 Lightning Damage\n+2 to Level of all Projectile Skills\n32% increased Attack Speed\n+28% to Critical Damage Bonus",
	"Rarity: RARE\nDread Shell\nCorsair Coat\n+95 to maximum Life\n+38% to Fire Resistance\n+31% to Cold Resistance\n120% increased Evasion Rating",
	"Rarity: RARE\nGale Cap\nFreebooter Cap\n+70 to maximum Life\n+35% to Lightning Resistance\n+42 to Dexterity",
	"Rarity: RARE\nHollow Grip\nPolished Bracers\n+60 to maximum Life\nAdds 4 to 9 Physical Damage to Attacks\n+30% to Cold Resistance",
	"Rarity: RARE\nSwift Stride\nRuneforged Drakeskin Boots\n30% increased Movement Speed\n+65 to maximum Life\n+33% to Fire Resistance\n+35 to Dexterity",
	"Rarity: RARE\nCoil Clasp\nFine Belt\n+80 to maximum Life\n+40% to Lightning Resistance\n+15% to Chaos Resistance",
	"Rarity: RARE\nStorm Band\nBiostatic Ring\n+40 to Dexterity\nAdds 3 to 41 Lightning Damage to Attacks\n+18% to Chaos Resistance",
	"Rarity: RARE\nThorn Sheaf\nVisceral Quiver\n+80 to Accuracy Rating\n25% increased Projectile Speed\n+12% to Cold Resistance",
}
for _, text in ipairs(items) do
	build.itemsTab:CreateDisplayItemFromRaw(text)
	local item = build.itemsTab.displayItem
	if not item or not item.base then error("unknown item base in sample: " .. text:match("[^\n]*\n[^\n]*\n([^\n]*)")) end
	build.itemsTab:AddDisplayItem()
end

build.skillsTab:PasteSocketGroup("Lightning Arrow 20/0  1\nElemental Armament I 1/0  1\nRapid Attacks I 1/0  1\nLightning Penetration 1/0  1")
build.skillsTab:PasteSocketGroup("Barrage 18/0  1")
build.mainSocketGroup = #build.skillsTab.socketGroupList - 1
runCallback("OnFrame")

-- Allocate the closest few notables so the tree isn't empty.
local cands = {}
for _, node in pairs(build.spec.nodes) do
	if node.type == "Notable" and not node.ascendancyName and node.pathDist and node.pathDist < 1000 then
		cands[#cands + 1] = node
	end
end
table.sort(cands, function(a, b) return a.pathDist < b.pathDist end)
for i = 1, math.min(4, #cands) do
	local node = build.spec.nodes[cands[i].id]
	if not node.alloc and node.path then build.spec:AllocNode(node) end
end
build.spec:BuildAllDependsAndPaths()
build.buildFlag = true
runCallback("OnFrame")

local xml = build:SaveDB("code")
local ffi = require("ffi")
ffi.cdef[[
unsigned long compressBound(unsigned long sourceLen);
int compress2(uint8_t *dest, unsigned long *destLen, const uint8_t *source, unsigned long sourceLen, int level);
]]
local z = ffi.load("zlib1")
local bound = z.compressBound(#xml)
local buf = ffi.new("uint8_t[?]", bound)
local len = ffi.new("unsigned long[1]", bound)
assert(z.compress2(buf, len, xml, #xml, 9) == 0)
local code = common.base64.encode(ffi.string(buf, len[0])):gsub("+", "-"):gsub("/", "_")
out:write(code, "\n")
