-- Prints the parts of a PoB tree.lua the art extractor needs, as JSON (PoE2 1.0 trees ship tree.lua only):
-- ddsCoords (DDS texture sprites; empty in 1.0), webpCoords (1.0 spriteCoords: WebP sheets) and the class /
-- ascendancy background image names.
-- Usage: luajit ddscoords.lua <TreeData/<version>/tree.lua>
local dkjson = require("dkjson")
local tree = dofile(arg[1])
local webp, classes = {}, {}
for file, sprites in pairs(tree.spriteCoords or {}) do
	if type(file) == "string" and file:match("%.webp$") and type(sprites) == "table" then webp[file] = sprites end
end
for _, c in ipairs(tree.classes or {}) do
	local asc = {}
	for _, a in ipairs(c.ascendancies or {}) do
		asc[#asc + 1] = { id = a.id, image = a.background and a.background.image }
	end
	classes[#classes + 1] = { name = c.name, image = c.background and c.background.image, ascendancies = asc }
end
local dds = tree.ddsCoords or {}
io.write(dkjson.encode({ ddsCoords = next(dds) and dds or dkjson.null, webpCoords = webp, classes = classes }))
