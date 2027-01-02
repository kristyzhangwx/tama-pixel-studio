// persona-character-anim.js — 自制人物动画预览的纯数据与像素合成模块。
//
// 数据来源：corep4x-tama 固件动画表（4 字节定长记录 [frame, flags, x, y]）。
// 设计器只读当前可编辑块（block.pixels / block.pal565），按固件规则先画角色根帧，
// 再按帧号叠加服装 A/B 槽位；不修改任何待导出的 VDP 数据。
//
// 槽位约定（根记录 0..21）：
//   0..12  角色帧（帧 1 对真实 VDP 卡为空槽，不参与默认循环）
//   13..14 成人立绘（44×52，DRESS ME UP 眨眼帧）
//   15..19 服装 A 1..5（30×12）
//   20..21 服装 B 1..2（44×16）
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    root.PS = root.PS || {};
    root.PS.VdpCharacterAnim = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const STAGE_W = 128;
  const STAGE_H = 88; // 兼容 44×52 成人立绘；128×72 壁纸贴顶并在底部延展
  const BASE_STEP_MS = 500;
  const BG_RGB = [32, 34, 44];

  // 合成动画：轮播当前套 5 个基础服装帧（部件 1–5，帧 0/2/6/8/9）。
  // 经典画布服饰预览与自制人物工作区共用，不来自固件动画表。
  const BASE_ANIM = {
    id: 'clothes5',
    label: '5 基础帧（部件 1–5）',
    hint: '轮播当前套的 5 个基础服装帧',
    steps: [
      [0x00, 0x00, 0x40, 0x32],
      [0x02, 0x00, 0x40, 0x32],
      [0x06, 0x00, 0x40, 0x32],
      [0x08, 0x00, 0x40, 0x32],
      [0x09, 0x00, 0x40, 0x32],
    ],
  };

  // 固件动画表（0x254c21c / 0x254c17c / 0x254c160 / 0x254c35c），末尾 0xFF 已省略。
  const ANIMATIONS = [
    {
      id: 'idle',
      label: '房间待机/走动',
      table: '0x254c21c',
      hint: '成人房间主循环',
      steps: [
        [0x00, 0x00, 0x40, 0x32], [0x00, 0x00, 0x40, 0x32], [0x00, 0x00, 0x40, 0x33],
        [0x00, 0x00, 0x30, 0x32], [0x00, 0x00, 0x20, 0x32], [0x00, 0x00, 0x20, 0x33],
        [0x00, 0x00, 0x1f, 0x32], [0x00, 0x00, 0x10, 0x32], [0x00, 0x00, 0x10, 0x33],
        [0x00, 0x00, 0x10, 0x32], [0x00, 0x10, 0x10, 0x32], [0x00, 0x10, 0x20, 0x32],
        [0x08, 0x10, 0x30, 0x32], [0x02, 0x10, 0x40, 0x1c], [0x08, 0x10, 0x50, 0x32],
        [0x00, 0x10, 0x50, 0x32], [0x00, 0x10, 0x50, 0x33], [0x00, 0x00, 0x60, 0x32],
        [0x00, 0x00, 0x60, 0x33], [0x00, 0x00, 0x60, 0x32], [0x00, 0x00, 0x50, 0x32],
        [0x00, 0x00, 0x50, 0x33],
      ],
    },
    {
      id: 'dress',
      label: '成人立绘眨眼',
      table: '0x254c17c',
      hint: 'DRESS ME UP（帧 13/14）',
      steps: [
        [0x0d, 0x00, 0x62, 0x36], [0x0d, 0x00, 0x62, 0x36], [0x0d, 0x00, 0x62, 0x36],
        [0x0e, 0x00, 0x62, 0x36], [0x0d, 0x00, 0x62, 0x35], [0x0e, 0x00, 0x62, 0x36],
        [0x0d, 0x00, 0x62, 0x35], [0x0e, 0x00, 0x62, 0x36], [0x0d, 0x00, 0x62, 0x35],
        [0x0e, 0x00, 0x62, 0x36],
      ],
    },
    {
      id: 'event',
      label: '事件站位',
      table: '0x254c160',
      hint: '小气泡/叫名字事件（状态 1..3）',
      steps: [
        [0x00, 0x00, 0x5f, 0x32], [0x00, 0x00, 0x5f, 0x32], [0x02, 0x00, 0x5f, 0x32],
        [0x02, 0x00, 0x5f, 0x32], [0x02, 0x00, 0x5e, 0x32], [0x02, 0x00, 0x5e, 0x32],
      ],
    },
    {
      id: 'walk',
      label: '左右走动',
      table: '0x254c35c',
      hint: '房间内左右移动',
      steps: [
        [0x02, 0x00, 0x40, 0x32], [0x02, 0x10, 0x32, 0x32], [0x02, 0x00, 0x24, 0x32],
        [0x02, 0x10, 0x24, 0x32], [0x02, 0x00, 0x32, 0x32], [0x02, 0x10, 0x40, 0x32],
        [0x02, 0x00, 0x4e, 0x32], [0x02, 0x10, 0x5e, 0x32], [0x02, 0x00, 0x5c, 0x32],
        [0x02, 0x10, 0x4e, 0x32],
      ],
    },
  ];

  // 角色帧 -> 服装部件号（0 表示该帧不叠服装）。
  const CLOTHES_PIECE_BY_FRAME = [
    1, 1, 2, 1, 2, 2, 3, 3, 4, 5, 2, 0, 3, 6, 7,
  ];
  // 服装部件号 -> 根槽号。
  const CLOTHES_SLOT_BY_PIECE = [0, 15, 16, 17, 18, 19, 20, 21];
  // 服装部件号 -> 相对角色锚点（中心）的偏移 [x, y]（固件表 0x2537d98）。
  // 查表索引 = 7*(层型 - 1) + 部件号 - 1；层型 0 不叠衣服。
  // 组 0（层型 1）与组 3（层型 4）相同；组 1/2（层型 2/3）的 A 类偏移有 -1/-2 微调。
  const CLOTHES_OFFSETS_BY_TYPE = [
    null,
    [null, [0, 12], [0, 12], [0, 12], [0, 12], [0, 12], [0, 18], [0, 18]],
    [null, [0, 10], [0, 9], [0, 10], [0, 9], [0, 10], [0, 14], [0, 14]],
    [null, [0, 10], [0, 10], [0, 10], [0, 10], [0, 10], [0, 14], [0, 14]],
    [null, [0, 12], [0, 12], [0, 12], [0, 12], [0, 12], [0, 18], [0, 18]],
  ];
  const CLOTHES_OFFSETS = CLOTHES_OFFSETS_BY_TYPE[1];
  // 饰品（30×20 基础帧）相对角色锚点的兜底偏移 [x, y]：
  // 固件 0x240d1a2（读 [0x1303] 饰品槽）在饰品资源记录 [0x4e]==0x81 时，使用资源自带坐标表
  // （记录前缀 0x102 起 4 组 × 14 帧，每帧 2 字节 x/y，各减 0x40/0x32 得相对角色锚点的偏移，
  // 组索引 = 层型-1，帧索引 = 当前角色帧）；hat/glasses 等每个饰品各带自己的精确坐标。
  // 仅当饰品文档没有坐标表（手绘/旧文档）时回退到此默认值。
  const ACCESSORY_OFFSET = [0, -8];
  const ACCESSORY_OFFSET_GROUPS = 4;
  const ACCESSORY_OFFSET_FRAMES = 14;
  // 固件 0x2537090：按角色帧号（>11 先减 1）选配饰块 1..4（3 小 + 1 大）。
  // 帧 0–5/10 用小帧1；6–9 用小帧2；11（原帧12）用小帧3；12/13（原帧13/14）用大帧。
  // 原帧 11（躺倒帧）在固件 0x240d1a2 中直接跳过配饰叠加。
  const ACCESSORY_BLOCK_BY_FRAME = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 2, 3, 3];

  let _builtinData;
  function getBuiltinData() {
    if (_builtinData !== undefined) return _builtinData;
    _builtinData = null;
    try {
      if (typeof module === 'object' && module.exports && typeof require === 'function') {
        _builtinData = require('./persona-builtin-character-data.js');
      }
    } catch (e) { /* browser 无 require */ }
    if (!_builtinData) {
      const g = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
      if (g && g.PS && g.PS.BuiltinCharacterData) _builtinData = g.PS.BuiltinCharacterData;
    }
    return _builtinData;
  }

  // 0..9 为婴儿/青春期/思春期幼年角色；其余 clothesType===0 亦不叠衣，均不可换装（网格置灰）。
  const MIN_DRESSABLE_CHAR_ID = 10;
  function getBuiltinCharacterList() {
    const data = getBuiltinData();
    return data && data.CHARACTERS ? data.CHARACTERS : [];
  }
  function canDressCharacter(ch) {
    return !!(ch && ch.id >= MIN_DRESSABLE_CHAR_ID && ch.clothesType > 0);
  }

  function getBuiltinCharacter(id) {
    const data = getBuiltinData();
    return data && typeof data.getCharacter === 'function' ? data.getCharacter(id) : null;
  }

  function getBuiltinCharacterBlocks(id) {
    const data = getBuiltinData();
    return data && typeof data.getCharacterBlocks === 'function' ? data.getCharacterBlocks(id) : null;
  }

  // 角色自带的默认衣服（PS ROM 内置服装指针组的 7 块：5 小 A + 2 大 B）；没有则 null。
  function getBuiltinClothesBlocks(id) {
    const data = getBuiltinData();
    return data && typeof data.getCharacterClothesBlocks === 'function'
      ? data.getCharacterClothesBlocks(id) : null;
  }

  // 角色是否「带衣服」：
  //   PS ROM 角色看有没有默认衣服（元数据默认服装组号 > 0，clothesGroup 字段）；
  //   内置 AI 角色没有 clothesGroup 字段，仍按层型 > 0 判定（衣服画在模板服装槽里）。
  function characterHasOwnClothes(ch) {
    if (!ch) return false;
    if (ch.clothesGroup !== undefined) {
      return Array.isArray(ch.clothesFrames) && ch.clothesFrames.length === 7;
    }
    return ch.clothesType > 0;
  }

  function getClothesOffset(clothesType, piece) {
    const group = CLOTHES_OFFSETS_BY_TYPE[clothesType] || CLOTHES_OFFSETS_BY_TYPE[1];
    return (group && group[piece]) || [0, 0];
  }

  function v565ToRgb(v) {
    const r = v & 31, g = (v >> 5) & 63, b = (v >> 11) & 31;
    return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
  }

  function getAnimation(id) {
    if (id === BASE_ANIM.id) return BASE_ANIM;
    for (let i = 0; i < ANIMATIONS.length; i++) {
      if (ANIMATIONS[i].id === id) return ANIMATIONS[i];
    }
    return ANIMATIONS[0];
  }

  function getStepRecord(animation, step) {
    if (!animation || !animation.steps || !animation.steps.length) return null;
    let n = step | 0;
    n %= animation.steps.length;
    if (n < 0) n += animation.steps.length;
    return animation.steps[n];
  }

  function getClothesLabel(piece) {
    if (piece >= 1 && piece <= 5) return '服装 A' + piece;
    if (piece >= 6 && piece <= 7) return '服装 B' + (piece - 5);
    return '';
  }

  function getClothesSlot(piece) {
    if (piece >= 1 && piece <= 7) return CLOTHES_SLOT_BY_PIECE[piece];
    return 0;
  }

  function buildSlotMap(blocks) {
    const map = new Map();
    if (!blocks) return map;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (!b || typeof b._slotIndex !== 'number' || b._slotIndex < 0) continue;
      if (!map.has(b._slotIndex)) map.set(b._slotIndex, b);
    }
    return map;
  }

  function hasClothes(blocks) {
    if (!blocks) return false;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b && typeof b._slotIndex === 'number' && b._slotIndex >= 15 && b._slotIndex <= 21) return true;
    }
    return false;
  }

  function putPixel(data, stageW, stageH, x, y, rgb) {
    if (x < 0 || y < 0 || x >= stageW || y >= stageH) return;
    const o = (y * stageW + x) * 4;
    data[o] = rgb[0];
    data[o + 1] = rgb[1];
    data[o + 2] = rgb[2];
    data[o + 3] = 255;
  }

  function drawBlockRaw(data, stageW, stageH, block, dstX, dstY) {
    if (!block || !block.pixels) return;
    const w = block.w | 0, h = block.h | 0;
    if (w <= 0 || h <= 0) return;
    const pal = block.pal565 || [];
    const px = block.pixels;
    for (let sy = 0; sy < h; sy++) {
      const dy = dstY + sy;
      if (dy < 0 || dy >= stageH) continue;
      for (let sx = 0; sx < w; sx++) {
        const dx = dstX + sx;
        if (dx < 0 || dx >= stageW) continue;
        const idx = px[sy * w + sx] | 0;
        if (!idx) continue;
        putPixel(data, stageW, stageH, dx, dy, v565ToRgb(pal[idx] || 0));
      }
    }
  }

  function drawBlockCentered(data, stageW, stageH, block, cx, cy, flags) {
    if (!block || !block.pixels) return;
    const w = block.w | 0, h = block.h | 0;
    if (w <= 0 || h <= 0) return;
    const x0 = Math.round(cx - w / 2);
    const y0 = Math.round(cy - h / 2);
    const flipH = !!(flags & 0x10);
    const flipV = !!(flags & 0x20);
    const pal = block.pal565 || [];
    const px = block.pixels;
    for (let sy = 0; sy < h; sy++) {
      const srcY = flipV ? (h - 1 - sy) : sy;
      const dy = y0 + sy;
      if (dy < 0 || dy >= stageH) continue;
      for (let sx = 0; sx < w; sx++) {
        const srcX = flipH ? (w - 1 - sx) : sx;
        const dx = x0 + sx;
        if (dx < 0 || dx >= stageW) continue;
        const idx = px[srcY * w + srcX] | 0;
        if (!idx) continue;
        putPixel(data, stageW, stageH, dx, dy, v565ToRgb(pal[idx] || 0));
      }
    }
  }

  function fillBackground(data, width, height, background) {
    const bg = background || BG_RGB;
    for (let i = 0; i < width * height; i++) {
      const o = i * 4;
      data[o] = bg[0];
      data[o + 1] = bg[1];
      data[o + 2] = bg[2];
      data[o + 3] = 255;
    }
  }

  // 128×72 壁纸贴顶绘制；舞台更高时用壁纸最后一行延展底部，避免出现断层。
  function drawWallpaper(data, stageW, stageH, wall) {
    if (!wall || !wall.pixels) return;
    const w = wall.w | 0, h = wall.h | 0;
    if (w <= 0 || h <= 0) return;
    const copyW = Math.min(w, stageW);
    const copyH = Math.min(h, stageH);
    drawBlockRaw(data, stageW, stageH, wall, 0, 0);
    if (copyW === stageW && copyH < stageH) {
      for (let y = copyH; y < stageH; y++) {
        const srcRow = (copyH - 1) * stageW * 4;
        const dstRow = y * stageW * 4;
        for (let x = 0; x < stageW * 4; x++) data[dstRow + x] = data[srcRow + x];
      }
    }
  }

  function composeFrame(options) {
    const opts = options || {};
    const width = opts.width || STAGE_W;
    const height = opts.height || STAGE_H;
    const animation = opts.animation || getAnimation(opts.animId);
    const stepNo = ((opts.step | 0) % animation.steps.length + animation.steps.length) % animation.steps.length;
    const record = animation.steps[stepNo];
    const frame = record[0] & 0xff;
    const flags = record[1] & 0xff;
    const cx = record[2] & 0xff;
    const cy = record[3] & 0xff;
    const data = new Uint8ClampedArray(width * height * 4);
    fillBackground(data, width, height, opts.background || BG_RGB);

    if (opts.wall) drawWallpaper(data, width, height, opts.wall);

    const templateSlots = buildSlotMap(opts.blocks);
    let builtinCharacter = null;
    let bodySlots = templateSlots;
    let clothesType = 1;
    if (opts.builtinId !== undefined && opts.builtinId !== null) {
      builtinCharacter = getBuiltinCharacter(opts.builtinId);
      bodySlots = buildSlotMap(getBuiltinCharacterBlocks(opts.builtinId) || []);
      if (builtinCharacter) clothesType = builtinCharacter.clothesType;
    }
    if (typeof opts.clothesType === 'number') clothesType = opts.clothesType;
    const noClothesByType = clothesType === 0;
    const bodyBlock = bodySlots.get(frame) || null;
    if (bodyBlock) drawBlockCentered(data, width, height, bodyBlock, cx, cy, flags);

    const piece = CLOTHES_PIECE_BY_FRAME[frame] || 0;
    const clothesSlot = getClothesSlot(piece);
    let clothesBlock = null;
    let clothesOffset = null;
    let missingClothes = false;
    if (opts.showClothes && piece > 0 && !noClothesByType) {
      // 服装块优先级：显式传入的 clothesBlocks（按所选角色配好的 7 块）→
      // 模板自己的服装槽 15..21（带衣服模板 / 经典画板编辑的服装）→
      // 内置角色自带的默认衣服（PS ROM 默认服装指针组，模板槽为空时兜底）。
      const override = Array.isArray(opts.clothesBlocks) ? opts.clothesBlocks : null;
      const groupBlock = override && override[piece - 1] && override[piece - 1].pixels
        ? override[piece - 1] : null;
      let ownBlock = null;
      if (builtinCharacter && !groupBlock && !templateSlots.get(clothesSlot)) {
        const own = getBuiltinClothesBlocks(builtinCharacter.id);
        ownBlock = own && own[piece - 1] && own[piece - 1].pixels ? own[piece - 1] : null;
      }
      clothesBlock = groupBlock || templateSlots.get(clothesSlot) || ownBlock || null;
      if (clothesBlock) {
        const off = getClothesOffset(clothesType, piece);
        let ox = off[0], oy = off[1];
        // 固件 0x240d3fc：先按 0x10/0x20 翻转偏移符号，再按 0x40 交换 x/y
        if (flags & 0x10) ox = -ox;
        if (flags & 0x20) oy = -oy;
        if (flags & 0x40) { const t = ox; ox = oy; oy = t; }
        clothesOffset = [ox, oy];
        drawBlockCentered(data, width, height, clothesBlock, cx + ox, cy + oy, flags);
      } else {
        missingClothes = true;
      }
    }

    // 饰品叠在最上层（服装之后绘制），避免被衣服遮住。
    // 固件 0x240d1a2：层型 0 不叠饰品；躺倒帧 11 跳过；
    // 其余按调整后的帧号查 0x2537090 选择配饰 3 小帧之一 / 配饰大帧（帧 13/14）。
    let accessoryBlock = null;
    let accessoryOffset = null;
    let accessoryOffsetFromTable = false;
    let accessoryIsBig = false;
    let accessoryBlockIndex = -1;
    let accessoryFrameIndex = frame > 11 ? frame - 1 : frame;
    accessoryFrameIndex = Math.max(0, Math.min(ACCESSORY_OFFSET_FRAMES - 1, accessoryFrameIndex));
    const accessoryAllowed = clothesType !== 0 && frame !== 11;
    let chosenAccessory = null;
    if (accessoryAllowed) {
      const accList = Array.isArray(opts.accessoryBlocks) ? opts.accessoryBlocks : null;
      if (accList && accList.length) {
        accessoryBlockIndex = ACCESSORY_BLOCK_BY_FRAME[accessoryFrameIndex] || 0;
        chosenAccessory = accList[accessoryBlockIndex] || accList[0] || null;
      } else {
        const bigAccessoryFrame = (frame >= 13) ||
          !!(bodyBlock && (bodyBlock.w >= 40 || bodyBlock.h >= 40));
        chosenAccessory = bigAccessoryFrame && opts.accessoryBigBlock && opts.accessoryBigBlock.pixels
          ? opts.accessoryBigBlock
          : opts.accessoryBlock;
      }
    }
    if (chosenAccessory && chosenAccessory.pixels) {
      accessoryBlock = chosenAccessory;
      accessoryIsBig = accessoryBlockIndex === 3 || accessoryBlock === opts.accessoryBigBlock;
      let ox = 0, oy = 0, fromTable = false;
      const accTable = opts.accessoryOffsets;
      if (accTable && accTable.length) {
        const gi = Math.max(0, Math.min(accTable.length - 1, (clothesType | 0) - 1));
        // 固件 0x240d3dc：帧号 >11 时减 1（如 13→12、14→13）再查坐标表
        const fi = accessoryFrameIndex;
        const pair = accTable[gi] && accTable[gi][fi];
        if (pair && pair.length >= 2) { ox = pair[0]; oy = pair[1]; fromTable = true; }
      }
      if (!fromTable) {
        const off = opts.accessoryOffset || ACCESSORY_OFFSET;
        ox = off[0]; oy = off[1];
      }
      accessoryOffsetFromTable = fromTable;
      // 固件顺序：翻转取反在前，0x40 交换在后
      if (flags & 0x10) ox = -ox;
      if (flags & 0x20) oy = -oy;
      if (flags & 0x40) { const t = ox; ox = oy; oy = t; }
      accessoryOffset = [ox, oy];
      drawBlockCentered(data, width, height, accessoryBlock, cx + ox, cy + oy, flags);
    }

    return {
      data: data,
      width: width,
      height: height,
      animationId: animation.id,
      step: stepNo,
      totalSteps: animation.steps.length,
      frame: frame,
      flags: flags,
      x: cx,
      y: cy,
      bodyBlock: bodyBlock,
      missingFrame: bodyBlock ? 0 : frame,
      piece: piece,
      clothesSlot: clothesSlot,
      clothesBlock: clothesBlock,
      clothesOffset: clothesOffset,
      missingClothes: missingClothes,
      clothesType: clothesType,
      noClothesByType: noClothesByType,
      accessoryBlock: accessoryBlock,
      accessoryBlockIndex: accessoryBlockIndex,
      accessoryBigBlock: accessoryIsBig,
      accessoryOffset: accessoryOffset,
      accessoryOffsetFromTable: accessoryOffsetFromTable,
      builtinCharacter: builtinCharacter,
    };
  }

  return {
    STAGE_W: STAGE_W,
    STAGE_H: STAGE_H,
    BASE_STEP_MS: BASE_STEP_MS,
    BG_RGB: BG_RGB,
    BASE_ANIM: BASE_ANIM,
    ANIMATIONS: ANIMATIONS,
    CLOTHES_PIECE_BY_FRAME: CLOTHES_PIECE_BY_FRAME,
    CLOTHES_SLOT_BY_PIECE: CLOTHES_SLOT_BY_PIECE,
    CLOTHES_OFFSETS: CLOTHES_OFFSETS,
    CLOTHES_OFFSETS_BY_TYPE: CLOTHES_OFFSETS_BY_TYPE,
    ACCESSORY_OFFSET: ACCESSORY_OFFSET,
    ACCESSORY_OFFSET_GROUPS: ACCESSORY_OFFSET_GROUPS,
    ACCESSORY_OFFSET_FRAMES: ACCESSORY_OFFSET_FRAMES,
    getAnimation: getAnimation,
    getStepRecord: getStepRecord,
    getClothesLabel: getClothesLabel,
    getClothesSlot: getClothesSlot,
    getClothesOffset: getClothesOffset,
    hasClothes: hasClothes,
    getBuiltinCharacterList: getBuiltinCharacterList,
    canDressCharacter: canDressCharacter,
    getBuiltinCharacter: getBuiltinCharacter,
    getBuiltinCharacterBlocks: getBuiltinCharacterBlocks,
    getBuiltinClothesBlocks: getBuiltinClothesBlocks,
    characterHasOwnClothes: characterHasOwnClothes,
    v565ToRgb: v565ToRgb,
    composeFrame: composeFrame,
  };
});
