#!/usr/bin/env node
/**
 * build_tama_templates.js — 把 AI 原创像素素材打包进拓麻像素工坊。
 *
 * 输入：assets/tama-sprites.json（由 gen_tama_assets.py 生成）
 *       assets/partA.jpg（128×72 房间壁纸预览图）
 * 输出：src/classic-template-data.js  经典画布 5 类内置模板（合法 P's 资源 JPG）
 *       src/persona/persona-template-data.js  自制人物空白骨架（带衣服 / 不带衣服，合法 VDP JPG）
 *       （试穿角色表初始为空，导入 PS ROM 后由解析结果填充，不再内置旧角色素材）
 *
 * 全过程自检：VdpFormat.parse / checksumOk / itemImport / VdpRle 回环 / parseArchive。
 * 可重复运行（幂等）：VDP 骨架从当前模板自身解析，不依赖任何原厂文件。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const cp = require('child_process');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/tama-sprites.json'), 'utf8'));
const PART_A = fs.readFileSync(path.join(ROOT, 'assets/partA.jpg'));

function loadPS() {
  const sandbox = {
    window: {}, console,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  };
  sandbox.window.PS = {};
  vm.createContext(sandbox);
  for (const f of [
    'specs.js', 'document.js', 'palette.js', 'item-import.js',
    'persona/persona-format.js', 'persona/persona-rle.js', 'persona/persona-archive.js',
    'persona/persona-template-data.js', 'sprite-encoder.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'), sandbox, { filename: f });
  }
  return sandbox.window.PS;
}

// ---------------------------------------------------------------------------
// 通用工具
// ---------------------------------------------------------------------------
function hexToBgr565(hex) {
  const h = String(hex || '#FFFFFF').replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) | 0;
  const g = parseInt(h.slice(2, 4), 16) | 0;
  const b = parseInt(h.slice(4, 6), 16) | 0;
  return (((b >> 3) & 31) << 11) | (((g >> 2) & 63) << 5) | ((r >> 3) & 31);
}
function r16(a, o) { return (a[o] << 8) | a[o + 1]; }
function putU16(a, o, v) { a[o] = (v >> 8) & 0xff; a[o + 1] = v & 0xff; }
function putU32(a, o, v) {
  a[o] = (v >>> 24) & 0xff; a[o + 1] = (v >>> 16) & 0xff;
  a[o + 2] = (v >>> 8) & 0xff; a[o + 3] = v & 0xff;
}

// 把一张/多张索引像素帧渲染成 JPEG 缩略图（Part A）
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tama-tpl-'));
function makeThumbJpeg(assetObj, tag) {
  const jsonPath = path.join(tmpDir, tag + '.json');
  const jpgPath = path.join(tmpDir, tag + '.jpg');
  fs.writeFileSync(jsonPath, JSON.stringify(assetObj));
  cp.execFileSync('python3', ['-c',
    'import sys,json\n' +
    'from PIL import Image\n' +
    'd=json.load(open(sys.argv[1]))\n' +
    'p=d["palette"];w=d["w"];h=d["h"]\n' +
    'rgb=[(255,255,255) if not c else tuple(int(c[i:i+2],16) for i in (1,3,5)) for c in p]\n' +
    'im=Image.new("RGB",(w,h))\n' +
    'im.putdata([rgb[v] for v in d["pixels"]])\n' +
    'im.save(sys.argv[2],"JPEG",quality=92,optimize=True)\n',
    jsonPath, jpgPath], { stdio: 'pipe' });
  return new Uint8Array(fs.readFileSync(jpgPath));
}

// ---------------------------------------------------------------------------
// 一、经典画布 5 类模板
// ---------------------------------------------------------------------------
function buildClassic(PS) {
  const out = {};
  const entries = [];
  const specs = {
    wallpaper: { name: '房间壁纸', id: 'tama_bg0001_1', label: '房间壁纸 (128×72)' },
    food: { name: '食物', id: 'tama_gh0001_1', label: '食物 (24×24×3)' },
    snack: { name: '点心', id: 'tama_oy0001_1', label: '点心 (24×24×3)' },
    accessory: { name: '饰品', id: 'tama_ac0001_1', label: '饰品 (30×20×3 + 44×30)' },
    clothes: { name: '服装', id: 'tama_fk0001_a1', label: '服装 (4 套 28 块)' },
  };

  for (const specId of Object.keys(specs)) {
    const spec = PS.getSpec(specId);
    const assets = DATA.classic[specId];
    const doc = new PS.PixelDocument(spec);
    const opaque = specId === 'wallpaper';
    doc.palette = (opaque ? DATA.wallPalette : DATA.palette).slice();
    if (!opaque) doc.palette[0] = null;
    doc.frames = assets.map((a) => a.pixels.slice());
    if (specId === 'accessory') {
      doc.frameDims = assets.map((a) => [a.w, a.h]);
    }
    const meta = specs[specId];
    doc.name = meta.name;
    doc.meta = { itemName: meta.name };
    const thumb = specId === 'wallpaper'
      ? PART_A
      : makeThumbJpeg(assets[0], 'thumb-' + specId);
    const res = PS.spriteEncoder.encodeResourceJpg(doc, spec,
      { name: meta.name, id: meta.id }, thumb, null);
    const check = PS.VdpFormat.parse(res.bytes);
    if (!check.ok || !check.checksumOk) throw new Error(specId + ' 校验失败');
    const imp = PS.itemImport.importResource(res.bytes, spec);
    if (!imp.ok) throw new Error(specId + ' 导入自检失败: ' + imp.error);
    const expectFrames = spec.frameLayout ? spec.frameLayout.length : spec.frames;
    if (imp.frames.length !== expectFrames) {
      throw new Error(specId + ' 帧数不符 ' + imp.frames.length + '/' + expectFrames);
    }
    out[specId] = res.bytes;
    entries.push('    ' + specId + ': { fileName: ' + JSON.stringify('内置模板 · ' + meta.label) +
      ', source: ' + JSON.stringify('AI 原创生成 · 拓麻像素工坊 (tools/gen_tama_assets.py)') +
      ', base64: \'' + Buffer.from(res.bytes).toString('base64') + '\' }');
    console.log('classic ' + specId.padEnd(10) + ' frames=' + imp.frames.length +
      ' colors=' + imp.uniqueColors + ' bytes=' + res.bytes.length);
  }

  const file = [
    '// classic-template-data.js — 拓麻像素工坊内置模板（AI 原创，不含任何官方芯片素材）。',
    '// 由 tools/build_tama_templates.js 从 assets/tama-sprites.json 生成。',
    '// 每个模板 = [预览 JPEG] + [TAMAGO 资源记录]，与原版权格式兼容，可直接导出/导入。',
    '(function (PS) {',
    "  'use strict';",
    '  const templates = {',
    entries.join(',\n'),
    '  };',
    '  Object.keys(templates).forEach((id) => {',
    '    const t = templates[id];',
    '    t.bytes = () => {',
    '      if (!t._bytes) {',
    '        const bin = atob(t.base64);',
    '        const out = new Uint8Array(bin.length);',
    '        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);',
    '        t._bytes = out;',
    '      }',
    '      return t._bytes;',
    '    };',
    '  });',
    '  PS.CLASSIC_TEMPLATES = templates;',
    '})(window.PS = window.PS || {});',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(ROOT, 'src/classic-template-data.js'), file);
  console.log('Wrote src/classic-template-data.js (' + (Buffer.byteLength(file) / 1024).toFixed(1) + ' KB)');
}

// ---------------------------------------------------------------------------
// 二、自制人物空白骨架（带衣服 / 不带衣服，不含任何内置角色美术）
// ---------------------------------------------------------------------------
function buildVdp(PS) {
  const specs = [
    {
      id: 'dressedTemplate', label: '带衣服', slug: 'DressedPet',
      fileName: 'PS ROM · 带衣服（从 ROM 解析替换）',
      source: '拓麻像素工坊',
      file: path.join(ROOT, 'assets/persona-skeletons/dressed.jpg'),
      expectSlots: 44, expectName: '拓麻骨架·带衣服', expectId: 'tama_dressed',
    },
    {
      id: 'bareTemplate', label: '不带衣服', slug: 'BarePet',
      fileName: 'PS ROM · 不带衣服（从 ROM 解析替换）',
      source: '拓麻像素工坊',
      file: path.join(ROOT, 'assets/persona-skeletons/bare.jpg'),
      expectSlots: 37, expectName: '拓麻骨架·不带衣服', expectId: 'tama_bare',
    },
  ];
  const out = [];
  for (const spec of specs) {
    const bytes = fs.readFileSync(spec.file);
    const parsed = PS.VdpFormat.parse(bytes);
    if (!parsed.ok || !parsed.checksumOk) throw new Error(spec.id + ' 骨架解析失败');
    if (parsed.name !== spec.expectName || parsed.id !== spec.expectId) {
      throw new Error(spec.id + ' 骨架元数据不匹配: ' + parsed.name + ' / ' + parsed.id);
    }
    const dec = PS.VdpRle.decode(parsed.record);
    if (!dec.ok) throw new Error(spec.id + ' 骨架解码失败');
    const arch = PS.VdpArchive.parseArchive(dec.blob);
    if (!arch.summary.countsMatch) throw new Error(spec.id + ' 骨架 countsMatch 失败');
    if (arch.summary.mappedNonEmpty !== spec.expectSlots) {
      throw new Error(spec.id + ' 槽位数量不匹配: ' + arch.summary.mappedNonEmpty);
    }
    out.push({
      id: spec.id, label: spec.label, slug: spec.slug,
      fileName: spec.fileName, source: spec.source,
      width: bytes.length,
      base64: Buffer.from(bytes).toString('base64'),
    });
    console.log('vdp skeleton ' + spec.id.padEnd(16) +
      ' slots=' + arch.summary.mappedNonEmpty + ' bytes=' + bytes.length);
  }

  const file = [
    '// persona-template-data.js — 拓麻像素工坊自制人物空白骨架（带衣服 / 不带衣服，无内置美术素材）。',
    '// 由 tools/build_tama_templates.js 从 assets/persona-skeletons/*.jpg 生成；',
    '// PS.VDP_TEMPLATE_BASES 只作为导入 PS ROM 时重编码的骨架，页面初始不显示内置模板。',
    '(function (root) {',
    "  'use strict';",
    '  var PS = root.PS = root.PS || {};',
    '  function decodeBase64(s) {',
    "    if (typeof atob === 'function') {",
    '      var bin = atob(s);',
    '      var out = new Uint8Array(bin.length);',
    '      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);',
    '      return out;',
    '    }',
    "    if (typeof Buffer !== 'undefined') {",
    "      var buf = Buffer.from(s, 'base64');",
    '      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);',
    '    }',
    '    return new Uint8Array(0);',
    '  }',
    '  var bases = ' + JSON.stringify(out, null, 2) + ';',
    '  bases.forEach(function (tpl) {',
    '    var cache = null;',
    '    tpl.bytes = function () { if (!cache) cache = decodeBase64(tpl.base64); return cache; };',
    '  });',
    '  PS.VDP_TEMPLATE_BASES = bases;',
    '  PS.VDP_TEMPLATES = [];',
    '  PS.VDP_TEMPLATE_DATA = null;',
    "})(typeof window !== 'undefined' ? window : globalThis);",
    '',
  ].join('\n');
  fs.writeFileSync(path.join(ROOT, 'src/persona/persona-template-data.js'), file);
  console.log('Wrote src/persona/persona-template-data.js (' + (Buffer.byteLength(file) / 1024).toFixed(1) + ' KB)');
}

function main() {
  const PS = loadPS();
  buildClassic(PS);
  buildVdp(PS);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

main();
