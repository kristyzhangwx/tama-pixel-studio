// ps-rom-importer.js — 浏览器端 PS ROM 素材解析与一键替换。
//
// 解析拓麻歌子 P's 8MB 主机 ROM / 256KB 芯片 ROM 中裸 4bpp + BGR565 精灵块
// （锚点 00 01 FF 07 E0，无需解密）。用户选定 ROM 后，先按解析评分自动套用
// 一套默认素材（零内置偏移、零内置 ROM 数据），随后可打开「挑模板」面板，
// 分别挑选「经典画布」与「自制人物」使用的 ROM 素材并再次替换。
// 全程本地完成，ROM 与素材不上传、不落盘（仅替换结果存 localStorage）。
(function (root) {
  'use strict';
  var PS = root.PS = root.PS || {};

  var FW_BASE = 0x02000000;
  var FRAME_TABLE_OFF = 0x22abae0 - FW_BASE; // 0x2abae0
  var FRAME_SLOTS = 92;
  var FRAMES_PER_CHAR = 15;
  // 角色元数据表：每条 0x2a 字节，首 u16 = 角色 id，
  // +0x16 = 层型（0 不叠衣 / 1..4 服装组），+0x1a = 默认服装指针组号（u16le，0 = 无默认衣服）
  var META_TABLE_OFF = 0x2553570 - FW_BASE; // 0x553570
  var META_STRIDE = 0x2a;
  var META_CLOTHES_TYPE_OFF = 0x16;
  var META_CLOTHES_GROUP_OFF = 0x1a;
  // 内置服装指针表：每组 7 个指针（服装 A1..A5 小帧 + B1..B2 大帧），组号 g 的指针在
  // 0x22adb0c + (g*7 + j)*4；组 0 的 7 个指针全 0（没有默认衣服）。
  var DEFAULT_CLOTHES_TABLE_OFF = 0x22adb0c - FW_BASE; // 0x2adb0c
  var DEFAULT_CLOTHES_PIECES = 7;
  // 菜单图标指针表（固件 0x25534a8）：10 个字形 × 4 套主题，每行 4 个 u32le 指针 + 0 结尾
  // （行步长 5 个 u32）；同一主题列 = 一套 10 个 24×28 菜单图标，顺序同固件槽位 0..9。
  var MENU_ICON_TABLE_OFF = 0x25534a8 - FW_BASE; // 0x5534a8
  var MENU_ICON_GLYPHS = 10;
  var MENU_ICON_THEMES = 4;
  var MENU_ICON_ROW_STRIDE = 5;
  // 导航栏横幅指针表：顶部 4 个指针在 0x2553480、底部 4 个在 0x2553494；
  // 第 t 个指针（与菜单图标表第 t 列）是同一套主题的上下横幅，选中这对横幅应自动切到第 t 套菜单图标。
  var MENU_NAV_TOP_TABLE_OFF = 0x2553480 - FW_BASE; // 0x553480
  var MENU_NAV_BOTTOM_TABLE_OFF = 0x2553494 - FW_BASE; // 0x553494
  // ROM 模板默认名：英文 + 日期（如 PS270101），全部落在字形表内、≤9 字，
  // 保证导出时 +0x06 与 +0x5E 无需改名即可正确编码，不会因中文/·报错。
  function defaultRomName() {
    var d = new Date();
    var p = function (n) { return ('0' + n).slice(-2); };
    return 'PS' + String(d.getFullYear()).slice(-2) + p(d.getMonth() + 1) + p(d.getDate());
  }

  var STORAGE_KEY = 'tama_rom_templates_v1';
  // 只缓存真正载入过画布的模板：经典画布按 specId，自制人物按模板 id。
  var loadedClassic = {};
  var loadedVdp = {};
  var lastLoadedVdp = '';

  var VALID_W = { 16: 1, 24: 1, 30: 1, 32: 1, 36: 1, 40: 1, 44: 1, 46: 1, 48: 1, 56: 1, 128: 1 };
  var VALID_H = { 12: 1, 16: 1, 18: 1, 20: 1, 24: 1, 28: 1, 30: 1, 32: 1, 36: 1, 46: 1, 52: 1, 62: 1, 72: 1 };

  var CATEGORIES = [
    { id: 'wallpaper', label: '壁纸', desc: '128×72 · 房间默认壁纸 / 商店壁纸' },
    { id: 'food', label: '食物', desc: '24×24 · 商店/咖啡厅 3 帧消耗动画' },
    { id: 'snack', label: '零食', desc: '24×24 · 商店/咖啡厅 3 帧消耗动画' },
    { id: 'accessory', label: '饰品', desc: '30×20 ×3 + 44×30 · 同一饰品 4 帧 3 小 1 大' },
    { id: 'clothes', label: '衣服', desc: '服装店整套 4 套 28 块' },
    { id: 'character', label: '角色', desc: '15 帧动画与试穿模特' },
    { id: 'nav', label: '导航栏', desc: '128×28 · 上下一对（主题 1–4 与菜单图标成对，选中会自动切到同主题那套菜单图标）' },
    { id: 'icon', label: '按钮图标', desc: '24×28 · 菜单图标 10 个一套 × 4 套主题' },
  ];

  // ---- 基础工具 -----------------------------------------------------------
  function u16be(a, o) { return (a[o] << 8) | a[o + 1]; }
  function u32be(a, o) {
    return ((a[o] << 24) | (a[o + 1] << 16) | (a[o + 2] << 8) | a[o + 3]) >>> 0;
  }
  function u32le(a, o) {
    return ((a[o] | (a[o + 1] << 8) | (a[o + 2] << 16) | (a[o + 3] << 24)) >>> 0);
  }
  function putU16(a, o, v) { a[o] = (v >> 8) & 0xff; a[o + 1] = v & 0xff; }
  function putU32(a, o, v) {
    a[o] = (v >>> 24) & 0xff; a[o + 1] = (v >>> 16) & 0xff;
    a[o + 2] = (v >>> 8) & 0xff; a[o + 3] = v & 0xff;
  }
  function hex(n) { return '0x' + n.toString(16).toUpperCase(); }
  // P's 设备调色板为 BGR565（大端 u16）：bits 15..11 = 蓝，10..5 = 绿，4..0 = 红。
  function toHexColor(v) {
    var b = ((v >> 11) & 31) << 3;
    var g = ((v >> 5) & 63) << 2;
    var r = (v & 31) << 3;
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }
  function rgbTo565(r, g, b) {
    return (((b & 0xF8) << 8) | ((g & 0xFC) << 3) | ((r & 0xF8) >> 3)) & 0xFFFF;
  }
  function hexTo565(s) {
    var h = String(s || '#FFFFFF').replace('#', '');
    return rgbTo565(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16));
  }
  function base64FromBytes(bytes) {
    var s = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return root.btoa(s);
  }
  function bytesFromBase64(b64) {
    var bin = root.atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // ---- ROM 精灵块解析 -----------------------------------------------------
  function parseBlockAt(bytes, off) {
    if (off < 0 || off + 8 > bytes.length) return null;
    if (bytes[off + 3] !== 0x00 || bytes[off + 4] !== 0x01 || bytes[off + 5] !== 0xFF) return null;
    var w = bytes[off], h = bytes[off + 1], c = bytes[off + 2];
    if (c < 1 || c > 16 || !VALID_W[w] || !VALID_H[h]) return null;
    if (u16be(bytes, off + 6) !== 0x07E0) return null; // 透明哨兵
    var n = w * h, pb = Math.ceil(n / 2), palOff = off + 6, pixOff = palOff + 2 * c;
    var size = 6 + 2 * c + pb;
    if (pixOff + pb > bytes.length) return null;
    var pal = [];
    for (var k = 0; k < c; k++) pal.push(u16be(bytes, palOff + 2 * k));
    var px = new Array(n);
    for (var p = 0; p < n; p++) {
      var b = bytes[pixOff + (p >> 1)];
      var v = (p & 1) ? (b >> 4) : (b & 0x0f);
      if (v >= c) return null;
      px[p] = v;
    }
    return { off: off, w: w, h: h, c: c, pal: pal, px: px, size: size };
  }

  // 解析 route 8107（类别 13 壁纸）记录里的 128×72 房间壁纸块。
  // 与 parseBlockAt 不同：壁纸满幅不透明，palette[0] 是真实颜色而非 0x07E0 哨兵，
  // 且记录头是 [u16 sz][w][h][c][00 01 FF][palette][pixels]（sz 在 w 前 2 字节）。
  function parseWallBlockAt(bytes, off) {
    if (off < 0 || off + 8 > bytes.length) return null;
    var w = bytes[off], h = bytes[off + 1], c = bytes[off + 2];
    if (w !== 128 || h !== 72 || c < 1 || c > 16) return null;
    if (bytes[off + 3] !== 0x00 || bytes[off + 4] !== 0x01 || bytes[off + 5] !== 0xFF) return null;
    var n = w * h, pb = Math.ceil(n / 2), palOff = off + 6, pixOff = palOff + 2 * c;
    if (pixOff + pb > bytes.length) return null;
    var pal = [];
    for (var k = 0; k < c; k++) pal.push(u16be(bytes, palOff + 2 * k));
    var px = new Array(n);
    for (var p = 0; p < n; p++) {
      var b = bytes[pixOff + (p >> 1)];
      var v = (p & 1) ? (b >> 4) : (b & 0x0f);
      if (v >= c) return null;
      px[p] = v;
    }
    return { off: off, w: w, h: h, c: c, pal: pal, px: px, size: 6 + 2 * c + pb, opaque: true };
  }

  // 从 ROM 的 TAMAGO 记录（route 8107 / 类别 13 bg）提取真正的房间壁纸：
  // price=0 → 房间默认壁纸；price>0 → 商店壁纸（ごっちリフォーム 售卖房型）。
  // 零内置偏移，纯解析；按默认在前、商店按价格升序排列并去重。
  function extractWallpapers(bytes) {
    var out = [], seen = {};
    for (var off = 0; off + 0x120 <= bytes.length; off++) {
      if (bytes[off] !== 0x54 || bytes[off + 1] !== 0x41 || bytes[off + 2] !== 0x4D ||
          bytes[off + 3] !== 0x41 || bytes[off + 4] !== 0x47 || bytes[off + 5] !== 0x4F) continue;
      if (bytes[off + 0x4E] !== 0x81 || bytes[off + 0x4F] !== 0x07) continue;
      var b = parseWallBlockAt(bytes, off + 0x104);
      if (!b) continue;
      var key = 'w:' + blockKey(b);
      if (seen[key]) { off += 0x120; continue; }
      seen[key] = 1;
      b.wallPrice = u16be(bytes, off + 0x6C);
      b.wallKind = b.wallPrice ? 'shop' : 'default';
      b.wallRecord = off;
      out.push(b);
      off += 0x120; // 跳过整条记录
    }
    out.sort(function (a, b) {
      if (a.wallKind !== b.wallKind) return a.wallKind === 'default' ? -1 : 1;
      return a.wallPrice - b.wallPrice || a.off - b.off;
    });
    return out;
  }

  // 从 TAMAGO route 8101（食物 / 点心商品）记录提取 3 帧连续消耗动画：
  // 每条记录从 +0x102 起是 [u16 sz][24×24 块] × 3，画风一致、逐渐被吃掉。
  // hunger>0 → 食物（类别 4 gh）；hunger=0 → 点心（类别 5 oy）。零内置偏移。
  function extractFoodAnimations(bytes) {
    var food = [], snack = [], seen = {};
    for (var off = 0; off + 0x120 <= bytes.length; off++) {
      if (bytes[off] !== 0x54 || bytes[off + 1] !== 0x41 || bytes[off + 2] !== 0x4D ||
          bytes[off + 3] !== 0x41 || bytes[off + 4] !== 0x47 || bytes[off + 5] !== 0x4F) continue;
      if (bytes[off + 0x4E] !== 0x81 || bytes[off + 0x4F] !== 0x01) continue;
      var cursor = off + 0x102, frames = [];
      for (var f = 0; f < 3; f++) {
        var sz = u16be(bytes, cursor);
        var b = parseBlockAt(bytes, cursor + 2);
        if (!b || b.w !== 24 || b.h !== 24 || sz !== b.size) { frames = []; break; }
        frames.push(b);
        cursor += sz + 2;
      }
      if (frames.length !== 3) continue;
      var key = 'f:' + frames.map(blockKey).join('|');
      if (seen[key]) { off += 0x120; continue; }
      seen[key] = 1;
      var price = u16be(bytes, off + 0x6C);
      var hunger = bytes[off + 0x70];
      var mood = bytes[off + 0x71];
      var item = {
        frames: frames,
        single: frames[0],
        foodPrice: price,
        foodHunger: hunger,
        foodMood: mood,
        foodRecord: off,
      };
      (hunger > 0 ? food : snack).push(item);
      off += 0x120;
    }
    var byPrice = function (a, b) { return a.foodPrice - b.foodPrice || a.foodRecord - b.foodRecord; };
    food.sort(byPrice);
    snack.sort(byPrice);
    return { food: food, snack: snack };
  }

  // 饰品叠加坐标表：记录 +0x102 起 4 层型 × 14 帧，每帧 2 字节 raw x/y；
  // 固件 0x240d25c 按 (层型-1)*28 + 帧号*2 查表，减去角色锚点 (0x40,0x32)。
  var ACC_TABLE_OFF = 0x102, ACC_TABLE_GROUPS = 4, ACC_TABLE_FRAMES = 14;
  var ACC_ANCHOR_X = 0x40, ACC_ANCHOR_Y = 0x32;

  function readAccessoryOffsets(bytes, recordOff) {
    var out = [];
    for (var g = 0; g < ACC_TABLE_GROUPS; g++) {
      var grp = [];
      for (var f = 0; f < ACC_TABLE_FRAMES; f++) {
        var p = recordOff + ACC_TABLE_OFF + (g * ACC_TABLE_FRAMES + f) * 2;
        if (p + 1 >= bytes.length) return null;
        grp.push([bytes[p] - ACC_ANCHOR_X, bytes[p + 1] - ACC_ANCHOR_Y]);
      }
      out.push(grp);
    }
    return out;
  }

  function writeAccessoryOffsets(blob, bodyOffset, offsets) {
    if (!blob || !offsets || bodyOffset < 0) return;
    for (var g = 0; g < ACC_TABLE_GROUPS; g++) {
      var grp = offsets[g];
      if (!grp) continue;
      for (var f = 0; f < ACC_TABLE_FRAMES; f++) {
        var pair = grp[f];
        if (!pair) continue;
        var p = bodyOffset + ACC_TABLE_OFF + (g * ACC_TABLE_FRAMES + f) * 2;
        if (p + 1 >= blob.length) continue;
        blob[p] = Math.max(0, Math.min(255, Math.round(pair[0] + ACC_ANCHOR_X)));
        blob[p + 1] = Math.max(0, Math.min(255, Math.round(pair[1] + ACC_ANCHOR_Y)));
      }
    }
  }

  // 从 TAMAGO route 8102（饰品，类别 8 ac）记录提取同一件饰品的 4 帧：
  // 3 帧 30×20（佩戴/动画小帧）+ 1 帧 44×30（商店展示大帧），
  // 每块前置 [u16 sz]（= 6+2c+ceil(wh/2)）；记录 +0x102 处自带真实 4×14 坐标表。
  function extractAccessorySets(bytes) {
    var out = [], seen = {};
    for (var off = 0; off + 0x120 <= bytes.length; off++) {
      if (bytes[off] !== 0x54 || bytes[off + 1] !== 0x41 || bytes[off + 2] !== 0x4D ||
          bytes[off + 3] !== 0x41 || bytes[off + 4] !== 0x47 || bytes[off + 5] !== 0x4F) continue;
      if (bytes[off + 0x4E] !== 0x81 || bytes[off + 0x4F] !== 0x02) continue;
      var decl = u32be(bytes, off + 0x48), frames = [];
      for (var o = off + 0x102; o + 8 < off + decl; o++) {
        if (bytes[o + 3] !== 0x00 || bytes[o + 4] !== 0x01 || bytes[o + 5] !== 0xFF) continue;
        var w = bytes[o], h = bytes[o + 1], c = bytes[o + 2];
        if (c < 1 || c > 16) continue;
        if (u16be(bytes, o - 2) !== 6 + 2 * c + Math.ceil(w * h / 2)) continue;
        var b = parseBlockAt(bytes, o);
        if (b) frames.push(b);
      }
      if (frames.length !== 4 ||
          frames[0].w !== 30 || frames[0].h !== 20 ||
          frames[1].w !== 30 || frames[1].h !== 20 ||
          frames[2].w !== 30 || frames[2].h !== 20 ||
          frames[3].w !== 44 || frames[3].h !== 30) continue;
      var key = 'a:' + frames.map(blockKey).join('|');
      if (seen[key]) { off += 0x120; continue; }
      seen[key] = 1;
      out.push({
        frames: frames,
        single: frames[0],
        accPrice: u16be(bytes, off + 0x6C),
        accRecord: off,
        offsets: readAccessoryOffsets(bytes, off),
      });
      off += 0x120;
    }
    out.sort(function (a, b) { return a.accPrice - b.accPrice || a.accRecord - b.accRecord; });
    return out;
  }

  // 从 TAMAGO route 8103（服装店，类别 9）记录提取整套 28 块衣服：
  // +0x100 是块数（28），从 +0x102 起 [u16 sz][块] ×28，尺寸序列与 CLOTHES_LAYOUT 逐槽一致
  // （4 套 × 5 小帧 + 2 大展示帧），不再把饰品 44×30 等零散块混进衣服。零内置偏移。
  function extractClothesSets(bytes) {
    var spec = typeof PS.getSpec === 'function' ? PS.getSpec('clothes') : null;
    var layout = spec && spec.frameLayout;
    var out = [], seen = {};
    for (var off = 0; off + 0x120 <= bytes.length; off++) {
      if (bytes[off] !== 0x54 || bytes[off + 1] !== 0x41 || bytes[off + 2] !== 0x4D ||
          bytes[off + 3] !== 0x41 || bytes[off + 4] !== 0x47 || bytes[off + 5] !== 0x4F) continue;
      if (bytes[off + 0x4E] !== 0x81 || bytes[off + 0x4F] !== 0x03) continue;
      var decl = u32be(bytes, off + 0x48);
      var want = u16be(bytes, off + 0x100);
      if (!layout || want !== layout.length) { off += 0x120; continue; }
      var cursor = off + 0x102, frames = [];
      for (var k = 0; k < want; k++) {
        if (cursor + 8 > off + decl) { frames = []; break; }
        var sz = u16be(bytes, cursor);
        var b = parseBlockAt(bytes, cursor + 2);
        var dim = layout[k];
        var dw = Array.isArray(dim) ? dim[0] : dim.w;
        var dh = Array.isArray(dim) ? dim[1] : dim.h;
        if (!b || sz !== b.size || b.w !== dw || b.h !== dh || b.c < 1 || b.c > 16 ||
            u16be(bytes, b.off + 6) !== 0x07E0) { frames = []; break; }
        frames.push(b);
        cursor += sz + 2;
      }
      if (frames.length !== layout.length) continue;
      var key = 'c:' + frames.map(blockKey).join('|');
      if (seen[key]) { off += 0x120; continue; }
      seen[key] = 1;
      out.push({
        frames: frames,
        single: frames[0],
        clothesPrice: u16be(bytes, off + 0x6C),
        clothesRecord: off,
      });
      off += 0x120;
    }
    out.sort(function (a, b) { return a.clothesPrice - b.clothesPrice || a.clothesRecord - b.clothesRecord; });
    return out;
  }

  function blockScore(b, romLen) {
    if (!b) return -1;
    var used = {}, nz = 0;
    for (var i = 0; i < b.px.length; i++) {
      if (b.px[i]) { nz++; used[b.px[i]] = 1; }
    }
    if (nz === 0) return 0;
    var colors = Object.keys(used).length;
    var score = Math.min(colors, 12) * 2 + Math.min(nz / b.px.length, 1) * 6;
    // 8MB 主机 ROM 的成品素材集中在 0x80000..0x230000
    if (romLen >= 0x400000 && b.off >= 0x80000 && b.off <= 0x230000) score += 8;
    return score;
  }

  function blockKey(b) {
    var h = 2166136261;
    for (var i = 0; i < b.px.length; i++) { h ^= b.px[i]; h = Math.imul(h, 16777619); }
    return b.w + 'x' + b.h + ':' + (h >>> 0);
  }

  // 角色 id → { clothesType: 层型, clothesGroup: 默认服装指针组号 }；表尾 0xffff 结束，重复 id 取首条
  function buildCharacterMetaMap(bytes) {
    var map = {};
    if (META_TABLE_OFF + META_STRIDE > bytes.length) return map;
    for (var slot = 0; slot < 64; slot++) {
      var off = META_TABLE_OFF + slot * META_STRIDE;
      if (off + META_STRIDE > bytes.length) break;
      var id = bytes[off] | (bytes[off + 1] << 8);
      if (id === 0xffff) break;
      var ct = bytes[off + META_CLOTHES_TYPE_OFF];
      if (ct > 4) continue;
      if (map[id] === undefined) {
        map[id] = {
          clothesType: ct,
          clothesGroup: bytes[off + META_CLOTHES_GROUP_OFF] | (bytes[off + META_CLOTHES_GROUP_OFF + 1] << 8),
        };
      }
    }
    return map;
  }

  // 从内置服装指针表取某组 7 块默认衣服（5 小 A + 2 大 B）；组号 0 或指针无效返回 null。
  // 这就是「人物自带的默认衣服」：VDP 人物卡里与角色帧配套的服装帧（固件 0x240d52a 未穿下载服装时走它）。
  function extractDefaultClothes(bytes, group) {
    if (!(group > 0)) return null;
    var frames = [];
    for (var j = 0; j < DEFAULT_CLOTHES_PIECES; j++) {
      var off = DEFAULT_CLOTHES_TABLE_OFF + (group * DEFAULT_CLOTHES_PIECES + j) * 4;
      if (off + 4 > bytes.length) return null;
      var ptr = u32le(bytes, off);
      if (!ptr) return null;
      var b = parseBlockAt(bytes, ptr - FW_BASE);
      if (!b) return null;
      frames.push(b);
    }
    return frames;
  }

  // 从固件指针表取 4 套菜单主题：每套 = 顶部 128×28 横幅 + 底部 128×28 横幅 + 10 个 24×28 菜单图标
  // （导航栏表 0x2553480/0x2553494、菜单图标表 0x25534a8 的第 t 列是同一套配色）。
  // 表无效或块尺寸不符时返回空数组（导航栏、菜单图标各自退回扫描兜底）。
  function extractMenuThemes(bytes) {
    var themes = [];
    for (var t = 0; t < MENU_ICON_THEMES; t++) {
      var topOff = MENU_NAV_TOP_TABLE_OFF + t * 4;
      var botOff = MENU_NAV_BOTTOM_TABLE_OFF + t * 4;
      if (botOff + 4 > bytes.length) return [];
      var topPtr = u32le(bytes, topOff), botPtr = u32le(bytes, botOff);
      if (!topPtr || !botPtr) return [];
      var top = parseBlockAt(bytes, topPtr - FW_BASE);
      var bottom = parseBlockAt(bytes, botPtr - FW_BASE);
      if (!top || !bottom || top.w !== 128 || top.h !== 28 || bottom.w !== 128 || bottom.h !== 28) return [];
      var icons = [];
      for (var g = 0; g < MENU_ICON_GLYPHS; g++) {
        var off = MENU_ICON_TABLE_OFF + (g * MENU_ICON_ROW_STRIDE + t) * 4;
        if (off + 4 > bytes.length) return [];
        var ptr = u32le(bytes, off);
        if (!ptr) return [];
        var b = parseBlockAt(bytes, ptr - FW_BASE);
        if (!b || b.w !== 24 || b.h !== 28) return [];
        icons.push(b);
      }
      themes.push({ theme: t, top: top, bottom: bottom, topOff: top.off, bottomOff: bottom.off, icons: icons });
    }
    return themes;
  }

  function extractCharacters(bytes) {
    if (bytes.length < FRAME_TABLE_OFF + FRAME_SLOTS * FRAMES_PER_CHAR * 4) return [];
    var meta = buildCharacterMetaMap(bytes);
    var out = [];
    for (var id = 0; id < FRAME_SLOTS; id++) {
      var frames = [];
      for (var f = 0; f < FRAMES_PER_CHAR; f++) {
        var ptr = u32le(bytes, FRAME_TABLE_OFF + (id * FRAMES_PER_CHAR + f) * 4);
        var off = ptr - FW_BASE;
        var b = parseBlockAt(bytes, off);
        if (b && (b.w === 30 || b.h === 30 || b.w === 44 || b.h === 52)) frames.push(b);
        else if (b) frames.push(b);
      }
      if (frames.length >= 12) {
        var m = meta[id];
        var group = m ? m.clothesGroup : 0;
        out.push({
          id: id,
          frames: frames,
          cover: frames.length,
          clothesType: m ? m.clothesType : 0,
          clothesGroup: group,
          defaultClothes: extractDefaultClothes(bytes, group),
          inferredType: !m,
        });
      }
    }
    return out;
  }

  function scan(bytes) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    if (bytes.length < 1024) throw new Error('文件过小，不是有效的 PS ROM');
    var blocks = [], bySize = {}, seen = {};
    for (var off = 0; off + 8 <= bytes.length; off++) {
      var b = parseBlockAt(bytes, off);
      if (!b) continue;
      blocks.push(b);
      var key = b.w + 'x' + b.h;
      (bySize[key] = bySize[key] || []).push(b);
      off += b.size - 1; // 命中后跳过整块
    }
    var chars = extractCharacters(bytes);
    var wallpapers = extractWallpapers(bytes);
    var foodAnims = extractFoodAnimations(bytes);
    var accessorySets = extractAccessorySets(bytes);
    var clothesSets = extractClothesSets(bytes);
    var info = {
      size: bytes.length,
      isChipRom: bytes.length < 0x400000,
      blocks: blocks.length,
      characters: chars.length,
      wallpapers: wallpapers,
      foodAnims: foodAnims,
      accessorySets: accessorySets,
      clothesSets: clothesSets,
      bySize: bySize,
      raw: bytes,
    };
    return { info: info, categories: classify(info, chars) };
  }

  // 按类型归类并去重、评分排序，每类取前 96 个候选
  function classify(info, chars) {
    var bySize = info.bySize;
    var inSizes = function (sizes) {
      var list = [];
      sizes.forEach(function (s) { list = list.concat(bySize[s] || []); });
      return list;
    };
    var dedup = function (list, limit) {
      var seen = {}, out = [];
      list.slice().sort(function (a, b) {
        return blockScore(b, info.size) - blockScore(a, info.size);
      }).forEach(function (b) {
        var k = blockKey(b);
        if (seen[k]) return;
        seen[k] = 1;
        out.push(b);
      });
      return out.slice(0, limit || 96);
    };

    // 128×28 导航栏是「上下一对」：同主题的顶部横幅 + 底部横幅共用同一套调色板，
    // 按调色板指纹把块两两配对（组内按 ROM 偏移先后 = 上、下），无法配对的按偏移相邻兜底。
    var buildNavPairs = function (list) {
      if (!list || !list.length) return [];
      var sorted = list.slice().sort(function (a, b) { return a.off - b.off; });
      var buckets = {}, order = [];
      sorted.forEach(function (b) {
        var key = b.pal.slice(1).map(function (v) { return (v >>> 0).toString(16); }).sort().join('-');
        if (!buckets[key]) { buckets[key] = []; order.push(key); }
        buckets[key].push(b);
      });
      var pairs = [], leftovers = [];
      order.forEach(function (k) {
        var arr = buckets[k];
        for (var i = 0; i + 1 < arr.length; i += 2) pairs.push([arr[i], arr[i + 1]]);
        if (arr.length % 2) leftovers.push(arr[arr.length - 1]);
      });
      for (var i = 0; i + 1 < leftovers.length; i += 2) pairs.push([leftovers[i], leftovers[i + 1]]);
      if (leftovers.length % 2) {
        var last = leftovers[leftovers.length - 1];
        pairs.push([last, last]);
      }
      pairs.sort(function (a, b) { return a[0].off - b[0].off; });
      return pairs.map(function (p) {
        return {
          navPair: true,
          frames: [p[0], p[1]],
          top: p[0], bottom: p[1],
          width: p[0].w, height: p[0].h,
          off: p[0].off,
        };
      });
    };

    var groups = {};
    // 壁纸只取 route 8107 记录里的真实房间壁纸（房间默认 + 商店），
    // 不再把 128×72 的场景/建筑插画当壁纸塞进来。
    groups.wallpaper = info.wallpapers || [];
    // 食物 / 点心只取 route 8101 记录里的 3 帧连续消耗动画，不再把零散 24×24 块乱拼
    groups.food = (info.foodAnims && info.foodAnims.food) || [];
    groups.snack = (info.foodAnims && info.foodAnims.snack) || [];
    // 饰品只取 route 8102 记录里的 4 帧组（3 小 30×20 + 1 大 44×30）
    groups.accessory = info.accessorySets || [];
    // 衣服只取 route 8103 服装店记录里的整套 28 块（4 套 × 5 小 + 2 大），不混入饰品
    groups.clothes = info.clothesSets || [];
    // 菜单主题：固件指针表给出 4 套「顶部横幅 + 底部横幅 + 10 菜单图标」配色组合
    var menuThemes = extractMenuThemes(info.raw);
    var navPairs = buildNavPairs(inSizes(['128x28']));
    // 给主题表里那 4 对导航栏打上 menuTheme（选中时自动切到同主题菜单图标），并排到候选最前面
    if (menuThemes.length) {
      navPairs.forEach(function (it) {
        var a = it.frames[0].off, b2 = it.frames[1].off;
        for (var t = 0; t < menuThemes.length; t++) {
          var th = menuThemes[t];
          if ((a === th.topOff && b2 === th.bottomOff) || (a === th.bottomOff && b2 === th.topOff)) {
            it.menuTheme = th.theme;
            if (a === th.bottomOff && b2 === th.topOff) {
              it.frames = [it.frames[1], it.frames[0]];
              it.top = it.frames[0];
              it.bottom = it.frames[1];
            }
            break;
          }
        }
      });
      navPairs.sort(function (x, y) {
        var tx = x.menuTheme != null ? x.menuTheme : 99;
        var ty = y.menuTheme != null ? y.menuTheme : 99;
        if (tx !== ty) return tx - ty;
        return x.off - y.off;
      });
    }
    groups.nav = navPairs;
    // 菜单按钮图标：4 套主题（每套 10 个 24×28 图标，顺序同菜单槽位）；
    // 没有表（芯片 ROM 等）时退回零散的 24×28 / 24×24 / 16×16 小图标兜底。
    if (menuThemes.length) {
      groups.icon = menuThemes.map(function (th) {
        return {
          iconSet: true,
          menuTheme: th.theme,
          frames: th.icons,
          width: 24, height: 28,
          off: th.icons[0].off,
        };
      });
    } else {
      groups.icon = dedup(inSizes(['24x28', '24x24', '16x16']), 96);
    }

    // 角色：优先帧表提取的完整 15 帧组；无帧表时用 30x36 单块兜底
    if (chars.length) {
      groups.character = chars.slice(0, 92);
    } else {
      groups.character = dedup(inSizes(['30x36', '44x52', '36x30']), 96).map(function (b) {
        return { id: null, frames: [b], cover: 1, single: b };
      });
    }

    return CATEGORIES.map(function (cat) {
      var items = groups[cat.id] || [];
      return {
        id: cat.id,
        label: cat.label,
        desc: cat.desc,
        items: items,
        defaultIndex: items.length ? 0 : -1,
      };
    });
  }

  // ---- 渲染与帧适配 -------------------------------------------------------
  function primaryBlock(item) {
    if (!item) return null;
    if (item.frames) return item.single || item.frames[0] || null;
    return item;
  }

  // 导航栏主题 → 对应那套菜单图标（固件主题表同一列）
  function iconSetForTheme(iconCat, theme) {
    if (!iconCat || theme == null) return null;
    var items = iconCat.items || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i] && items[i].iconSet && items[i].menuTheme === theme) return items[i];
    }
    return null;
  }

  function itemTag(b, item) {
    var t = b.w + '×' + b.h +
      (item.navPair ? ' · 上+下一对' : (item.iconSet ? ' ·10 图标一套' : (item.frames ? ' ·' + item.frames.length + 'f' : '')));
    if (item.menuTheme != null) t += ' · 主题' + (item.menuTheme + 1);
    if (b.wallKind) t = (b.wallKind === 'default' ? '默认 · ' : ('商店 ' + b.wallPrice + 'G · ')) + t;
    if (item.foodPrice != null) {
      t = (item.foodPrice ? item.foodPrice + 'G' : '免费') +
        (item.foodHunger > 0 ? ' 饱腹+' + item.foodHunger : ' 心情+' + item.foodMood) + ' · ' + t;
    }
    if (item.accPrice != null) {
      t = (item.accPrice ? item.accPrice + 'G' : '免费') + ' · 3小+1大 · ' + t;
    }
    if (item.clothesPrice != null) {
      t = (item.clothesPrice ? item.clothesPrice + 'G' : '免费') + ' · ' + t;
    }
    return t;
  }

  function drawBlockTo(ctx, block, dx, dy) {
    var img = ctx.createImageData(block.w, block.h);
    var d = img.data;
    for (var i = 0; i < block.px.length; i++) {
      var idx = block.px[i];
      var o = i * 4;
      if (!idx && !block.opaque) { d[o + 3] = 0; continue; }
      var v = block.pal[idx] || 0;
      d[o] = (v & 31) << 3;
      d[o + 1] = ((v >> 5) & 63) << 2;
      d[o + 2] = ((v >> 11) & 31) << 3;
      d[o + 3] = 255;
    }
    var tmp = root.document.createElement('canvas');
    tmp.width = block.w; tmp.height = block.h;
    tmp.getContext('2d').putImageData(img, 0, 0);
    ctx.drawImage(tmp, dx, dy);
  }

  function renderBlockCanvas(block, scale) {
    var cv = root.document.createElement('canvas');
    cv.width = block.w; cv.height = block.h;
    drawBlockTo(cv.getContext('2d'), block, 0, 0);
    if (scale && scale > 1) {
      var big = root.document.createElement('canvas');
      big.width = block.w * scale; big.height = block.h * scale;
      var bctx = big.getContext('2d');
      bctx.imageSmoothingEnabled = false;
      bctx.drawImage(cv, 0, 0, big.width, big.height);
      return big;
    }
    return cv;
  }

  // 候选缩略图：导航栏是上下一对，叠成「上 / 下」两行一起展示；
  // 菜单图标是一套 10 个，排成上排 5 + 下排 5 一起展示。
  function renderItemCanvas(item, block) {
    if (item && item.iconSet && item.frames && item.frames.length) {
      var f0 = item.frames[0];
      var cols = Math.min(5, item.frames.length);
      var rows = Math.ceil(item.frames.length / cols);
      var grid = root.document.createElement('canvas');
      grid.width = cols * f0.w;
      grid.height = rows * f0.h;
      var gctx = grid.getContext('2d');
      gctx.fillStyle = '#101010';
      gctx.fillRect(0, 0, grid.width, grid.height);
      item.frames.forEach(function (f, i) {
        drawBlockTo(gctx, f, (i % cols) * f0.w, Math.floor(i / cols) * f0.h);
      });
      return grid;
    }
    if (!item || !item.navPair || !item.frames || item.frames.length < 2) return renderBlockCanvas(block);
    var top = item.frames[0], bottom = item.frames[1];
    var cv = root.document.createElement('canvas');
    cv.width = Math.max(top.w, bottom.w);
    cv.height = top.h + bottom.h + 2;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#101010';
    ctx.fillRect(0, 0, cv.width, cv.height);
    drawBlockTo(ctx, top, 0, 0);
    drawBlockTo(ctx, bottom, 0, top.h + 2);
    return cv;
  }

  function jpegThumbBytes(block) {
    var cv = renderBlockCanvas(block);
    var bg = root.document.createElement('canvas');
    bg.width = cv.width; bg.height = cv.height;
    var ctx = bg.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, bg.width, bg.height);
    ctx.drawImage(cv, 0, 0);
    var b64 = bg.toDataURL('image/jpeg', 0.9).split(',')[1];
    return bytesFromBase64(b64);
  }

  // 把一个精灵块适配到指定 w×h（居中贴入；大则裁切）
  function fitBlock(block, w, h) {
    if (!(w > 0 && h > 0 && isFinite(w) && isFinite(h))) {
      return { w: 1, h: 1, pal: [0x07E0], px: [0] };
    }
    w = Math.round(w); h = Math.round(h);
    if (block.w === w && block.h === h) {
      return { w: w, h: h, pal: block.pal.slice(), px: block.px.slice() };
    }
    var px = new Array(w * h).fill(0);
    var dx = Math.floor((w - block.w) / 2), dy = Math.floor((h - block.h) / 2);
    for (var y = 0; y < block.h; y++) {
      for (var x = 0; x < block.w; x++) {
        var tx = x + dx, ty = y + dy;
        if (tx >= 0 && tx < w && ty >= 0 && ty < h) px[ty * w + tx] = block.px[y * block.w + x];
      }
    }
    return { w: w, h: h, pal: block.pal.slice(), px: px };
  }

  // 在 ROM 中从起始块之后取后续同尺寸块（用于 3 帧食物/零食动画）
  function nextSameSize(info, block, count) {
    var out = [block];
    var list = (info.bySize[block.w + 'x' + block.h] || []);
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].off === block.off) { idx = i; break; }
    if (idx >= 0) {
      for (var k = 1; k < count && idx + k < list.length; k++) {
        if (list[idx + k].off - list[idx + k - 1].off < 0x1000) out.push(list[idx + k]);
        else break;
      }
    }
    while (out.length < count) out.push(block);
    return out;
  }

  // 取食物/点心的 3 帧动画：优先用记录内解析出的连续 3 帧，否则按相邻同尺寸块兜底
  function animFrames(info, sel, catId, count) {
    var hit = sel && sel[catId];
    if (hit && hit.frames && hit.frames.length >= 3) return hit.frames.slice(0, count || 3);
    return nextSameSize(info, primaryBlock(hit), count || 3);
  }

  // 收集多帧 RGB 并统一重映射到 <=15 色 + 透明（index 0）
  // opaque 帧（房间壁纸）没有透明色，index 0 也是真实颜色；超 15 色时合并最不常用色，不留透明洞
  function buildDocFromFrames(spec, frames) {
    var doc = new PS.PixelDocument(spec);
    var rgbMap = {}, rgbList = [], rgbFreq = {};
    frames.forEach(function (f) {
      f.px.forEach(function (v) {
        if (!v && !f.opaque) return;
        var s = toHexColor(f.pal[v] || 0);
        if (!rgbMap[s]) { rgbMap[s] = 1; rgbList.push(s); rgbFreq[s] = 0; }
        rgbFreq[s]++;
      });
    });
    if (rgbList.length > 15) {
      rgbList.sort(function (a, b) { return rgbFreq[b] - rgbFreq[a]; });
      rgbList = rgbList.slice(0, 15);
    }
    doc.palette = [null].concat(rgbList);
    while (doc.palette.length < 16) doc.palette.push(null);
    var lookup = {};
    rgbList.forEach(function (s, i) { lookup[s] = i + 1; });
    var fallback = rgbList.length ? lookup[rgbList[0]] : 0;
    doc.frames = frames.map(function (f) {
      return f.px.map(function (v) {
        if (!v && !f.opaque) return 0;
        return lookup[toHexColor(f.pal[v] || 0)] || fallback;
      });
    });
    return doc;
  }

  // ---- 模板原位回写（VDP） ------------------------------------------------
  function writeStandardSlot(blob, entry, frame) {
    var off = entry.offset;
    var total = u16be(blob, off) + 2;
    var w = entry.width, h = entry.height;
    var fitted = fitBlock(frame, w, h);
    var n = w * h, pixBytes = Math.ceil(n / 2);
    var cap = Math.floor((total - 8 - pixBytes) / 2);
    var maxColors = Math.min(Math.max(cap - 1, 1), 15);
    var freq = {}, used = [];
    for (var i = 0; i < n; i++) {
      var v = fitted.px[i];
      if (!v) continue;
      freq[v] = (freq[v] || 0) + 1;
    }
    Object.keys(freq).forEach(function (k) { used.push(parseInt(k, 10)); });
    used.sort(function (a, b) { return freq[b] - freq[a]; });
    if (used.length > maxColors) used = used.slice(0, maxColors);
    used.sort(function (a, b) { return a - b; });
    var c = used.length + 1;
    for (var z = off + 8; z < off + total; z++) blob[z] = 0;
    blob[off + 2] = w; blob[off + 3] = h; blob[off + 4] = c;
    blob[off + 5] = 0x00; blob[off + 6] = 0x01; blob[off + 7] = 0xff;
    var remap = {};
    var palOff = off + 8;
    putU16(blob, palOff, 0x07E0);
    used.forEach(function (oldIdx, k) {
      putU16(blob, palOff + (k + 1) * 2, fitted.pal[oldIdx] || 0);
      remap[oldIdx] = k + 1;
    });
    var pixOff = palOff + 2 * c;
    for (var p = 0; p < pixBytes; p++) {
      var lo = (2 * p < n) ? (remap[fitted.px[2 * p]] || 0) : 0;
      var hi = (2 * p + 1 < n) ? (remap[fitted.px[2 * p + 1]] || 0) : 0;
      blob[pixOff + p] = ((hi & 0x0f) << 4) | (lo & 0x0f);
    }
  }

  function writeOpaqueWall(blob, entry, frame) {
    var w = entry.width, h = entry.height;
    if (w !== 128 || h !== 72) return;
    var fitted = fitBlock(frame, w, h);
    var n = w * h, pixBytes = Math.ceil(n / 2);
    var palOff, pixOff;
    if (entry.embedded) {
      palOff = entry.trueOffset + 6;
      pixOff = palOff + 32;
    } else {
      var off = entry.offset;
      var total = u16be(blob, off) + 2;
      if (total < 6 + 32 + pixBytes) return;
      blob[off + 4] = 16;
      blob[off + 5] = 0x00; blob[off + 6] = 0x01; blob[off + 7] = 0xff;
      palOff = off + 8;
      pixOff = palOff + 32;
      for (var z = pixOff + pixBytes; z < off + total; z++) blob[z] = 0;
    }
    for (var k = 0; k < 16; k++) putU16(blob, palOff + k * 2, fitted.pal[k] || 0x0000);
    for (var p = 0; p < pixBytes; p++) {
      var lo = fitted.px[2 * p] & 0x0f;
      var hi = (2 * p + 1 < n) ? (fitted.px[2 * p + 1] & 0x0f) : 0;
      blob[pixOff + p] = ((hi & 0x0f) << 4) | lo;
    }
  }

  // ---- 按类型选中 → 生成替换数据 -----------------------------------------
  function pickFrames(info, sel, catId, w, h, count, slotIdx) {
    slotIdx = slotIdx || 0;
    var item = sel[catId] && primaryBlock(sel[catId]);
    if (!item) return null;
    var out = [];
    if (catId === 'food' || catId === 'snack') {
      // 食物/零食是 3 帧消耗动画：多帧请求按顺序全给，单槽（VDP 模板的 3 个 24×24 槽）按槽序号取第 slotIdx 帧
      var seqFrames = animFrames(info, sel, catId, 3);
      if (count && count > 1) {
        out = seqFrames.slice(0, count).map(function (b) { return fitBlock(b, w, h); });
        while (out.length < count) out.push(out[out.length - 1] || fitBlock(item, w, h));
        return out;
      }
      var pickFrame = seqFrames[slotIdx % seqFrames.length] || seqFrames[0];
      return [fitBlock(pickFrame, w, h)];
    } else if (catId === 'accessory') {
      var frames = sel[catId] && sel[catId].frames;
      if (w === 44 && h === 30) {
        var big = (frames && frames[3]) || item;
        return [fitBlock(big, w, h)];
      }
      var small = (frames && frames.length >= 3)
        ? frames[slotIdx % 3]
        : item;
      out = [fitBlock(small, w, h)];
    } else if (catId === 'clothes') {
      var cframes = sel[catId] && sel[catId].frames;
      if (cframes && cframes.length) {
        var direct = cframes[slotIdx];
        if (direct && direct.w === w && direct.h === h) return [fitBlock(direct, w, h)];
        var sized = cframes.filter(function (f) { return f.w === w && f.h === h; });
        var pick = sized.length ? sized[slotIdx % sized.length] : (direct || cframes[0]);
        return [fitBlock(pick, w, h)];
      }
      // 无整套数据时的旧扫描兜底：从选中块起按目标尺寸顺序找后续匹配块
      var cursor = item.off;
      for (var i = 0; i < (count || 1); i++) {
        var match = parseBlockAt(info.raw, cursor);
        var tries = 0;
        while (match && (match.w !== w || match.h !== h) && tries < 64) {
          cursor += match.size;
          match = parseBlockAt(info.raw, cursor);
          tries++;
        }
        if (match && match.w === w && match.h === h) {
          out.push(fitBlock(match, w, h));
          cursor += match.size;
        } else {
          out.push(fitBlock(item, w, h));
        }
      }
    } else if (catId === 'character' && sel[catId] && sel[catId].frames) {
      var fr = sel[catId].frames;
      var candidates = fr.filter(function (f) { return f.w === w && f.h === h; });
      var pick = candidates.length ? candidates[slotIdx % candidates.length] : fr[0];
      return [fitBlock(pick, w, h)];
    } else if (catId === 'nav') {
      // 导航栏成对：偶数槽 = 顶部横幅，奇数槽 = 底部横幅，都取该主题的一对
      var navSel = sel[catId];
      var navFrames = navSel && navSel.frames && navSel.frames.length ? navSel.frames : null;
      var navPick = navFrames
        ? navFrames[(slotIdx % 2 === 0) ? 0 : Math.min(1, navFrames.length - 1)]
        : item;
      return [fitBlock(navPick || item, w, h)];
    } else if (catId === 'icon') {
      // 菜单按钮图标按「套」取：选中哪套主题，槽位 0..9 依次取该套的第 0..9 个 24×28 图标
      var iconSel = sel[catId];
      var iconFrames = iconSel && iconSel.frames && iconSel.frames.length ? iconSel.frames : null;
      if (iconFrames) {
        return [fitBlock(iconFrames[slotIdx % iconFrames.length] || iconFrames[0], w, h)];
      }
      var pool = (info.bySize['24x28'] || []).concat(info.bySize['24x24'] || []).concat(info.bySize['16x16'] || []);
      var idx = (sel[catId] && sel[catId]._index) || 0;
      var chosen = pool.length ? pool[(idx + slotIdx * 3) % pool.length] : item;
      return [fitBlock(chosen, w, h)];
    } else {
      return [fitBlock(item, w, h)];
    }
    while (out.length < (count || 1)) out.push(out[out.length - 1] || fitBlock(item, w, h));
    return out.slice(0, count || out.length);
  }

  function rleEncode(bytes) {
    var out = [], i = 0;
    while (i < bytes.length) {
      if (bytes[i] === 0) {
        var z = 0;
        while (i + z < bytes.length && bytes[i + z] === 0 && z < 127) z++;
        out.push(0x80 | (z - 1));
        i += z;
      } else {
        var lit = 0;
        while (i + lit < bytes.length && bytes[i + lit] !== 0 && lit < 127) lit++;
        out.push(lit);
        for (var k = 0; k < lit; k++) out.push(bytes[i + k]);
        i += lit;
      }
    }
    return new Uint8Array(out);
  }

  // 打包为 persona-builtin-character-data.js 的角色帧格式：
  // pal 为 1-based（pal[0] 占位，颜色从 pal[1] 起），px 为 RLE 编码后的 base64 字符串
  // （读取端 getCharacterBlocks 用 decodeBase64(fr.px) + rleDecode，且 composeFrame 用 pal[idx]）。
  function packFrame(frame) {
    var n = frame.w * frame.h;
    var packed = new Uint8Array(Math.ceil(n / 2));
    var pal = [0], remap = { 0: 0 };
    for (var p = 0; p < n; p++) {
      var v = frame.px[p];
      if (v && remap[v] === undefined) {
        remap[v] = pal.length;
        pal.push(frame.pal[v] || 0);
      }
      var idx = remap[v] || 0;
      if (p & 1) packed[p >> 1] |= (idx << 4);
      else packed[p >> 1] |= idx;
    }
    return { w: frame.w, h: frame.h, pal: pal, px: base64FromBytes(rleEncode(packed)) };
  }

  // ---- 一键替换 -----------------------------------------------------------
  function replaceClassicTemplates(info, sel) {
    var changed = 0;
    PS.SPECS.forEach(function (spec) {
      var tpl = PS.CLASSIC_TEMPLATES && PS.CLASSIC_TEMPLATES[spec.id];
      if (!tpl) return;
      var frames = [];
      if (spec.id === 'wallpaper') {
        frames = [fitBlock(primaryBlock(sel.wallpaper), 128, 72)];
      } else if (spec.id === 'food' || spec.id === 'snack') {
        var seq = animFrames(info, sel, spec.id, 3)
          .map(function (b) { return fitBlock(b, spec.width, spec.height); });
        frames = seq;
      } else if (spec.id === 'accessory') {
        var acc = sel.accessory;
        var accFrames = acc && acc.frames && acc.frames.length >= 4 ? acc.frames : null;
        var s0 = fitBlock(accFrames ? accFrames[0] : primaryBlock(acc), 30, 20);
        var s1 = fitBlock(accFrames ? accFrames[1] : s0, 30, 20);
        var s2 = fitBlock(accFrames ? accFrames[2] : s0, 30, 20);
        var big = fitBlock(accFrames ? accFrames[3] : pickFrames(info, sel, 'accessory', 44, 30, 1)[0], 44, 30);
        frames = [s0, s1, s2, big];
      } else if (spec.id === 'clothes') {
        (spec.frameLayout || []).forEach(function (dim, slotIdx) {
          var dw = Array.isArray(dim) ? dim[0] : dim.w;
          var dh = Array.isArray(dim) ? dim[1] : dim.h;
          var got = pickFrames(info, sel, 'clothes', dw, dh, 1, slotIdx);
          frames.push(got && got[0] ? got[0] : {
            w: dw, h: dh, pal: [0x07E0], px: new Array(dw * dh).fill(0),
          });
        });
      } else {
        return;
      }
      var doc = buildDocFromFrames(spec, frames);
      var romName = defaultRomName();
      doc.name = romName;
      doc.meta = { itemName: romName };
      // 经典画布饰品模板保留 ROM 选中饰品的真实坐标表
      if (spec.id === 'accessory' && sel.accessory && sel.accessory.offsets) {
        doc.meta.accessoryOffsets = sel.accessory.offsets;
      }
      var oldMeta = (PS.spriteEncoder && PS.spriteEncoder.TEMPLATES &&
        PS.spriteEncoder.TEMPLATES[spec.id]) || {};
      var res = PS.spriteEncoder.encodeResourceJpg(
        doc, spec,
        { name: romName, id: oldMeta.id },
        jpegThumbBytes(frames[0]), null);
      var check = PS.VdpFormat.parse(res.bytes);
      if (!check.ok || !check.checksumOk) throw new Error(spec.id + ' 编码校验失败');
      var imp = PS.itemImport.importResource(res.bytes, spec);
      if (!imp.ok) throw new Error(spec.id + ' 导入自检失败: ' + imp.error);
      tpl.base64 = base64FromBytes(res.bytes);
      tpl._bytes = null;
      tpl.bytes = function () {
        if (!this._bytes) this._bytes = bytesFromBase64(this.base64);
        return this._bytes;
      };
      tpl.fileName = romName;
      tpl.source = '从导入的 PS ROM 解析替换';
      changed++;
    });
    return changed;
  }

  // 角色是否自带默认衣服（ROM 元数据默认服装指针组有 7 块）
  function itemHasDefaultClothes(it) {
    return !!(it && it.defaultClothes && it.defaultClothes.length === DEFAULT_CLOTHES_PIECES);
  }

  // 不带衣服模板不展示/不使用的角色：0..9 幼年角色 + 52 特殊 32×36 角色；
  // 不带衣服模板的默认角色是 10（麻美吉）。
  var NO_CLOTHES_HIDDEN_IDS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 52];
  var NO_CLOTHES_DEFAULT_ID = 10;

  function isNoClothesHiddenId(id) {
    if (id == null) return false;
    return NO_CLOTHES_HIDDEN_IDS.indexOf(Number(id)) >= 0;
  }

  function isNoClothesHiddenItem(it) {
    return !!(it && it.id != null && isNoClothesHiddenId(it.id));
  }

  function isNoClothesCandidate(it) {
    return !!(it && it.frames && it.frames.length &&
      !itemHasDefaultClothes(it) && !isNoClothesHiddenItem(it));
  }

  // 所选人物决定模板类型：有默认衣服 → 带衣服骨架（44 槽），无默认衣服 → 不带衣服骨架（37 槽）。
  function vdpCharacterCandidate(it) {
    return !!(it && it.frames && it.frames.length &&
      (itemHasDefaultClothes(it) || isNoClothesCandidate(it)));
  }

  function pickVdpCharacter(sel, categories) {
    var chosen = sel && sel.character;
    if (chosen && chosen.frames && chosen.frames.length) return chosen;
    var hit = null;
    (categories || []).forEach(function (c) {
      if (hit || !c || c.id !== 'character') return;
      var items = c.items || [];
      items.forEach(function (it) {
        if (!hit && vdpCharacterCandidate(it) && itemHasDefaultClothes(it)) hit = it;
      });
      if (hit) return;
      items.forEach(function (it) {
        if (!hit && vdpCharacterCandidate(it)) hit = it;
      });
    });
    return hit || chosen || null;
  }

  // 按所选人物生成唯一的匹配模板：带默认衣服角色走 44 槽骨架，不带衣服角色走 37 槽骨架。
  function replaceVdpTemplates(info, sel, categories) {
    var changed = 0;
    var bases = PS.VDP_TEMPLATE_BASES || [];
    var outTemplates = [];
    var charSel = pickVdpCharacter(sel, categories);
    var wantClothes = !!itemHasDefaultClothes(charSel);
    var chosen = null;
    bases.forEach(function (base) {
      var parsed = PS.VdpFormat.parse(base.bytes());
      if (!parsed.ok) throw new Error('人物模板解析失败: ' + base.id);
      var dec = PS.VdpRle.decode(parsed.record);
      if (!dec.ok) throw new Error('VDP RLE 解码失败: ' + base.id);
      var arch = PS.VdpArchive.parseArchive(dec.blob);
      var rootEntries = (arch.roots[0] && arch.roots[0].entries) || [];
      var withClothes = rootEntries.some(function (e) {
        return e && !e.empty && (e.roleKey === 'clothesA' || e.roleKey === 'clothesB');
      });
      if (!chosen && withClothes === wantClothes) {
        chosen = { base: base, parsed: parsed, dec: dec, arch: arch, withClothes: withClothes };
      }
    });
    if (!chosen) return 0;
    var base = chosen.base, parsed = chosen.parsed, dec = chosen.dec, arch = chosen.arch;
    var withClothes = chosen.withClothes;
    var blob = new Uint8Array(dec.blob);
    var tplSel = {};
    Object.keys(sel || {}).forEach(function (k) { tplSel[k] = sel[k]; });
    if (charSel) tplSel.character = charSel;
    var clothesSet = null;
    if (withClothes && charSel) {
      if (itemHasDefaultClothes(charSel)) {
        // 选中角色自带默认衣服：5 小 A + 2 大 B 写入服装槽 15..21
        clothesSet = charSel.defaultClothes;
      } else {
        // 兜底（如没有元数据表的芯片 ROM）：按层型从服装店记录取一组
        var cf0 = sel && sel.clothes && sel.clothes.frames;
        var ct = charSel.clothesType > 0 ? (charSel.clothesType | 0) : 1;
        if (cf0 && cf0.length >= ct * 7) clothesSet = cf0.slice((ct - 1) * 7, ct * 7);
      }
    }
      var seqByKey = {}, clothesSeq = 0;
      // 同类同尺寸的槽位单独计数：食物/零食的 3 个 24×24 槽要依次取第 0/1/2 帧（3 帧消耗动画），
      // 角色帧的 30×36 与 44×52 也各自从第 0 帧数起，不再用全局递增序号。
      function nextSeq(cat, w, h) {
        var k = cat + ':' + w + ':' + h;
        var n = seqByKey[k] || 0;
        seqByKey[k] = n + 1;
        return n;
      }
      function applyToEntry(e, cat) {
        if (!e || e.empty) return;
        if (cat === 'clothes' && clothesSet) {
          var piece = clothesSet[clothesSeq % clothesSet.length];
          clothesSeq++;
          if (!piece) return;
          var frame = fitBlock(piece, e.width, e.height);
          writeStandardSlot(blob, e, frame);
          return;
        }
        var seq = nextSeq(cat, e.width, e.height);
        var frames = pickFrames(info, tplSel, cat, e.width, e.height, 1, seq);
        if (!frames || !frames[0]) return;
        if (e.width === 128 && e.height === 72) writeOpaqueWall(blob, e, frames[0]);
        else writeStandardSlot(blob, e, frames[0]);
      }
      function catForSize(w, h) {
        if (w === 128 && h === 72) return 'wallpaper';
        if (w === 128 && h === 28) return 'nav';
        if (w === 24 && h === 28) return 'icon';
        if (w === 30 && h === 36 || w === 36 && h === 30 || w === 44 && h === 52) return 'character';
        if (w === 24 && h === 24) return 'food';
        if (w === 30 && h === 20 || w === 44 && h === 30) return 'accessory';
        return 'clothes';
      }

      arch.roots.forEach(function (r) {
        r.entries.forEach(function (e) {
          if (!e || e.empty) return;
          var cat = catForSize(e.width, e.height);
          // 类别 13/10 的墙纸与类别 4/5 在 categories 里另行处理
          applyToEntry(e, cat);
        });
      });
      arch.categories.forEach(function (c) {
        // 类别 7（菜单组）里同时有 2 个 128×28 导航栏横幅（→ nav）和 10 个 24×28 菜单图标（→ icon），
        // 交给 catForSize 按尺寸分流，不能整组都当 nav。
        var cat = { 4: 'food', 5: 'snack', 8: 'accessory', 10: 'wallpaper', 13: 'wallpaper' }[c.index];
        (c.records || []).forEach(function (r) {
          (r.entries || []).forEach(function (e) {
            if (!e || e.empty) return;
            applyToEntry(e, cat || catForSize(e.width, e.height));
          });
        });
      });
      arch.extraRecords.forEach(function (r) {
        (r.entries || []).forEach(function (e) {
          if (!e || e.empty) return;
          applyToEntry(e, 'icon');
        });
      });

      // 类别 8 饰品记录 +0x102 的坐标表在骨架里是占位值（如 0,5），
      // 写入所选 ROM 饰品的真实坐标表，人物动画预览与固件 0x240d25c 一致。
      if (tplSel.accessory && tplSel.accessory.offsets) {
        arch.categories.forEach(function (c) {
          if (!c || c.index !== 8) return;
          (c.records || []).forEach(function (r) {
            if (r && r.kind === 'raw') writeAccessoryOffsets(blob, r.bodyOffset, tplSel.accessory.offsets);
          });
        });
      }

      var script = PS.VdpRle.encode(blob, dec.variant);
      var headLen = dec.scriptOffset;
      var total = headLen + script.length + 2;
      if (total > PS.VdpFormat.MAX_RECORD) throw new Error('VDP 记录超出容量: ' + tpl.id);
      var rec = new Uint8Array(total);
      rec.set(parsed.record.subarray(0, headLen), 0);
      rec.set(script, headLen);
      putU32(rec, 0x48, total);
      var sum = 0;
      for (var i = 0; i < total - 2; i++) sum = (sum + rec[i]) & 0xffff;
      putU16(rec, total - 2, sum);
      var v2 = PS.VdpFormat.parse(rec);
      if (!v2.ok || !v2.checksumOk) throw new Error('新 VDP 校验失败: ' + tpl.id);
      var d2 = PS.VdpRle.decode(rec);
      if (!d2.ok || d2.blob.length !== blob.length) throw new Error('新 VDP RLE 回环失败: ' + tpl.id);

      var partA = base.bytes().subarray(0, parsed.jpegLength);
      var out = new Uint8Array(partA.length + rec.length);
      out.set(partA, 0);
      out.set(rec, partA.length);
      var pd = PS.VdpFormat.parse(out);
      if (!pd.ok || !pd.checksumOk) throw new Error('VDP 落盘自检失败: ' + base.id);
    var outTpl = {
      id: base.id,
      label: base.label,
      slug: base.slug,
      fileName: base.label + '（从 ROM 解析替换）',
      source: '从导入的 PS ROM 解析替换',
      width: out.length,
      base64: base64FromBytes(out),
      _bytes: out,
      characterId: charSel && charSel.id != null ? charSel.id : null,
      characterLabel: charSel ? (charSel.label || charSel.name || ('角色 ' + charSel.id)) : '',
      characterClothed: !!itemHasDefaultClothes(charSel),
    };
    outTpl.bytes = function () {
      if (!this._bytes) this._bytes = bytesFromBase64(this.base64);
      return this._bytes;
    };
    outTemplates.push(outTpl);
    changed = 1;
    PS.VDP_TEMPLATES = outTemplates;
    PS.VDP_TEMPLATE_DATA = null;
    return changed;
  }

  function findJpegEnd(bytes) {
    for (var i = 0; i + 1 < bytes.length; i++) {
      if (bytes[i] === 0xFF && bytes[i + 1] === 0xD9) return i + 2;
    }
    return 0;
  }

  function replaceBuiltinCharacters(info, sel, categories) {
    var bc = PS.BuiltinCharacterData;
    if (!bc || !bc.CHARACTERS) return 0;
    var groups = [], seen = {};
    function addGroup(it) {
      if (!it || !it.frames || !it.frames.length) return;
      var k = blockKey(it.frames[0]) + '|' + it.frames.length;
      if (seen[k]) return;
      seen[k] = 1;
      groups.push(it);
    }
    if (sel.character) addGroup(sel.character);
    // 帧表可用时，用全部真实角色组填满图鉴（每个角色不同）
    (categories || info.categories || []).forEach(function (c) {
      if (c.id === 'character') c.items.forEach(addGroup);
    });
    if (!groups.length) return 0;
    // 内置角色表已清空为 0：按 ROM 解析出的角色组生成 46 个试穿角色（数据文件不再承载旧角色）
    var n = groups.length ? 46 : 0;
    var chars = [];
    for (var i = 0; i < n; i++) {
      var it = groups[i % groups.length];
      chars.push({
        id: 10 + i,
        romId: it.id != null ? it.id : null,
        label: '角色 ' + (i + 1),
        // 层型来自 ROM 元数据表（0=不叠衣，不支持换装；1..4=服装组）
        clothesType: it.clothesType != null ? it.clothesType : 1,
        // 默认服装指针组号（0 = 无默认衣服）与该组 7 块默认衣服（人物自带的配套服装）
        clothesGroup: it.clothesGroup != null ? it.clothesGroup : 0,
        clothesFrames: itemHasDefaultClothes(it)
          ? it.defaultClothes.map(function (f) { return packFrame(f); }) : null,
        inferredType: !!it.inferredType,
        frames: it.frames.map(function (f) { return packFrame(f); }),
      });
    }
    // 原地更新数组而非替换引用：persona-builtin-character-data.js 的 getCharacter /
    // getCharacterBlocks 闭包持有同一个 CHARACTERS 数组，原地替换后它们同步生效
    if (Array.isArray(bc.CHARACTERS)) {
      bc.CHARACTERS.length = 0;
      for (var j = 0; j < chars.length; j++) bc.CHARACTERS.push(chars[j]);
    } else {
      bc.CHARACTERS = chars;
    }
    if (bc.clearCache) bc.clearCache();
    else bc._blocksCache = new Map();
    return chars.length;
  }

  // 按解析评分挑出每类默认素材（纯解析结果，不含任何内置偏移或 ROM 数据）
  function defaultSelection(result) {
    var sel = {};
    result.categories.forEach(function (cat) {
      if (!cat.items.length) return;
      var idx = cat.defaultIndex >= 0 ? cat.defaultIndex : 0;
      var item = cat.items[idx];
      item._index = idx;
      sel[cat.id] = item;
    });
    return sel;
  }

  // 单选人物：色/不带衣服都由该人物决定；导入自动套用时优先选有默认衣服的角色，之后保留用户已选人物
  function ensureVdpCharacterSelection(result, preferDressed) {
    var items = null;
    ((result && result.categories) || []).forEach(function (c) {
      if (c.id === 'character') items = c.items || [];
    });
    if (!items) return;
    var candidates = items.filter(vdpCharacterCandidate);
    var withDef = candidates.filter(itemHasDefaultClothes);
    var noDef = candidates.filter(isNoClothesCandidate);
    var current = vdpSel.character;
    var valid = vdpCharacterCandidate(current);
    if (!valid || (preferDressed && !itemHasDefaultClothes(current))) {
      var defaultNoDef = noDef.filter(function (it) { return Number(it.id) === NO_CLOTHES_DEFAULT_ID; })[0];
      vdpSel.character = withDef[0] || defaultNoDef || candidates[0] || items[0] || null;
    }
    delete vdpSel.characterNoClothes;
  }

  function applyAuto(result) {
    classicSel = defaultSelection(result);
    vdpSel = defaultSelection(result);
    ensureVdpCharacterSelection(result, true);
    return apply(result, classicSel, vdpSel, true);
  }

  function apply(result, sel, vdpSel, isAuto) {
    var info = result.info;
    var c = replaceClassicTemplates(info, sel);
    var v = replaceVdpTemplates(info, vdpSel || sel, result.categories);
    var b = replaceBuiltinCharacters(info, vdpSel || sel, result.categories);
    // 先派发事件：经典画布把当前规格模板真正填入画布后会标记为已载入，
    // 之后再统一保存，确保缓存里只有真正载入过的模板。
    root.dispatchEvent(new root.CustomEvent('ps:templates-changed', {
      detail: { classic: c, vdp: v, characters: b, auto: !!isAuto },
    }));
    saveState();
    return { classic: c, vdp: v, characters: b };
  }

  // ---- 已载入模板标记（供画布/设计器调用） --------------------------------
  function markClassicTemplateLoaded(specId) {
    if (!specId || !PS.CLASSIC_TEMPLATES || !PS.CLASSIC_TEMPLATES[specId]) return false;
    var isNew = !loadedClassic[specId];
    loadedClassic[specId] = true;
    if (isNew) saveState();
    return isNew;
  }

  function markVdpTemplateLoaded(templateId) {
    if (!templateId) return false;
    var isNew = !loadedVdp[templateId];
    loadedVdp[templateId] = true;
    lastLoadedVdp = templateId;
    saveState();
    return isNew;
  }

  function isClassicTemplateLoaded(specId) {
    return !!(specId && loadedClassic[specId]);
  }

  function getLastLoadedVdpTemplateId() {
    return lastLoadedVdp || '';
  }

  // ---- 持久化 -------------------------------------------------------------
  function saveState() {
    try {
      var state = {
        // ver 8：单人物模板模型；按画布分别记录真正载入过的模板，未载入不写缓存
        ver: 8,
        classic: {},
        vdp: {},
        vdpLast: lastLoadedVdp || '',
        characters: PS.BuiltinCharacterData && PS.BuiltinCharacterData.CHARACTERS,
      };
      Object.keys(loadedClassic).forEach(function (k) {
        if (!loadedClassic[k]) return;
        var tpl = PS.CLASSIC_TEMPLATES && PS.CLASSIC_TEMPLATES[k];
        if (tpl && typeof tpl.base64 === 'string' && tpl.base64) state.classic[k] = tpl.base64;
      });
      (PS.VDP_TEMPLATES || []).forEach(function (t) {
        if (t && loadedVdp[t.id] && typeof t.base64 === 'string' && t.base64) {
          state.vdp[t.id] = t.base64;
        }
      });
      if (!Object.keys(state.classic).length && !Object.keys(state.vdp).length) {
        root.localStorage.removeItem(STORAGE_KEY);
        return false;
      }
      root.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) { return false; }
  }

  function loadSaved() {
    try {
      var raw = root.localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      var st = JSON.parse(raw);
      // 先校验角色缓存：缺 characters、格式不对、旧版本写的（同一只 / 层型硬编码 (i%4)+1）
      // 都视为整份过期缓存丢弃，页面按未导入处理（不显示预览，等重新导入）
      if (st.ver !== 8) {
        try { root.localStorage.removeItem(STORAGE_KEY); } catch (e) {}
        return false;
      }
      var chars = st.characters;
      var charsOk = Array.isArray(chars) && chars.length > 0 && chars.every(function (c) {
        return c && Array.isArray(c.frames) && c.frames.length && c.frames.every(function (f) {
          return f && typeof f.px === 'string';
        });
      });
      if (charsOk && chars.length > 1 && chars[0].frames[0].px === chars[1].frames[0].px) charsOk = false;
      if (charsOk && chars.length > 4 && chars.every(function (c, i) {
        return c && c.clothesType === (i % 4) + 1;
      })) charsOk = false;
      if (!charsOk) {
        try { root.localStorage.removeItem(STORAGE_KEY); } catch (e) {}
        return false;
      }

      loadedClassic = {};
      loadedVdp = {};
      lastLoadedVdp = typeof st.vdpLast === 'string' ? st.vdpLast : '';

      Object.keys(st.classic || {}).forEach(function (k) {
        var b64 = st.classic[k];
        if (typeof b64 !== 'string' || !b64) return;
        var tpl = PS.CLASSIC_TEMPLATES && PS.CLASSIC_TEMPLATES[k];
        if (!tpl) return;
        tpl.base64 = b64;
        tpl._bytes = null;
        tpl.bytes = function () {
          if (!this._bytes) this._bytes = bytesFromBase64(this.base64);
          return this._bytes;
        };
        tpl.source = '已从本地恢复的 PS ROM 素材';
        loadedClassic[k] = true;
      });

      PS.VDP_TEMPLATES = [];
      PS.VDP_TEMPLATE_DATA = null;
      (PS.VDP_TEMPLATE_BASES || []).forEach(function (base) {
        var b64 = st.vdp && st.vdp[base.id];
        if (typeof b64 !== 'string' || !b64) return;
        var bytes = bytesFromBase64(b64);
        var tpl = {
          id: base.id, label: base.label, slug: base.slug,
          fileName: base.label,
          source: '已从本地恢复的 PS ROM 素材',
          width: bytes.length, base64: b64, _bytes: bytes,
        };
        tpl.bytes = function () {
          if (!this._bytes) this._bytes = bytesFromBase64(this.base64);
          return this._bytes;
        };
        PS.VDP_TEMPLATES.push(tpl);
        loadedVdp[base.id] = true;
      });
      if (lastLoadedVdp && !loadedVdp[lastLoadedVdp]) lastLoadedVdp = '';
      if (!Object.keys(loadedClassic).length && !Object.keys(loadedVdp).length) {
        try { root.localStorage.removeItem(STORAGE_KEY); } catch (e) {}
        return false;
      }
      if (PS.BuiltinCharacterData) {
        var bc2 = PS.BuiltinCharacterData;
        if (Array.isArray(bc2.CHARACTERS)) {
          bc2.CHARACTERS.length = 0;
          chars.forEach(function (c) { bc2.CHARACTERS.push(c); });
        } else {
          bc2.CHARACTERS = chars;
        }
        if (bc2.clearCache) bc2.clearCache();
      }
      if (root.document && root.document.body) root.document.body.classList.add('rom-loaded');
      var pb = root.document && root.document.getElementById('pickRomTplBtn');
      if (pb) pb.hidden = false;
      return true;
    } catch (e) { return false; }
  }

  function restoreDefault() {
    try { root.localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    loadedClassic = {};
    loadedVdp = {};
    lastLoadedVdp = '';
    root.location.reload();
  }

  // ---- UI 面板 ------------------------------------------------------------
  function showToast(msg, type) {
    var el = root.document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast' + (type ? ' ' + type : '');
    el.hidden = false;
    root.clearTimeout(showToast._t);
    showToast._t = root.setTimeout(function () { el.hidden = true; }, type === 'err' ? 5200 : 3200);
  }

  var currentResult = null;
  var classicSel = {};
  var vdpSel = {};
  var modal = null;

  // 经典画布用到的素材类型；自制人物（VDP）用到全部 8 类
  var CLASSIC_CATS = ['wallpaper', 'food', 'snack', 'accessory', 'clothes'];
  var VDP_CATS = ['character', 'clothes', 'food', 'snack', 'accessory', 'wallpaper', 'nav', 'icon'];

  function ensureModal() {
    if (modal) return modal;
    var doc = root.document;
    modal = doc.createElement('div');
    modal.className = 'rom-modal';
    modal.id = 'romImportModal';
    modal.hidden = true;
    modal.innerHTML =
      '<div class="rom-dialog" role="dialog" aria-modal="true" aria-label="挑模板">' +
        '<div class="rom-head">' +
          '<div><h2>挑模板 · 经典画布 / 自制人物</h2>' +
          '<div class="rom-sub" id="romInfo">导入 ROM 后已自动套用默认素材。下面可分别为「经典画布」和「自制人物」挑选要使用的 ROM 素材，点「应用所选模板」生效。</div></div>' +
          '<button class="rom-close" id="romClose" aria-label="关闭">×</button>' +
        '</div>' +
        '<div class="rom-body" id="romBody"></div>' +
        '<div class="rom-foot">' +
          '<div class="rom-foot-hint" id="romFootHint">两块可分别挑选，默认已各选一个最佳候选。</div>' +
          '<div class="rom-foot-btns">' +
            '<button class="btn ghost" id="romRestoreBtn">恢复默认模板</button>' +
            '<button class="btn primary" id="romApplyBtn">应用所选模板</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    doc.body.appendChild(modal);
    modal.querySelector('#romClose').addEventListener('click', closeDialog);
    modal.querySelector('#romRestoreBtn').addEventListener('click', function () {
      if (root.confirm('清除当前导入的 PS ROM 模板并恢复默认空白状态？')) restoreDefault();
    });
    modal.querySelector('#romApplyBtn').addEventListener('click', function () {
      if (!currentResult) return;
      var btn = this;
      btn.disabled = true;
      btn.textContent = '正在替换…';
      root.setTimeout(function () {
        try {
          var res = apply(currentResult, classicSel, vdpSel);
          closeDialog();
          var msg = 'PS ROM 模板已更新：' + res.classic + ' 类经典画布 / ' +
            res.vdp + ' 套自制人物模板（按所选人物自动匹配带衣服 / 不带衣服）/ ' + res.characters + ' 只角色';
          showToast(msg, 'ok');
        } catch (e) {
          btn.disabled = false;
          btn.textContent = '应用所选模板';
          showToast('替换失败：' + e.message, 'err');
        }
      }, 30);
    });
    return modal;
  }

  function openDialog(result) {
    var isNew = result !== currentResult;
    currentResult = result;
    if (isNew || !Object.keys(classicSel).length) classicSel = defaultSelection(result);
    if (isNew || !Object.keys(vdpSel).length) vdpSel = defaultSelection(result);
    ensureVdpCharacterSelection(result);
    var m = ensureModal();
    m.hidden = false;
    var info = result.info;
    m.querySelector('#romInfo').textContent =
      (info.isChipRom ? '芯片 ROM' : '主机 ROM') + ' · ' +
      (info.size / 1024 / 1024).toFixed(2) + ' MB · 解析出 ' +
      info.blocks + ' 个素材块' + (info.characters ? ' / ' + info.characters + ' 组角色动画' : '') +
      '。导入时已自动套用默认，下方可分别重挑。';
    var body = m.querySelector('#romBody');
    body.innerHTML = '';
    var catsById = {};
    result.categories.forEach(function (c) { catsById[c.id] = c; });

    function renderCat(cat, groupName, targetSel, limit, opts) {
      opts = opts || {};
      var items = opts.items || cat.items;
      var key = opts.key || cat.id;
      var sec = root.document.createElement('section');
      sec.className = 'rom-cat';
      var head = root.document.createElement('div');
      head.className = 'rom-cat-head';
      head.innerHTML = '<strong>' + (opts.label || cat.label) + '</strong><span>' +
        (opts.desc || cat.desc) + ' · <em>' + items.length + '</em> 个候选</span>';
      sec.appendChild(head);
      var grid = root.document.createElement('div');
      grid.className = 'rom-grid';
      if (!items.length) {
        grid.innerHTML = '<div class="rom-none">ROM 中未找到该尺寸素材（将保持当前素材）</div>';
      }
      function renderItem(item, idx) {
        var b = primaryBlock(item);
        var card = root.document.createElement('button');
        card.type = 'button';
        card.className = 'rom-item';
        if (cat.id === 'character') card.dataset.charId = String(item.id);
        card.title = groupName + ' · ' + (opts.label || cat.label) + ' · ' + (b.w + '×' + b.h) +
          (item.navPair ? ' · 上下一对' : (item.iconSet ? ' · 10 个图标一套' : (item.frames ? ' · ' + item.frames.length + ' 帧' : ''))) +
          (item.menuTheme != null ? ' · 菜单主题' + (item.menuTheme + 1) : '');
        var cv = renderItemCanvas(item, b);
        cv.className = 'rom-thumb';
        card.appendChild(cv);
        var tag = root.document.createElement('span');
        tag.className = 'rom-tag';
        tag.textContent = itemTag(b, item);
        card.appendChild(tag);
        card._romCat = cat.id;
        card._romKey = key;
        card._romItem = item;
        if (item === targetSel[key]) card.classList.add('selected');
        card.addEventListener('click', function () {
          grid.querySelectorAll('.rom-item').forEach(function (x) { x.classList.remove('selected'); });
          card.classList.add('selected');
          item._index = idx;
          targetSel[key] = item;
          // 导航栏与菜单图标按固件主题成对：选中带主题的导航栏自动切到同主题那套菜单图标
          var synced = false;
          if (cat.id === 'nav' && targetSel === vdpSel && item.menuTheme != null) {
            var iconItem = iconSetForTheme(catsById.icon, item.menuTheme);
            if (iconItem) {
              targetSel.icon = iconItem;
              body.querySelectorAll('.rom-item').forEach(function (el) {
                if (el._romCat === 'icon') el.classList.toggle('selected', el._romItem === iconItem);
              });
              synced = true;
            }
          }
          showToast('已为「' + groupName + ' · ' + (opts.label || cat.label) + '」选好素材' +
            (synced ? '，菜单图标同步切到主题' + (item.menuTheme + 1) : ''), 'ok');
        });
        grid.appendChild(card);
      }
      var startIdx = cat.items.indexOf(items[0]);
      if (startIdx < 0) startIdx = 0;
      items.slice(0, limit).forEach(function (it, k) { renderItem(it, startIdx + k); });
      if (items.length > limit) {
        var more = root.document.createElement('button');
        more.type = 'button';
        more.className = 'rom-more';
        more.textContent = '展开其余 ' + (items.length - limit) + ' 个候选';
        more.addEventListener('click', function () {
          more.parentNode.removeChild(more);
          for (var k = limit; k < items.length; k++) renderItem(items[k], startIdx + k);
        });
        grid.appendChild(more);
      }
      sec.appendChild(grid);
      return sec;
    }

    function renderGroup(title, desc, catIds, targetSel, limit) {
      var group = root.document.createElement('div');
      group.className = 'rom-group';
      var h = root.document.createElement('div');
      h.className = 'rom-group-head';
      h.innerHTML = '<strong>' + title + '</strong><span>' + desc + '</span>';
      group.appendChild(h);
      catIds.forEach(function (id) {
        var cat = catsById[id];
        if (!cat) return;
        if (cat.id === 'character' && targetSel === vdpSel) {
          // 单选人物：列表合并带衣服与不带衣服角色，选择后自动匹配对应骨架
          var merged = cat.items.filter(vdpCharacterCandidate);
          group.appendChild(renderCat(cat, title, targetSel, limit, {
            items: merged, key: 'character',
            label: '人物模板（自动匹配带衣服 / 不带衣服）',
            desc: '按所选角色自动匹配带衣服 / 不带衣服的完整模板',
          }));
          return;
        }
        group.appendChild(renderCat(cat, title, targetSel, limit));
      });
      body.appendChild(group);
    }
    renderGroup('经典画布', '5 类经典画布模板（壁纸 / 食物 / 零食 / 饰品 / 衣服）', CLASSIC_CATS, classicSel, 24);
    renderGroup('自制人物', '选择一个人物，按其是否带默认衣服自动生成带衣服或是不带衣服模板（与经典画布独立挑选）', VDP_CATS, vdpSel, 16);
    m.querySelector('#romFootHint').textContent =
      '经典画布与自制人物各自选择；自制人物选好人物即可自动匹配模板 · 点「应用所选模板」生效';
  }

  function closeDialog() {
    if (modal) modal.hidden = true;
  }

  var catModal = null;

  // 单个模块的重选入口：只展示某一类型的候选，点选后仅更新该模块的选块并重新替换。
  function openCategoryDialog(catId, scope) {
    if (!currentResult) {
      showToast('请重新导入该 PS ROM 后再选择模板', 'err');
      return;
    }
    var catsById = {};
    currentResult.categories.forEach(function (c) { catsById[c.id] = c; });
    var cat = catsById[catId];
    if (!cat) return;
    var targetSel = scope === 'classic' ? classicSel : vdpSel;
    var groupName = scope === 'classic' ? '经典画布' : '自制人物';
    var doc = root.document;

    if (!catModal) {
      catModal = doc.createElement('div');
      catModal.className = 'rom-modal';
      catModal.id = 'romCatModal';
      catModal.hidden = true;
      catModal.innerHTML =
        '<div class="rom-dialog rom-cat-dialog" role="dialog" aria-modal="true" aria-label="选择模板">' +
          '<div class="rom-head">' +
            '<div><h2 id="romCatTitle">选择模板</h2>' +
            '<div class="rom-sub" id="romCatSub"></div></div>' +
            '<button class="rom-close" id="romCatClose" aria-label="关闭">×</button>' +
          '</div>' +
          '<div class="rom-body" id="romCatBody"></div>' +
        '</div>';
      doc.body.appendChild(catModal);
      catModal.querySelector('#romCatClose').addEventListener('click', function () { catModal.hidden = true; });
    }
    var m = catModal;
    m.hidden = false;
    m.querySelector('#romCatTitle').textContent = '选择模板 · ' + groupName + ' · ' + cat.label;
    m.querySelector('#romCatSub').textContent = cat.desc + ' · ' + cat.items.length + ' 个候选 · 点缩略图即刻替换该模块';
    var body = m.querySelector('#romCatBody');
    body.innerHTML = '';

    // 人物且属于自制人物：合并为一个列表，选择人物后按是否带默认衣服自动生成对应模板
    var parts = [];
    if (cat.id === 'character' && scope !== 'classic') {
      parts.push({
        key: 'character', items: cat.items.filter(vdpCharacterCandidate),
        label: '人物模板', desc: '按所选人物自动匹配带衣服 / 不带衣服模板',
      });
    } else {
      parts.push({ key: cat.id, items: cat.items, label: cat.label, desc: cat.desc });
    }

    var LIMIT = 24;
    parts.forEach(function (part) {
      var wrap = doc.createElement('section');
      wrap.className = 'rom-cat';
      if (parts.length > 1 || (cat.id === 'character' && scope !== 'classic')) {
        var head = doc.createElement('div');
        head.className = 'rom-cat-head';
        head.innerHTML = '<strong>' + part.label + '</strong><span>' + part.desc +
          ' · <em>' + part.items.length + '</em> 个候选</span>';
        wrap.appendChild(head);
      }
      var grid = doc.createElement('div');
      grid.className = 'rom-grid';
      wrap.appendChild(grid);
      body.appendChild(wrap);
      var current = targetSel[part.key];
      function renderItem(item, idx) {
        var b = primaryBlock(item);
        var card = doc.createElement('button');
        card.type = 'button';
        card.className = 'rom-item';
        if (cat.id === 'character') card.dataset.charId = String(item.id);
        card.title = '选择 ' + part.label + ' · ' + (b.w + '×' + b.h) +
          (item.navPair ? ' · 上下一对' : (item.iconSet ? ' · 10 个图标一套' : (item.frames ? ' · ' + item.frames.length + ' 帧' : '')));
        var cv = renderItemCanvas(item, b);
        cv.className = 'rom-thumb';
        card.appendChild(cv);
        var tag = doc.createElement('span');
        tag.className = 'rom-tag';
        tag.textContent = (b.w + '×' + b.h) + (item.navPair ? ' · 上下' : (item.iconSet ? ' ·10 图标' : (item.frames ? ' ·15f' : ''))) +
          (item.menuTheme != null ? ' · 主题' + (item.menuTheme + 1) : '');
        card.appendChild(tag);
        if (item === current) card.classList.add('selected');
        card.addEventListener('click', function () {
          grid.querySelectorAll('.rom-item').forEach(function (x) { x.classList.remove('selected'); });
          card.classList.add('selected');
          item._index = idx;
          targetSel[part.key] = item;
          // 导航栏与菜单图标按固件主题成对：选中带主题的导航栏自动切到同主题那套菜单图标
          var synced = false;
          if (cat.id === 'nav' && scope !== 'classic' && item.menuTheme != null) {
            var iconItem = iconSetForTheme(catsById.icon, item.menuTheme);
            if (iconItem) {
              targetSel.icon = iconItem;
              synced = true;
            }
          }
          try {
            apply(currentResult, classicSel, vdpSel);
            catModal.hidden = true;
            if (cat.id === 'character' && scope !== 'classic') {
              var tpl = PS.VDP_TEMPLATES && PS.VDP_TEMPLATES[0];
              var ds = (PS.VdpDesigner && PS.VdpDesigner._state) ? PS.VdpDesigner._state() : null;
              if (tpl && PS.VdpDesigner && PS.VdpDesigner.loadDefaultTemplate && (!ds || !ds.loaded)) {
                PS.VdpDesigner.loadDefaultTemplate(tpl.id, { silent: false });
              }
              showToast('已按所选人物加载' +
                (tpl && tpl.label ? '「' + tpl.label + '」模板' : '模板'), 'ok');
            } else {
              showToast('已替换「' + groupName + ' · ' + part.label + '」模板' +
                (synced ? '，菜单图标同步切到主题' + (item.menuTheme + 1) : ''), 'ok');
            }
          } catch (e) {
            showToast('替换失败：' + e.message, 'err');
          }
        });
        grid.appendChild(card);
      }
      var startIdx = cat.items.indexOf(part.items[0]);
      if (startIdx < 0) startIdx = 0;
      part.items.slice(0, LIMIT).forEach(function (it, k) { renderItem(it, startIdx + k); });
      if (part.items.length > LIMIT) {
        var more = doc.createElement('button');
        more.type = 'button';
        more.className = 'rom-more';
        more.textContent = '展开其余 ' + (part.items.length - LIMIT) + ' 个候选';
        more.addEventListener('click', function () {
          more.parentNode.removeChild(more);
          for (var k = LIMIT; k < part.items.length; k++) renderItem(part.items[k], startIdx + k);
        });
        grid.appendChild(more);
      }
      if (!part.items.length) {
        grid.innerHTML = '<div class="rom-none">ROM 中未找到该尺寸素材（将保持当前素材）</div>';
      }
    });
  }

  function bindUI() {
    var doc = root.document;
    var btn = doc.getElementById('importRomBtn');
    var input = doc.getElementById('romFileInput');
    if (!btn || !input) return;
    var pickBtn = doc.getElementById('pickRomTplBtn');
    btn.addEventListener('click', function () { input.click(); });
    if (pickBtn) {
      pickBtn.addEventListener('click', function () {
        if (currentResult) openDialog(currentResult);
        else showToast('请先导入一份 PS ROM，再挑选模板', 'err');
      });
    }
    input.addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      var hint = doc.getElementById('statusMsg');
      if (hint) hint.textContent = '正在解析 ROM: ' + file.name + ' …';
      file.arrayBuffer().then(function (buf) {
        var result = scan(new Uint8Array(buf));
        if (!result.info.blocks) throw new Error('未识别到可用素材，请确认是 P\'s 主机素材文件');
        currentResult = result;
        var res = applyAuto(result);
        doc.body.classList.add('rom-loaded');
        if (pickBtn) pickBtn.hidden = false;
        var msg = '已自动套用 PS ROM 模板：' + res.classic + ' 类经典画布 / ' +
          res.vdp + ' 套自制人物模板（按所选人物自动匹配带衣服 / 不带衣服）/ ' + res.characters + ' 只角色';
        showToast(msg, 'ok');
        if (hint) hint.textContent = msg;
      }).catch(function (err) {
        showToast('PS ROM 解析失败：' + err.message, 'err');
        if (hint) hint.textContent = '就绪';
      });
    });
  }

  PS.RomImporter = {
    scan: scan,
    parseBlockAt: parseBlockAt,
    renderBlockCanvas: renderBlockCanvas,
    defaultSelection: defaultSelection,
    apply: apply,
    applyAuto: applyAuto,
    NO_CLOTHES_HIDDEN_IDS: NO_CLOTHES_HIDDEN_IDS,
    NO_CLOTHES_DEFAULT_ID: NO_CLOTHES_DEFAULT_ID,
    isNoClothesHiddenId: isNoClothesHiddenId,
    openDialog: openDialog,
    openCategoryDialog: openCategoryDialog,
    hasVdpCharacterPicker: function () {
      if (!currentResult) return false;
      var cat = null;
      (currentResult.categories || []).forEach(function (c) {
        if (!cat && c && c.id === 'character') cat = c;
      });
      return !!(cat && (cat.items || []).some(vdpCharacterCandidate));
    },
    openVdpCharacterPicker: function () { openCategoryDialog('character', 'vdp'); },
    bindUI: bindUI,
    loadSaved: loadSaved,
    saveState: saveState,
    restoreDefault: restoreDefault,
    markClassicTemplateLoaded: markClassicTemplateLoaded,
    markVdpTemplateLoaded: markVdpTemplateLoaded,
    isClassicTemplateLoaded: isClassicTemplateLoaded,
    getLastLoadedVdpTemplateId: getLastLoadedVdpTemplateId,
    hasSaved: function () {
      try { return !!root.localStorage.getItem(STORAGE_KEY); } catch (e) { return false; }
    },
  };

  if (root.document) {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', function () { bindUI(); });
    } else {
      bindUI();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
