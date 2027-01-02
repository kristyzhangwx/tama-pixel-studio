// persona-designer.js — 「自制人物」工作区（PS ROM 人物模板：按所选人物自动匹配带衣服 / 不带衣服骨架）。
//
// 只开放固定 9 项可改素材：
//   1 人物（角色帧 + 成人立绘 + 服装帧；角色帧与服装帧放在一起）
//   2 食物（3 帧 24×24）
//   3 零食（3 帧 24×24）
//   4 玩具（类别 6 特殊图组/おもちゃ 动画帧，尺寸随卡）
//   5 饰品（类别 8 独立配饰组：3 小 + 1 大；不是人物帧里的服装）
//   6 壁纸（仅类别 13 房间壁纸 128×72；类别 10 小游戏内嵌 128×72 是游戏背景，不算壁纸）
//   7 导航栏背景（顶部 / 底部 128×28）
//   8 按钮图标（10 个 24×28 菜单图标）
//   9 下载图标（前导记录 extra#1 的 24×24 图标；安装/下载动画中从天而降的一排图案）
//
// 骨架：不再内置模板；导入 PS ROM 后自动载入带衣服模板（可切换不带衣服），也可导入任意
// P's VDP JPG 替换骨架；档案结构由 persona-archive.js 解析。只写回 9 项里改过的块，
// 其余模板槽位原样保留；打包前限制「饰品」至少绘制 / 修改 1 个素材（无饰品槽位跳过）；
// 导出经 persona-rle.js 回脚本 + persona-format.js 重建 TAMAGO 记录，并重新合成
// 128×72 Part A 预览 JPEG（壁纸 + 人物第一帧）。
(function (PS) {
  'use strict';

  const $ = (id) => document.getElementById(id);

  // 「导入 VDP」仅在 ?debug 时显示（与经典画板「导入资源 JPG」一致）。
  function isDebug() {
    try {
      const p = new URLSearchParams(window.location.search);
      return p.has('debug') && p.get('debug') !== '0' && p.get('debug') !== 'false';
    } catch (_) { return false; }
  }
  const MAX_RECORD = 0x8000; // 安装槽位 32KB（脚本必须塞进 0x8000 - scriptOffset - 2）
  const BG_RGB = [255, 255, 255];
  // 自制卡内部编号固定格式（工具自定义约定，固件不校验）：
  //   idn_<1位自制类别码><6位数字>_01   例：idn_O179887_01
  //   O=虚拟人物（od 压缩），G=食物(gh) Y=零食(oy) A=饰品(ac) S=玩具(as) F=服装(fk) B=壁纸(bg)
  // 前缀 idn_O 与后缀 _01 固定，中间 6 位自动生成（取 Date.now() 时间戳前 6 位，每次新建都不同，无需用户填写）。
  const SELF_ID_PREFIX = 'idn_O';
  const SELF_ID_SUFFIX = '_01';
  const SELF_ID_LEN = 6;
  const SELF_ID_LAST_KEY = 'tps_self_id_last';
  let selfIdLastMem = -1;
  function parseSelfIdDigits(id) {
    const m = /^idn_O(\d{6})_01$/.exec(String(id || ''));
    return m ? m[1] : '';
  }
  function composeSelfId(digits) {
    return SELF_ID_PREFIX + String(digits + '').padStart(SELF_ID_LEN, '0').slice(0, SELF_ID_LEN) + SELF_ID_SUFFIX;
  }
  // 时间戳前 6 位（Date.now() 毫秒串的前 6 位）；同一时间窗内连续生成时自动顺延 +1，保证每次都不一样
  function nextSelfIdDigits() {
    const base = Number(String(Date.now()).slice(0, SELF_ID_LEN)) || 100000;
    let last = selfIdLastMem;
    try {
      const raw = window.localStorage.getItem(SELF_ID_LAST_KEY);
      if (raw) last = Math.max(last, parseInt(raw, 10) || -1);
    } catch (_) {}
    let n = (Number.isFinite(last) && base <= last) ? last + 1 : base;
    if (n > 999999 || n < 100000) n = 100000 + (((n % 900000) + 900000) % 900000);
    selfIdLastMem = n;
    try { window.localStorage.setItem(SELF_ID_LAST_KEY, String(n)); } catch (_) {}
    return String(n).padStart(SELF_ID_LEN, '0');
  }
  function makeSelfId() {
    return composeSelfId(nextSelfIdDigits());
  }
  const PREVIEW_W = 128, PREVIEW_H = 72;
  // 游戏实机屏幕 128×128：顶部导航栏 28 + 房间 72 + 底部导航栏 28
  const SCREEN_W = 128, SCREEN_H = 128;
  const SCREEN_BAR_H = 28;
  const SCREEN_ROOM_Y = 28;
  const SCREEN_BOTTOM_BAR_Y = 100;
  // 固件 A 环菜单图标的 10 个固定槽位（上排 5 个 y=0，下排 5 个 y=100）
  const MENU_ICON_SLOTS = (() => {
    const arr = [];
    for (let i = 0; i < 10; i++) {
      arr.push({ x: 2 + 25 * (i % 5), y: i < 5 ? 0 : SCREEN_BOTTOM_BAR_Y, w: 24, h: 28 });
    }
    return arr;
  })();

  // 人物模板 9 项（独立「玩具」动画帧与「饰品」；人物组保留角色帧 + 成人立绘 + 服装帧）
  const TEMPLATE_ITEMS = [
    { key: 'character', no: 1, label: '人物', hint: '角色帧 · 成人立绘 · 服装帧', missing: '当前模板没有人物素材（导出保持原样）' },
    { key: 'food', no: 2, label: '食物', hint: '食物 · 3 帧动画 24×24 · 支持新增 · 每条食物记录可单独指定变身（路线 81 01 01，+0x2A=0）· 名称 / 价格 / 饱腹 / 心情 / 成长属性可在「记录属性」编辑', missing: '当前模板没有食物组（可点右侧「+ 新增」创建；不修改时导出保持原样）' },
    { key: 'snack', no: 3, label: '零食', hint: '零食 / 点心 · 3 帧动画 24×24 · 支持新增 · 每条零食记录可单独指定变身（路线 81 01 02，+0x2A=1）· 名称 / 价格 / 心情 / 成长属性可在「记录属性」编辑', missing: '当前模板没有零食组（可点右侧「+ 新增」创建；不修改时导出保持原样）' },
    { key: 'toy', no: 4, label: '玩具', hint: '类别 6 玩具动画帧（尺寸随卡）· 支持新增 · 每条玩具记录可单独指定变身（路线 81 04 01，+0x2A=2）', missing: '当前模板没有非空玩具记录（可点右侧「+ 新增」创建；不修改时导出保持原样）' },
    { key: 'accessory', no: 5, label: '饰品', hint: '独立配饰 3 小 + 1 大，多套全部展示 · 支持新增 · 选中可查看 / 调整饰品位置 · 打包前至少画 / 改 1 个', missing: '当前模板没有饰品（可点右侧「+ 新增」创建；不修改时导出保持原样）' },
    { key: 'wall', no: 6, label: '壁纸', hint: '128×72 房间壁纸，可多张 · 支持新增 / 删除 · 名称 / 价格 / 成长属性可在「记录属性」编辑', missing: '当前模板没有 128×72 壁纸（可点右侧「+ 新增」创建；不修改时导出保持原样）' },
    { key: 'navbar', no: 7, label: '导航栏背景', hint: '顶部 / 底部 128×28 横幅', missing: '当前模板没有导航栏横幅（导出保持原样）' },
    { key: 'button', no: 8, label: '按钮图标', hint: '10 个 24×28 菜单图标', missing: '当前模板没有按钮图标（导出保持原样）' },
    { key: 'downloadIcon', no: 9, label: '下载图标', hint: '安装 / 下载动画中从天而降的一排图案（24×24 图标，固件横向重复铺设；蓝色天空背景由固件内置）', missing: '当前模板没有可用的前导下载图标槽（导出保持原样）' },
  ];
  // 可新增记录的类别：食物 4 / 零食 5 / 玩具 6 / 饰品 8 / 壁纸 13
  const ADDABLE_CATS = { food: 4, snack: 5, toy: 6, accessory: 8, wall: 13 };
  const GROUP_CAT_INDEX = { food: 4, snack: 5, toy: 6, accessory: 8, wall: 13 };
  const BUTTON_SLOT_NAMES = [
    'おなか 状态仪表', 'れいぞくこ 冰箱', 'トイレ 厕所', 'おでかけ 红背包', 'つうしん 心形电波',
    'おうち 小屋场景', '宝箱 たまごっちP\'s', 'てちょう 笔记本', 'にこにこ 四叶草', 'ともだち 伙伴',
  ];
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // ---- 颜色换算：调色板是 BGR565（高 5 位=蓝、中 6 位=绿、低 5 位=红） ----
  function v565ToRgb(v) {
    const r = v & 31, g = (v >> 5) & 63, b = (v >> 11) & 31;
    return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
  }
  function rgbToV565(r, g, b) { return (((b >> 3) & 31) << 11) | (((g >> 2) & 63) << 5) | ((r >> 3) & 31); }
  function hex2(n) { return ('0' + (n & 255).toString(16)).slice(-2); }
  function rgbToHex(rgb) { return '#' + hex2(rgb[0]) + hex2(rgb[1]) + hex2(rgb[2]); }
  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function putU16BE(a, o, v) { a[o] = (v >> 8) & 0xff; a[o + 1] = v & 0xff; }
  function putU32BE(a, o, v) { a[o] = (v >>> 24) & 0xff; a[o + 1] = (v >>> 16) & 0xff; a[o + 2] = (v >>> 8) & 0xff; a[o + 3] = v & 0xff; }

  const state = {
    loaded: false,
    fileName: '',
    bytes: null,
    parsed: null,
    record: null,
    recordLength: 0,
    blob: null,
    info: null,
    archive: null,
    isTemplate: false,
    templateSlug: '',
    templateId: '',
    blocks: [],
    accRecords: [],
    cats: [],
    current: -1,
    wallIndex: -1,
    thumbDrag: null,
    doc: null,
    view: null,
    tools: null,
    color: 1,
    zoom: 8,
    gridOn: true,
    meta: { name: '', id: '', meta2: 0, meta2IsLen: false },
    recordAttrs: null,
    recordAttrKey: null,
    recordAttrDirty: new Set(),
    textFields: null,
    textDirtyKeys: new Set(),
    textsEditable: true,
    itemMode: false,
    itemText: null,
    itemDirty: false,
    // 指定变身触发物：'food'（类别 4 · gh，+0x2A=0）/ 'snack'（类别 5 · oy，+0x2A=1）/
    // 'toy'（类别 6 玩具，+0x2A=2）；三类均按具体记录指定，transformTargetId 存目标记录 ID
    // （+0x2C）。导出时写回角色块 +0x2A（类型）与 +0x2C（目标记录 ID）
    transformTrigger: 'food',
    transformTargetId: null,
    transformDirty: false,
    // 删除原链记录后需要清空角色块变身字段（目标本身就是该记录的原始字节引用）
    transformClear: false,
    // 虚拟新增记录（导出时统一生成合法链记录并插入）；不立即改动 state.blob 偏移
    addedRecords: [],
    addedSeq: 0,
    // 已删除的原链记录（导出重建记录链时跳过）：{ key, category, recordIndex, id }
    deletedRecords: [],
    // 角色性别：0=男 / 1=女，写回角色块 +0x06；载入时从 blob 解析回填，仅用户主动改过才写回
    gender: 0,
    genderDirty: false,
    exportedName: '',
    anim: {
      animId: 'idle',
      step: 0,
      playing: true,
      // 选中人物素材块时暂停并固定显示的帧号（null=不固定，按步进播放）
      pinnedFrame: null,
      menuSlot: 0,
      menuSig: '',
      showClothes: true,
      clothesAvailable: false,
      characterSource: 'template',
      builtinId: 10,
      speed: 1,
      accMs: 0,
      lastTs: 0,
      rafId: 0,
    },
    _skipDocEditedMark: false,
  };
  let hooks = {};
  let initialized = false;
  let accPanel = null;

  // 类别 8 饰品记录自带叠加坐标表（+0x102 起 4 层型 × 14 帧 raw x/y）：
  // raw x - 0x40 = dx，raw y - 0x32 = dy；无表时动画预览用兜底偏移 (0,-8)。
  const ACC_TABLE_OFFSET = 0x102;
  const ACC_TABLE_GROUPS = 4;
  const ACC_TABLE_FRAMES = 14;
  const ACC_TABLE_BYTES = ACC_TABLE_GROUPS * ACC_TABLE_FRAMES * 2;
  const ACC_ANCHOR_X = 0x40;
  const ACC_ANCHOR_Y = 0x32;
  const ACC_FALLBACK_OFFSET = [0, -8];

  function normalizeOffsetsTable(t) {
    if (!Array.isArray(t) || t.length !== ACC_TABLE_GROUPS) return null;
    const out = [];
    for (let g = 0; g < ACC_TABLE_GROUPS; g++) {
      const grp = t[g];
      if (!Array.isArray(grp) || grp.length !== ACC_TABLE_FRAMES) return null;
      const row = [];
      for (let f = 0; f < ACC_TABLE_FRAMES; f++) {
        const p = grp[f];
        if (!Array.isArray(p) || p.length < 2) return null;
        const dx = Number(p[0]), dy = Number(p[1]);
        if (!isFinite(dx) || !isFinite(dy)) return null;
        row.push([Math.round(dx), Math.round(dy)]);
      }
      out.push(row);
    }
    return out;
  }

  function sameOffsetsTable(a, b) {
    if (!a || !b) return a === b;
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function accessoryRecordInfo(block) {
    if (!block || block._group !== 'accessory') return null;
    const ri = (typeof block._accRecord === 'number') ? block._accRecord :
      ((block._slot && typeof block._slot.record === 'number') ? block._slot.record : -1);
    if (ri < 0) return null;
    return (state.accRecords && state.accRecords[ri]) || null;
  }

  function isAccessoryTableEdited(block) {
    const info = accessoryRecordInfo(block);
    return !!(info && info.hasTable && info.edited);
  }

  function isBlockEdited(block) {
    return !!(block && (block.edited || block.paletteEdited || isAccessoryTableEdited(block)));
  }

  // ---------------------------------------------------------------- init ----
  function init(opts) {
    hooks = opts || {};
    if (initialized) return;
    initialized = true;

    // 占位文档：真正素材在 selectBlock 时换 doc
    state.doc = new PS.PixelDocument({ id: 'vdp-designer-ph', width: 30, height: 36, frames: 1 });
    state.view = new PS.CanvasView($('dsCanvas'), state.doc);
    state.view.zoom = state.zoom;
    state.view.applySize();
    state.tools = new PS.ToolController(state.doc, state.view, {
      onChange: onDocChange,
      onColorPicked: (idx) => selectColor(idx),
      onHistoryChange: () => { if (hooks.onHistoryChange) hooks.onHistoryChange(); },
      onHistoryRestore: onHistoryRestore,
      onSelectionChange: updateSelectionHint,
      onClipboardChange: updateClipboardButtons,
      onHover: (p) => { const el = $('dsCursor'); if (el) el.textContent = p ? (p.x + ', ' + p.y) : ''; },
    });
    state.tools.onHover = (p) => { const el = $('dsCursor'); if (el) el.textContent = p ? (p.x + ', ' + p.y) : ''; };
    initAccessoryOffsetPanel();

    buildToolbar();
    bindUI();
    initAnimUI();
    renderPreview();
    updateColorEditor();
    updateButtons();
    updateTransformSwitch();
  }

  function buildToolbar() {
    const host = $('dsToolbar');
    if (!host) return;
    host.innerHTML = '';
    PS.TOOLS.forEach((tool, i) => {
      const btn = document.createElement('button');
      btn.className = 'vdp-tool-btn' + (tool.id === state.tools.tool ? ' active' : '');
      btn.dataset.tool = tool.id;
      btn.title = tool.label + ' (' + tool.key + ')';
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18">' + tool.icon + '</svg>' +
        '<span class="vdp-tool-label">' + tool.label + '</span>';
      btn.addEventListener('click', () => selectTool(tool.id));
      host.appendChild(btn);
    });
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'vdp-tool-btn vdp-clear-btn';
    clearBtn.title = '清空当前画板（可撤销）';
    clearBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18">' +
      '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg><span class="vdp-tool-label">清空</span>';
    clearBtn.addEventListener('click', clearCurrentBlock);
    host.appendChild(clearBtn);
    [
      { id: 'copy', label: '复制', key: 'Ctrl+C',
        icon: '<rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" fill="none" stroke="currentColor" stroke-width="2"/>' },
      { id: 'paste', label: '粘贴', key: 'Ctrl+V',
        icon: '<rect x="5" y="5" width="14" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 5V4a1 1 0 011-1h4a1 1 0 011 1v1M8 11h8M8 15h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
      { id: 'flipH', label: '左右翻转', key: 'H',
        icon: '<path d="M12 3v18M8 7L3 12l5 5V7zM16 7l5 5-5 5V7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>' },
      { id: 'flipV', label: '上下翻转', key: 'V',
        icon: '<path d="M3 12h18M7 8l5-5 5 5H7zM7 16l5 5 5-5H7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>' },
    ].forEach((act) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vdp-tool-btn vdp-action-btn';
      btn.dataset.action = act.id;
      btn.title = act.id === 'copy' ? '复制选区 (' + act.key + ')' :
        act.id === 'paste' ? '粘贴到当前选区左上角（无选区则居中）(' + act.key + ')' :
        act.label + '（有框选时只翻转选区，否则翻转整块）(' + act.key + ')';
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18">' + act.icon + '</svg>' +
        '<span class="vdp-tool-label">' + act.label + '</span>';
      btn.addEventListener('click', () => {
        if (!state.loaded || !state.tools) return;
        if (act.id === 'copy') state.tools.copySelection();
        else if (act.id === 'paste') state.tools.pasteSelection();
        else if (act.id === 'flipH') state.tools.flipHorizontal();
        else state.tools.flipVertical();
      });
      host.appendChild(btn);
    });
    updateClipboardButtons();
  }

  function updateClipboardButtons() {
    if (!state.tools) return;
    const copy = document.querySelector('#dsToolbar .vdp-tool-btn[data-action="copy"]');
    const paste = document.querySelector('#dsToolbar .vdp-tool-btn[data-action="paste"]');
    if (copy) copy.disabled = !state.tools.canCopy();
    if (paste) paste.disabled = !state.tools.canPaste();
  }

  let dsStageHintDefault = '';
  function updateSelectionHint(sel) {
    updateClipboardButtons();
    const el = $('dsStageHint');
    if (!el) return;
    if (!dsStageHintDefault) dsStageHintDefault = (PS.i18n && PS.i18n.originalText) ? PS.i18n.originalText(el) : el.textContent;
    if (sel) {
      el.textContent = '选区 ' + sel.w + '×' + sel.h + ' @' + sel.x + ',' + sel.y +
        ' · 拖边调选区范围 / 拖角拉伸内容（松手确认） · 方向键平移 · Ctrl+C/X/V 复制剪切粘贴 · H/V 翻转 · Del 清除 · Esc 取消';
    } else if (dsStageHintDefault) {
      el.textContent = dsStageHintDefault;
    }
  }

  function clearCurrentBlock() {
    if (!state.loaded || !state.blocks[state.current] || !state.tools) return;
    if (state.tools.clear()) setStatus('已清空当前画板（可撤销）');
  }

  function selectTool(id) {
    if (state.tools) state.tools.setTool(id);
    document.querySelectorAll('#dsToolbar .vdp-tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === id));
  }

  function bindUI() {
    const ws = $('designerWorkspace');
    $('dsImportRefBtn').addEventListener('click', () => $('dsRefFileInput').click());
    $('dsRefFileInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) importReferenceImage(f);
      e.target.value = '';
    });
    if ($('dsImportPackBtn')) $('dsImportPackBtn').addEventListener('click', () => $('dsPackFileInput').click());
    if ($('dsPackFileInput')) {
      $('dsPackFileInput').addEventListener('change', (e) => {
        const files = e.target.files;
        if (files && files.length) importAssetPack(files);
        e.target.value = '';
      });
    }
    $('dsImportBtn').hidden = !isDebug();
    $('dsImportBtn').addEventListener('click', () => $('dsFileInput').click());
    if ($('dsResetTplBtn')) {
      $('dsResetTplBtn').addEventListener('click', () => {
        resetDefaultTemplate();
      });
    }
    const tplBtn = $('dsTplBtn');
    if (tplBtn) {
      tplBtn.addEventListener('click', () => {
        const list = getTemplateList();
        if (!list.length) return;
        // 本次会话解析过 ROM 时先选人物，按所选人物加载对应模板；刷新后仅剩缓存模板则直接载入
        if (PS.RomImporter && typeof PS.RomImporter.hasVdpCharacterPicker === 'function' &&
            PS.RomImporter.hasVdpCharacterPicker() && typeof PS.RomImporter.openVdpCharacterPicker === 'function') {
          PS.RomImporter.openVdpCharacterPicker();
        } else {
          switchDefaultTemplate(list[0].id);
        }
      });
    }
    window.addEventListener('ps:templates-changed', (e) => {
      const isAuto = !!(e && e.detail && e.detail.auto);
      const list = getTemplateList();
      if (state.loaded && state.isTemplate && list.length) {
        const next = list.find((t) => t.id === state.templateId) || list[0];
        const edited = state.blocks ? state.blocks.filter((b) => isBlockEdited(b)).length : 0;
        if (edited > 0) {
          // 已画过内容：导入 ROM 不覆盖；手动切换时才询问
          if (isAuto) {
            if (hooks.toast) hooks.toast('已保留自制人物当前绘制的 ' + edited + ' 个素材，未套用导入模板', 'warn');
            updateTemplateSwitch();
            return;
          }
          if (typeof window.confirm === 'function' &&
              !window.confirm('切换人物模板会丢弃当前已修改的 ' + edited + ' 个素材，继续？')) {
            updateTemplateSwitch();
            return;
          }
        }
        loadDefaultTemplate(next.id);
      } else {
        // 不自动载入模板：仅刷新左侧人物模板入口
        updateTemplateSwitch();
      }
    });
    $('dsFileInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) loadFile(f);
      e.target.value = '';
    });
    if (ws) {
      let dropHover = null;
      const setDropHover = (el) => {
        if (el === dropHover && (!el || el.classList.contains('drop-hover'))) return;
        if (dropHover) dropHover.classList.remove('drop-hover');
        dropHover = el;
        if (dropHover) dropHover.classList.add('drop-hover');
      };
      const clearDropActive = () => {
        setDropHover(null);
        const cats = $('dsCats');
        if (cats) cats.classList.remove('drop-active');
        document.querySelectorAll('#dsCats .ds-thumb.drop-target').forEach((el) => el.classList.remove('drop-target'));
      };
      const setDropActive = () => {
        const cats = $('dsCats');
        if (!cats || cats.hidden || cats.classList.contains('drop-active')) return;
        cats.classList.add('drop-active');
        document.querySelectorAll('#dsCats .ds-thumb').forEach((el) => el.classList.add('drop-target'));
      };
      const updateDropHover = (e) => {
        const t = e.target;
        setDropHover(t && t.closest ? t.closest('#dsCats .ds-thumb') : null);
      };
      ['dragenter', 'dragover'].forEach((ev) => ws.addEventListener(ev, (e) => {
        if (state.thumbDrag != null) return;
        e.preventDefault();
        if (!ws.classList.contains('dragging')) ws.classList.add('dragging');
        setDropActive();
        updateDropHover(e);
      }));
      ['dragleave', 'dragend'].forEach((ev) => ws.addEventListener(ev, (e) => {
        if (state.thumbDrag != null) return;
        e.preventDefault();
        if (ev === 'dragleave' && e.relatedTarget && ws.contains(e.relatedTarget)) return;
        ws.classList.remove('dragging');
        clearDropActive();
      }));
      ws.addEventListener('drop', (e) => {
        if (state.thumbDrag != null) { e.preventDefault(); clearThumbSwapState(); return; }
        e.preventDefault();
        ws.classList.remove('dragging');
        clearDropActive();
        const files = e.dataTransfer && e.dataTransfer.files;
        if (files && files.length) handleDroppedFiles(files, e.target);
      });
    }
    // 画面滚动区 ctrl+滚轮缩放
    const canvas = $('dsCanvas');
    if (canvas) {
      canvas.addEventListener('wheel', (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        adjustZoom(e.deltaY < 0 ? 1 : -1);
      }, { passive: false });
    }
    // 调色板颜色编辑
    $('dsColorPicker').addEventListener('input', (e) => setColorHex(e.target.value));
    $('dsColorHex').addEventListener('change', (e) => setColorHex(e.target.value));
    // 元数据
    $('dsName').addEventListener('input', (e) => { state.meta.name = e.target.value; notifyStashChange(); });
    $('dsId').addEventListener('input', (e) => { state.meta.id = e.target.value; notifyStashChange(); });
    const genderSel = $('dsGender');
    if (genderSel) genderSel.addEventListener('change', (e) => setGender(e.target.value === '1' ? 1 : 0));
    // 链记录属性面板（名称 + 价格/饱腹/心情/GUTS）
    const recSel = $('dsRecSelect');
    if (recSel) recSel.addEventListener('change', (e) => {
      state.recordAttrKey = e.target.value;
      syncRecordAttrFields();
    });
    const recName = $('dsRecName');
    if (recName) recName.addEventListener('change', (e) => commitRecordAttrEdit('name', e.target.value));
    [['dsRecPrice', 'price'], ['dsRecHunger', 'hunger'], ['dsRecMood', 'mood']].forEach(([id, field]) => {
      const el = $(id);
      if (el) el.addEventListener('change', (e) => commitRecordAttrEdit(field, e.target.value));
    });
    document.querySelectorAll('#dsRecGuts [data-guts]').forEach((el) => {
      el.addEventListener('change', (e) => commitRecordAttrGuts(e.target.dataset.guts, e.target.value));
    });
    const presets = $('dsRecPresets');
    if (presets) {
      const pp = (PS.attrs && PS.attrs.PRICE_PRESETS) || [80, 150, 300, 500, 1000];
      pp.forEach((p) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'attr-chip';
        chip.textContent = String(p);
        chip.addEventListener('click', () => commitRecordAttrEdit('price', p));
        presets.appendChild(chip);
      });
    }
    // 显示名（+0x5e 字形编号，VDP 卡与道具卡通用，字符须在字形表内）
    const itemEl = $('dsItemDisplay');
    if (itemEl) {
      itemEl.addEventListener('input', (e) => {
        if (!state.itemText || !state.itemText.glyphEditable) return;
        const val = e.target.value;
        if (PS.GlyphTable) {
          try {
            const codes = PS.GlyphTable.encode(val);
            if (codes.length > state.itemText.glyphLen) throw new Error('超出可用 ' + state.itemText.glyphLen + ' 字符');
          } catch (err) {
            e.target.classList.add('invalid');
            setStatus('显示名非法：' + err.message, 'err');
            return;
          }
        }
        e.target.classList.remove('invalid');
        state.itemText.glyphText = val;
        state.itemText.displayName = val;
        if (state.itemMode) {
          // 道具卡：+0x5e 与 +0x06 显示名同源，同步作品名
          const syncedName = state.itemText.prefix + val + '.jpg';
          if (syncedName.length <= 21) {
            state.meta.name = syncedName;
            $('dsName').value = syncedName;
          }
        }
        state.itemDirty = true;
        notifyStashChange();
      });
    }
    // 头部台词 / 角色名（a-z、空格、句点、♪ 及 {xx} 字节占位符）
    for (const el of document.querySelectorAll('[data-txt]')) {
      el.addEventListener('input', (e) => {
        const key = e.target.dataset.txt;
        const val = e.target.value;
        if (!state.textFields) return;
        if (PS.VdpHeaderText && PS.VdpHeaderText.encodeText) {
          try {
            PS.VdpHeaderText.encodeText(val);
          } catch (err) {
            e.target.classList.add('invalid');
            setStatus(err.message || '台词/角色名只支持 a-z、空格、句点、音符 ♪', 'err');
            return;
          }
        }
        e.target.classList.remove('invalid');
        state.textFields[key] = val;
        state.textDirtyKeys.add(key);
        notifyStashChange();
      });
    }
    // 导出
    $('dsExportFrameBtn').addEventListener('click', exportCurrentBlockPng);
    $('dsExportAllFramesBtn').addEventListener('click', exportAllBlocksPng);
    $('dsExportBtn').addEventListener('click', () => doExport('vdp'));
  }

  // ------------------------------------------------------------- loading ----
  function loadFile(file) {
    return file.arrayBuffer()
      .then((buf) => {
        const ok = loadBytes(new Uint8Array(buf), file.name);
        if (ok) notifyStashChange();
        return ok;
      })
      .catch((err) => {
        setStatus('导入失败：' + err.message, 'err');
        if (hooks.toast) hooks.toast('导入失败：' + err.message, 'err');
      });
  }

  // 从模板对象读取 / 解码完整 VDP JPG 字节
  function decodeTemplateBytes(tpl) {
    if (!tpl) return null;
    if (typeof tpl.bytes === 'function') {
      try { const b = tpl.bytes(); if (b && b.length) return b; } catch (e) { /* 继续尝试 base64 */ }
    }
    if (!tpl.base64) return null;
    if (typeof atob === 'function') {
      const bin = atob(tpl.base64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(tpl.base64, 'base64'));
    return null;
  }

  function getTemplateList() {
    return (PS.VDP_TEMPLATES && PS.VDP_TEMPLATES.length) ? PS.VDP_TEMPLATES : [];
  }

  function updateTemplateSwitch() {
    const list = getTemplateList();
    const wrap = document.getElementById('dsTplSwitch');
    if (wrap) wrap.hidden = !list.length;
    const btn = document.getElementById('dsTplBtn');
    if (!btn) return;
    const tpl = list[0] || null;
    btn.hidden = !tpl;
    btn.disabled = !tpl;
    if (!tpl) return;
    const kind = tpl.label || '人物';
    const picker = !!(PS.RomImporter && PS.RomImporter.hasVdpCharacterPicker &&
      PS.RomImporter.hasVdpCharacterPicker());
    btn.dataset.template = tpl.id || '';
    btn.textContent = picker ? '选择人物加载模板' : ('载入' + kind + '模板');
    btn.title = picker
      ? '选择人物后自动加载对应的带衣服 / 不带衣服模板（' + (tpl.characterLabel || kind) + '）'
      : ('载入当前人物模板：' + kind + ' · ' + (tpl.fileName || tpl.slug || ''));
    const on = !!(state.isTemplate && state.templateId && tpl.id === state.templateId);
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  // 指定变身：食物（类别4 gh）/ 零食（类别5 oy）/ 玩具（类别6 特殊图组）。
  // 三类均按具体记录指定：每条记录分组标题各有一个独立按钮，目标记录 ID 写入 +0x2C，
  // 类型写 +0x2A（0=食物 / 1=零食 / 2=玩具），
  // 对应固件 0x25214de 计数 / 0x250052e 变身判定（见 vdp-status.md §125）。
  const TRANSFORM_SIG = { food: [0x81, 0x01, 0x01], snack: [0x81, 0x01, 0x02], toy: [0x81, 0x04, 0x01] };
  const TRANSFORM_CAT = { food: 4, snack: 5, toy: 6 };
  const TRANSFORM_TYPE_IDX = { food: 0, snack: 1, toy: 2 };
  const TRANSFORM_LABEL = { food: '食物', snack: '零食', toy: '玩具' };
  function resolveTransformTarget(blob, arch, kind, targetId) {
    const sig = TRANSFORM_SIG[kind];
    if (!sig) return null;
    const wantCat = TRANSFORM_CAT[kind];
    const typeIdx = TRANSFORM_TYPE_IDX[kind];
    const wantId = targetId ? (targetId & 0xffff) : 0;
    if (wantId) {
      // 虚拟新增记录导出时才会插入 blob，先按 state.addedRecords 解析（食物/零食/玩具通用）
      const added = (state.addedRecords || []).find((d) =>
        d && d.category === wantCat && ((d.id | 0) & 0xffff) === wantId);
      if (added) return { typeIdx: typeIdx, id: wantId, recordOffset: null, cat: wantCat, virtual: true };
    }
    const records = (arch && arch.categories) ? arch.categories : [];
    const match = (rec, catIndex) => {
      const b = rec.bodyOffset;
      if (!blob || typeof b !== 'number' || b + 0x5c > blob.length) return null;
      if (blob[b + 0x4e] !== sig[0] || blob[b + 0x4f] !== sig[1] || blob[b + 0x51] !== sig[2]) return null;
      const id = (blob[b + 0x5a] << 8) | blob[b + 0x5b];
      if (id <= 0) return null;
      if (wantId && id !== wantId) return null;
      return { typeIdx: typeIdx, id: id, recordOffset: b, cat: catIndex };
    };
    // 优先对应类别（食物 cat4 / 零食 cat5 / 玩具 cat6）
    for (const cat of records) {
      if (cat.index !== wantCat) continue;
      for (const rec of (cat.records || [])) {
        const hit = match(rec, cat.index);
        if (hit) return hit;
      }
    }
    // 兜底：任意匹配路线签名（且满足目标 ID）的记录
    for (const cat of records) {
      for (const rec of (cat.records || [])) {
        const hit = match(rec, cat.index);
        if (hit) return hit;
      }
    }
    return null;
  }

  function updateTransformSwitch() {
    const kind = state.transformTrigger;
    const targetId = Number(state.transformTargetId) || 0;
    document.querySelectorAll('#dsCats .ds-transform-btn[data-trigger]').forEach((btn) => {
      const trig = btn.dataset.trigger;
      if (!TRANSFORM_SIG[trig]) return;
      const rid = Number(btn.dataset.recordId || 0);
      if (rid <= 0) {
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
        return;
      }
      const on = trig === kind && rid === targetId;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      const what = TRANSFORM_LABEL[trig];
      const verb = trig === 'toy' ? '使用该玩具' : ('吃该' + what);
      const hex = '0x' + rid.toString(16).toUpperCase();
      btn.title = on
        ? '已指定：' + verb + '（' + what + ' ID ' + hex + '）3 次触发变身'
        : '点此指定该' + what + '（ID ' + hex + '）为变身触发物（' + verb + ' 3 次触发变身）';
    });
  }

  function setTransformTrigger(kind, id) {
    if (!TRANSFORM_SIG[kind]) return;
    const what = TRANSFORM_LABEL[kind] || kind;
    const tid = Number(id) | 0;
    if (!tid) { setStatus('请选择要指定的' + what + '记录（记录 ID 无效）', 'warn'); return; }
    const hit = resolveTransformTarget(state.blob, state.archive, kind, tid);
    if (!hit) {
      const sig = TRANSFORM_SIG[kind].map((v) => ('0' + v.toString(16)).slice(-2)).join(' ');
      setStatus('未找到路线为 ' + sig + ' 的该' + what + '记录', 'warn');
      return;
    }
    if (state.transformTrigger === kind && state.transformTargetId === tid && state.transformDirty && !state.transformClear) return;
    state.transformTrigger = kind;
    state.transformTargetId = tid;
    state.transformDirty = true;
    state.transformClear = false;
    updateTransformSwitch();
    const label = what + '（ID 0x' + tid.toString(16).toUpperCase() + '）' + (hit.virtual ? '（新增记录）' : '');
    setStatus('已指定变身触发物：' + label + '，导出时生效');
    notifyStashChange();
  }

  // 把指定变身字段写回 blob 的角色块（每个角色槽各写一次）
  // 仅在用户主动点过「指定变身」后写回；删除被原始字节引用的变身目标时清空对应字段。
  function applyTransformToBlob(blob) {
    if (!state.loaded || state.itemMode || !state.archive) return;
    const charCount = (state.archive.header && state.archive.header.charCount) || 1;
    if (!state.transformDirty) {
      if (!state.transformClear) return;
      for (let i = 0; i < charCount; i++) {
        const cb = 0x1c + i * 0x180;
        if (cb + 0x2e > blob.length) break;
        blob[cb + 0x2a] = 0; blob[cb + 0x2b] = 0;
        blob[cb + 0x2c] = 0; blob[cb + 0x2d] = 0;
      }
      return;
    }
    if (!state.transformTrigger) return;
    const kind = state.transformTrigger;
    const what = TRANSFORM_LABEL[kind] || kind;
    const tid = Number(state.transformTargetId) | 0;
    // 有目标 ID 时精确匹配该记录；无目标 ID 时回退该类别首条匹配记录（兼容旧状态/旧调用）
    const target = tid
      ? resolveTransformTarget(blob, state.archive, kind, tid)
      : resolveTransformTarget(blob, state.archive, kind);
    if (!target) {
      const extra = tid ? ('（ID 0x' + tid.toString(16).toUpperCase() + '）') : '';
      setStatus('指定变身写回失败：未找到 ' + what + extra + ' 目标记录（保持原样）', 'warn');
      return;
    }
    for (let i = 0; i < charCount; i++) {
      const cb = 0x1c + i * 0x180;
      if (cb + 0x2e > blob.length) break;
      blob[cb + 0x2a] = target.typeIdx & 0xff;
      blob[cb + 0x2b] = (target.typeIdx >> 8) & 0xff;
      blob[cb + 0x2c] = target.id & 0xff;
      blob[cb + 0x2d] = (target.id >> 8) & 0xff;
    }
  }

  // 角色性别：blob 角色块 +0x06（0=男 / 1=女），对应固件 0x250052e / 0x2407724 变身性别门。
  // 一个模板的每个角色槽应当是同一性别，取首槽值作为整个自制人物的性别；读不到则默认 0（男）。
  function parseCharGender(blob, arch) {
    const charCount = (arch && arch.header && arch.header.charCount) || 1;
    for (let i = 0; i < charCount; i++) {
      const cb = 0x1c + i * 0x180;
      if (cb + 0x07 > blob.length) break;
      return blob[cb + 0x06] ? 1 : 0;
    }
    return 0;
  }

  function setGender(g) {
    const val = g ? 1 : 0;
    if (state.gender === val && state.genderDirty) return;
    state.gender = val;
    state.genderDirty = true;
    const el = $('dsGender');
    if (el) el.value = String(val);
    setStatus('已指定角色性别：' + (val ? '女' : '男') + '，导出时写回角色块 +0x06');
    notifyStashChange();
  }

  // 把性别写回每个角色槽的 +0x06；仅在用户主动改过性别后写回，避免影响未使用该功能的导出字节
  function applyGenderToBlob(blob) {
    if (!state.genderDirty || !state.loaded || state.itemMode || !state.archive) return;
    const charCount = (state.archive.header && state.archive.header.charCount) || 1;
    for (let i = 0; i < charCount; i++) {
      const cb = 0x1c + i * 0x180;
      if (cb + 0x07 > blob.length) break;
      blob[cb + 0x06] = state.gender ? 1 : 0;
    }
  }

  // 从角色块 +0x2A（触发类型 u16LE：0=食物 / 1=零食 / 2=玩具）与 +0x2C（目标记录 ID u16LE）
  // 解析「指定变身」状态；parseCharTransform 保留旧返回字符串 food/snack/toy 兼容测试。
  function parseCharTransformTarget(blob, arch) {
    const charCount = (arch && arch.header && arch.header.charCount) || 1;
    for (let i = 0; i < charCount; i++) {
      const cb = 0x1c + i * 0x180;
      if (cb + 0x2e > blob.length) break;
      const typeIdx = blob[cb + 0x2a] | (blob[cb + 0x2b] << 8);
      const id = blob[cb + 0x2c] | (blob[cb + 0x2d] << 8);
      const kind = typeIdx === 2 ? 'toy' : (typeIdx === 1 ? 'snack' : 'food');
      return { kind: kind, typeIdx: typeIdx, id: id };
    }
    return { kind: 'food', typeIdx: 0, id: 0 };
  }

  function parseCharTransform(blob, arch) {
    return parseCharTransformTarget(blob, arch).kind;
  }

  function loadDefaultTemplate(id, opts) {
    const silent = !!(opts && opts.silent);
    const list = getTemplateList();
    if (!list.length) { if (!silent) setStatus('没有可用模板，请导入 VDP JPG', 'err'); return false; }
    let tpl = list[0];
    if (id) {
      const hit = list.find((t) => t.id === id);
      if (hit) tpl = hit;
    }
    const bytes = decodeTemplateBytes(tpl);
    if (!bytes) { if (!silent) setStatus('模板数据损坏', 'err'); return false; }
    try {
      loadBytes(bytes, tpl.fileName || '模板', {
        template: tpl.slug || 'default',
        templateId: tpl.id || '',
        silent,
      });
      if (tpl.id && PS.RomImporter && PS.RomImporter.markVdpTemplateLoaded) {
        PS.RomImporter.markVdpTemplateLoaded(tpl.id);
      }
      updateTemplateSwitch();
      notifyStashChange();
      return true;
    } catch (err) {
      if (!silent) {
        setStatus('模板载入失败：' + err.message, 'err');
        if (hooks.toast) hooks.toast('模板载入失败：' + err.message, 'err');
      } else {
        console.error('模板预加载失败：', err);
      }
      return false;
    }
  }

  // 模板只来自导入 / 缓存恢复的 PS ROM；不再有内置模板。
  function hasActiveRomTemplates() {
    return getTemplateList().length > 0;
  }

  // Background preload: parsing the ROM-replaced template (VDP parse + RLE decode +
  // archive scan + 46-block catalog) costs ~150ms. Do it in an idle slot right
  // after startup so the first click on 自制人物 doesn't freeze the page.
  let templatePreloadScheduled = false;
  function preloadDefaultTemplate() {
    // 不再自动载入模板；模板由用户点击「选择人物加载模板」或导入 VDP 后手动载入
    updateTemplateSwitch();
    return false;
  }
  function scheduleTemplatePreload() {
    updateTemplateSwitch();
  }

  function switchDefaultTemplate(id) {
    if (!getTemplateList().length) return;
    const edited = state.blocks.filter((b) => isBlockEdited(b)).length;
    if (edited > 0 && typeof window.confirm === 'function' &&
        !window.confirm('切换模板会丢弃当前已修改的 ' + edited + ' 个素材，继续？')) return;
    loadDefaultTemplate(id);
  }

  function resetDefaultTemplate() {
    const id = (state.isTemplate && state.templateId) ? state.templateId : undefined;
    switchDefaultTemplate(id);
  }

  // 从档案槽位/扫描块构造可编辑块（按固定 9 项映射）
  function buildEditable(rawBlocks, arch, blob) {
    const byOff = new Map();
    rawBlocks.forEach((b) => byOff.set(b.offset, b));
    const blocks = [];
    const seen = new Set();
    function add(slot, groupKey, short, detail) {
      if (!slot) return;
      if (slot.empty || (slot.width === 2 && slot.height === 2 && slot.colors === 1)) return;
      if (seen.has(slot.offset)) return;
      seen.add(slot.offset);
      const w = slot.width, h = slot.height, c = slot.colors;
      const sb = byOff.get(slot.offset);
      let pixelOffset, paletteOffset, px, pal565;
      if (sb) {
        pixelOffset = sb.pixelOffset; paletteOffset = sb.paletteOffset;
        pal565 = sb.palette565.slice(); px = sb.pixels;
      } else {
        // 扫描器漏扫的内嵌槽：直接按档案槽位布局从 blob 解出
        paletteOffset = slot.embedded ? (slot.trueOffset + 6) : (slot.offset + 8);
        pixelOffset = paletteOffset + 2 * c;
        pal565 = [];
        for (let k = 0; k < c; k++) pal565.push((blob[paletteOffset + k * 2] << 8) | blob[paletteOffset + k * 2 + 1]);
        px = new Uint8Array(w * h);
        for (let p = 0; p < w * h; p++) {
          const by = blob[pixelOffset + (p >> 1)];
          px[p] = (p & 1) ? (by >> 4) : (by & 0x0f);
        }
      }
      blocks.push({
        i: blocks.length,
        w: w, h: h, c: c,
        offset: slot.offset, pixelOffset: pixelOffset, paletteOffset: paletteOffset,
        pal565: pal565,
        pixels: px,
        edited: false, paletteEdited: false,
        _doc: null, _thumb: null,
        _cat: short, _short: short, _group: groupKey, _detail: detail || '',
        _slot: slot,
        _slotIndex: (slot && slot.section === 'root' && typeof slot.slot === 'number') ? slot.slot : null,
        _roleKey: (slot && slot.roleKey) || '',
        _ordinal: (slot && typeof slot.ordinal === 'number') ? slot.ordinal : -1,
      });
    }

    if (arch) {
      function firstNonEmptyRecord(catIndex, preferImg) {
        const cat = arch.categories.find((x) => x.index === catIndex);
        if (!cat) return null;
        let fallback = null;
        for (const rec of cat.records) {
          const ents = rec.entries || [];
          const has = ents.some((e) => !e.empty && !(e.width === 2 && e.height === 2 && e.colors === 1));
          if (!has) continue;
          if (!preferImg || rec.kind === 'img') return rec;
          if (!fallback) fallback = rec;
        }
        return fallback;
      }
      function addRecordFrames(rec, groupKey, prefix, detail) {
        if (!rec) return;
        let n = 0;
        for (const e of rec.entries) {
          if (e.empty) continue;
          n++;
          add(e, groupKey, prefix + pad2(n), detail + ' ' + e.width + '×' + e.height);
        }
      }

      // 1) 人物：根记录 0 的角色帧 + 成人立绘 + 服装 A/B 帧；
      //    其余根记录（双角色卡）的服装也展示；不再丢第二个角色的服装
      const root0 = arch.roots && arch.roots[0];
      if (root0) {
        let frameNo = 0;
        for (const e of root0.entries) {
          if (e.empty) continue;
          if (e.roleKey === 'frame') {
            frameNo++;
            add(e, 'character', '角色帧' + pad2(frameNo), '角色帧 ' + e.width + '×' + e.height);
          } else if (e.roleKey === 'adult') {
            add(e, 'character', '成人立绘' + (e.ordinal + 1), '成人立绘 ' + e.width + '×' + e.height);
          } else if (e.roleKey === 'clothesA') {
            add(e, 'character', '服装A' + (e.ordinal + 1), '服装帧 A ' + e.width + '×' + e.height);
          } else if (e.roleKey === 'clothesB') {
            add(e, 'character', '服装B' + (e.ordinal + 1), '服装帧 B ' + e.width + '×' + e.height);
          }
        }
      }
      for (let ri = 1; ri < (arch.roots ? arch.roots.length : 0); ri++) {
        for (const e of arch.roots[ri].entries) {
          if (e.empty) continue;
          if (e.roleKey === 'clothesA') {
            add(e, 'character', '角色' + (ri + 1) + '服A' + (e.ordinal + 1),
              '角色' + (ri + 1) + '服装帧 A ' + e.width + '×' + e.height);
          } else if (e.roleKey === 'clothesB') {
            add(e, 'character', '角色' + (ri + 1) + '服B' + (e.ordinal + 1),
              '角色' + (ri + 1) + '服装帧 B ' + e.width + '×' + e.height);
          }
        }
      }
      // 1b) 类别 9 服装套装组：全部 4 套 × 7 块（5 A + 2 B），
      //     单独归入「服装」栏（放在饰品下面），不混进人物帧服装
      const cat9 = arch.categories.find((c) => c.index === 9);
      if (cat9) {
        for (const rec of cat9.records || []) {
          for (const e of rec.entries || []) {
            if (e.empty) continue;
            const seq = typeof e.entryIndex === 'number' ? e.entryIndex :
              (typeof e.ordinal === 'number' ? e.ordinal : 0);
            const setNo = Math.floor(seq / 7) + 1;
            const sub = seq % 7;
            const part = sub < 5 ? ('A' + (sub + 1)) : ('B' + (sub - 4));
            add(e, 'clothes', '服装套' + setNo + part,
              '服装套装 ' + setNo + ' · ' + part + ' ' + e.width + '×' + e.height);
          }
        }
      }
      // 2) 食物 / 3) 零食 / 4) 玩具：类别 4 / 5 / 6 的全部非空记录（多记录全部展示）
      function addCategoryFrames(catIndex, groupKey, baseLabel, detailBase) {
        const cat = arch.categories.find((c) => c.index === catIndex);
        if (!cat) return;
        const recs = (cat.records || []).filter((rec) => (rec.entries || []).some((e) =>
          !e.empty && !(e.width === 2 && e.height === 2 && e.colors === 1)));
        const multi = recs.length > 1;
        recs.forEach((rec, ri) => {
          const prefix = baseLabel + (multi ? (ri + 1) : '') + '帧';
          addRecordFrames(rec, groupKey, prefix, detailBase + (multi ? ' · 记录' + (ri + 1) : ''));
        });
      }
      addCategoryFrames(4, 'food', '食物', '食物组');
      addCategoryFrames(5, 'snack', '零食', '零食组');
      addCategoryFrames(6, 'toy', '玩具', '玩具动画帧');
      // 4) 饰品：类别 8 的全部独立配饰组（每套 3 小 + 1 大；多套卡全部展示）
      const cat8 = arch.categories.find((c) => c.index === 8);
      const accRecs = ((cat8 && cat8.records) || []).filter((rec) => (rec.entries || []).some((e) =>
        !e.empty && !(e.width === 2 && e.height === 2 && e.colors === 1)));
      const multiAcc = accRecs.length > 1;
      let accSetNo = 0;
      for (const accRec of accRecs) {
        accSetNo++;
        let smallNo = 0, bigNo = 0;
        for (const e of accRec.entries) {
          if (e.empty) continue;
          if (e.roleKey === 'accBig') {
            bigNo++;
            const label = multiAcc
              ? ('配饰' + accSetNo + '-大' + (bigNo > 1 ? bigNo : ''))
              : ('配饰大' + (bigNo > 1 ? bigNo : ''));
            add(e, 'accessory', label,
              '配饰组 ' + accSetNo + ' · 配饰大 ' + e.width + '×' + e.height);
          } else {
            smallNo++;
            const label = multiAcc
              ? ('配饰' + accSetNo + '-小' + smallNo)
              : ('配饰小' + smallNo);
            add(e, 'accessory', label,
              '配饰组 ' + accSetNo + ' · 配饰小 ' + e.width + '×' + e.height);
          }
        }
      }
      // 5) 壁纸：只收类别 13 的真房间壁纸（roleKey='wall'）；类别 10 的 128×72 是
      // 小游戏背景（roleKey='gameBg'），不属于房间壁纸，不进壁纸组
      const ordered = [];
      arch.roots.forEach((rt, ri) => rt.entries.forEach((e) => ordered.push(Object.assign({}, e, { _char: ri }))));
      arch.extraRecords.forEach((rt) => rt.entries.forEach((e) => ordered.push(e)));
      arch.categories.forEach((cat) => cat.records.forEach((rec) => rec.entries.forEach((e) => ordered.push(e))));
      let wallNo = 0;
      for (const e of ordered) {
        if (e.empty) continue;
        if (e.roleKey === 'wall' && e.width === 128 && e.height === 72) {
          wallNo++;
          add(e, 'wall', '壁纸' + pad2(wallNo), '壁纸 128×72');
        }
      }
      // 6) 导航栏背景 + 7) 按钮图标：类别 7 菜单组（2 横幅 128×28 + 10 图标 24×28）
      const rec7 = firstNonEmptyRecord(7, true);
      if (rec7) {
        for (const e of rec7.entries) {
          if (e.empty || e.roleKey !== 'menuBanner') continue;
          add(e, 'navbar', e.ordinal === 0 ? '顶部横幅' : '底部横幅', '导航栏背景 128×28');
        }
        let btnNo = 0;
        for (const e of rec7.entries) {
          if (e.empty || e.roleKey !== 'menuIcon') continue;
          btnNo++;
          add(e, 'button', '按钮' + pad2(btnNo),
            '按钮图标 · ' + (BUTTON_SLOT_NAMES[e.ordinal] || ('按钮 ' + (e.ordinal + 1))));
        }
      }
      // 8) 下载图标：前导记录 extra#1 的 24×24 图标（安装/下载动画中从天而降的一排图案）。
      //    现有卡直接收非空 extraIcon；骨架预留的 2×2 空槽若 sz+2 能容纳 24×24 标准槽，
      //    则暴露为 24×24 空白占位块（绘制/拖图后写回时原位物化，不移动任何记录偏移）。
      const extras = arch.extraRecords || [];
      for (let ri = 0; ri < extras.length; ri++) {
        const rt = extras[ri];
        for (const e of (rt.entries || [])) {
          if (e.roleKey !== 'extraIcon') continue;
          if (!e.empty && e.width >= 8 && e.height >= 8 && e.colors >= 1) {
            add(e, 'downloadIcon', '下载图标',
              '安装/下载动画中从天而降的一排图案（固件横向重复铺设） · ' + e.width + '×' + e.height);
            continue;
          }
          if (ri !== 1 || !e.empty || e.width !== 2 || e.height !== 2 || e.colors !== 1) continue;
          const total = (e.sz | 0) + 2;
          const cap = Math.min(16, Math.floor((total - 8 - 288) / 2));
          if (cap < 2 || seen.has(e.offset)) continue;
          seen.add(e.offset);
          const pal565 = new Array(cap).fill(0xffff);
          pal565[0] = 0x07e0;
          const off = e.offset;
          blocks.push({
            i: blocks.length,
            w: 24, h: 24, c: cap,
            offset: off,
            pixelOffset: off + 8 + 2 * cap,
            paletteOffset: off + 8,
            pal565: pal565,
            pixels: new Uint8Array(24 * 24),
            edited: false, paletteEdited: false,
            _doc: null, _thumb: null,
            _cat: '下载图标', _short: '下载图标', _group: 'downloadIcon',
            _detail: '安装/下载动画中从天而降的一排图案（固件横向重复铺设） · 24×24（当前为空槽，绘制或拖图后生效）',
            _slot: e,
            _slotIndex: null,
            _roleKey: 'extraIcon',
            _ordinal: (typeof e.ordinal === 'number') ? e.ordinal : 0,
            _placeholder: true,
            _slotTotal: total,
          });
        }
      }
    } else {
      // 兜底（无档案结构的旧样本/合成样本）：按尺寸映射到固定 9 项
      const counters = { frame: 0, adult: 0, clothesA: 0, clothesB: 0, food: 0, snack: 0, accessory: 0, wall: 0, navbar: 0, button: 0 };
      const picked = [];
      rawBlocks.forEach((b, idx) => {
        if (b.empty) return;
        let group = null, short = '', detail = '';
        if (b.width === 128 && b.height === 72) {
          group = 'wall'; short = '壁纸' + pad2(++counters.wall); detail = '壁纸 128×72';
        } else if (b.width === 128 && b.height === 28) {
          group = 'navbar'; short = (counters.navbar++ === 0 ? '顶部横幅' : '底部横幅'); detail = '导航栏背景 128×28';
        } else if (b.width === 24 && b.height === 28) {
          group = 'button'; short = '按钮' + pad2(++counters.button); detail = '按钮图标 24×28';
        } else if (b.width === 24 && b.height === 24) {
          group = 'food'; short = '食物帧' + pad2(++counters.food); detail = '食物/道具 24×24';
        } else if ((b.width === 30 && b.height === 36) || (b.width === 36 && b.height === 30)) {
          group = 'character'; short = '角色帧' + pad2(++counters.frame); detail = '角色帧 ' + b.width + '×' + b.height;
        } else if (b.width === 44 && b.height === 52) {
          group = 'character'; short = '成人立绘' + (++counters.adult); detail = '成人立绘 44×52';
        } else if (b.width === 30 && b.height === 20) {
          group = 'accessory'; short = '配饰小' + (++counters.accessory); detail = '配饰小 30×20';
        } else if (b.width === 44 && b.height === 30) {
          group = 'accessory'; short = '配饰大'; detail = '配饰大 44×30';
        } else if (b.width === 30 && b.height === 12) {
          group = 'character'; short = '服装A' + (++counters.clothesA); detail = '服装帧 A 30×12';
        } else if (b.width === 44 && b.height === 16) {
          group = 'character'; short = '服装B' + (++counters.clothesB); detail = '服装帧 B 44×16';
        }
        if (!group) return;
        picked.push({
          idx: idx, group: group, short: short, detail: detail,
          slot: { offset: b.offset, width: b.width, height: b.height, colors: b.cByte, empty: false, section: 'legacy', category: null, categoryName: '旧样本', categoryKey: 'legacy', record: null, entryIndex: idx, ordinal: idx, role: detail, roleKey: '' },
        });
      });
      const orderOf = {};
      TEMPLATE_ITEMS.forEach((it, i) => { orderOf[it.key] = i; });
      picked.sort((a, b) => (orderOf[a.group] - orderOf[b.group]) || (a.idx - b.idx));
      for (const p of picked) add(p.slot, p.group, p.short, p.detail);
    }
    refreshRecordBlockLabels(blocks);
    return blocks;
  }

  // 按当前所有记录重算 4/5/6/8/13 类素材短标签：单记录保持「食物帧01」，多记录使用
  // 「食物1帧01」；新增虚拟记录后也会重新编号，避免旧块标签与新记录编号不一致。
  function refreshRecordBlockLabels(list) {
    const blocks = list || state.blocks || [];
    const defs = [
      ['food', '食物'], ['snack', '零食'], ['toy', '玩具'], ['accessory', '配饰'], ['wall', '壁纸'],
    ];
    for (const [groupKey, base] of defs) {
      const map = new Map();
      for (const b of blocks) {
        if (!b || b._group !== groupKey) continue;
        const ri = (b._slot && typeof b._slot.record === 'number') ? b._slot.record : -1;
        const key = ri >= 0 ? ('r' + ri) : ('b' + b.i);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(b);
      }
      const recs = Array.from(map.values());
      const multi = recs.length > 1;
      recs.forEach((arr, idx) => {
        arr.sort((a, b) => {
          const ea = (a._slot && typeof a._slot.entryIndex === 'number') ? a._slot.entryIndex : (a._frameIndex || 0);
          const eb = (b._slot && typeof b._slot.entryIndex === 'number') ? b._slot.entryIndex : (b._frameIndex || 0);
          return ea - eb;
        });
        if (groupKey === 'accessory') {
          let smallNo = 0, bigNo = 0;
          arr.forEach((b) => {
            const isBig = !!(b._slot && b._slot.roleKey === 'accBig');
            if (isBig) {
              bigNo++;
              b._short = multi ? ('配饰' + (idx + 1) + '-大' + (bigNo > 1 ? bigNo : '')) : ('配饰大' + (bigNo > 1 ? bigNo : ''));
            } else {
              smallNo++;
              b._short = multi ? ('配饰' + (idx + 1) + '-小' + smallNo) : ('配饰小' + smallNo);
            }
            b._cat = b._short;
          });
        } else if (groupKey === 'wall') {
          arr.forEach((b, fi) => {
            b._short = '壁纸' + (multi ? (idx + 1) : '') + (arr.length > 1 ? ('-' + (fi + 1)) : '');
            b._cat = b._short;
          });
        } else {
          arr.forEach((b, fi) => {
            b._short = base + (multi ? (idx + 1) : '') + '帧' + pad2(fi + 1);
            b._cat = b._short;
          });
        }
      });
    }
  }

  // 骨架 +0x5e 的占位显示名字形码（"VDP★０６9★"），视为「没有显示名」
  const SKELETON_PLACEHOLDER_CODES = [245, 227, 239, 99, 109, 115, 118, 99];
  function isPlaceholderGlyph(codes) {
    if (!codes || codes.length !== SKELETON_PLACEHOLDER_CODES.length) return false;
    return SKELETON_PLACEHOLDER_CODES.every((c, i) => c === codes[i]);
  }

  // 自制人物面板：仅当显示名仍是骨架占位（即没有模板自带显示名）时填当天日期
  // （YYYYMMDD，纯数字在字形表内，长度按 cap 降级）；载入的卡本身带显示名则保留模板原值。
  // 直接改写 record 的 +0x5e 字形区而不置 itemDirty，避免绕过「至少改 1 个饰品」的打包门槛。
  function applyDefaultDisplayDate() {
    const it = state.itemText;
    if (!it || !it.glyphEditable || !PS.VdpItemText || !PS.GlyphTable) return;
    if (!isPlaceholderGlyph(it.glyphCodes)) return;
    const cap = it.glyphLen;
    const d = new Date();
    const y = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const candidates = [String(y) + mm + dd, String(y % 100).padStart(2, '0') + mm + dd, mm + dd];
    let text = '';
    for (const c of candidates) {
      if (c.length <= cap) { text = c; break; }
    }
    if (!text) return;
    const w = PS.VdpItemText.writeGlyphField(state.record, text, cap);
    if (!w.ok) return;
    it.glyphText = text;
    it.glyphCodes = Array.from(PS.GlyphTable.encode(text));
  }

  // bytes = 完整 VDP JPG（Part A JPEG + TAMAGO 记录）或裸 TAMAGO 记录
  function loadBytes(bytes, fileName, opts) {
    const parsed = PS.VdpFormat.parse(bytes);
    if (!parsed || !parsed.ok) {
      throw new Error('不是有效的 VDP 文件：' + ((parsed && parsed.error) || 'parse'));
    }
    const r = PS.VdpRle.decode(parsed.record);
    if (!r.ok) {
      // 单品食物/道具卡没有 VDP 安装脚本，走「道具卡文本模式」：编辑 +0x06 / +0x34 / +0x5e
      if (PS.VdpItemText) {
        const it = PS.VdpItemText.parseItemText(parsed.record);
        if (it.ok && it.displayName) return loadItemCard(bytes, fileName, parsed, it, opts);
      }
      throw new Error('脚本解压失败：' + r.error);
    }
    state.itemMode = false;
    state.itemText = null;
    state.itemDirty = false;
    state.addedRecords = [];
    state.addedSeq = 0;
    state.deletedRecords = [];

    const isTemplate = !!(opts && opts.template);
    state.loaded = true;
    state.isTemplate = isTemplate;
    state.templateSlug = isTemplate ? String(opts.template) : '';
    state.templateId = isTemplate ? String(opts.templateId || '') : '';
    state.fileName = fileName || 'vdp.jpg';
    state.bytes = bytes;
    state.parsed = parsed;
    state.record = parsed.record;
    state.recordLength = parsed.recordLength || parsed.record.length;
    state.info = { variant: r.variant, scriptOffset: r.scriptOffset };

    let blob = r.blob;
    let rawBlocks = PS.VdpRle.scanBlobBlocks(blob);
    let arch = null;
    if (PS.VdpArchive) {
      try { arch = PS.VdpArchive.parseArchive(blob); } catch (e) { arch = null; }
    }
    let blocks = buildEditable(rawBlocks, arch, blob);
    // 所有可改素材统一为“透明 + 15 色”调色板（共 16 个槽位，索引 0 透明）：
    // 原卡不足的槽位补白色占位 (0xFFFF)，同时重排记录换得完整 16 槽存储空间。
    if (PS.VdpPalette16) {
      try {
        // 前导 24×24 下载图标槽容量有限（不参与 16 色重排），保持其原生色数
        const norm = PS.VdpPalette16.normalize(blob, arch,
          blocks.filter((b) => b.c < 16 && b._group !== 'downloadIcon'));
        if (norm && norm.changed) {
          blob = norm.blob;
          rawBlocks = PS.VdpRle.scanBlobBlocks(blob);
          arch = null;
          if (PS.VdpArchive) {
            try { arch = PS.VdpArchive.parseArchive(blob); } catch (e) { arch = null; }
          }
          blocks = buildEditable(rawBlocks, arch, blob);
        }
      } catch (e) { /* 特殊卡扩展失败时退回原调色板，保证仍可载入编辑 */ }
    }
    state.blob = blob;
    state.archive = arch;
    state.blocks = blocks;
    state.gender = parseCharGender(blob, arch);
    state.genderDirty = false;
    const parsedTransform = parseCharTransformTarget(blob, arch);
    state.transformTrigger = parsedTransform.kind;
    state.transformTargetId = parsedTransform.id ? (parsedTransform.id & 0xffff) : null;
    state.transformDirty = false;
    state.transformClear = false;
    state.recordAttrs = (PS.VdpRecordAttrs && arch)
      ? (PS.VdpRecordAttrs.parseArchive(blob, arch) || []).filter((r) => r && r.category !== 10) : [];
    state.recordAttrDirty = new Set();
    state.recordAttrKey = null;
    buildAccessoryCache(arch, blob, blocks);

    state.meta = {
      name: parsed.name || '',
      id: parsed.id || '',
      meta2: (parsed.meta2 | 0),
      meta2IsLen: (parsed.meta2 | 0) === state.recordLength,
    };
    // 自制人物内部编号：不符合 idn_O######_01 时自动生成（时间戳前 6 位，每次载入都不同）
    if (!parseSelfIdDigits(state.meta.id)) state.meta.id = makeSelfId();
    // +0x5e 显示名（字形编号，与道具卡同一套表）：VDP 卡真机菜单显示名
    state.itemText = PS.VdpItemText ? PS.VdpItemText.parseGlyphField(state.record) : null;
    state.itemDirty = false;
    applyDefaultDisplayDate();
    // 头部台词 / 角色名 + 短路名：卡内真实文本字段，全部可展示/编辑/写回 VDP
    state.textDirtyKeys = new Set();
    state.textFields = null;
    state.textsEditable = true;
    state.shortNameEditable = false;
    if (PS.VdpHeaderText) {
      const ht = PS.VdpHeaderText.parseHeaderTexts(state.blob);
      if (ht.ok) {
        state.textFields = {
          name: ht.name, shortName: ht.shortName, birthday: ht.slots[0].text,
          proposal: ht.slots[1].text, hungry: ht.slots[2].text,
          snack: ht.slots[3].text, play: ht.slots[4].text, dress: ht.slots[5].text,
        };
        state.shortNameEditable = ht.shortNameEditable;
        // 求婚台词跨到饿了槽时，proposal 占满 slot1+slot2（可编辑），hungry 置灰避免覆盖
        state.mergedKeys = ht.slots[2].mergedInto !== null ? ['hungry'] : [];
      }
    }
    buildCats();
    renderCatalog();
    renderMeta();
    renderRecordAttrPanel();
    state.current = -1;
    state.wallIndex = -1;
    state.anim.menuSlot = 0;
    state.anim.menuSig = '';
    state.color = 1;

    $('dsEmptyMain').hidden = true;
    const emptyNote = $('dsEmptyNote');
    if (emptyNote) emptyNote.hidden = true;
    $('dsStageHint').hidden = false;
    $('dsStageHint').textContent = '左键绘制 · 右键取色 · 把图片拖到左侧素材缩略图导入 · Ctrl+滚轮缩放';
    resetCharacterAnim();
    if (state.blocks.length) selectBlock(0);
    else refreshAccPanel();
    updateTemplateSwitch();
    updateTransformSwitch();
    if (!(opts && opts.silent)) {
      setStatus('已载入 ' + state.fileName + '：' + state.blocks.length + ' 个可改素材 / ' + state.cats.length + ' 项');
    }
    return true;
  }

  // 单品食物/道具卡：无 VDP 安装脚本，仅文本字段（+0x06 名称 / +0x34 id / +0x5e 字形编号）可编辑
  function loadItemCard(bytes, fileName, parsed, it, opts) {
    state.loaded = true;
    state.isTemplate = false;
    state.templateSlug = '';
    state.templateId = '';
    state.fileName = fileName || 'item.jpg';
    state.bytes = bytes;
    state.parsed = parsed;
    state.record = parsed.record;
    state.recordLength = parsed.recordLength || parsed.record.length;
    state.info = null;
    state.blob = null;
    state.archive = null;
    state.blocks = [];
    state.recordAttrs = [];
    state.recordAttrDirty = new Set();
    state.recordAttrKey = null;
    state.accRecords = [];
    state.cats = [];
    state.current = -1;
    state.wallIndex = -1;
    state.meta = { name: it.name, id: it.id, meta2: (parsed.meta2 | 0), meta2IsLen: false };
    state.textFields = null;
    state.textDirtyKeys = new Set();
    state.textsEditable = false;
    state.itemMode = true;
    state.itemText = it;
    state.itemDirty = false;

    $('dsEmptyMain').hidden = false;
    const emptyNote = $('dsEmptyNote');
    if (emptyNote) {
      emptyNote.hidden = false;
      emptyNote.textContent = '单品食物 / 道具卡：仅可编辑文字信息（作品名 / 内部编号 / 道具显示名），不含像素素材。';
    }
    $('dsStageHint').hidden = true;
    renderMeta();
    renderRecordAttrPanel();
    state.transformTrigger = 'food';
    state.transformTargetId = null;
    state.transformDirty = false;
    state.transformClear = false;
    state.addedRecords = [];
    state.addedSeq = 0;
    state.deletedRecords = [];
    state.gender = 0;
    state.genderDirty = false;
    updateTemplateSwitch();
    updateTransformSwitch();
    if (!(opts && opts.silent)) setStatus('已载入单品道具卡 ' + state.fileName + '：可编辑作品名 / 内部编号 / 道具显示名');
    return true;
  }

  function buildCats() {
    const byGroup = new Map();
    const labelOf = {};
    for (const b of state.blocks) {
      if (!byGroup.has(b._group)) byGroup.set(b._group, []);
      byGroup.get(b._group).push(b);
    }
    // 固定 9 项；导入卡带类别 9 独立服装套装时，在「饰品」下面追加「服装」栏
    const items = TEMPLATE_ITEMS.map((it) => Object.assign({}, it));
    if (byGroup.has('clothes')) {
      const accIdx = items.findIndex((it) => it.key === 'accessory');
      items.splice(accIdx + 1, 0, {
        key: 'clothes', label: '服装',
        hint: '独立服装套装（4 套全部展示，不是人物帧里的服装）',
        missing: '',
      });
    }
    items.forEach((it, i) => { it.no = i + 1; labelOf[it.key] = it.label; });
    for (const b of state.blocks) b._groupLabel = labelOf[b._group] || b._group;
    state.cats = items.map((item) => ({
      key: item.key,
      no: item.no,
      label: item.label,
      hint: item.hint,
      missing: item.missing,
      blocks: byGroup.get(item.key) || [],
    }));
  }

  // ---------------------------------------------------- virtual new records ----
  // 新增记录先以虚拟块存在（offset=-1），导出时由 VdpRecordBuilder 生成记录链字节。
  function addedRecordForBlock(block) {
    if (!block || !block._addedKey) return null;
    return (state.addedRecords || []).find((d) => d && d.key === block._addedKey) || null;
  }

  // 取块所属链记录 ID（食物/零食/玩具指定变身使用；新增虚拟记录取描述符 ID）
  function recordIdForBlock(block) {
    if (!block) return 0;
    const added = addedRecordForBlock(block);
    if (added) return added.id & 0xffff;
    const slot = block._slot;
    if (!slot || typeof slot.category !== 'number' || typeof slot.record !== 'number') return 0;
    const cat = state.archive && state.archive.categories
      ? state.archive.categories.find((c) => c.index === slot.category) : null;
    const rec = cat && cat.records ? cat.records[slot.record] : null;
    if (!rec || typeof rec.bodyOffset !== 'number' || !state.blob) return 0;
    const b = rec.bodyOffset;
    if (b < 0 || b + 0x5c > state.blob.length) return 0;
    return (state.blob[b + 0x5a] << 8) | state.blob[b + 0x5b];
  }

  function syncAddedRecordFromAttrs(addedKey) {
    const desc = (state.addedRecords || []).find((d) => d && d.key === addedKey);
    if (!desc) return;
    const r = (state.recordAttrs || []).find((x) => x && x.addedKey === addedKey);
    if (!r) return;
    desc.name = r.name;
    desc.price = r.price;
    desc.hunger = r.hunger;
    desc.mood = r.mood;
    if (Array.isArray(r.guts)) desc.guts = r.guts.slice();
  }

  function syncAllAddedRecordsFromAttrs() {
    (state.addedRecords || []).forEach((d) => { if (d && d.key) syncAddedRecordFromAttrs(d.key); });
  }

  // 虚拟新增记录统一按 state.addedRecords 顺序重编 recordIndex（1000 起）：
  // 删除某条新增记录后，后续记录与再次新增的记录都不会出现 recordIndex 冲突。
  function reindexAddedRecords() {
    const list = state.addedRecords || [];
    const recIndexByKey = new Map();
    list.forEach((d, idx) => {
      if (!d || !d.key) return;
      const ri = 1000 + idx;
      recIndexByKey.set(d.key, ri);
      (state.recordAttrs || []).forEach((r) => {
        if (r && r.addedKey === d.key) r.recordIndex = ri;
      });
    });
    (state.blocks || []).forEach((b) => {
      if (!b || !b._virtualNew || !b._addedKey || !b._slot) return;
      const ri = recIndexByKey.get(b._addedKey);
      if (typeof ri === 'number') b._slot.record = ri;
    });
  }

  // 把一条新增记录描述符挂载为虚拟块 + 虚拟记录属性（不修改 blob 偏移）。
  // 恢复草稿时按原顺序重放，保证块索引与保存时一致。
  function appendVirtualAddedRecord(desc) {
    const RB = PS.VdpRecordBuilder;
    const spec = RB && RB.SPECS ? RB.SPECS[desc.category] : null;
    if (!spec) return null;
    const frames = (Array.isArray(desc.frames) && desc.frames.length)
      ? desc.frames.map((f) => (Array.isArray(f) ? { w: f[0] | 0, h: f[1] | 0 } : { w: f.w | 0, h: f.h | 0 }))
      : spec.frames.map((f) => ({ w: f[0], h: f[1] }));
    desc.frames = frames;
    const addedIndex = (state.addedRecords || []).length;
    const recordIndex = 1000 + addedIndex;
    state.recordAttrs = state.recordAttrs || [];
    const createdBlocks = [];
    frames.forEach((f, fi) => {
      const w = Math.max(1, f.w || 24), h = Math.max(1, f.h || 24);
      const roleKey = desc.category === 4 ? 'foodA' :
        desc.category === 5 ? 'foodB' :
        desc.category === 6 ? 'special' :
        desc.category === 13 ? 'wall' : (fi >= 3 ? 'accBig' : 'accSmall');
      const slot = {
        section: 'chain', category: desc.category, categoryName: spec.label,
        categoryKey: spec.group, record: recordIndex, entryIndex: fi,
        width: w, height: h, colors: 16,
        role: spec.label, roleKey: roleKey, ordinal: fi,
        empty: false, offset: -1, sz: 0, virtual: true,
      };
      const pal = RB.blankPalette();
      const block = {
        i: state.blocks.length,
        w: w, h: h, c: 16,
        offset: -1, pixelOffset: -1, paletteOffset: -1,
        pal565: pal,
        pixels: new Uint8Array(w * h),
        edited: false, paletteEdited: false,
        _doc: null, _thumb: null,
        _cat: spec.label, _short: spec.label, _group: spec.group,
        _detail: spec.label + ' · 新增记录 ' + w + '×' + h + '（导出时写入记录链）',
        _slot: slot, _slotIndex: null, _roleKey: roleKey, _ordinal: fi,
        _virtualNew: true, _addedKey: desc.key, _frameIndex: fi,
      };
      state.blocks.push(block);
      createdBlocks.push(block);
    });
    state.addedRecords.push(desc);
    let codes = [];
    if (PS.VdpRecordAttrs && typeof PS.VdpRecordAttrs.encodeGlyphs === 'function') {
      try { codes = PS.VdpRecordAttrs.encodeGlyphs(desc.name || spec.defaultName); } catch (e) { codes = []; }
    }
    const attrs = {
      key: 'added:' + desc.key,
      bodyOff: -1, decl: 0, category: desc.category,
      categoryName: spec.label, recordIndex: recordIndex,
      checksumOff: -1, checksumStored: -1, checksumOk: true,
      pps: spec.pps || '', spec: '', label: spec.label, code: '',
      glyphCap: 9, glyphCodes: codes,
      name: desc.name || spec.defaultName, nameEditable: true,
      price: desc.price, hunger: desc.hunger, mood: desc.mood,
      guts: Array.isArray(desc.guts) ? desc.guts.slice() : [0, 0, 0, 0, 0],
      addedKey: desc.key, virtual: true,
    };
    state.recordAttrs.push(attrs);
    state.addedSeq = Math.max(state.addedSeq || 0, desc.seq || 0);
    reindexAddedRecords();
    return { blocks: createdBlocks, attrs: attrs, desc: desc };
  }

  function addNewRecord(category) {
    if (!state.loaded || state.itemMode || !state.archive || !state.blob) {
      setStatus('请先载入人物模板，再新增记录', 'err');
      return null;
    }
    if (typeof category === 'string') category = ADDABLE_CATS[category];
    const RB = PS.VdpRecordBuilder;
    if (!RB || !RB.SPECS || !RB.SPECS[category]) return null;
    const spec = RB.SPECS[category];
    if (state.current >= 0 && state.blocks[state.current]) syncDocToBlock(state.current);
    const used = RB.collectExistingIds(state.blob, state.archive)
      .concat((state.addedRecords || []).map((d) => d.id));
    const id = RB.nextRecordId(used);
    if (!id) { setStatus('记录 ID 已耗尽，无法新增', 'err'); return null; }
    const seq = (state.addedSeq || 0) + 1;
    const key = 'new_' + category + '_' + seq;
    const desc = RB.defaultDescriptor(category, id, key);
    desc.seq = seq;
    desc.frames = spec.frames.map((f) => ({ w: f[0], h: f[1] }));
    state.addedSeq = seq;
    const created = appendVirtualAddedRecord(desc);
    if (!created) return null;
    refreshRecordBlockLabels(state.blocks);
    buildCats();
    renderCatalog();
    renderRecordAttrPanel();
    updateTransformSwitch();
    if (created.blocks.length) selectBlock(created.blocks[0].i);
    setStatus('已新增' + spec.label + '记录（' + desc.frames.length + ' 帧，ID 0x' + id.toString(16).toUpperCase() + '），导出时写入记录链');
    notifyStashChange();
    return desc;
  }

  // 删除记录后重选当前素材：优先保持原选中块，其次按原下标夹取相邻块
  function reselectAfterBlockRemoval(oldCurBlock, oldIdx, nextBlocks) {
    state.current = -1;
    const keptCur = oldCurBlock ? nextBlocks.indexOf(oldCurBlock) : -1;
    if (keptCur >= 0) {
      selectBlock(keptCur);
    } else if (nextBlocks.length) {
      const fallback = Math.max(0, Math.min(nextBlocks.length - 1, oldIdx >= 0 ? oldIdx : 0));
      selectBlock(fallback);
    } else {
      updateButtons();
    }
  }

  // 删除记录会重排块下标：同步壁纸预览选中的 wallIndex；被删则复位，
  // activeWallBlock 会自动回退到剩余的第一张壁纸
  function remapWallIndexAfterBlockRemoval(oldWallBlock, nextBlocks) {
    if (oldWallBlock) {
      const ni = nextBlocks.indexOf(oldWallBlock);
      state.wallIndex = ni >= 0 ? ni : -1;
    } else if (state.wallIndex >= 0 && state.wallIndex >= nextBlocks.length) {
      state.wallIndex = -1;
    }
  }

  // 删除虚拟新增记录：
  // 移除描述符、虚拟块与虚拟记录属性，重编块下标和虚拟 recordIndex，保持导出与草稿一致。
  function removeAddedRecord(addedKey) {
    if (!state.loaded || state.itemMode || !addedKey) return false;
    const desc = (state.addedRecords || []).find((d) => d && d.key === addedKey);
    if (!desc) return false;
    const RB = PS.VdpRecordBuilder;
    const spec = (RB && RB.SPECS) ? RB.SPECS[desc.category] : null;
    const label = (spec && spec.label) || '记录';
    if (state.current >= 0 && state.blocks[state.current]) syncDocToBlock(state.current);
    const oldCurBlock = (state.current >= 0 && state.blocks) ? state.blocks[state.current] : null;
    const oldIdx = state.current;
    const oldWallBlock = (state.wallIndex >= 0 && state.blocks) ? state.blocks[state.wallIndex] : null;
    const nextBlocks = (state.blocks || []).filter((b) => !(b && b._virtualNew && b._addedKey === addedKey));
    nextBlocks.forEach((b, idx) => { b.i = idx; });
    state.blocks = nextBlocks;
    remapWallIndexAfterBlockRemoval(oldWallBlock, nextBlocks);
    state.addedRecords = (state.addedRecords || []).filter((d) => !(d && d.key === addedKey));
    reindexAddedRecords();
    state.recordAttrs = (state.recordAttrs || []).filter((r) => !(r && r.addedKey === addedKey));
    if (state.recordAttrDirty) state.recordAttrDirty.delete('added:' + addedKey);
    if (state.recordAttrKey === 'added:' + addedKey) state.recordAttrKey = null;
    // 被删记录若正是指定变身目标：清空目标并撤销本次写回（导出保持原卡字节）
    const kind = state.transformTrigger;
    const id = (desc.id | 0) & 0xffff;
    if (kind && TRANSFORM_CAT[kind] === desc.category && Number(state.transformTargetId) === id) {
      state.transformTargetId = null;
      state.transformDirty = false;
    }
    if (id) {
      const baked = parseCharTransformTarget(state.blob, state.archive);
      if (baked && baked.id === id && TRANSFORM_CAT[baked.kind] === desc.category) {
        state.transformClear = true;
      }
    }
    refreshRecordBlockLabels(state.blocks);
    buildCats();
    renderCatalog();
    renderRecordAttrPanel();
    updateTransformSwitch();
    reselectAfterBlockRemoval(oldCurBlock, oldIdx, nextBlocks);
    const idHex = '0x' + id.toString(16).toUpperCase();
    setStatus('已删除新增' + label + '记录（ID ' + idHex + '），导出时不再写入');
    notifyStashChange();
    return true;
  }

  // 原链已有记录删除键：按类别 + 类别内记录下标标识（不修改 state.blob 偏移，导出重建链时跳过）
  function existingRecordDeletionKey(category, recordIndex) {
    return 'del:' + category + ':' + recordIndex;
  }

  // 把一条原链已有记录标记为删除（纯状态更新，不渲染；供 UI 删除与草稿恢复共用）
  function applyExistingRecordRemoval(category, recordIndex) {
    if (!state.loaded || state.itemMode || !state.archive) return null;
    if (!Number.isFinite(category) || !Number.isFinite(recordIndex)) return null;
    const cat = (state.archive.categories || []).find((c) => c.index === category);
    const rec = cat && cat.records ? cat.records[recordIndex] : null;
    if (!rec) return null;
    const key = existingRecordDeletionKey(category, recordIndex);
    const dup = (state.deletedRecords || []).find((d) => d && (d.key === key ||
      (d.category === category && d.recordIndex === recordIndex)));
    if (dup) return null;
    let id = 0;
    const b = rec.bodyOffset;
    if (typeof b === 'number' && state.blob && b >= 0 && b + 0x5c <= state.blob.length) {
      id = (state.blob[b + 0x5a] << 8) | state.blob[b + 0x5b];
    }
    const oldWallBlock = (state.wallIndex >= 0 && state.blocks) ? state.blocks[state.wallIndex] : null;
    const nextBlocks = (state.blocks || []).filter((blk) => {
      if (!blk || blk._virtualNew) return true;
      const slot = blk._slot;
      return !(slot && slot.category === category && slot.record === recordIndex);
    });
    nextBlocks.forEach((blk, idx) => { blk.i = idx; });
    state.blocks = nextBlocks;
    remapWallIndexAfterBlockRemoval(oldWallBlock, nextBlocks);
    const removedAttrKeys = [];
    state.recordAttrs = (state.recordAttrs || []).filter((r) => {
      const hit = r && !r.virtual && r.category === category && r.recordIndex === recordIndex;
      if (hit) removedAttrKeys.push(r.key);
      return !hit;
    });
    removedAttrKeys.forEach((k) => {
      if (state.recordAttrDirty) state.recordAttrDirty.delete(k);
      if (state.recordAttrKey === k) state.recordAttrKey = null;
    });
    // 指定变身目标被删：清空当前目标；若原卡字节本身引用该记录，导出时清空角色块变身字段
    const kind = state.transformTrigger;
    if (id && kind && TRANSFORM_CAT[kind] === category && Number(state.transformTargetId) === id) {
      state.transformTargetId = null;
      state.transformDirty = false;
    }
    if (id) {
      const baked = parseCharTransformTarget(state.blob, state.archive);
      if (baked && baked.id === id && TRANSFORM_CAT[baked.kind] === category) {
        state.transformClear = true;
      }
    }
    const spec = PS.VdpRecordBuilder && PS.VdpRecordBuilder.SPECS ? PS.VdpRecordBuilder.SPECS[category] : null;
    const desc = {
      key: key,
      category: category,
      recordIndex: recordIndex,
      id: id,
      label: (spec && spec.label) || '',
    };
    state.deletedRecords = state.deletedRecords || [];
    state.deletedRecords.push(desc);
    return desc;
  }

  function removeExistingRecord(category, recordIndex) {
    if (!state.loaded || state.itemMode) return false;
    if (state.current >= 0 && state.blocks[state.current]) syncDocToBlock(state.current);
    const oldCurBlock = (state.current >= 0 && state.blocks) ? state.blocks[state.current] : null;
    const oldIdx = state.current;
    const desc = applyExistingRecordRemoval(category, recordIndex);
    if (!desc) return false;
    refreshRecordBlockLabels(state.blocks);
    buildCats();
    renderCatalog();
    renderRecordAttrPanel();
    updateTransformSwitch();
    reselectAfterBlockRemoval(oldCurBlock, oldIdx, state.blocks);
    const spec = PS.VdpRecordBuilder && PS.VdpRecordBuilder.SPECS ? PS.VdpRecordBuilder.SPECS[category] : null;
    const label = (spec && spec.label) || desc.label || '记录';
    const idHex = desc.id ? ('0x' + desc.id.toString(16).toUpperCase()) : '无 ID';
    setStatus('已删除' + label + '记录（ID ' + idHex + '），导出时从记录链移除');
    notifyStashChange();
    return true;
  }

  function renderMeta() {
    $('dsName').value = state.meta.name || '';
    const plainId = $('dsId');
    const idLabel = $('dsIdLabel');
    const itemMode = !!state.itemMode;
    // 自制人物：内部编号自动生成（idn_O + 时间戳前 6 位 + _01），界面不显示、不给用户填；
    // 单品道具卡仍保留可编辑的编号输入框
    if (plainId) plainId.value = state.meta.id || '';
    if (idLabel) idLabel.hidden = !itemMode;
    const genderEl = $('dsGender');
    if (genderEl) {
      genderEl.value = state.gender ? '1' : '0';
      genderEl.disabled = !!state.itemMode || !state.loaded;
    }
    const itemEl = $('dsItemDisplay');
    if (itemEl) {
      const it = state.itemText;
      itemEl.value = (it && it.glyphEditable) ? it.glyphText : '';
      itemEl.disabled = !it || !it.glyphEditable;
      itemEl.classList.remove('invalid');
    }
    const tf = state.textFields || {};
    const merged = state.mergedKeys || [];
    for (const el of document.querySelectorAll('[data-txt]')) {
      const key = el.dataset.txt;
      el.value = tf[key] || '';
      el.disabled = !state.textFields || merged.indexOf(key) >= 0
        || (key === 'shortName' && !state.shortNameEditable);
      el.classList.remove('invalid');
    }
    const det = $('dsTextsDetails');
    if (det) {
      const sum = det.querySelector('summary');
      if (sum) {
        const notes = [];
        if (merged.length) notes.push('求婚台词与饿了台词共用一栏，此时只可编辑求婚台词');
        if (!state.shortNameEditable) notes.push('该卡片的短路名不支持编辑（已置灰）');
        sum.title = notes.length ? notes.join('；') : '所有台词与角色名均可编辑';
      }
    }
  }

  // --------------------------------------------------- chain record attrs ----
  // 每条链记录（食物/点心/饰品/壁纸等）的名称与价格/饱腹/心情/GUTS 属性面板。
  // 数据来自 PS.VdpRecordAttrs.parseArchive(state.blob, state.archive)；
  // 编辑只改内存副本并记入 state.recordAttrDirty，导出时统一写回并重算校验和。
  function currentRecordAttr() {
    const list = state.recordAttrs || [];
    if (!list.length) return null;
    const key = state.recordAttrKey;
    return list.find((r) => r.key === key) || list[0];
  }

  function renderRecordAttrPanel() {
    const host = $('dsRecordAttrPanel');
    if (!host) return;
    const list = state.recordAttrs || [];
    if (!list.length) { host.hidden = true; return; }
    host.hidden = false;
    const sel = $('dsRecSelect');
    if (sel) {
      const prev = state.recordAttrKey;
      sel.innerHTML = '';
      list.forEach((r) => {
        const opt = document.createElement('option');
        opt.value = r.key;
        opt.textContent = '[' + r.label + '] ' + r.name;
        sel.appendChild(opt);
      });
      const target = list.some((r) => r.key === prev) ? prev : list[0].key;
      state.recordAttrKey = target;
      sel.value = target;
    }
    syncRecordAttrFields();
  }

  function syncRecordAttrFields() {
    const r = currentRecordAttr();
    if (!r) return;
    const typeEl = $('dsRecType');
    if (typeEl) {
      const parts = [];
      typeEl.textContent = r.label;
    }
    const nameEl = $('dsRecName');
    if (nameEl) {
      nameEl.value = r.name;
      nameEl.maxLength = r.glyphCap;
      nameEl.disabled = !r.nameEditable;
      nameEl.classList.remove('invalid');
    }
    const setNum = (id, v) => { const el = $(id); if (el) el.value = v; };
    setNum('dsRecPrice', r.price);
    setNum('dsRecHunger', r.hunger);
    setNum('dsRecMood', r.mood);
    document.querySelectorAll('#dsRecGuts [data-guts]').forEach((el) => {
      const k = el.dataset.guts;
      const idx = (PS.VdpRecordAttrs && PS.VdpRecordAttrs.GUTS_KEYS)
        ? PS.VdpRecordAttrs.GUTS_KEYS.indexOf(k) : -1;
      el.value = idx >= 0 ? r.guts[idx] : 0;
    });
    const st = $('dsRecStatus');
    if (st) {
      st.textContent = state.recordAttrDirty.has(r.key)
        ? '已修改 ' + (state.recordAttrDirty.size) + ' 条记录属性（导出时生效）'
        : '';
    }
  }

  function selectRecordAttrByBlock(block) {
    const RA = PS.VdpRecordAttrs;
    if (!RA || !block || !block._slot || !state.recordAttrs) return;
    const rec = RA.recordForSlot(state.recordAttrs, block._slot);
    if (rec && rec.key !== state.recordAttrKey) {
      state.recordAttrKey = rec.key;
      const sel = $('dsRecSelect');
      if (sel) sel.value = rec.key;
      syncRecordAttrFields();
    }
  }

  function commitRecordAttrEdit(field, value) {
    const RA = PS.VdpRecordAttrs;
    const r = currentRecordAttr();
    if (!RA || !r) return;
    const edits = {};
    if (field === 'name') {
      if (!r.nameEditable) return;
      let codes;
      try { codes = RA.encodeGlyphs(value); }
      catch (e) {
        const el = $('dsRecName');
        if (el) el.classList.add('invalid');
        setStatus('显示名非法：' + e.message, 'err');
        return;
      }
      if (codes.length > r.glyphCap) {
        const el = $('dsRecName');
        if (el) el.classList.add('invalid');
        setStatus('显示名过长（可用 ' + r.glyphCap + ' 字符）', 'err');
        return;
      }
      const el = $('dsRecName');
      if (el) el.classList.remove('invalid');
      edits.name = value;
    } else {
      const rule = {
        price: [RA.PRICE_MIN, RA.PRICE_MAX],
        hunger: [RA.HUNGER_MIN, RA.HUNGER_MAX],
        mood: [RA.MOOD_MIN, RA.MOOD_MAX],
      }[field];
      const num = Number(value);
      if (!isFinite(num)) return;
      edits[field] = RA.clamp(num, rule[0], rule[1]);
    }
    // 先在内存校验（writeRecord 要求 rec.nameEditable 等），再更新内存副本
    r[field] = edits[field];
    if (r.addedKey) syncAddedRecordFromAttrs(r.addedKey);
    state.recordAttrDirty.add(r.key);
    syncRecordAttrFields();
    const sel = $('dsRecSelect');
    if (sel) {
      const opt = Array.from(sel.options).find((o) => o.value === r.key);
      if (opt) {
        const suffix = r.virtual || r.bodyOff < 0 ? ' (新增)' : (' @0x' + r.bodyOff.toString(16));
        opt.textContent = '[' + (r.pps ? r.pps + ' · ' + r.label : r.label) + '] ' + r.name + suffix;
      }
    }
    updateBadge();
    notifyStashChange();
  }

  function commitRecordAttrGuts(key, value) {
    const RA = PS.VdpRecordAttrs;
    const r = currentRecordAttr();
    if (!RA || !r) return;
    const idx = RA.GUTS_KEYS.indexOf(key);
    if (idx < 0) return;
    const num = Number(value);
    if (!isFinite(num)) return;
    r.guts[idx] = RA.clamp(num, RA.GUTS_MIN, RA.GUTS_MAX);
    if (r.addedKey) syncAddedRecordFromAttrs(r.addedKey);
    state.recordAttrDirty.add(r.key);
    syncRecordAttrFields();
    updateBadge();
    notifyStashChange();
  }

  // ------------------------------------------------------------ catalogue ----
  function drawBlockToCanvas(block, canvas) {
    const w = block.w, h = block.h;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const d = img.data;
    for (let i = 0; i < w * h; i++) {
      const idx = block.pixels[i];
      const o = i * 4;
      if (!idx) { d[o + 3] = 0; continue; }
      const rgb = v565ToRgb(block.pal565[idx] || 0);
      d[o] = rgb[0]; d[o + 1] = rgb[1]; d[o + 2] = rgb[2]; d[o + 3] = 255;
    }
    ctx.clearRect(0, 0, w, h);
    ctx.putImageData(img, 0, 0);
  }

  const ROM_CAT_OF_ITEM = {
    character: 'character', food: 'food', snack: 'snack', accessory: 'accessory',
    wall: 'wallpaper', navbar: 'nav', button: 'icon', clothes: 'clothes',
  };

  function makeCatalogThumb(b, cat) {
    const btn = document.createElement('button');
    btn.className = 'ds-thumb';
    btn.dataset.i = b.i;
    btn.dataset.item = cat.key;
    btn.title = cat.label + ' · ' + b._short + ' · ' + b.w + '×' + b.h + ' · ' + b.c + ' 色' +
      (b._detail ? ' · ' + b._detail : '');
    const scale = Math.max(1, Math.min(2, Math.floor(96 / Math.max(b.w, b.h))));
    const cv = document.createElement('canvas');
    cv.style.width = (b.w * scale) + 'px';
    cv.style.height = (b.h * scale) + 'px';
    drawBlockToCanvas(b, cv);
    b._thumb = cv;
    btn.appendChild(cv);
    const lab = document.createElement('span');
    lab.className = 'ds-thumb-label';
    lab.textContent = b._short;
    btn.appendChild(lab);
    btn.addEventListener('click', () => selectBlock(b.i));
    // 拖拽缩略图到另一张缩略图：交换两张图片的位置（要求尺寸与色数一致）
    btn.draggable = true;
    btn.addEventListener('dragstart', (e) => {
      state.thumbDrag = b.i;
      try {
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(b.i));
        }
      } catch (_) {}
      btn.classList.add('swap-dragging');
    });
    btn.addEventListener('dragend', () => clearThumbSwapState());
    btn.addEventListener('dragover', (e) => {
      if (state.thumbDrag == null || state.thumbDrag === b.i) return;
      e.preventDefault();
      e.stopPropagation();
      try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      document.querySelectorAll('#dsCats .ds-thumb.swap-hover').forEach((el) => {
        if (el !== btn) el.classList.remove('swap-hover');
      });
      btn.classList.add('swap-hover');
    });
    btn.addEventListener('dragleave', (e) => {
      if (!btn.contains(e.relatedTarget)) btn.classList.remove('swap-hover');
    });
    btn.addEventListener('drop', (e) => {
      if (state.thumbDrag == null) return;
      e.preventDefault();
      e.stopPropagation();
      const src = state.thumbDrag;
      clearThumbSwapState();
      if (src !== b.i) swapBlockPositions(src, b.i);
    });
    return btn;
  }

  function clearThumbSwapState() {
    state.thumbDrag = null;
    document.querySelectorAll('#dsCats .ds-thumb.swap-dragging, #dsCats .ds-thumb.swap-hover').forEach((el) => {
      el.classList.remove('swap-dragging');
      el.classList.remove('swap-hover');
    });
  }

  function renderCatalog() {
    const host = $('dsCats');
    host.innerHTML = '';
    host.hidden = false;
    for (const cat of state.cats) {
      const group = document.createElement('div');
      group.className = 'ds-cat' + (cat.blocks.length ? '' : ' ds-cat-empty');
      group.dataset.item = cat.key;

      const head = document.createElement('div');
      head.className = 'ds-cat-head';
      const romCat = ROM_CAT_OF_ITEM[cat.key];
      const catIndex = GROUP_CAT_INDEX[cat.key];
      const canAdd = typeof catIndex === 'number';
      head.innerHTML = '<span class="ds-cat-no">' + cat.no + '</span>' +
        '<span class="ds-cat-name">' + cat.label + '</span>' +
        '<span class="ds-cat-count">' + cat.blocks.length + ' 块</span>' +
        (canAdd ? '<button type="button" class="ds-add-btn" data-add="' + cat.key + '" title="新增一条' + cat.label + '记录（导出时写入记录链）">+ 新增</button>' : '') +
        (romCat ? '<button type="button" class="ds-pick-btn" title="从已导入的 PS ROM 中重新选择「' + cat.label + '」模板">选模板</button>' : '');
      const addBtn = head.querySelector('.ds-add-btn');
      if (addBtn) {
        addBtn.addEventListener('click', () => addNewRecord(cat.key));
      }
      const pickBtn = head.querySelector('.ds-pick-btn');
      if (pickBtn) {
        pickBtn.addEventListener('click', () => {
          if (window.PS && window.PS.RomImporter) window.PS.RomImporter.openCategoryDialog(romCat, 'vdp');
        });
      }
      group.appendChild(head);

      const sub = document.createElement('div');
      sub.className = 'ds-cat-sub';
      sub.textContent = cat.hint;
      group.appendChild(sub);

      if (!cat.blocks.length) {
        const miss = document.createElement('div');
        miss.className = 'ds-cat-missing';
        miss.textContent = cat.missing;
        group.appendChild(miss);
        host.appendChild(group);
        continue;
      }

      if (canAdd) {
        // 食物 / 零食 / 玩具 / 饰品：按记录分组展示（每记录独立标题，食物/零食/玩具逐记录指定变身）
        const recMap = new Map();
        for (const b of cat.blocks) {
          const recIdx = (b._slot && typeof b._slot.record === 'number') ? b._slot.record : -1;
          if (!recMap.has(recIdx)) recMap.set(recIdx, []);
          recMap.get(recIdx).push(b);
        }
        const recEntries = Array.from(recMap.entries());
        const multi = recEntries.length > 1;
        recEntries.forEach(([recIdx, arr], idx) => {
          const recWrap = document.createElement('div');
          recWrap.className = 'ds-rec-group';
          recWrap.dataset.category = cat.key;
          const recHead = document.createElement('div');
          recHead.className = 'ds-rec-head';
          const attr = (state.recordAttrs || []).find((r) =>
            r && r.category === catIndex && r.recordIndex === recIdx);
          const recName = document.createElement('span');
          recName.className = 'ds-rec-name';
          const base = cat.key === 'accessory' ? '饰品' : cat.label;
          let label = multi ? (base + ' ' + (idx + 1)) : (base + '记录');
          if (attr && attr.name) label += ' · ' + attr.name;
          if (attr && attr.virtual) label += '（新增）';
          recName.textContent = label;
          recHead.appendChild(recName);
          const addedDesc = addedRecordForBlock(arr[0]);
          let existingDeletable = false;
          if (!addedDesc && typeof catIndex === 'number' && recIdx >= 0 && state.archive && state.archive.categories) {
            const archCat = state.archive.categories.find((c) => c.index === catIndex);
            existingDeletable = !!(archCat && archCat.records && archCat.records[recIdx]);
          }
          if (addedDesc || existingDeletable) {
            const what = cat.key === 'accessory' ? '饰品' : cat.label;
            const dbtn = document.createElement('button');
            dbtn.type = 'button';
            dbtn.className = 'ds-del-btn';
            dbtn.textContent = '删除';
            if (addedDesc) {
              dbtn.dataset.deleteAdded = addedDesc.key;
              dbtn.title = '删除该新增' + what + '记录（导出时不再写入记录链）';
              dbtn.addEventListener('click', () => removeAddedRecord(addedDesc.key));
            } else {
              dbtn.dataset.deleteCategory = String(catIndex);
              dbtn.dataset.deleteRecord = String(recIdx);
              dbtn.title = '删除该' + what + '记录（导出时从记录链移除，第 ' + (recIdx + 1) + ' 条）';
              dbtn.addEventListener('click', () => removeExistingRecord(catIndex, recIdx));
            }
            recHead.appendChild(dbtn);
          }
          if (cat.key === 'food' || cat.key === 'snack' || cat.key === 'toy') {
            const id = recordIdForBlock(arr[0]);
            const tbtn = document.createElement('button');
            tbtn.type = 'button';
            tbtn.className = 'ds-transform-btn';
            tbtn.dataset.trigger = cat.key;
            if (id) tbtn.dataset.recordId = String(id); else tbtn.disabled = true;
            tbtn.textContent = '指定变身';
            if (id) {
              tbtn.addEventListener('click', () => setTransformTrigger(cat.key, id));
            } else {
              tbtn.title = '该' + (TRANSFORM_LABEL[cat.key] || cat.label) + '记录缺少有效 ID / 路线，无法指定变身';
            }
            recHead.appendChild(tbtn);
          }
          recWrap.appendChild(recHead);
          const grid = document.createElement('div');
          grid.className = 'ds-cat-grid';
          for (const b of arr) grid.appendChild(makeCatalogThumb(b, cat));
          recWrap.appendChild(grid);
          group.appendChild(recWrap);
        });
      } else {
        const grid = document.createElement('div');
        grid.className = 'ds-cat-grid';
        let lastSetNo = 0;
        const CN_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
        for (const b of cat.blocks) {
          if (cat.key === 'clothes') {
            const m = /^服装套(\d+)/.exec(b._short || '');
            const setNo = m ? +m[1] : 0;
            if (setNo && lastSetNo && setNo !== lastSetNo) {
              const div = document.createElement('div');
              div.className = 'ds-cat-divider';
              div.innerHTML = '<span>套' + (CN_NUM[setNo] || setNo) + '</span>';
              grid.appendChild(div);
            }
            if (setNo) lastSetNo = setNo;
          }
          grid.appendChild(makeCatalogThumb(b, cat));
        }
        group.appendChild(grid);
      }
      host.appendChild(group);
    }
    updateTransformSwitch();
  }

  function highlightThumb() {
    document.querySelectorAll('#dsCats .ds-thumb').forEach((el) => {
      el.classList.toggle('active', +el.dataset.i === state.current);
    });
  }

  function refreshThumb(block) {
    if (block && block._thumb) drawBlockToCanvas(block, block._thumb);
  }

  // ------------------------------------------------------------- editing ----
  function paletteHex(block) {
    const out = new Array(16).fill('#808080');
    for (let k = 1; k < block.c; k++) out[k] = rgbToHex(v565ToRgb(block.pal565[k] || 0));
    return out;
  }

  function isWallBlock(b) {
    return !!(b && b.w === PREVIEW_W && b.h === PREVIEW_H);
  }

  // 人物预览 / 场景预览使用的壁纸背景：最后一次点击过的壁纸；没点过时退回第一张壁纸
  function activeWallBlock() {
    if (state.wallIndex >= 0) {
      const w = state.blocks[state.wallIndex];
      if (isWallBlock(w)) return w;
    }
    return state.blocks.find(isWallBlock) || null;
  }

  function selectBlock(i) {
    const block = state.blocks[i];
    if (!block) return;
    if (state.anim.accDragging) onAccDragEnd(null);
    // 先把上一个 doc 的像素同步回它的块（防御：万一有未 commit 的修改）
    if (state.current >= 0 && state.current !== i) syncDocToBlock(state.current);

    if (isWallBlock(block)) state.wallIndex = i;
    if (block._group === 'button') {
      const entries = menuButtonEntries();
      const hit = entries.find((e) => e.block.i === i);
      if (hit) state.anim.menuSlot = hit.slot;
    }
    state.current = i;
    // 选中人物素材块时：暂停动画预览并固定显示该块对应的帧；点「播放」再继续轮播
    const pinFrame = frameForCharacterBlock(block);
    if (pinFrame !== null) {
      state.anim.pinnedFrame = pinFrame;
      if (state.anim.playing) {
        state.anim.playing = false;
        stopAnimLoop();
      }
    } else {
      state.anim.pinnedFrame = null;
    }
    updateAnimControls();
    let doc = block._doc;
    if (!doc) {
      doc = new PS.PixelDocument({ id: 'vdp-blk-' + i, label: block._cat, width: block.w, height: block.h, frames: 1 });
      doc.palette = paletteHex(block);
      doc.frames[0].set(block.pixels);
      block._doc = doc;
      initAccessoryDocMeta(block, doc);
      block.pixels = doc.frames[0]; // 之后共享同一 Uint8Array
    }
    state.doc = doc;
    state.view.setDoc(doc);
    state.tools.setDoc(doc);
    state.tools.setColor(state.color);
    state.zoom = fitZoom(block.w, block.h);
    state.view.setZoom(state.zoom);
    state.zoom = state.view.zoom;
    if (hooks.onZoomChange) hooks.onZoomChange(state.zoom);
    state.gridOn = block.w <= 64 && block.h <= 64;
    state.view.setGrid(state.gridOn);
    if (hooks.onGridChange) hooks.onGridChange(state.gridOn);
    state.view.applySize();

    if (state.color <= 0 || state.color >= block.c) state.color = block.c > 1 ? 1 : 0;
    state.tools.setColor(state.color);

    let accTitle = '';
    if (block._group === 'accessory') {
      const info = accessoryRecordInfo(block);
      accTitle = (info && info.hasTable)
        ? ' · 饰品位置表'
        : ' · 使用默认饰品位置';
    }
    $('dsTitle').textContent = (block._groupLabel ? block._groupLabel + ' · ' : '') +
      block._cat + ' · ' + block.w + '×' + block.h + accTitle;
    $('dsBadge').textContent = '#' + (i + 1) + (isBlockEdited(block) ? ' · 已改' : '');
    $('dsCursor').textContent = '';
    $('dsCanvasScroll').hidden = false;
    $('dsStageHint').hidden = false;
    buildPalette();
    highlightThumb();
    updateColorEditor();
    refreshAccPanel();
    selectRecordAttrByBlock(block);
    renderPreview();
    updateInfo();
    updateButtons();
  }

  function syncDocToBlock(i) {
    const b = state.blocks[i];
    if (!b || !b._doc) return;
    b.pixels = b._doc.frames[0];
  }

  function notifyStashChange() {
    if (hooks.onStashChange) {
      try { hooks.onStashChange(); } catch (e) { /* ignore */ }
    }
  }

  function onDocChange() {
    const block = state.blocks[state.current];
    if (!block || !block._doc) return;
    block.pixels = block._doc.frames[0];
    if (!state._skipDocEditedMark) block.edited = true;
    state._skipDocEditedMark = false;
    refreshThumb(block);
    renderPreview();
    updateInfo();
    updateBadge();
    notifyStashChange();
  }

  function onHistoryRestore() {
    const block = state.blocks[state.current];
    if (!block || !block._doc) return;
    block.pixels = block._doc.frames[0];
    const pal = state.doc && state.doc.palette ? state.doc.palette : [];
    for (let k = 1; k < block.c && k < pal.length; k++) {
      const rgb = hexToRgb(pal[k]);
      if (rgb) block.pal565[k] = rgbToV565(rgb[0], rgb[1], rgb[2]);
    }
    // 坐标表也进 PixelDocument 快照：撤销/重做后同步记录缓存与兄弟块；
    // 仅坐标表变化时不把像素块标成已改（避免误触发像素重写）。
    const accChanged = syncAccessoryCacheFromDoc(block);
    state._skipDocEditedMark = accChanged;
    buildPalette();
    updateColorEditor();
    if (accPanel) accPanel.refresh();
    renderPreview();
    updateInfo();
    updateBadge();
    notifyStashChange();
  }

  // 拖入文件：VDP JPG 替换骨架；普通图片拖到左侧素材缩略图上按序导入连续素材，
  // 拖到工作区其他位置则按尺寸与文件名自动匹配到素材（素材包批量导入）。
  async function handleDroppedFiles(fileList, dropTarget) {
    const isImg = (f) => /^image\//i.test(f.type || '') || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(f.name || '');
    const imgs = Array.from(fileList || []).filter(isImg);
    if (!imgs.length) {
      setStatus('拖入的文件不是图片，支持 PNG / JPG / WebP / GIF / BMP', 'err');
      return;
    }
    if (imgs.length === 1 && /\.jpe?g$/i.test(imgs[0].name || '')) {
      try {
        const bytes = new Uint8Array(await imgs[0].arrayBuffer());
        const parsed = PS.VdpFormat && PS.VdpFormat.parse(bytes);
        if (parsed && parsed.ok) { loadFile(imgs[0]); return; }
      } catch (_) {}
    }
    const thumb = dropTarget && dropTarget.closest ? dropTarget.closest('#dsCats .ds-thumb') : null;
    if (!thumb) {
      await importAssetPack(imgs);
      return;
    }
    if (!state.loaded || !state.blocks.length) {
      setStatus('请先载入模板或 VDP JPG 再导入参考图', 'err');
      if (hooks.toast) hooks.toast('请先载入模板或 VDP JPG 再导入参考图', 'err');
      return;
    }
    const start = Number(thumb.dataset.i);
    if (!Number.isFinite(start) || start < 0 || start >= state.blocks.length) return;
    const use = imgs.slice(0, state.blocks.length - start);
    if (!use.length) return;
    for (let i = 0; i < use.length; i++) {
      selectBlock(start + i);
      await importReferenceImage(use[i]);
    }
    if (state.current !== start) selectBlock(start);
    if (imgs.length > use.length) {
      setStatus('已导入 ' + use.length + ' 张（超出素材数的 ' + (imgs.length - use.length) + ' 张已忽略）', 'warn');
    }
  }

  // 导入参考图到当前画板：小于画板时原尺寸居中贴入（不拉伸/压缩），
  // 32×32 参考图即便略大于画板也按原尺寸居中贴入（边缘允许被裁一点，不缩放），
  // 其余大于画板时等比裁切填满；按图片自动取 16 色并降色。
  async function applyImageToCurrentBlock(img, opts) {
    const silent = !!(opts && opts.silent);
    const block = state.blocks[state.current];
    if (!block || !state.doc || !state.tools) return null;
    const fitsInside = img.width <= block.w && img.height <= block.h;
    const is32 = img.width === 32 && img.height === 32;
    const clipped = !fitsInside && is32;
    const rgba = PS.quantize.scaleImageToRGBA(img, block.w, block.h, clipped ? 'native-clip' : 'native');
    const extracted = PS.quantize.extractPalette(rgba, 15);
    const palette = [null].concat(extracted);
    const indices = PS.quantize.quantizeToPalette(rgba, palette, {});
    state.tools._pushHistory();
    const maxSlot = Math.min(16, block.c);
    for (let k = 1; k < maxSlot; k++) {
      const hex = palette[k] || '#FFFFFF';
      const rgb = hexToRgb(hex) || [255, 255, 255];
      block.pal565[k] = rgbToV565(rgb[0], rgb[1], rgb[2]);
      state.doc.palette[k] = hex;
    }
    state.doc.palette[0] = null;
    const frame = state.doc.frames[state.doc.activeFrame];
    for (let i = 0; i < frame.length; i++) {
      const v = indices[i];
      frame[i] = v > 0 && v < maxSlot ? v : 0;
    }
    block.paletteEdited = true;
    state.view.render();
    buildPalette();
    updateColorEditor();
    state.tools._commit();
    const msg = '参考图已导入「' + (block._short || block._cat) + '」' +
      (fitsInside ? '（原图 ' + img.width + '×' + img.height + ' 原尺寸居中贴入，不缩放）'
        : (clipped ? '（原图 ' + img.width + '×' + img.height + ' 原尺寸居中贴入，超出画板部分已裁剪，不缩放）' : '')) +
      '，按图片取 16 色并降色到 ' + block.w + '×' + block.h;
    if (!silent) {
      setStatus(msg);
      if (hooks.toast) hooks.toast(msg, 'ok');
    }
    notifyStashChange();
    return { fitsInside: fitsInside, clipped: clipped, msg: msg };
  }

  async function importReferenceImage(file) {
    if (!file) return;
    const block = state.blocks[state.current];
    if (!block || !state.doc || !state.tools) {
      setStatus('请先选择要导入参考图的素材', 'err');
      if (hooks.toast) hooks.toast('请先选择要导入参考图的素材', 'err');
      return;
    }
    try {
      const img = await PS.quantize.loadImageFile(file);
      await applyImageToCurrentBlock(img);
    } catch (err) {
      setStatus('参考图导入失败：' + err.message, 'err');
      if (hooks.toast) hooks.toast('参考图导入失败：' + err.message, 'err');
    }
  }

  // ---- 素材包批量导入：按尺寸与文件名自动匹配 ----
  function packCompactName(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
  }

  // 从文件名推断目标分组 / 子类型 / 序号；尺寸标记（如 30x36、128×72）不参与序号匹配。
  function parsePackFileName(fileName) {
    const base = String(fileName || '').replace(/\\/g, '/').split('/').pop().replace(/\.[^.]+$/, '');
    const cleaned = base.toLowerCase().replace(/\d+\s*[x×*]\s*\d+/g, ' ');
    const compact = packCompactName(cleaned);
    const nums = (cleaned.match(/\d+/g) || []).map(Number);
    const has = function () {
      for (let i = 0; i < arguments.length; i++) {
        if (compact.indexOf(arguments[i]) >= 0) return true;
      }
      return false;
    };
    let group = '', role = '';
    if (has('下载图标', '下载', 'download', 'dlicon')) {
      group = 'downloadIcon'; role = 'download';
    } else if (has('导航栏', '顶部横幅', '底部横幅', '横幅', 'navbar', 'banner', 'nav')) {
      group = 'navbar';
      if (has('顶部', 'top')) role = 'top';
      else if (has('底部', 'bottom')) role = 'bottom';
    } else if (has('服装套', '套装', 'clothesset', 'clotheset', 'outfit', 'suit')) {
      group = 'clothes'; role = 'clothesSet';
    } else if (has('成人立绘', '成人', 'adult', 'portrait')) {
      group = 'character'; role = 'adult';
    } else if (has('服装a', '服a', 'clothesa', 'clothea')) {
      group = 'character'; role = 'clothesA';
    } else if (has('服装b', '服b', 'clothesb', 'clotheb')) {
      group = 'character'; role = 'clothesB';
    } else if (has('饰品', '配饰', 'accessory', 'acc')) {
      group = 'accessory';
      if (has('大', 'big')) role = 'accBig';
      else if (has('小', 'small')) role = 'accSmall';
    } else if (has('壁纸', '房间', 'wallpaper', 'wall', 'room')) {
      group = 'wall';
    } else if (has('按钮', 'button', 'btn', '图标', 'icon')) {
      group = 'button';
    } else if (has('玩具', 'toy')) {
      group = 'toy';
    } else if (has('零食', '点心', 'snack', 'sweet')) {
      group = 'snack';
    } else if (has('食物', 'food')) {
      group = 'food';
    } else if (has('角色帧', '角色', '人物', 'character', 'char', 'frame')) {
      group = 'character'; role = 'frame';
    }
    return { base: base, compact: compact, nums: nums, group: group, role: role };
  }

  function packBlockInfo(b) {
    const label = String(b && (b._short || b._cat) || '');
    const g = b ? b._group : '';
    let role = '';
    if (g === 'character') {
      if (/^角色帧/.test(label)) role = 'frame';
      else if (/^成人立绘/.test(label)) role = 'adult';
      else if (/服A/.test(label)) role = 'clothesA';
      else if (/服B/.test(label)) role = 'clothesB';
    } else if (g === 'clothes') role = 'clothesSet';
    else if (g === 'accessory') role = /大/.test(label) ? 'accBig' : 'accSmall';
    else if (g === 'navbar') role = /顶部/.test(label) ? 'top' : 'bottom';
    else if (g === 'downloadIcon') role = 'download';
    const nums = (label.match(/\d+/g) || []).map(Number);
    return { group: g, role: role, nums: nums, label: label, compactLabel: packCompactName(label) };
  }

  function scorePackBlock(info, hints) {
    if (hints.group && info.group !== hints.group) return -1;
    let score = 0;
    if (hints.group) score += 40;
    if (hints.role) {
      if (info.role === hints.role) score += 30;
      else if (info.role) score -= 15;
      const strictRole = hints.role === 'accBig' || hints.role === 'accSmall' || hints.role === 'top' || hints.role === 'bottom';
      if (strictRole && info.role && info.role !== hints.role) score -= 30;
    }
    if (info.compactLabel && hints.compact && hints.compact.indexOf(info.compactLabel) >= 0) score += 100;
    if (hints.nums.length && info.nums.length) {
      const hn = hints.nums, bn = info.nums;
      const sameAll = hn.length === bn.length && hn.every(function (v, k) { return v === bn[k]; });
      if (sameAll) score += 40;
      else if (hn[hn.length - 1] === bn[bn.length - 1]) score += 25;
      else {
        const tail = hn.slice(hn.length - bn.length);
        if (hn.length > bn.length && tail.join(',') === bn.join(',')) score += 30;
        else score -= 5;
      }
    }
    return score;
  }

  // 按图片尺寸过滤候选素材，再用文件名（分组词、子类型、序号、标签）打分选最佳；
  // 文件名未识别出分组时退回按尺寸取第一个未占用素材。
  function matchPackBlock(width, height, fileName, usedIdx) {
    const hints = parsePackFileName(fileName);
    const used = usedIdx || new Set();
    let best = null, bestScore = -1;
    for (const b of (state.blocks || [])) {
      if (!b || used.has(b.i)) continue;
      if (b.w !== width || b.h !== height) continue;
      const s = scorePackBlock(packBlockInfo(b), hints);
      if (s < 0) continue;
      if (s > bestScore) { best = b; bestScore = s; }
    }
    return best ? { block: best, hints: hints, score: bestScore } : null;
  }

  // 多选素材包：读取每张图片的尺寸，按尺寸 + 文件名自动匹配左侧素材并批量导入；
  // 匹配不到或解码失败的图片跳过并在状态栏提示。
  async function importAssetPack(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return { imported: 0, skipped: 0 };
    const isImg = (f) => /^image\//i.test(f.type || '') || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(f.name || '');
    const imgs = files.filter(isImg);
    if (!imgs.length) {
      setStatus('所选文件不是图片，支持 PNG / JPG / WebP / GIF / BMP', 'err');
      if (hooks.toast) hooks.toast('所选文件不是图片，支持 PNG / JPG / WebP / GIF / BMP', 'err');
      return { imported: 0, skipped: files.length };
    }
    // 单个 JPG 且能按 VDP 模板解析时直接替换当前模板
    if (imgs.length === 1 && /\.jpe?g$/i.test(imgs[0].name || '')) {
      try {
        const bytes = new Uint8Array(await imgs[0].arrayBuffer());
        const parsed = PS.VdpFormat && PS.VdpFormat.parse(bytes);
        if (parsed && parsed.ok) { loadFile(imgs[0]); return { imported: 0, skipped: 0, template: true }; }
      } catch (_) {}
    }
    if (!state.loaded || !state.blocks.length) {
      setStatus('请先载入模板或 VDP JPG 再导入素材包', 'err');
      if (hooks.toast) hooks.toast('请先载入模板或 VDP JPG 再导入素材包', 'err');
      return { imported: 0, skipped: imgs.length };
    }
    const used = new Set();
    const pairs = [];
    const skipped = [];
    for (const file of imgs) {
      let img;
      try {
        img = await PS.quantize.loadImageFile(file);
      } catch (err) {
        skipped.push(file.name || 'image');
        continue;
      }
      const hit = matchPackBlock(img.naturalWidth || img.width, img.naturalHeight || img.height, file.name || '', used);
      if (!hit) {
        skipped.push(file.name || 'image');
        continue;
      }
      used.add(hit.block.i);
      pairs.push({ file: file, img: img, block: hit.block });
    }
    let okCount = 0;
    for (const p of pairs) {
      selectBlock(p.block.i);
      try {
        const res = await applyImageToCurrentBlock(p.img, { silent: true });
        if (!res) { skipped.push(p.file.name || 'image'); continue; }
        okCount++;
      } catch (err) {
        skipped.push(p.file.name || 'image');
      }
    }
    if (okCount > 0 && pairs.length) selectBlock(pairs[0].block.i);
    let msg;
    if (okCount && skipped.length) {
      msg = '已按尺寸和命名导入 ' + okCount + ' 个素材，跳过 ' + skipped.length + ' 个（尺寸或命名不匹配）';
    } else if (okCount) {
      msg = '已按尺寸和命名导入 ' + okCount + ' 个素材';
    } else {
      msg = '没有匹配到任何素材（共 ' + imgs.length + ' 张）：请检查图片尺寸与命名';
    }
    const statusMsg = (okCount && skipped.length) ? (msg + '：' + skipped.join('、')) : msg;
    setStatus(statusMsg, okCount ? undefined : 'err');
    if (hooks.toast) hooks.toast(msg, okCount ? 'ok' : 'err');
    if (okCount) notifyStashChange();
    return { imported: okCount, skipped: skipped.length };
  }

  // 拖拽缩略图交换位置：交换两块图片的像素与调色板（要求尺寸与色数一致），
  // 槽位/记录结构不变；交换后两块均标记为已改，导出时写回。
  function swapBlockPositions(i, j) {
    const a = state.blocks[i], b = state.blocks[j];
    if (!a || !b || a === b || !state.loaded) return false;
    if (a.w !== b.w || a.h !== b.h || a.c !== b.c) {
      const failMsg = '无法交换「' + (a._short || a._cat) + '」与「' + (b._short || b._cat) + '」：尺寸或色数不一致';
      setStatus(failMsg, 'err');
      if (hooks.toast) hooks.toast(failMsg, 'err');
      return false;
    }
    if (state.current >= 0) syncDocToBlock(state.current);
    const tmpPixels = new Uint8Array(a.pixels);
    a.pixels.set(b.pixels);
    b.pixels.set(tmpPixels);
    const tmpPal = a.pal565.slice();
    a.pal565 = b.pal565.slice();
    b.pal565 = tmpPal;
    for (const blk of [a, b]) {
      if (blk._doc) {
        blk._doc.palette = paletteHex(blk);
        if (blk._doc.frames && blk._doc.frames[0] && blk._doc.frames[0] !== blk.pixels) {
          blk._doc.frames[0].set(blk.pixels);
          blk.pixels = blk._doc.frames[0];
        }
      }
      blk.edited = true;
      blk.paletteEdited = true;
    }
    refreshThumb(a);
    refreshThumb(b);
    if (state.current === i || state.current === j) {
      selectBlock(state.current);
    } else {
      highlightThumb();
      renderPreview();
      updateInfo();
      updateBadge();
    }
    notifyStashChange();
    const okMsg = '已交换「' + (a._short || a._cat) + '」与「' + (b._short || b._cat) + '」的位置';
    setStatus(okMsg);
    if (hooks.toast) hooks.toast(okMsg, 'ok');
    return true;
  }

  function updateBadge() {
    const block = state.blocks[state.current];
    if (!block) return;
    $('dsBadge').textContent = '#' + (state.current + 1) + (isBlockEdited(block) ? ' · 已改' : '');
  }

  function updateInfo() {
    const block = state.blocks[state.current];
    const el = $('dsCanvasInfo');
    if (!el || !block) { if (el) el.textContent = '—'; return; }
    const edited = state.blocks.filter((b) => isBlockEdited(b)).length;
    let accText = '';
    if (block._group === 'accessory') {
      const info = accessoryRecordInfo(block);
      if (info && info.hasTable) accText = ' · 饰品位置表' + (info.edited ? '（已改）' : '（自带）');
      else accText = ' · 使用默认饰品位置';
    }
    el.textContent = state.zoom + '× · ' + block.w + '×' + block.h + ' · ' + block.c + ' 色' + accText +
      ' · 已改 ' + edited + '/' + state.blocks.length;
  }

  // ------------------------------------------------------------- palette ----
  function buildPalette() {
    const host = $('dsPalette');
    host.innerHTML = '';
    const block = state.blocks[state.current];
    for (let i = 0; i < 16; i++) {
      const sw = document.createElement('div');
      sw.className = 'swatch';
      sw.dataset.slot = i;
      if (i === state.color) sw.classList.add('active');
      if (i === 0) {
        sw.classList.add('transparent');
        sw.title = '透明色';
        sw.addEventListener('click', () => selectColor(0));
      } else if (block && i < block.c) {
        sw.style.background = rgbToHex(v565ToRgb(block.pal565[i]));
        sw.title = '颜色 ' + i + '：单击选色，改色用下方颜色编辑器';
        sw.addEventListener('click', () => selectColor(i));
      } else {
        sw.classList.add('disabled');
        sw.title = '超出该素材调色板（' + (block ? block.c : 0) + ' 色）';
      }
      host.appendChild(sw);
    }
    if (block) {
      $('dsPaletteSub').textContent = (block.c === 16 ? '透明 + 15 色' : block.c + ' 色');
    }
    updateColorEditor();
  }

  function selectColor(idx) {
    const block = state.blocks[state.current];
    if (idx === 0) state.color = 0;
    else if (block && idx > 0 && idx < block.c) state.color = idx;
    if (state.tools) state.tools.setColor(state.color);
    document.querySelectorAll('#dsPalette .swatch').forEach((el) => {
      el.classList.toggle('active', +el.dataset.slot === state.color);
    });
    updateColorEditor();
  }

  function updateColorEditor() {
    const block = state.blocks[state.current];
    const editable = !!(block && state.color > 0 && state.color < block.c);
    const hex = editable ? rgbToHex(v565ToRgb(block.pal565[state.color])) : '';
    const picker = $('dsColorPicker');
    const hexInput = $('dsColorHex');
    const preview = $('dsColorPreview');
    if (picker) { picker.disabled = !editable; if (editable) picker.value = hex; }
    if (hexInput) { hexInput.disabled = !editable; hexInput.value = editable ? hex : ''; }
    if (preview) preview.style.background = editable ? hex : 'transparent';
  }

  function setColorHex(hex) {
    const rgb = hexToRgb(hex);
    const block = state.blocks[state.current];
    if (!rgb || !block || state.color <= 0 || state.color >= block.c) return;
    block.pal565[state.color] = rgbToV565(rgb[0], rgb[1], rgb[2]);
    block.paletteEdited = true;
    state.doc.palette[state.color] = rgbToHex(rgb);
    state.view.render();
    refreshThumb(block);
    buildPalette();
    renderPreview();
    updateInfo();
    updateBadge();
    notifyStashChange();
  }

  // ------------------------------------------------------------- preview ----
  function blitBlockTo(block, data, W, H, x0, y0) {
    if (!block || !block.pixels) return;
    for (let y = 0; y < block.h; y++) {
      for (let x = 0; x < block.w; x++) {
        const idx = block.pixels[y * block.w + x];
        if (!idx) continue;
        const dx = x0 + x, dy = y0 + y;
        if (dx < 0 || dy < 0 || dx >= W || dy >= H) continue;
        const rgb = v565ToRgb(block.pal565[idx] || 0);
        const o = (dy * W + dx) * 4;
        data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2]; data[o + 3] = 255;
      }
    }
  }

  function blitBlock(block, data, x0, y0) {
    blitBlockTo(block, data, PREVIEW_W, PREVIEW_H, x0, y0);
  }

  // 菜单按钮块按「固件 A 环固定槽 0..9」编号；归档卡取类别 7 的 ordinal，旧样本按顺序补齐。
  function menuButtonEntries() {
    const list = state.blocks.filter((b) => b && b._group === 'button');
    const used = new Set();
    const res = [];
    for (const b of list) {
      let slot = -1;
      if (b._slot && b._slot.categoryKey === 'menu' && typeof b._slot.ordinal === 'number') {
        slot = b._slot.ordinal | 0;
      }
      if (slot >= 0 && slot < MENU_ICON_SLOTS.length && !used.has(slot)) {
        used.add(slot);
        res.push({ block: b, slot });
      } else {
        res.push({ block: b, slot: -1 });
      }
    }
    let next = 0;
    for (const it of res) {
      if (it.slot >= 0) continue;
      while (next < MENU_ICON_SLOTS.length && used.has(next)) next++;
      it.slot = Math.min(next, MENU_ICON_SLOTS.length - 1);
      used.add(it.slot);
    }
    return res.sort((a, b) => a.slot - b.slot);
  }

  function buildAnimMenuHits(entries) {
    const host = $('dsAnimHits');
    if (!host) return;
    host.innerHTML = '';
    for (const ent of entries) {
      const pos = MENU_ICON_SLOTS[ent.slot];
      if (!pos) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ds-anim-hit';
      btn.dataset.i = ent.block.i;
      btn.dataset.slot = ent.slot;
      btn.title = '切换预览：' + (ent.block._short || '按钮') +
        (ent.block._detail ? ' · ' + ent.block._detail : '');
      btn.style.left = (pos.x / SCREEN_W * 100) + '%';
      btn.style.top = (pos.y / SCREEN_H * 100) + '%';
      btn.style.width = (pos.w / SCREEN_W * 100) + '%';
      btn.style.height = (pos.h / SCREEN_H * 100) + '%';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectBlock(ent.block.i);
      });
      host.appendChild(btn);
    }
  }

  function menuBarBlocks() {
    const bars = state.blocks.filter((b) => b && b._group === 'navbar');
    let top = null, bottom = null;
    for (const b of bars) {
      const ord = (b._slot && b._slot.categoryKey === 'menu' && typeof b._slot.ordinal === 'number')
        ? b._slot.ordinal : -1;
      if (ord === 0 && !top) top = b;
      else if (ord === 1 && !bottom) bottom = b;
    }
    if (!top) top = bars.find((b) => b !== bottom) || null;
    if (!bottom) bottom = bars.find((b) => b !== top) || null;
    return { top, bottom };
  }

  // 人物第一帧（角色帧 1）：根槽位 0；旧样本无槽位时按「角色帧01」标签识别
  function firstCharacterFrameBlock() {
    let bySlot = null, byLabel = null;
    for (const b of (state.blocks || [])) {
      if (!b || b._group !== 'character') continue;
      if (b._slotIndex === 0) { if (!bySlot) bySlot = b; continue; }
      if (b._slotIndex == null && /^角色帧0*1$/.test(b._short || b._cat || '')) byLabel = byLabel || b;
    }
    return bySlot || byLabel;
  }

  // 导出预览图（128×72 Part A）：壁纸 + 人物第一帧（按动画首帧摆位并叠加服装）
  function composeScene() {
    const data = new Uint8ClampedArray(PREVIEW_W * PREVIEW_H * 4);
    for (let i = 0; i < PREVIEW_W * PREVIEW_H; i++) {
      data[i * 4] = BG_RGB[0]; data[i * 4 + 1] = BG_RGB[1]; data[i * 4 + 2] = BG_RGB[2]; data[i * 4 + 3] = 255;
    }
    const wall = activeWallBlock();
    const mod = PS.VdpCharacterAnim;
    const firstBody = firstCharacterFrameBlock();
    if (mod && typeof mod.composeFrame === 'function' && firstBody) {
      const res = mod.composeFrame({
        blocks: state.blocks,
        animation: mod.BASE_ANIM,
        step: 0,
        showClothes: !!(mod.hasClothes && mod.hasClothes(state.blocks)),
        wall: wall,
        width: PREVIEW_W,
        height: PREVIEW_H,
        background: BG_RGB,
      });
      // 旧样本无槽位时 composeFrame 找不到人物块（bodyBlock 为空），交给下方回退合成
      if (res && res.bodyBlock && res.data && res.data.length === data.length) return res.data;
    }
    // 回退（无动画模块 / 模板没有人物帧）：壁纸 + 人物第一帧，没有人物帧时贴当前选中块
    if (wall) blitBlock(wall, data, 0, 0);
    const cur = state.blocks[state.current];
    const extra = firstBody || ((cur && cur !== wall && !isWallBlock(cur)) ? cur : null);
    if (extra && extra.w <= PREVIEW_W && extra.h <= PREVIEW_H) {
      const x0 = Math.floor((PREVIEW_W - extra.w) / 2);
      const y0 = Math.max(0, PREVIEW_H - extra.h - 4);
      blitBlock(extra, data, x0, y0);
    }
    return data;
  }

  function renderPreview() {
    const cv = $('dsPreviewCanvas');
    if (cv) {
      const data = composeScene();
      const ctx = cv.getContext('2d');
      ctx.putImageData(new ImageData(data, PREVIEW_W, PREVIEW_H), 0, 0);
      const sub = $('dsPreviewSub');
      if (sub) {
        const wall = activeWallBlock();
        const body = firstCharacterFrameBlock();
        sub.textContent = (wall ? (wall._short || '壁纸') : '无壁纸') + ' + ' +
          (body ? (body._short || body._cat) : '—');
      }
    }
    renderCharacterAnim();
  }

  // 载入 VDP 后按类别 8 的每条记录解析一次 4×14 坐标表并缓存（编辑/撤销期间只读缓存，
  // 不在动画逐帧里重复解析 blob）。同一记录的多个块（3 小 + 1 大）共享该记录坐标表。
  function buildAccessoryCache(arch, blob, blocks) {
    const cache = [];
    if (arch && arch.categories) {
      const cat8 = arch.categories.find((c) => c.index === 8);
      const recs = (cat8 && cat8.records) || [];
      for (let ri = 0; ri < recs.length; ri++) {
        const rec = recs[ri];
        if (!rec || rec.kind !== 'raw') {
          cache.push({
            ri, hasTable: false, reason: 'not-raw', offsets: null, original: null, edited: false,
            recordOffset: rec ? rec.bodyOffset : -1, tableOffset: -1,
          });
          continue;
        }
        const ext = (PS.VdpArchive && typeof PS.VdpArchive.extractAccessoryOffsets === 'function')
          ? PS.VdpArchive.extractAccessoryOffsets(blob, rec)
          : { hasTable: false, offsets: null, reason: 'no-api' };
        const offsets = ext.hasTable ? normalizeOffsetsTable(ext.offsets) : null;
        cache.push({
          ri,
          hasTable: !!offsets,
          reason: offsets ? null : (ext.reason || 'no-table'),
          offsets,
          original: offsets ? normalizeOffsetsTable(offsets) : null,
          edited: false,
          recordOffset: rec.bodyOffset,
          tableOffset: (typeof ext.tableOffset === 'number') ? ext.tableOffset : (rec.bodyOffset + ACC_TABLE_OFFSET),
        });
      }
    }
    state.accRecords = cache;
    for (const b of blocks || []) {
      if (!b) continue;
      b._accRecord = (b._slot && typeof b._slot.record === 'number') ? b._slot.record : -1;
      if (b._group !== 'accessory') continue;
      const info = cache[b._accRecord];
      b._accHasTable = !!(info && info.hasTable);
      const suffix = b._accHasTable
        ? '自带饰品位置表'
        : '使用默认饰品位置';
      if (!b._detail) b._detail = suffix;
      else if (b._detail.indexOf('位置表') < 0 && b._detail.indexOf('默认饰品位置') < 0) b._detail += ' · ' + suffix;
    }
  }

  // 把记录缓存中的当前坐标表/原始坐标表镜像到块文档 meta（面板读 doc.meta，撤销快照也覆盖它）。
  function initAccessoryDocMeta(block, doc) {
    const info = accessoryRecordInfo(block);
    if (!doc) return;
    if (!doc.meta) doc.meta = {};
    if (!info || !info.hasTable) {
      doc.meta.accessoryOffsets = null;
      doc.meta.accessoryOffsetsOriginal = null;
      doc.meta.accessoryOffsetsOrigin = null;
      return;
    }
    doc.meta.accessoryOffsets = normalizeOffsetsTable(info.offsets);
    doc.meta.accessoryOffsetsOriginal = normalizeOffsetsTable(info.original);
    doc.meta.accessoryOffsetsOrigin = 'resource';
  }

  // 面板编辑 / 历史恢复后，把当前块 doc.meta.accessoryOffsets 同步回记录缓存，
  // 并镜像到同一记录的兄弟块；返回缓存是否发生变化。
  function syncAccessoryCacheFromDoc(block) {
    const info = accessoryRecordInfo(block);
    if (!info || !info.hasTable || !block || !block._doc) return false;
    const meta = block._doc.meta || {};
    const next = normalizeOffsetsTable(meta.accessoryOffsets) ||
      normalizeOffsetsTable(meta.accessoryOffsetsOriginal) ||
      normalizeOffsetsTable(info.original);
    if (!next) return false;
    const changed = !sameOffsetsTable(info.offsets, next);
    info.offsets = next;
    info.edited = !sameOffsetsTable(info.original, next);
    for (const b of state.blocks) {
      if (!b || b === block || b._group !== 'accessory' || !b._doc) continue;
      if (accessoryRecordInfo(b) !== info) continue;
      initAccessoryDocMeta(b, b._doc);
    }
    return changed;
  }

  // 饰品资源记录 [0x4e]==0x81 时自带叠加坐标表：记录内 +0x102 起 4 组 × 14 帧，
  // 每帧 2 字节 x/y（各减 0x40/0x32 即相对角色锚点的偏移）。无坐标表返回 null 走兜底偏移。
  function accessoryOffsetsFor(block) {
    const info = accessoryRecordInfo(block);
    if (!info || !info.hasTable || !info.offsets) return null;
    return info.offsets;
  }

  function initAccessoryOffsetPanel() {
    const host = $('dsAccessoryOffsetPanel');
    if (!host || !PS.createAccessoryOffsetPanel) return;
    accPanel = PS.createAccessoryOffsetPanel({
      host,
      getDoc: () => state.doc,
      isActive: () => {
        const b = state.blocks[state.current];
        return !!(b && b._group === 'accessory');
      },
      isEditable: () => {
        const b = state.blocks[state.current];
        const info = accessoryRecordInfo(b);
        return !!(info && info.hasTable);
      },
      getFallbackTable: () => null,
      describe: (st) => {
        const b = state.blocks[state.current];
        const info = accessoryRecordInfo(b);
        if (!info || !info.hasTable) {
          return '使用默认饰品位置';
        }
        const modified = !!(st && st.orig && !sameOffsetsTable(st.table, st.orig));
        return '饰品位置表' + (modified ? ' · 已修改' : '');
      },
      hint: '调整饰品在各帧上的位置；导入饰品时会带出原文件里的位置。',
      noTableText: '该饰品没有自带位置表，人物动画预览使用默认位置，无法在此调整。',
      sourceId: 'dsAccessoryOffsetSource',
      resetId: 'dsAccessoryOffsetReset',
      beforeEdit: () => { if (state.tools) state.tools._pushHistory(); },
      onChange: onAccessoryOffsetChange,
      toast: (msg, kind) => { if (hooks.toast) hooks.toast(msg, kind === 'warn' ? 'warn' : 'ok'); },
    });
  }

  function refreshAccPanel() {
    if (accPanel) accPanel.refresh();
  }

  // 面板修改/恢复坐标表后：同步记录缓存与兄弟块，刷新动画预览、信息与徽章。
  function onAccessoryOffsetChange() {
    const block = state.blocks[state.current];
    if (block) syncAccessoryCacheFromDoc(block);
    renderPreview();
    updateInfo();
    updateBadge();
    if (hooks.onHistoryChange) hooks.onHistoryChange();
    updateButtons();
    notifyStashChange();
  }

  // 暂停动画时，在人物动画预览中选中饰品并拖动，直接写回当前层型/帧的 4×14 坐标表。
  // 屏幕位移需按 composeFrame 的固件变换（先 0x10/0x20 取反，再 0x40 交换）逆变换回表值。
  function ensureAccessoryDocTable(block) {
    const info = accessoryRecordInfo(block);
    if (!info || !info.hasTable || !state.doc) return null;
    if (!state.doc.meta) state.doc.meta = {};
    let t = normalizeOffsetsTable(state.doc.meta.accessoryOffsets);
    if (!t) {
      t = normalizeOffsetsTable(info.offsets);
      if (!t) return null;
      state.doc.meta.accessoryOffsets = t;
      if (!state.doc.meta.accessoryOffsetsOriginal) {
        state.doc.meta.accessoryOffsetsOriginal = normalizeOffsetsTable(info.original);
      }
      state.doc.meta.accessoryOffsetsOrigin = 'resource';
    }
    return t;
  }

  function syncAccPanelCells(gi, fi, dx, dy) {
    const host = $('dsAccessoryOffsetPanel');
    if (!host || host.hidden) return;
    const cell = host.querySelector('.aop-cell[data-group="' + gi + '"][data-frame="' + fi + '"]');
    if (!cell) return;
    const dxIn = cell.querySelector('.aop-dx'), dyIn = cell.querySelector('.aop-dy');
    if (dxIn) dxIn.value = String(dx);
    if (dyIn) dyIn.value = String(dy);
    const raw = cell.querySelector('.aop-raw');
    if (raw) raw.textContent = 'x' + (dx + ACC_ANCHOR_X) + ' y' + (dy + ACC_ANCHOR_Y);
  }

  function updateAccDragOverlay(res, accSource) {
    const el = $('dsAnimAccDrag');
    if (!el) return;
    const info = accessoryRecordInfo(accSource);
    const canDrag = !!(res && accSource && info && info.hasTable &&
      res.accessoryBlock && res.accessoryOffset && res.accessoryOffsetFromTable &&
      !state.anim.playing);
    state.anim.accView = null;
    if (!canDrag) {
      el.hidden = true;
      el.classList.remove('dragging');
      return;
    }
    const w = res.accessoryBlock.w | 0, h = res.accessoryBlock.h | 0;
    const cx = res.x + res.accessoryOffset[0];
    const cy = res.y + res.accessoryOffset[1] + SCREEN_ROOM_Y;
    const pad = 2;
    const x = Math.max(0, Math.round(cx - w / 2) - pad);
    const y = Math.max(0, Math.round(cy - h / 2) - pad);
    const bw = Math.min(SCREEN_W - x, w + pad * 2);
    const bh = Math.min(SCREEN_H - y, h + pad * 2);
    if (bw <= 0 || bh <= 0) { el.hidden = true; return; }
    const gi = Math.max(0, Math.min(ACC_TABLE_GROUPS - 1, (res.clothesType | 0) - 1));
    const fi = Math.max(0, Math.min(ACC_TABLE_FRAMES - 1, res.frame > 11 ? res.frame - 1 : res.frame));
    const table = normalizeOffsetsTable(state.doc && state.doc.meta && state.doc.meta.accessoryOffsets) ||
      normalizeOffsetsTable(info.offsets);
    const pair = table && table[gi] && table[gi][fi];
    state.anim.accView = { gi, fi, flags: res.flags, box: { x, y, w: bw, h: bh } };
    el.style.left = (x / SCREEN_W * 100) + '%';
    el.style.top = (y / SCREEN_H * 100) + '%';
    el.style.width = (bw / SCREEN_W * 100) + '%';
    el.style.height = (bh / SCREEN_H * 100) + '%';
    el.title = '拖动调整饰品位置 · 层型' + (gi + 1) + ' 帧' + (fi + 1) +
      (pair ? ' · dx=' + pair[0] + ', dy=' + pair[1] : '');
    const tag = el.querySelector('.ds-anim-acc-tag');
    if (tag) tag.textContent = pair ? ('饰品 ' + pair[0] + ',' + pair[1]) : '饰品';
    el.hidden = false;
  }

  function onAccDragStart(ev) {
    if (ev.button !== 0 || state.anim.playing) return;
    const view = state.anim.accView;
    const block = state.blocks[state.current];
    const info = accessoryRecordInfo(block);
    if (!view || !info || !info.hasTable) return;
    const table = ensureAccessoryDocTable(block);
    const pair = table && table[view.gi] && table[view.gi][view.fi];
    if (!pair) return;
    const cv = $('dsAnimCanvas');
    const rect = cv && cv.getBoundingClientRect();
    const scale = rect && rect.width > 0 ? rect.width / SCREEN_W : 1;
    if (state.tools) state.tools._pushHistory();
    state.anim.accDragging = {
      pointerId: ev.pointerId,
      target: ev.currentTarget,
      startX: ev.clientX, startY: ev.clientY,
      base: [pair[0], pair[1]],
      gi: view.gi, fi: view.fi, flags: view.flags,
      scale: scale,
    };
    try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch (_) {}
    ev.currentTarget.classList.add('dragging');
    if (accPanel && accPanel.getActiveGroup() !== view.gi) accPanel.setActiveGroup(view.gi);
    ev.preventDefault();
    ev.stopPropagation();
  }

  function onAccDragMove(ev) {
    const d = state.anim.accDragging;
    if (!d || (d.pointerId != null && ev.pointerId !== d.pointerId)) return;
    if (state.anim.playing) { onAccDragEnd(ev); return; }
    const table = ensureAccessoryDocTable(state.blocks[state.current]);
    const target = table && table[d.gi] && table[d.gi][d.fi];
    if (!target) return;
    let dx = (ev.clientX - d.startX) / d.scale;
    let dy = (ev.clientY - d.startY) / d.scale;
    if (d.flags & 0x40) { const t = dx; dx = dy; dy = t; }
    if (d.flags & 0x10) dx = -dx;
    if (d.flags & 0x20) dy = -dy;
    const nx = Math.max(-ACC_ANCHOR_X, Math.min(0xFF - ACC_ANCHOR_X, Math.round(d.base[0] + dx)));
    const ny = Math.max(-ACC_ANCHOR_Y, Math.min(0xFF - ACC_ANCHOR_Y, Math.round(d.base[1] + dy)));
    if (target[0] === nx && target[1] === ny) return;
    target[0] = nx;
    target[1] = ny;
    state.doc.meta.accessoryOffsets = table;
    onAccessoryOffsetChange();
    syncAccPanelCells(d.gi, d.fi, nx, ny);
  }

  function onAccDragEnd(ev) {
    const d = state.anim.accDragging;
    if (!d || (ev && d.pointerId != null && ev.pointerId !== d.pointerId)) return;
    state.anim.accDragging = null;
    try {
      if (d.target && d.target.hasPointerCapture && d.target.hasPointerCapture(d.pointerId)) {
        d.target.releasePointerCapture(d.pointerId);
      }
    } catch (_) {}
    if (d.target) d.target.classList.remove('dragging');
    if (accPanel) accPanel.refresh();
  }

  // 配饰整组 4 个块（3 小 ordinal 0..2 + 1 大），顺序与固件指针组 0x84020 一致：
  // 0x2537090 按角色帧固定选块（帧 0–5/10→小1，6–9→小2，12→小3，13/14→大帧）。
  // 返回完整 4 块交给 composeFrame 按角色帧取，不要按动画步循环。
  function accessoryPreviewBlocks(block) {
    if (!block || block._group !== 'accessory') return [];
    const recIdx = block._slot && typeof block._slot.record === 'number' ? block._slot.record : -1;
    const all = state.blocks.filter((b) => b && b._group === 'accessory' &&
      (recIdx < 0 || !b._slot || b._slot.record === recIdx));
    const small = all.filter((b) => b._slot && b._slot.roleKey === 'accSmall')
      .sort((a, b) => ((a._slot.ordinal | 0) - (b._slot.ordinal | 0)));
    const big = all.filter((b) => b._slot && b._slot.roleKey === 'accBig')
      .sort((a, b) => ((a._slot.ordinal | 0) - (b._slot.ordinal | 0)));
    if (small.length || big.length) return small.concat(big);
    const base = all.filter((b) => (b.w | 0) === 30 && (b.h | 0) === 20);
    const large = all.filter((b) => !((b.w | 0) === 30 && (b.h | 0) === 20));
    if (base.length || large.length) return base.concat(large);
    return block.pixels ? [block] : [];
  }

  // ------------------------------------------------------- character anim ----
  function currentAnim() {
    const mod = PS.VdpCharacterAnim;
    if (!mod) return null;
    return mod.getAnimation(state.anim.animId);
  }

  function selectedBuiltinCharacter() {
    const mod = PS.VdpCharacterAnim;
    if (!mod || state.anim.characterSource !== 'builtin' || typeof mod.getBuiltinCharacter !== 'function') return null;
    return mod.getBuiltinCharacter(state.anim.builtinId);
  }

  // 服装部件（1..7）→ 第一个使用该部件的角色帧号
  function firstFrameForClothesPiece(piece) {
    const mod = PS.VdpCharacterAnim;
    const map = mod && mod.CLOTHES_PIECE_BY_FRAME;
    if (!map || !(piece > 0)) return null;
    for (let f = 0; f < map.length; f++) {
      if (map[f] === piece) return f;
    }
    return null;
  }

  // 人物素材块 → 对应动画帧号：角色帧 0..12 / 成人立绘 13..14 / 服装 A/B 帧按部件映射
  function frameForCharacterBlock(block) {
    if (!block || block._group !== 'character') return null;
    const txt = String(block._short || block._cat || '');
    if (/^角色\d+服/.test(txt)) return null; // 其他角色（双角色卡）的服装不进当前预览
    const slot = (typeof block._slotIndex === 'number') ? block._slotIndex : null;
    if (slot !== null) {
      if (slot >= 0 && slot <= 14) return slot;
      if (slot >= 15 && slot <= 21) return firstFrameForClothesPiece(slot - 14);
    }
    let m = /^角色帧(\d+)$/.exec(txt);
    if (m) return Math.max(0, (parseInt(m[1], 10) || 1) - 1);
    m = /^成人立绘(\d*)$/.exec(txt);
    if (m) return 13 + Math.max(0, (parseInt(m[1], 10) || 1) - 1);
    m = /^服装A(\d+)$/.exec(txt);
    if (m) return firstFrameForClothesPiece(parseInt(m[1], 10));
    m = /^服装B(\d+)$/.exec(txt);
    if (m) return firstFrameForClothesPiece(5 + parseInt(m[1], 10));
    return null;
  }

  // 固定显示某帧时，借用当前/其他动画里该帧的步进记录（坐标 / 翻转），找不到用默认居中
  function pinnedRecordFor(anim, frame) {
    const f = frame & 0xff;
    const steps = (anim && anim.steps) || [];
    for (let i = 0; i < steps.length; i++) {
      if ((steps[i][0] & 0xff) === f) return steps[i];
    }
    const mod = PS.VdpCharacterAnim;
    const all = [];
    if (mod) {
      if (mod.BASE_ANIM) all.push(mod.BASE_ANIM);
      if (mod.ANIMATIONS) for (let i = 0; i < mod.ANIMATIONS.length; i++) all.push(mod.ANIMATIONS[i]);
    }
    for (let a = 0; a < all.length; a++) {
      const st = all[a].steps || [];
      for (let i = 0; i < st.length; i++) {
        if ((st[i][0] & 0xff) === f) return st[i];
      }
    }
    if (f === 13) return [0x0d, 0x00, 0x62, 0x36];
    if (f === 14) return [0x0e, 0x00, 0x62, 0x36];
    return [f, 0x00, 0x40, 0x32];
  }

  // 角色自带的默认衣服（PS ROM 内置服装指针组的 7 块：5 小 A + 2 大 B），
  // 选了角色时用它叠加，保证人物与衣服配套；没有返回 null 回退模板服装槽。
  function clothesBlocksFor(ch) {
    const mod = PS.VdpCharacterAnim;
    if (!ch || !mod || typeof mod.getBuiltinClothesBlocks !== 'function') return null;
    if (!(ch.clothesType > 0)) return null;
    const blocks = mod.getBuiltinClothesBlocks(ch.id);
    return blocks && blocks.length === 7 ? blocks : null;
  }

  function animClothesAvailable() {
    const mod = PS.VdpCharacterAnim;
    if (!mod || !state.loaded || !state.blocks) return false;
    if (!mod.hasClothes(state.blocks)) return false;
    const ch = selectedBuiltinCharacter();
    if (ch && typeof mod.characterHasOwnClothes === 'function' && !mod.characterHasOwnClothes(ch)) return false;
    return true;
  }

  function drawBuiltinThumb(canvas, block) {
    if (!canvas || !block || !block.pixels) return;
    const w = block.w | 0, h = block.h | 0;
    if (w <= 0 || h <= 0) return;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const data = new Uint8ClampedArray(w * h * 4);
    const pal = block.pal565 || [];
    for (let i = 0; i < w * h; i++) {
      const idx = block.pixels[i] | 0;
      if (!idx) continue;
      const rgb = v565ToRgb(pal[idx] || 0);
      data[i * 4] = rgb[0]; data[i * 4 + 1] = rgb[1]; data[i * 4 + 2] = rgb[2]; data[i * 4 + 3] = 255;
    }
    putRgba(ctx, data, w, h);
  }

  let builtinThumbsReady = false;
  let builtinGridSig = '';

  // 内置角色列表签名：导入 ROM 后角色数据原地替换，靠它发现「网格按钮还是旧角色」
  function builtinCharSignature() {
    const mod = PS.VdpCharacterAnim;
    if (!mod || typeof mod.getBuiltinCharacterList !== 'function') return '';
    const list = mod.getBuiltinCharacterList();
    if (!list.length) return '';
    const c0 = list[0] || {};
    const f0 = c0.frames && c0.frames[0];
    const px = f0 && typeof f0.px === 'string' ? f0.px.slice(0, 24) + f0.px.length : '';
    const last = list[list.length - 1] || {};
    return [list.length, c0.id, c0.label, c0.clothesType, px, last.id, last.clothesType].join('|');
  }

  function syncBuiltinGrid() {
    const sig = builtinCharSignature();
    if (sig === builtinGridSig) return false;
    buildBuiltinGrid();
    return true;
  }

  // 模板与角色配对：当前模板按所选人物生成，
  //   有默认衣服的人物 → 带衣服模板（根记录有服装 A/B 槽位）；
  //   无默认衣服的人物 → 不带衣服模板（没有服装槽）。
  function templateNeedsClothes() {
    const mod = PS.VdpCharacterAnim;
    return !!(mod && state.loaded && state.blocks && mod.hasClothes(state.blocks));
  }

  // 不带衣服模板隐藏 0..9 幼年与 52 特殊角色；默认选中麻美吉（ROM 角色 id 10）。
  function isNoClothesHiddenCharacter(ch) {
    const imp = PS.RomImporter;
    if (!ch || ch.romId == null || !imp || typeof imp.isNoClothesHiddenId !== 'function') return false;
    return imp.isNoClothesHiddenId(ch.romId);
  }

  function isDefaultNoClothesCharacter(ch) {
    const imp = PS.RomImporter;
    return !!(ch && ch.romId != null && imp && imp.NO_CLOTHES_DEFAULT_ID != null &&
      Number(ch.romId) === Number(imp.NO_CLOTHES_DEFAULT_ID));
  }

  function builtinCharacterFitsTemplate(ch) {
    const mod = PS.VdpCharacterAnim;
    if (!mod || !ch) return false;
    const needsClothes = templateNeedsClothes();
    if (!needsClothes && isNoClothesHiddenCharacter(ch)) return false;
    const clothed = typeof mod.characterHasOwnClothes === 'function'
      ? mod.characterHasOwnClothes(ch) : (ch.clothesType > 0);
    return needsClothes ? !!clothed : !clothed;
  }

  function updateBuiltinGridAvailability() {
    const grid = $('dsAnimBuiltinGrid');
    const mod = PS.VdpCharacterAnim;
    if (!grid || !mod || typeof mod.getBuiltinCharacterList !== 'function') return;
    const byId = {};
    mod.getBuiltinCharacterList().forEach((ch) => { byId[String(ch.id)] = ch; });
    const needsClothes = templateNeedsClothes();
    grid.querySelectorAll('.ds-anim-char').forEach((btn) => {
      const ch = byId[btn.dataset.id];
      if (!ch) return;
      const fits = builtinCharacterFitsTemplate(ch);
      const own = typeof mod.characterHasOwnClothes === 'function'
        ? mod.characterHasOwnClothes(ch) : ch.clothesType > 0;
      const typeText = own
        ? (ch.clothesFrames ? ('默认衣服 组' + (ch.clothesGroup | 0)) : ('服装组 ' + ch.clothesType))
        : '不带衣服';
      const base = ch.label + ' · ' + typeText + (ch.inferredType ? '（元数据无此角色，按不叠衣推定）' : '');
      const hide = !needsClothes && isNoClothesHiddenCharacter(ch);
      btn.hidden = hide;
      btn.disabled = !fits;
      btn.title = fits ? base : base +
        (needsClothes ? '（当前为带衣服模板，请选择自带默认衣服的角色）' : '（当前为不带衣服模板，请选择没有默认衣服的角色）');
      btn.setAttribute('aria-label', ch.label + ' ' + typeText + (fits ? '' : ' 不可选'));
    });
  }

  function buildBuiltinGrid() {
    const mod = PS.VdpCharacterAnim;
    const grid = $('dsAnimBuiltinGrid');
    if (!grid || !mod || typeof mod.getBuiltinCharacterList !== 'function') return;
    const list = mod.getBuiltinCharacterList();
    grid.innerHTML = '';
    list.forEach((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const ctype = ch.clothesType > 0 ? ch.clothesType : 0;
      btn.className = 'ds-anim-char char-type-' + ctype;
      btn.dataset.id = String(ch.id);
      btn.dataset.ctype = ctype > 0 ? String(ctype) : '–';
      const cv = document.createElement('canvas');
      cv.width = 30; cv.height = 36;
      const label = document.createElement('span');
      label.textContent = '#' + ch.id;
      btn.appendChild(cv);
      btn.appendChild(label);
      btn.addEventListener('click', () => {
        if (!state.loaded || !builtinCharacterFitsTemplate(ch)) return;
        state.anim.builtinId = ch.id;
        state.anim.step = 0;
        state.anim.accMs = 0;
        state.anim.lastTs = 0;
        updateAnimGridSelection();
        renderCharacterAnim();
        updateAnimControls();
      });
      grid.appendChild(btn);
    });
    builtinThumbsReady = false;
    builtinGridSig = builtinCharSignature();
    updateBuiltinGridAvailability();
  }

  function updateAnimGridSelection() {
    const grid = $('dsAnimBuiltinGrid');
    if (!grid) return;
    const mod = PS.VdpCharacterAnim;
    if (!builtinThumbsReady && mod && typeof mod.getBuiltinCharacterBlocks === 'function') {
      const btns = grid.querySelectorAll('.ds-anim-char');
      btns.forEach((btn) => {
        const id = Number(btn.dataset.id);
        const blocks = mod.getBuiltinCharacterBlocks(id);
        if (blocks && blocks[0]) drawBuiltinThumb(btn.querySelector('canvas'), blocks[0]);
      });
      builtinThumbsReady = true;
    }
    const cur = state.anim.characterSource === 'builtin' ? String(state.anim.builtinId) : '';
    const btns = grid.querySelectorAll('.ds-anim-char');
    btns.forEach((btn) => {
      const on = btn.dataset.id === cur;
      btn.classList.toggle('selected', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function updateAnimControls() {
    const a = state.anim;
    const mod = PS.VdpCharacterAnim;
    syncBuiltinGrid();
    const playBtn = $('dsAnimPlay');
    if (playBtn) {
      playBtn.textContent = a.playing ? '暂停' : '播放';
      playBtn.setAttribute('aria-pressed', a.playing ? 'true' : 'false');
      playBtn.disabled = !state.loaded || !mod;
    }
    const select = $('dsAnimSelect');
    if (select) {
      select.disabled = !state.loaded || !mod;
      if (select.value !== a.animId) select.value = a.animId;
    }
    const speed = $('dsAnimSpeed');
    if (speed) {
      speed.disabled = !state.loaded || !mod;
      const sv = String(a.speed);
      if (speed.value !== sv) speed.value = sv;
    }
    const builtinList = mod && typeof mod.getBuiltinCharacterList === 'function' ? mod.getBuiltinCharacterList() : [];
    const source = $('dsAnimSource');
    if (source) {
      source.disabled = !state.loaded || !mod || !builtinList.length;
      if (source.value !== a.characterSource) source.value = a.characterSource;
    }
    const grid = $('dsAnimBuiltinGrid');
    if (grid) {
      const showGrid = a.characterSource === 'builtin' && builtinList.length > 0;
      grid.hidden = !showGrid;
      // 切换人物模板后当前角色与模板不配对时，自动换到第一个可选角色
      if (a.characterSource === 'builtin' && builtinList.length) {
        const cur = mod && typeof mod.getBuiltinCharacter === 'function' ? mod.getBuiltinCharacter(a.builtinId) : null;
        if (!cur || !builtinCharacterFitsTemplate(cur)) {
          const fits = builtinList.filter(builtinCharacterFitsTemplate);
          const fit = fits.filter(isDefaultNoClothesCharacter)[0] || fits[0];
          if (fit) {
            a.builtinId = fit.id;
            a.step = 0;
            a.accMs = 0;
            a.lastTs = 0;
            renderCharacterAnim();
          }
        }
      }
      updateBuiltinGridAvailability();
      updateAnimGridSelection();
    }
    const clothes = $('dsAnimClothes');
    if (clothes) {
      const available = !!(mod && state.loaded && animClothesAvailable());
      clothes.disabled = !available;
      clothes.checked = !!(available && a.showClothes);
      const label = $('dsAnimClothesLabel');
      if (label) {
        const ch = selectedBuiltinCharacter();
        if (!state.loaded) label.title = '载入模板后可预览';
        else if (!mod || !mod.hasClothes(state.blocks)) label.title = '当前模板没有服装槽';
        else if (ch && typeof mod.characterHasOwnClothes === 'function' && !mod.characterHasOwnClothes(ch)) {
          label.title = '该角色没有默认衣服';
        } else label.title = '叠加显示服装 A/B 帧';
      }
    }
  }

  function initAnimUI() {
    const mod = PS.VdpCharacterAnim;
    const select = $('dsAnimSelect');
    if (select && mod) {
      select.innerHTML = '';
      const list = (mod.BASE_ANIM ? [mod.BASE_ANIM] : []).concat(mod.ANIMATIONS || []);
      list.forEach((anim) => {
        const opt = document.createElement('option');
        opt.value = anim.id;
        opt.textContent = anim.label;
        opt.title = anim.hint;
        select.appendChild(opt);
      });
      select.value = state.anim.animId;
      select.addEventListener('change', () => {
        state.anim.animId = select.value;
        state.anim.step = 0;
        state.anim.accMs = 0;
        state.anim.lastTs = 0;
        state.anim.pinnedFrame = null;
        renderCharacterAnim();
      });
    }
    const speed = $('dsAnimSpeed');
    if (speed) {
      speed.addEventListener('change', () => {
        const v = parseFloat(speed.value);
        state.anim.speed = isFinite(v) && v > 0 ? v : 1;
        state.anim.accMs = 0;
        state.anim.lastTs = 0;
        renderCharacterAnim();
      });
    }
    const playBtn = $('dsAnimPlay');
    if (playBtn) {
      playBtn.addEventListener('click', () => {
        state.anim.playing = !state.anim.playing;
        state.anim.accMs = 0;
        state.anim.lastTs = 0;
        state.anim.pinnedFrame = null;
        if (state.anim.playing) startAnimLoop();
        else stopAnimLoop();
        updateAnimControls();
        renderCharacterAnim();
      });
    }
    const accDragEl = $('dsAnimAccDrag');
    if (accDragEl) {
      accDragEl.addEventListener('pointerdown', onAccDragStart);
      accDragEl.addEventListener('pointermove', onAccDragMove);
      accDragEl.addEventListener('pointerup', onAccDragEnd);
      accDragEl.addEventListener('pointercancel', onAccDragEnd);
      accDragEl.addEventListener('lostpointercapture', onAccDragEnd);
    }
    const clothes = $('dsAnimClothes');
    if (clothes) {
      clothes.addEventListener('change', () => {
        state.anim.showClothes = clothes.checked;
        renderCharacterAnim();
      });
    }
    const source = $('dsAnimSource');
    if (source) {
      source.addEventListener('change', () => {
        state.anim.characterSource = source.value === 'builtin' ? 'builtin' : 'template';
        state.anim.step = 0;
        state.anim.accMs = 0;
        state.anim.lastTs = 0;
        state.anim.pinnedFrame = null;
        renderCharacterAnim();
        updateAnimControls();
      });
    }
    buildBuiltinGrid();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopAnimLoop();
      else if (!hooks.isActive || hooks.isActive()) startAnimLoop();
    });
    updateAnimControls();
    renderCharacterAnim();
  }

  function animCanRun() {
    if (!state.loaded || !state.anim.playing) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    if (hooks.isActive && !hooks.isActive()) return false;
    return true;
  }

  function startAnimLoop() {
    if (!animCanRun()) {
      stopAnimLoop();
      return;
    }
    if (state.anim.rafId || typeof requestAnimationFrame !== 'function') return;
    state.anim.lastTs = 0;
    state.anim.rafId = requestAnimationFrame(animTick);
  }

  function stopAnimLoop() {
    if (state.anim.rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.anim.rafId);
    state.anim.rafId = 0;
    state.anim.lastTs = 0;
  }

  function animTick(ts) {
    const a = state.anim;
    a.rafId = 0;
    if (!animCanRun() || typeof requestAnimationFrame !== 'function') return;
    if (!a.lastTs) a.lastTs = ts;
    const dt = Math.max(0, Math.min(250, ts - a.lastTs));
    a.lastTs = ts;
    const mod = PS.VdpCharacterAnim;
    const anim = currentAnim();
    const stepMs = mod ? mod.BASE_STEP_MS : 500;
    const len = anim && anim.steps ? anim.steps.length : 0;
    if (len) {
      a.accMs += dt * (a.speed || 1);
      if (a.accMs >= stepMs) {
        const adv = Math.floor(a.accMs / stepMs);
        a.accMs -= adv * stepMs;
        const next = (a.step + adv) % len;
        if (next !== a.step) {
          a.step = next;
          renderCharacterAnim();
        }
      }
    }
    a.rafId = requestAnimationFrame(animTick);
  }

  function resetCharacterAnim() {
    const mod = PS.VdpCharacterAnim;
    const a = state.anim;
    a.step = 0;
    a.accMs = 0;
    a.lastTs = 0;
    a.pinnedFrame = null;
    const hasSlots = !!(mod && state.blocks && mod.hasClothes(state.blocks));
    a.clothesAvailable = hasSlots && animClothesAvailable();
    a.showClothes = hasSlots;
    updateAnimControls();
    renderCharacterAnim();
  }

  function drawAnimBlank(ctx, w, h) {
    const data = new Uint8ClampedArray(w * h * 4);
    const bg = BG_RGB;
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      data[o] = bg[0]; data[o + 1] = bg[1]; data[o + 2] = bg[2]; data[o + 3] = 255;
    }
    putRgba(ctx, data, w, h);
  }

  function putRgba(ctx, data, w, h) {
    if (typeof ImageData !== 'undefined') {
      ctx.putImageData(new ImageData(data, w, h), 0, 0);
      return;
    }
    const img = ctx.createImageData(w, h);
    img.data.set(data);
    ctx.putImageData(img, 0, 0);
  }

  function renderCharacterAnim() {
    const cv = $('dsAnimCanvas');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const sub = $('dsAnimSub');
    const meta = $('dsAnimMeta');
    const empty = $('dsAnimEmpty');
    const mod = PS.VdpCharacterAnim;
    const a = state.anim;
    if (!mod) {
      drawAnimBlank(ctx, cv.width, cv.height);
      if (empty) empty.hidden = false;
      if (sub) sub.textContent = '—';
      if (meta) { meta.textContent = '动画模块未加载'; meta.classList.add('warn'); }
      return;
    }
    if (!state.loaded || !state.blocks || !state.blocks.length) {
      drawAnimBlank(ctx, cv.width, cv.height);
      if (empty) empty.hidden = false;
      if (sub) sub.textContent = '—';
      if (meta) { meta.textContent = '载入模板后播放'; meta.classList.remove('warn'); }
      return;
    }
    if (empty) empty.hidden = true;
    const baseAnim = currentAnim();
    if (!baseAnim) return;
    const pinned = (typeof a.pinnedFrame === 'number' && isFinite(a.pinnedFrame)) ? (a.pinnedFrame | 0) : null;
    let anim = baseAnim;
    let stepToUse = 0;
    if (pinned !== null) {
      // 选中人物素材块后暂停并固定显示该块对应的帧
      anim = { id: baseAnim.id, steps: [pinnedRecordFor(baseAnim, pinned)] };
      stepToUse = 0;
    } else {
      const n = baseAnim.steps.length;
      a.step = ((a.step % n) + n) % n;
      stepToUse = a.step;
    }
    const len = baseAnim.steps.length;
    const wall = activeWallBlock();
    const builtinChar = selectedBuiltinCharacter();
    const hasTemplateClothes = !!mod.hasClothes(state.blocks);
    a.clothesAvailable = animClothesAvailable();
    const effectiveClothes = a.clothesAvailable && a.showClothes;
    // 选中的是饰品时，按固件 0x240d1a2 / 0x2537090 叠加：
    // 由当前角色帧决定用 3 个小帧中的哪一帧，帧 13/14 切换配饰大帧；
    // 按资源坐标表 / 兜底偏移定位（与导出写回共用同一份缓存坐标表）。
    const curBlock = state.blocks[state.current];
    const accSource = curBlock && curBlock._group === 'accessory' ? curBlock : null;
    let accBlocks = null;
    let accOffsets = null;
    if (accSource) {
      const list = accessoryPreviewBlocks(accSource);
      accOffsets = accessoryOffsetsFor(accSource);
      if (list.length) accBlocks = list;
    }
    const res = mod.composeFrame({
      blocks: state.blocks,
      animation: anim,
      step: stepToUse,
      showClothes: effectiveClothes,
      wall: wall,
      builtinId: builtinChar ? builtinChar.id : undefined,
      clothesType: builtinChar ? builtinChar.clothesType : undefined,
      clothesBlocks: clothesBlocksFor(builtinChar) || undefined,
      // 传完整 4 块（3 小 + 1 大），由 composeFrame 按当前角色帧查 0x2537090 固定选块。
      accessoryBlocks: accBlocks || undefined,
      accessoryOffsets: accOffsets || undefined,
      width: mod.STAGE_W,
      height: mod.STAGE_H,
      background: BG_RGB,
    });
    // 合成 128×128 实机屏幕：房间画面放到 y=28..99，顶部/底部导航栏 128×28，
    // 10 个菜单按钮按固件 A 环固定槽位（上排 5 + 下排 5）叠在导航栏上
    const entries = menuButtonEntries();
    const sig = entries.map((e) => e.block.i + ':' + e.slot + ':' + (e.block.offset | 0)).join(',');
    if (a.menuSig !== sig) {
      buildAnimMenuHits(entries);
      a.menuSig = sig;
    }
    const screenData = new Uint8ClampedArray(SCREEN_W * SCREEN_H * 4);
    for (let i = 0; i < SCREEN_W * SCREEN_H; i++) {
      screenData[i * 4] = BG_RGB[0];
      screenData[i * 4 + 1] = BG_RGB[1];
      screenData[i * 4 + 2] = BG_RGB[2];
      screenData[i * 4 + 3] = 255;
    }
    const copyW = Math.min(res.width, SCREEN_W);
    const copyH = Math.min(res.height, SCREEN_H - SCREEN_ROOM_Y);
    for (let y = 0; y < copyH; y++) {
      for (let x = 0; x < copyW; x++) {
        const so = (y * res.width + x) * 4;
        const to = ((y + SCREEN_ROOM_Y) * SCREEN_W + x) * 4;
        screenData[to] = res.data[so];
        screenData[to + 1] = res.data[so + 1];
        screenData[to + 2] = res.data[so + 2];
        screenData[to + 3] = res.data[so + 3];
      }
    }
    const bars = menuBarBlocks();
    if (bars.top) blitBlockTo(bars.top, screenData, SCREEN_W, SCREEN_H, 0, 0);
    if (bars.bottom) blitBlockTo(bars.bottom, screenData, SCREEN_W, SCREEN_H, 0, SCREEN_BOTTOM_BAR_Y);
    for (const ent of entries) {
      const pos = MENU_ICON_SLOTS[ent.slot];
      if (pos) blitBlockTo(ent.block, screenData, SCREEN_W, SCREEN_H, pos.x, pos.y);
    }
    if (cv.width !== SCREEN_W || cv.height !== SCREEN_H) {
      cv.width = SCREEN_W;
      cv.height = SCREEN_H;
    }
    putRgba(ctx, screenData, SCREEN_W, SCREEN_H);
    const activeEnt = entries.find((e) => e.slot === a.menuSlot) || null;
    document.querySelectorAll('#dsAnimHits .ds-anim-hit').forEach((el) => {
      el.classList.toggle('active', !!activeEnt && (+el.dataset.i === activeEnt.block.i));
    });
    updateAccDragOverlay(res, accSource);

    const stepMs = Math.round(mod.BASE_STEP_MS / (a.speed || 1));
    if (sub) sub.textContent = pinned !== null ? ('已暂停 · 帧 ' + pinned) : (len + ' 步 · ' + stepMs + 'ms/步');

    const parts = [];
    if (builtinChar) parts.push(builtinChar.label + (builtinChar.clothesType > 0 ? ' · 服装组' + builtinChar.clothesType : ' · 不叠服装'));
    else parts.push('自制人物');
    if (pinned !== null) parts.push('已暂停 · 帧 ' + res.frame);
    else parts.push('步 ' + (stepToUse + 1) + '/' + len, '帧 ' + res.frame);
    const flagText = [];
    if (res.flags & 0x10) flagText.push('水平翻转');
    if (res.flags & 0x20) flagText.push('垂直翻转');
    if (res.flags & 0x40) flagText.push('交换服装位置');
    if (flagText.length) parts.push(flagText.join('/'));
    if (builtinChar && builtinChar.clothesType === 0) parts.push('该角色不叠服装');
    else if (!hasTemplateClothes) parts.push('当前模板无服装');
    else if (!a.showClothes) parts.push('仅角色');
    else if (res.piece === 0) parts.push('该帧不叠服装');
    else if (res.missingClothes) parts.push('缺少服装素材');
    else parts.push(mod.getClothesLabel(res.piece));
    if (res.missingFrame) parts.push('缺少角色帧 ' + res.frame);
    if (accSource) {
      if (res.accessoryBlock) {
        parts.push('饰品：' + (res.accessoryBlock._short || res.accessoryBlock._cat || '配饰'));
        if (res.accessoryOffset) {
          if (res.accessoryOffsetFromTable) {
            const accClothesType = builtinChar ? (builtinChar.clothesType | 0) : 1;
            const groupNo = Math.max(1, Math.min(ACC_TABLE_GROUPS, accClothesType || 1));
            const accFrame = res.frame > 11 ? res.frame - 1 : res.frame;
            const frameNo = Math.max(1, Math.min(ACC_TABLE_FRAMES, accFrame + 1));
            parts.push('饰品位置（第 ' + groupNo + ' 组 帧' + frameNo + '） ' +
              res.accessoryOffset[0] + ',' + res.accessoryOffset[1]);
          } else {
            parts.push('默认饰品位置 ' +
              res.accessoryOffset[0] + ',' + res.accessoryOffset[1]);
          }
        }
      } else if (res.frame === 11) {
        parts.push('该帧不叠饰品');
      } else if (res.clothesType === 0) {
        parts.push('该角色不叠饰品');
      }
      const accInfo = accessoryRecordInfo(accSource);
      if (accInfo && accInfo.hasTable && res.accessoryBlock && res.accessoryOffsetFromTable) {
        parts.push(a.playing ? '暂停后可拖动饰品调位' : '暂停中 · 可拖动饰品调整坐标');
      }
    }
    if (activeEnt) parts.push('菜单按钮：' + (activeEnt.block._short || '按钮'));
    if (meta) {
      meta.textContent = parts.join(' · ');
      meta.classList.toggle('warn', !!(res.missingFrame || (effectiveClothes && res.missingClothes)));
    }
  }

  // ---------------------------------------------------------------- zoom ----
  function fitZoom(w, h) {
    const scroll = $('dsCanvasScroll');
    const availW = (scroll && scroll.clientWidth ? scroll.clientWidth : 520) - 48;
    const availH = 380;
    let z = Math.floor(Math.min(availW / w, availH / h));
    if (!isFinite(z) || z < 1) z = 1;
    return Math.max(1, Math.min(16, z));
  }

  function adjustZoom(dir) {
    const steps = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32];
    let idx = steps.findIndex(z => z >= state.view.zoom);
    if (idx < 0) idx = steps.length - 1;
    idx = Math.max(0, Math.min(steps.length - 1, idx + dir));
    state.view.setZoom(steps[idx]);
    state.zoom = state.view.zoom;
    if (hooks.onZoomChange) hooks.onZoomChange(state.zoom);
    updateInfo();
    return state.zoom;
  }

  function toggleGrid(on) {
    state.gridOn = !!on;
    if (state.view) state.view.setGrid(state.gridOn);
  }

  // 下载图标写回：保留槽位原 sz 与记录偏移，仅在原槽内写入 24×24（或既有 22×22）像素/调色板。
  // 占位空槽未编辑时不写任何字节；写入范围严格限制在 slot.sz + 2 内。
  function writeDownloadIconSlot(blob, b) {
    const slot = b._slot || {};
    const off = b.offset | 0;
    const need = 8 + 2 * b.c + Math.ceil(b.w * b.h / 2);
    let total = (typeof slot.sz === 'number' && slot.sz > 0) ? (slot.sz + 2) : ((b._slotTotal | 0) || need);
    if (total < need || off < 0 || off + total > blob.length) {
      setStatus('下载图标写回失败：槽位空间不足（保持原样）', 'warn');
      return false;
    }
    blob[off] = ((slot.sz | 0) >> 8) & 0xff;
    blob[off + 1] = (slot.sz | 0) & 0xff;
    blob[off + 2] = b.w & 0xff;
    blob[off + 3] = b.h & 0xff;
    blob[off + 4] = b.c & 0xff;
    blob[off + 5] = 0x00; blob[off + 6] = 0x01; blob[off + 7] = 0xff;
    const palOff = off + 8;
    const pixOff = palOff + 2 * b.c;
    blob.fill(0, palOff, pixOff + Math.ceil(b.w * b.h / 2));
    for (let k = 0; k < b.c; k++) {
      const v = b.pal565[k] & 0xffff;
      blob[palOff + k * 2] = (v >> 8) & 0xff;
      blob[palOff + k * 2 + 1] = v & 0xff;
    }
    const n = b.w * b.h;
    const bytes = Math.ceil(n / 2);
    const px = b.pixels;
    for (let i = 0; i < bytes; i++) {
      const lo = (i * 2 < n) ? (px[i * 2] & 0x0f) : 0;
      const hi = (i * 2 + 1 < n) ? (px[i * 2 + 1] & 0x0f) : 0;
      blob[pixOff + i] = (hi << 4) | lo; // 低 nibble 在左
    }
    return true;
  }

  // ----------------------------------------------------- write-back / jpg ----
  function buildEditedBlob() {
    const blob = new Uint8Array(state.blob);
    // 指定变身：写回角色块 +0x2A（食物 0 / 零食 1 / 玩具 2）与 +0x2C（目标记录 ID）
    applyTransformToBlob(blob);
    // 角色性别：写回角色块 +0x06（0=男 / 1=女）
    applyGenderToBlob(blob);
    // 写回改过的链记录属性（名称/价格/饱腹/心情/GUTS）并重算各自末尾校验和；
    // 只动这些固定偏移的字节，不改变记录长度，故 RLE / 外层 TAMAGO 长度不变。
    if (PS.VdpRecordAttrs && state.recordAttrDirty && state.recordAttrDirty.size) {
      for (const rec of (state.recordAttrs || [])) {
        if (!state.recordAttrDirty.has(rec.key)) continue;
        if (rec.virtual || rec.bodyOff < 0) continue;
        const res = PS.VdpRecordAttrs.writeRecord(blob, rec, {
          name: rec.nameEditable ? rec.name : undefined,
          price: rec.price, hunger: rec.hunger, mood: rec.mood, guts: rec.guts,
        });
        if (!res.ok) {
          setStatus('记录属性写回失败：' + res.error + '（该记录保持原样）', 'err');
        }
      }
    }
    for (const b of state.blocks) {
      if (b._virtualNew || b.offset < 0) continue; // 新增记录导出时统一物化
      if (b._group === 'downloadIcon') {
        // 下载图标：仅编辑/改色过的块才写回（占位空槽未编辑时保持原字节）
        if (b.edited || b.paletteEdited) writeDownloadIconSlot(blob, b);
        continue;
      }
      if (b.paletteEdited) {
        for (let k = 0; k < b.c; k++) {
          const v = b.pal565[k] & 0xffff;
          blob[b.paletteOffset + k * 2] = (v >> 8) & 0xff;
          blob[b.paletteOffset + k * 2 + 1] = v & 0xff;
        }
      }
      if (b.edited) {
        const n = b.w * b.h;
        const bytes = Math.ceil(n / 2);
        const px = b.pixels;
        for (let i = 0; i < bytes; i++) {
          const lo = (i * 2 < n) ? (px[i * 2] & 0x0f) : 0;
          const hi = (i * 2 + 1 < n) ? (px[i * 2 + 1] & 0x0f) : 0;
          blob[b.pixelOffset + i] = (hi << 4) | lo; // 低 nibble 在左
        }
      }
    }
    // 已修改的饰品记录坐标表写回 +0x102（x = dx + 0x40，y = dy + 0x32）；
    // 未改记录、无表记录保持原字节；同一记录只写一次，不改变记录长度。
    for (const info of state.accRecords || []) {
      if (!info || !info.hasTable || !info.edited || info.recordOffset < 0) continue;
      const table = normalizeOffsetsTable(info.offsets);
      if (!table) continue;
      const base = info.recordOffset + ACC_TABLE_OFFSET;
      if (base < 0 || blob.length < base + ACC_TABLE_BYTES) continue;
      for (let g = 0; g < ACC_TABLE_GROUPS; g++) {
        for (let f = 0; f < ACC_TABLE_FRAMES; f++) {
          const pair = table[g][f];
          const rawX = Math.max(0, Math.min(255, Math.round(pair[0]) + ACC_ANCHOR_X));
          const rawY = Math.max(0, Math.min(255, Math.round(pair[1]) + ACC_ANCHOR_Y));
          const o = base + g * ACC_TABLE_FRAMES * 2 + f * 2;
          blob[o] = rawX;
          blob[o + 1] = rawY;
        }
      }
    }
    // 仅写回用户改过的头部台词 / 角色名槽；未改字段保持原始字节（含未定名标点）
    if (PS.VdpHeaderText && state.textFields && state.textDirtyKeys && state.textDirtyKeys.size) {
      const merged = state.mergedKeys || [];
      const fields = {};
      for (const key of state.textDirtyKeys) {
        if (merged.indexOf(key) >= 0) continue;
        fields[key] = state.textFields[key];
      }
      if (!Object.keys(fields).length) return finishWithAddedRecords(blob);
      const res = PS.VdpHeaderText.buildEditedBlob(blob, fields);
      if (res.ok) {
        return finishWithAddedRecords(res.blob);
      }
      setStatus('台词写回失败：' + res.error + '（文本保持原样）', 'err');
    }
    return finishWithAddedRecords(blob);
  }

  // 导出时把 state.addedRecords 生成合法链记录并插入 blob，同时跳过 state.deletedRecords，
  // 再走现有裁剪/修复/占位流程。
  function finishWithAddedRecords(blob) {
    let out = blob;
    const hasAdds = !!(state.addedRecords && state.addedRecords.length);
    const hasDels = !!(state.deletedRecords && state.deletedRecords.length);
    if (hasAdds || hasDels) {
      const RB = PS.VdpRecordBuilder;
      if (!RB || typeof RB.insertAddedRecords !== 'function') {
        throw new Error('缺少新记录构建模块，无法导出记录变更');
      }
      let arch = null;
      try { arch = PS.VdpArchive.parseArchive(out); } catch (e) { arch = null; }
      if (!arch || !arch.summary || !arch.summary.countsMatch) {
        throw new Error('记录结构无效，无法更新记录链');
      }
      syncAllAddedRecordsFromAttrs();
      out = RB.insertAddedRecords(out, arch, state.addedRecords || [], state.blocks, state.deletedRecords || []);
    }
    return finishEditedBlob(out);
  }

  // 导出收尾：裁掉调色板尾部的 0xFFFF 填充槽、修复记录结构。
  // 设计器编辑态保留「透明 + 15 色」16 槽便于改色，但设备固件按色数 c 分配调色板基址，
  // 多块 16 色块同时加载会越界回绕到 base 0（近白占位色覆盖墙层调色板 → 整屏泛白），
  // 所以导出前必须把未使用的填充槽裁回实际色数。
  function finishEditedBlob(blob) {
    let out = blob;
    if (PS.VdpPalette16 && typeof PS.VdpPalette16.trimPad === 'function') {
      try {
        const blocks = PS.VdpRle && PS.VdpRle.scanBlobBlocks ? PS.VdpRle.scanBlobBlocks(out) : null;
        const trimmed = PS.VdpPalette16.trimPad(out, blocks);
        if (trimmed && trimmed.changed) out = trimmed.blob;
      } catch (e) { /* 清理失败时保持原样导出，不影响其他流程 */ }
    }
    // 重算记录内数据长度/校验和并清掉记录尾部遗留垃圾，避免真机读取记录时卡死。
    if (PS.VdpPalette16 && typeof PS.VdpPalette16.repairRecords === 'function') {
      try {
        const arch = PS.VdpArchive && PS.VdpArchive.parseArchive ?
          PS.VdpArchive.parseArchive(out) : null;
        const fixed = PS.VdpPalette16.repairRecords(out, arch);
        if (fixed && fixed.changed) out = fixed.blob;
      } catch (e) { /* 修复失败时保持原样导出 */ }
    }
    // 类别 10 小游戏记录保留槽位（计数=2、头含名字与类别码 94 02），只把程序体/内嵌图
    // 换成最小空占位，不打包游戏代码；固件按类别计数枚举游戏列表时槽位仍然对齐。
    if (PS.VdpArchive && typeof PS.VdpArchive.placeholderSceneRecords === 'function') {
      try { out = PS.VdpArchive.placeholderSceneRecords(out); } catch (e) { /* 保留原样 */ }
    }
    return out;
  }

  function buildRecordFromBlob(blob) {
    const script = PS.VdpRle.encode(blob, state.info.variant);
    const headLen = state.info.scriptOffset;
    const total = headLen + script.length + 2;
    if (total > MAX_RECORD) {
      throw new Error('生成的内容超出容量上限');
    }
    const rec = new Uint8Array(total);
    rec.set(state.record.subarray(0, headLen), 0);
    rec.set(script, headLen);
    if (PS.VdpFormat.encodeName) rec.set(PS.VdpFormat.encodeName(state.meta.name || 'VDP'), 6);
    if (PS.VdpFormat.encodeId) rec.set(PS.VdpFormat.encodeId(state.meta.id || makeSelfId()), 0x34);
    // 已修改的 +0x5e 显示名（字形编号）写回，只改 cap 字节、不触碰 0 终止符之后的字段
    if (state.itemDirty && state.itemText && PS.VdpItemText) {
      const w = PS.VdpItemText.writeGlyphField(rec, state.itemText.glyphText, state.itemText.glyphLen);
      if (!w.ok) throw new Error('显示名写回失败：' + w.error);
    }
    putU16BE(rec, 0x32, state.meta.meta2IsLen ? (total & 0xffff) : (state.meta.meta2 & 0xffff));
    putU32BE(rec, 0x48, total);
    let sum = 0;
    for (let i = 0; i < total - 2; i++) sum = (sum + rec[i]) & 0xffff;
    putU16BE(rec, total - 2, sum);
    return rec;
  }

  function sceneToJpegBytes(quality) {
    return new Promise((resolve, reject) => {
      const cv = document.createElement('canvas');
      cv.width = PREVIEW_W; cv.height = PREVIEW_H;
      const ctx = cv.getContext('2d');
      ctx.putImageData(new ImageData(composeScene(), PREVIEW_W, PREVIEW_H), 0, 0);
      cv.toBlob((blob) => {
        if (!blob) { reject(new Error('JPEG 编码失败')); return; }
        blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      }, 'image/jpeg', quality || 0.92);
    });
  }

  function safeFileStem() {
    const raw = state.meta.name || state.meta.id || state.fileName || 'vdp';
    return String(raw).replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || 'vdp';
  }

  // Export the currently selected material block as a plain PNG image
  // (transparent background, native block size).
  function exportCurrentBlockPng() {
    const block = state.blocks && state.blocks[state.current];
    if (!state.loaded || !block) { setStatus('请先选择要导出的素材', 'err'); return; }
    if (state.current >= 0) syncDocToBlock(state.current);
    const c = document.createElement('canvas');
    drawBlockToCanvas(block, c);
    c.toBlob((blob) => {
      if (!blob) { setStatus('单帧图片导出失败', 'err'); return; }
      const name = safeFileStem() + '_block' + (state.current + 1) + '.png';
      if (PS.Project && PS.Project.downloadBlob) {
        PS.Project.downloadBlob(blob, name);
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
      setStatus('已导出当前素材 PNG（' + block.w + '×' + block.h + '）');
    }, 'image/png');
  }

  // Export every material block as a plain PNG inside one ZIP archive.
  async function exportAllBlocksPng() {
    if (!state.loaded || !state.blocks || !state.blocks.length) {
      setStatus('请先载入模板', 'err');
      return;
    }
    if (state.current >= 0) syncDocToBlock(state.current);
    const msgStart = '正在导出 ' + state.blocks.length + ' 张素材 PNG…';
    setStatus(msgStart);
    try {
      const pad = (n) => String(n).padStart(3, '0');
      const blobs = await Promise.all(state.blocks.map((b) => {
        const c = document.createElement('canvas');
        drawBlockToCanvas(b, c);
        return PS.zip.canvasToBlob(c, 'image/png');
      }));
      const files = state.blocks.map((b, i) => {
        const clean = String(b._short || b._cat || 'block').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30) || 'block';
        return { name: pad(i + 1) + '_' + clean + '.png', blob: blobs[i] };
      });
      const zip = await PS.zip.create(files);
      const name = safeFileStem() + '_all_blocks.zip';
      if (PS.Project && PS.Project.downloadBlob) PS.Project.downloadBlob(zip, name);
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(zip);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
      const msg = '已导出 ' + files.length + ' 张素材 PNG（ZIP 打包）';
      setStatus(msg);
      if (hooks.toast) hooks.toast(msg, 'ok');
    } catch (err) {
      setStatus('批量导出失败：' + err.message, 'err');
      if (hooks.toast) hooks.toast('批量导出失败：' + err.message, 'err');
    }
  }

  // 打包门槛：「饰品」至少绘制 / 修改 1 个素材（骨架没有饰品槽位、或改过卡内文本字段时跳过）
  function packGateError() {
    // 卡内真实文本字段（台词/角色名/短路名/+0x5e 显示名）、链记录属性、指定变身、角色性别或下载图标任一被改即可导出
    if (state.itemDirty || state.transformDirty || state.transformClear || state.genderDirty ||
        (state.addedRecords && state.addedRecords.length) ||
        (state.deletedRecords && state.deletedRecords.length) ||
        (state.textDirtyKeys && state.textDirtyKeys.size) ||
        (state.recordAttrDirty && state.recordAttrDirty.size)) return null;
    for (const b of state.blocks) {
      if (b._group === 'downloadIcon' && isBlockEdited(b)) return null;
    }
    let hasSlots = false, hasEdit = false;
    for (const b of state.blocks) {
      if (b._group !== 'accessory') continue;
      hasSlots = true;
      if (isBlockEdited(b)) { hasEdit = true; break; }
    }
    if (hasSlots && !hasEdit) return '打包前请先在「饰品」中至少绘制 / 修改 1 个素材，或修改卡内文本 / 显示名';
    return null;
  }

  // kind: 'vdp' → 完整 VDP JPG（128×72 Part A + TAMAGO 记录）
  //       'preview' → 只出 128×72 预览 JPG
  function exportBytes(kind) {
    if (!state.loaded) throw new Error('还没有载入 VDP 文件');
    if (state.itemMode) {
      if (kind === 'preview') return Promise.resolve({ bytes: state.parsed.jpeg, name: safeFileStem() + '_preview.jpg' });
      const fields = {};
      if (state.itemDirty && state.itemText) fields.displayName = state.itemText.displayName;
      if (state.meta.name !== state.itemText.name) fields.name = state.meta.name;
      if (state.meta.id !== state.itemText.id) fields.id = state.meta.id;
      const edited = PS.VdpItemText.buildEditedRecord(state.record, fields);
      if (!edited.ok) return Promise.reject(new Error('道具卡写回失败：' + edited.error));
      const chk = PS.VdpFormat.parse(edited.record);
      if (!chk || !chk.ok || !chk.checksumOk) return Promise.reject(new Error('道具卡生成结果自检失败'));
      const jpeg = state.parsed.jpeg;
      const out = new Uint8Array(jpeg.length + edited.record.length);
      out.set(jpeg, 0);
      out.set(edited.record, jpeg.length);
      return Promise.resolve({ bytes: out, name: safeFileStem() + '.jpg', recordLength: edited.record.length });
    }
    if (kind !== 'preview') {
      const gate = packGateError();
      if (gate) return Promise.reject(new Error(gate));
    }
    return sceneToJpegBytes(0.92).then((jpeg) => {
      if (kind === 'preview') return { bytes: jpeg, name: safeFileStem() + '_preview.jpg' };
      const blob = buildEditedBlob();
      const rec = buildRecordFromBlob(blob);
      // 自检：重新 parse 一遍，确认校验和/长度/解码都没问题
      const chk = PS.VdpFormat.parse(rec);
      if (!chk || !chk.ok) throw new Error('生成结果自检失败：' + ((chk && chk.error) || 'parse'));
      if (!chk.checksumOk) throw new Error('生成结果自检失败，请重试');
      const out = new Uint8Array(jpeg.length + rec.length);
      out.set(jpeg, 0);
      out.set(rec, jpeg.length);
      return { bytes: out, name: safeFileStem() + '.jpg', recordLength: rec.length };
    });
  }

  function doExport(kind) {
    if (!state.loaded) { setStatus('请先导入 VDP JPG', 'err'); return; }
    setStatus('正在生成 JPG…');
    exportBytes(kind).then((res) => {
      const blob = new Blob([res.bytes], { type: 'image/jpeg' });
      if (PS.Project && PS.Project.downloadBlob) {
        PS.Project.downloadBlob(blob, res.name);
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = res.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
      state.exportedName = res.name;
      if (kind === 'vdp') {
        setStatus('已生成 ' + res.name);
      } else {
        setStatus('已生成 ' + res.name);
      }
      if (hooks.toast) hooks.toast('已生成 ' + res.name, 'ok');
    }).catch((err) => {
      setStatus('生成失败：' + err.message, 'err');
      if (hooks.toast) hooks.toast('生成失败：' + err.message, 'err');
    });
  }

  // -------------------------------------------------------------- misc UI ----
  function setStatus(text, kind) {
    const el = $('dsStatus');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('error', kind === 'err');
    if (kind === 'err') {
      if (hooks.onStatus) hooks.onStatus(text);
    }
  }

  function updateButtons() {
    const cu = canUndo(), cr = canRedo();
    const eb = $('dsExportBtn');
    if (eb) eb.disabled = !state.loaded;
    const fb = $('dsExportFrameBtn');
    if (fb) fb.disabled = !state.loaded;
    const ab = $('dsExportAllFramesBtn');
    if (ab) ab.hidden = !(state.loaded && state.blocks.length > 1);
    const ub = $('undoBtn'), rb = $('redoBtn');
    if (ub && hooks.isActive && hooks.isActive()) { ub.disabled = !cu; ub.style.opacity = cu ? '1' : '.4'; }
    if (rb && hooks.isActive && hooks.isActive()) { rb.disabled = !cr; rb.style.opacity = cr ? '1' : '.4'; }
    updateClipboardButtons();
  }

  function canUndo() { return !!(state.tools && state.tools.canUndo()); }
  function canRedo() { return !!(state.tools && state.tools.canRedo()); }
  function undo() { return state.tools ? state.tools.undo() : false; }
  function redo() { return state.tools ? state.tools.redo() : false; }

  function enter() {
    // 只恢复刷新前真正载入过的 VDP 模板；从未载入过时保持空白，
    // 由用户点击左侧「选择人物加载模板」手动载入。
    if (!state.loaded) {
      const lastId = (PS.RomImporter && PS.RomImporter.getLastLoadedVdpTemplateId)
        ? PS.RomImporter.getLastLoadedVdpTemplateId() : '';
      if (lastId && getTemplateList().some((t) => t.id === lastId)) {
        loadDefaultTemplate(lastId);
      }
    }
    updateTemplateSwitch();
    if (state.view) {
      if (state.current >= 0 && state.blocks[state.current]) {
        const b = state.blocks[state.current];
        state.zoom = fitZoom(b.w, b.h);
        state.view.setZoom(state.zoom);
        if (hooks.onZoomChange) hooks.onZoomChange(state.zoom);
      }
      state.view.applySize();
    }
    if (state.loaded) {
      syncBuiltinGrid();
      renderCharacterAnim();
    }
    refreshAccPanel();
    startAnimLoop();
  }
  function exit() {
    stopAnimLoop();
  }

  // ---------------------------------------------------------- stash/暂存 ----
  function stashBytesToB64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return (typeof btoa === 'function') ? btoa(s) : Buffer.from(u8).toString('base64');
  }

  function stashB64ToBytes(b64) {
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  function stashClone(obj) {
    if (obj == null) return obj;
    try { return JSON.parse(JSON.stringify(obj)); } catch (e) { return null; }
  }

  function serializeStash() {
    if (!state.loaded || !state.bytes) return null;
    if (state.current >= 0 && state.blocks[state.current]) {
      const curBlock = state.blocks[state.current];
      if (curBlock._group === 'accessory' && curBlock._doc) syncAccessoryCacheFromDoc(curBlock);
      syncDocToBlock(state.current);
    }
    syncAllAddedRecordsFromAttrs();
    const blocks = [];
    (state.blocks || []).forEach((b, i) => {
      if (!b) return;
      const edited = !!b.edited;
      const palEdit = !!b.paletteEdited;
      if (!edited && !palEdit) return;
      const patch = { i, edited, paletteEdited: palEdit };
      if (edited && b.pixels && b.pixels.length) patch.pixels = stashBytesToB64(b.pixels);
      if (palEdit && Array.isArray(b.pal565)) patch.pal565 = b.pal565.slice(0, b.c);
      blocks.push(patch);
    });
    const dirtyKeys = state.recordAttrDirty ? Array.from(state.recordAttrDirty) : [];
    const dirtyRecs = [];
    dirtyKeys.forEach((key) => {
      const r = (state.recordAttrs || []).find((x) => x && x.key === key);
      if (!r) return;
      dirtyRecs.push({
        key: r.key, name: r.name, price: r.price, hunger: r.hunger, mood: r.mood,
        guts: Array.isArray(r.guts) ? r.guts.slice() : r.guts,
      });
    });
    const accEdits = [];
    (state.accRecords || []).forEach((info, ri) => {
      if (!info || !info.hasTable || !info.edited) return;
      const t = normalizeOffsetsTable(info.offsets);
      if (t) accEdits.push({ ri, offsets: t });
    });
    const a = state.anim || {};
    return {
      ver: 1,
      source: stashBytesToB64(state.bytes),
      fileName: state.fileName || '',
      isTemplate: !!state.isTemplate,
      templateId: state.templateId || '',
      templateSlug: state.templateSlug || '',
      itemMode: !!state.itemMode,
      meta: stashClone(state.meta),
      itemText: stashClone(state.itemText),
      itemDirty: !!state.itemDirty,
      textFields: stashClone(state.textFields),
      textDirtyKeys: state.textDirtyKeys ? Array.from(state.textDirtyKeys) : [],
      mergedKeys: Array.isArray(state.mergedKeys) ? state.mergedKeys.slice() : [],
      transformTrigger: state.transformTrigger || 'food',
      transformTargetId: state.transformTargetId || null,
      transformDirty: !!state.transformDirty,
      transformClear: !!state.transformClear,
      addedRecords: (state.addedRecords || []).map((d) => stashClone(d)).filter(Boolean),
      addedSeq: state.addedSeq || 0,
      deletedRecords: (state.deletedRecords || []).map((d) => stashClone(d)).filter(Boolean),
      gender: state.gender ? 1 : 0,
      genderDirty: !!state.genderDirty,
      recordAttrs: dirtyRecs,
      recordAttrKey: state.recordAttrKey || null,
      accRecords: accEdits,
      blocks,
      current: state.current,
      wallIndex: state.wallIndex,
      color: state.color,
      zoom: state.zoom,
      gridOn: !!state.gridOn,
      anim: {
        animId: a.animId, showClothes: !!a.showClothes,
        characterSource: a.characterSource, builtinId: a.builtinId,
        speed: a.speed, menuSlot: a.menuSlot,
      },
      exportedName: state.exportedName || '',
    };
  }

  function restoreStash(snapshot) {
    if (!snapshot || snapshot.ver !== 1 || typeof snapshot.source !== 'string') return false;
    let bytes;
    try { bytes = stashB64ToBytes(snapshot.source); } catch (e) { return false; }
    if (!bytes || !bytes.length) return false;
    try {
      loadBytes(bytes, snapshot.fileName || '暂存 VDP', {
        template: snapshot.isTemplate ? (snapshot.templateSlug || 'default') : '',
        templateId: snapshot.isTemplate ? (snapshot.templateId || '') : '',
        silent: true,
      });
    } catch (err) {
      console.error('自制人物暂存恢复失败：', err);
      return false;
    }

    if (snapshot.meta && typeof snapshot.meta === 'object') {
      state.meta = Object.assign({}, state.meta, stashClone(snapshot.meta) || {});
    }
    // 恢复虚拟新增记录（按原顺序重建块与虚拟记录属性，保证块索引与草稿一致）
    state.addedRecords = [];
    state.addedSeq = 0;
    if (Array.isArray(snapshot.addedRecords)) {
      snapshot.addedRecords.forEach((sd) => {
        const d = stashClone(sd);
        if (d && d.key) appendVirtualAddedRecord(d);
      });
      state.addedSeq = Math.max(state.addedSeq || 0, Number(snapshot.addedSeq) || 0);
    }
    // 恢复已删除的原链记录（按类别 + 类别内记录下标重放，移除对应块与记录属性）
    if (Array.isArray(snapshot.deletedRecords)) {
      snapshot.deletedRecords.forEach((sd) => {
        if (!sd || typeof sd.category !== 'number' || typeof sd.recordIndex !== 'number') return;
        applyExistingRecordRemoval(sd.category, sd.recordIndex);
      });
    }
    if (snapshot.itemText && typeof snapshot.itemText === 'object') {
      state.itemText = stashClone(snapshot.itemText);
    }
    state.itemDirty = !!snapshot.itemDirty;
    if (snapshot.textFields && typeof snapshot.textFields === 'object') {
      state.textFields = stashClone(snapshot.textFields);
    }
    state.textDirtyKeys = new Set(Array.isArray(snapshot.textDirtyKeys) ? snapshot.textDirtyKeys : []);
    if (Array.isArray(snapshot.mergedKeys)) state.mergedKeys = snapshot.mergedKeys.slice();
    state.transformTrigger = snapshot.transformTrigger || 'food';
    state.transformTargetId = snapshot.transformTargetId ? (snapshot.transformTargetId | 0) : null;
    state.transformDirty = !!snapshot.transformDirty;
    state.transformClear = !!snapshot.transformClear;
    state.gender = snapshot.gender ? 1 : 0;
    state.genderDirty = !!snapshot.genderDirty;

    const dirtyKeys = new Set();
    (snapshot.recordAttrs || []).forEach((sr) => {
      if (!sr || !sr.key) return;
      const r = (state.recordAttrs || []).find((x) => x && x.key === sr.key);
      if (!r) return;
      ['name', 'price', 'hunger', 'mood', 'guts'].forEach((k) => {
        if (Object.prototype.hasOwnProperty.call(sr, k)) {
          r[k] = Array.isArray(sr[k]) ? sr[k].slice() : sr[k];
        }
      });
      dirtyKeys.add(r.key);
    });
    state.recordAttrDirty = dirtyKeys;
    state.recordAttrKey = null;
    syncAllAddedRecordsFromAttrs();

    (snapshot.accRecords || []).forEach((sa) => {
      if (!sa || !Number.isFinite(sa.ri)) return;
      const info = (state.accRecords || [])[sa.ri];
      if (!info || !info.hasTable) return;
      const t = normalizeOffsetsTable(sa.offsets);
      if (!t) return;
      info.offsets = t;
      info.edited = !sameOffsetsTable(info.original, t);
    });

    (snapshot.blocks || []).forEach((sp) => {
      if (!sp || !Number.isFinite(sp.i)) return;
      const b = (state.blocks || [])[sp.i];
      if (!b) return;
      if (sp.pixels) {
        let px = null;
        try { px = stashB64ToBytes(sp.pixels); } catch (e) { px = null; }
        if (px && b.pixels && px.length === b.pixels.length) {
          if (b._doc && b._doc.frames && b._doc.frames[0]) {
            b._doc.frames[0].set(px);
            b.pixels = b._doc.frames[0];
          } else {
            b.pixels = px;
          }
          b.edited = sp.edited !== false;
        }
      }
      if (Array.isArray(sp.pal565) && sp.pal565.length) {
        for (let k = 0; k < b.c && k < sp.pal565.length; k++) b.pal565[k] = sp.pal565[k] & 0xffff;
        b.paletteEdited = sp.paletteEdited !== false;
        if (b._doc) b._doc.palette = paletteHex(b);
      }
    });
    (state.blocks || []).forEach((b) => {
      if (b && b._doc) initAccessoryDocMeta(b, b._doc);
    });

    if (state.itemMode) {
      renderMeta();
      updateTemplateSwitch();
      updateTransformSwitch();
      updateButtons();
      setStatus('已载入暂存');
      return true;
    }

    refreshRecordBlockLabels(state.blocks);
    buildCats();
    renderCatalog();
    if (state.blocks.length) {
      const cur = (Number.isFinite(snapshot.current) && snapshot.current >= 0 && snapshot.current < state.blocks.length)
        ? snapshot.current : 0;
      state.current = -1;
      selectBlock(cur);
      if (Number.isFinite(snapshot.wallIndex) && snapshot.wallIndex >= 0 && snapshot.wallIndex < state.blocks.length) {
        state.wallIndex = snapshot.wallIndex;
      }
      if (Number.isFinite(snapshot.color)) selectColor(snapshot.color);
      if (Number.isFinite(snapshot.zoom) && snapshot.zoom > 0) {
        state.view.setZoom(snapshot.zoom);
        state.zoom = state.view.zoom;
        if (hooks.onZoomChange) hooks.onZoomChange(state.zoom);
      }
      state.gridOn = snapshot.gridOn !== false;
      state.view.setGrid(state.gridOn);
      if (hooks.onGridChange) hooks.onGridChange(state.gridOn);
    }
    if (snapshot.anim && typeof snapshot.anim === 'object') {
      const a = state.anim;
      if (typeof snapshot.anim.animId === 'string' && snapshot.anim.animId) a.animId = snapshot.anim.animId;
      a.showClothes = !!snapshot.anim.showClothes;
      if (snapshot.anim.characterSource === 'builtin' || snapshot.anim.characterSource === 'template') {
        a.characterSource = snapshot.anim.characterSource;
      }
      if (Number.isFinite(snapshot.anim.builtinId)) a.builtinId = snapshot.anim.builtinId;
      if (Number.isFinite(snapshot.anim.speed) && snapshot.anim.speed > 0) a.speed = snapshot.anim.speed;
      if (Number.isFinite(snapshot.anim.menuSlot)) a.menuSlot = snapshot.anim.menuSlot;
    }
    if (snapshot.recordAttrKey && (state.recordAttrs || []).some((r) => r && r.key === snapshot.recordAttrKey)) {
      state.recordAttrKey = snapshot.recordAttrKey;
    }
    renderMeta();
    renderRecordAttrPanel();
    updateTemplateSwitch();
    updateTransformSwitch();
    syncBuiltinGrid();
    renderCharacterAnim();
    updateAnimControls();
    updateButtons();
    refreshAccPanel();
    renderPreview();
    updateInfo();
    if (snapshot.exportedName) state.exportedName = snapshot.exportedName;
    setStatus('已载入暂存');
    return true;
  }

  function setStashStatus(text) {
    setStatus(text);
  }

  PS.VdpDesigner = {
    init, enter, exit,
    loadFile, loadBytes, loadDefaultTemplate,
    preloadDefaultTemplate, scheduleTemplatePreload,
    selectBlock, selectTool, selectColor,
    canUndo, canRedo, undo, redo,
    adjustZoom, toggleGrid,
    exportBytes, doExport, exportCurrentBlockPng, exportAllBlocksPng,
    serializeStash, restoreStash, setStashStatus,
    _state: () => state,
    _packGateError: packGateError,
    _composeScene: composeScene,
    _buildEditedBlob: buildEditedBlob,
    setTransformTrigger, updateTransformSwitch, resolveTransformTarget, applyTransformToBlob,
    setGender, parseCharGender, applyGenderToBlob,
    parseCharTransform, parseCharTransformTarget, addNewRecord, removeAddedRecord, removeExistingRecord,
    parseSelfIdDigits, composeSelfId, nextSelfIdDigits, makeSelfId,
    frameForCharacterBlock,
    importAssetPack, swapBlockPositions,
    _matchPackBlock: matchPackBlock, _parsePackFileName: parsePackFileName,
  };
})(window.PS = window.PS || {});
