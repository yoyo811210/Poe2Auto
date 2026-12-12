// Runs inside the hidden Electron window (see main.cjs). Reads PoB's tree textures, lets WebGL
// decode the compressed blocks, crops each sprite and saves it as WebP.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// Sprites the tree view draws, and how far big ones are scaled down (longest side, px).
const WANT = name =>
  /^(PSSkillFrame(Active|Highlighted)?|(Notable|Keystone|Jewel)Frame(Allocated|CanAllocate|Unallocated)|AscendancyMiddle|PSStartNodeBackgroundInactive|BGTree(Active)?)$/.test(name)
  || /^[A-Za-z ]+Frame(Small|Large)(Allocated|CanAllocate|Normal)$/.test(name)
  || /^Classes[A-Za-z ]+$/.test(name);
const MAX_SIDE = name => (/^BGTree/.test(name) ? 2048 : /^Classes/.test(name) ? 1024 : 4096);

const FORMATS = {
  // DXGI format -> [WebGL extension, internal format, bytes per 4x4 block]
  71: ['WEBGL_compressed_texture_s3tc', 0x83f1, 8], 72: ['WEBGL_compressed_texture_s3tc', 0x83f1, 8], // BC1 (read as linear)
  98: ['EXT_texture_compression_bptc', 0x8e8c, 16], 99: ['EXT_texture_compression_bptc', 0x8e8c, 16], // BC7
};

function parseDds(buf) {
  if (buf.toString('latin1', 0, 4) !== 'DDS ') throw new Error('not a DDS file');
  const height = buf.readUInt32LE(12), width = buf.readUInt32LE(16);
  const mips = Math.max(1, buf.readUInt32LE(28));
  const fourcc = buf.toString('latin1', 84, 88);
  if (fourcc !== 'DX10') throw new Error(`unsupported DDS (${fourcc})`);
  const format = buf.readUInt32LE(128), arraySize = Math.max(1, buf.readUInt32LE(140));
  const f = FORMATS[format];
  if (!f) throw new Error(`unsupported DXGI format ${format}`);
  const levelSize = l => Math.max(1, Math.ceil((width >> l) / 4)) * Math.max(1, Math.ceil((height >> l) / 4)) * f[2];
  let perLayer = 0;
  for (let l = 0; l < mips; l++) perLayer += levelSize(l);
  return { width, height, arraySize, format: f, layer: i => buf.subarray(148 + i * perLayer, 148 + i * perLayer + levelSize(0)) };
}

const canvas = document.getElementById('gl');
const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true });
const program = (() => {
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, `#version 300 es
    in vec2 pos; out vec2 uv;
    void main() { uv = pos * 0.5 + 0.5; gl_Position = vec4(pos, 0.0, 1.0); }`));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float; in vec2 uv; uniform sampler2D tex; out vec4 color;
    void main() { color = texture(tex, uv); }`));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
})();
const quad = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

/** Decodes one texture layer to RGBA (rows top to bottom). */
function decodeLayer(dds, data) {
  if (!gl.getExtension(dds.format[0])) throw new Error(`GPU lacks ${dds.format[0]}`);
  const { width: w, height: h } = dds;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.compressedTexImage2D(gl.TEXTURE_2D, 0, dds.format[1], w, h, 0, data);
  const target = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  gl.viewport(0, 0, w, h);
  gl.useProgram(program);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform1i(gl.getUniformLocation(program, 'tex'), 0);
  const loc = gl.getAttribLocation(program, 'pos');
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.BLEND);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  const px = new Uint8ClampedArray(w * h * 4);
  // Texture row 0 (the first block row = image top) is sampled at v = 0, which lands on framebuffer
  // row 0 — the first row readPixels returns. So rows come out top to bottom, no flip needed.
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.deleteFramebuffer(fb); gl.deleteTexture(tex); gl.deleteTexture(target);
  return new ImageData(px, w, h);
}

async function saveSprite(img, [x, y, w, h], maxSide, file) {
  const full = new OffscreenCanvas(img.width, img.height);
  full.getContext('2d').putImageData(img, 0, 0);
  const k = Math.min(1, maxSide / Math.max(w, h));
  const out = new OffscreenCanvas(Math.round(w * k), Math.round(h * k));
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, x, y, w, h, 0, 0, out.width, out.height);
  const blob = await out.convertToBlob({ type: 'image/webp', quality: 0.9 });
  fs.writeFileSync(file, Buffer.from(await blob.arrayBuffer()));
  return { w: out.width, h: out.height };
}

/** The tree's ddsCoords: tree.json, or tree.lua read with the engine's LuaJIT (PoE2 1.0 has no tree.json). */
function readTree(root, dir) {
  const json = path.join(dir, 'tree.json');
  if (fs.existsSync(json)) return JSON.parse(fs.readFileSync(json, 'utf8'));
  const pob = path.join(root, 'engine', 'PathOfBuilding-PoE2');
  const out = require('node:child_process').execFileSync(path.join(root, 'engine', 'bin', 'luajit.exe'),
    [path.join(root, 'scripts', 'tree-art', 'ddscoords.lua'), path.join(dir, 'tree.lua')], {
      env: { ...process.env, LUA_PATH: `${path.join(pob, 'runtime', 'lua')}\\?.lua;;`, PATH: `${path.join(pob, 'runtime')};${process.env.PATH}` },
      maxBuffer: 64 * 1024 * 1024,
    });
  const parsed = JSON.parse(out.toString('utf8'));
  return { ddsCoords: parsed.ddsCoords ?? {}, webpCoords: parsed.webpCoords ?? {}, classes: parsed.classes ?? [] };
}

/** Class / ascendancy backgrounds the DDS trees lack (1.0's Duelist and Shadow ascendancies), from WebP sheets. */
async function addWebpAscendancies(manifest, tree, dir, outDir) {
  const where = new Map();
  for (const [file, sprites] of Object.entries(tree.webpCoords ?? {})) for (const [id, c] of Object.entries(sprites)) where.set(id, { file, c });
  const sheets = new Map();
  for (const cls of tree.classes ?? []) {
    for (const { id: name, image } of [{ id: cls.name, image: cls.image }, ...(cls.ascendancies ?? [])]) {
      const key = `Classes${name}`;
      const at = image && where.get(image);
      if (manifest.sprites[key] || !at) continue;
      if (!sheets.has(at.file)) sheets.set(at.file, await createImageBitmap(new Blob([fs.readFileSync(path.join(dir, at.file))], { type: 'image/webp' })));
      const { x, y, w, h } = at.c;
      const k = Math.min(1, MAX_SIDE(key) / Math.max(w, h));
      const out = new OffscreenCanvas(Math.round(w * k), Math.round(h * k));
      const ctx = out.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(sheets.get(at.file), x, y, w, h, 0, 0, out.width, out.height);
      const fileName = `${key.replace(/[^A-Za-z0-9]+/g, '_')}.webp`;
      fs.writeFileSync(path.join(outDir, fileName), Buffer.from(await (await out.convertToBlob({ type: 'image/webp', quality: 0.9 })).arrayBuffer()));
      manifest.sprites[key] = { file: fileName, w, h, ...(out.width !== w ? { scaled: { w: out.width, h: out.height } } : {}) };
      console.log(`added ${key} from ${at.file}`);
    }
  }
}

async function run(root) {
  const treeRoot = path.join(root, 'engine', 'PathOfBuilding-PoE2', 'src', 'TreeData');
  const versions = fs.readdirSync(treeRoot).filter(d => /^\d+_\d+$/.test(d))
    .sort((a, b) => a.split('_').map(Number).reduce((s, n, i) => s || n - b.split('_').map(Number)[i], 0));
  // PoE2 1.0's tree has no DDS textures (WebP sprite sheets instead): frames and backgrounds come from
  // the newest tree that has them; ascendancies missing there come from the newest tree's WebP sheets.
  const latest = versions[versions.length - 1];
  const latestTree = readTree(root, path.join(treeRoot, latest));
  let version = latest, tree = latestTree;
  for (const v of [...versions].reverse()) {
    const t = v === latest ? latestTree : readTree(root, path.join(treeRoot, v));
    if (Object.keys(t.ddsCoords ?? {}).length) { version = v; tree = t; break; }
  }
  const dir = path.join(treeRoot, version);
  const outDir = path.join(root, 'web', 'public', 'tree-art');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const manifest = { treeVersion: version, generated: new Date().toISOString().slice(0, 10), source: 'Path of Building (PoE2) tree textures (game art)', sprites: {} };
  for (const [file, sprites] of Object.entries(tree.ddsCoords)) {
    const names = Object.keys(sprites).filter(WANT);
    if (!names.length) continue;
    const dds = parseDds(zlib.zstdDecompressSync(fs.readFileSync(path.join(dir, file))));
    // Layer numbers are 1-based in PoB's coordinates when none is 0.
    // A bare number means the whole texture layer.
    const coords = c => (typeof c === 'number' ? [0, 0, dds.width, dds.height, c] : c);
    const base = Math.min(...Object.values(sprites).map(c => coords(c)[4] ?? 1)) === 0 ? 0 : 1;
    const decoded = new Map();
    for (const name of names) {
      const c = coords(sprites[name]);
      const layer = (c[4] ?? base) - base;
      if (layer < 0 || layer >= dds.arraySize) { console.log(`skip ${name}: layer ${c[4]} of ${dds.arraySize}`); continue; }
      if (!decoded.has(layer)) decoded.set(layer, decodeLayer(dds, dds.layer(layer)));
      const fileName = `${name.replace(/[^A-Za-z0-9]+/g, '_')}.webp`;
      const size = await saveSprite(decoded.get(layer), c, MAX_SIDE(name), path.join(outDir, fileName));
      manifest.sprites[name] = { file: fileName, w: c[2], h: c[3], ...(size.w !== c[2] ? { scaled: size } : {}) };
    }
  }
  if (latest !== version) await addWebpAscendancies(manifest, latestTree, path.join(treeRoot, latest), outDir);
  manifest.treeVersion = latest;
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));
  const bytes = fs.readdirSync(outDir).reduce((s, f) => s + fs.statSync(path.join(outDir, f)).size, 0);
  return `tree ${version}: ${Object.keys(manifest.sprites).length} sprites, ${(bytes / 1024 / 1024).toFixed(1)} MB -> web/public/tree-art`;
}
