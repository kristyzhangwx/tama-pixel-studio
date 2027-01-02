// app.js — entry point: DOM binding, module orchestration, autosave, exports.
(function (PS) {
  'use strict';

  let doc, view, tools, attrPanel, accessoryPanel;
  let autosaveTimer = null;
  let autoStashInterval = null;
  const AUTO_STASH_MS = 5 * 60 * 1000;
  let toastTimer = null;
  let workspace = 'classic';
  let userEdited = false;
  let suppressStash = false;

  // 导入资源 JPG / 导入 VDP 仅在 ?debug 时显示（调试模式）。
  function isDebug() {
    try {
      const p = new URLSearchParams(window.location.search);
      return p.has('debug') && p.get('debug') !== '0' && p.get('debug') !== 'false';
    } catch (_) { return false; }
  }

  // Multi-frame preview playback (classic canvas): 1 frame per second, plays
  // one full round of the current frame group then stops automatically.
  // Clothes plays the 5 base frames of the active set; other specs play all
  // frames once. Does not touch doc.activeFrame, so drawing/export stay on the
  // edit frame.
  const FRAME_PLAY_MS = 1000;
  let framePlayTimer = null;
  let framePlayIndex = 0;
  let framePlaySeq = [];
  let framePlayPos = 0;
  let framePlayActive = false;

  // 经典画布「衣服 / 饰品」试穿预览：用 PS ROM 角色帧 + 当前衣服文档对应套（或饰品文档 3 帧），
  // 通过 VdpCharacterAnim.composeFrame 实时合成，不改动文档内容。
  const CLOTHES_PREVIEW_BASE_ANIM = {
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
  const CLOTHES_PREVIEW_STEP_MS = 650;
  let clothesPreviewCharId = 10;
  let clothesPreviewAnimId = 'clothes5';
  let clothesPreviewStep = 0;
  let clothesPreviewTimer = null;
  let clothesPreviewRaf = 0;
  let clothesPreviewThumbsReady = false;

  const $ = (id) => document.getElementById(id);
  // Only these resource types are exposed as classic-canvas tabs.
  const CLASSIC_SPEC_IDS = ['wallpaper', 'food', 'snack', 'accessory', 'clothes'];

  function currentSpec() { return PS.getSpec(doc.specId); }

  function init() {
    if (PS.i18n.init) PS.i18n.init();
    PS.i18n.applyStatic();
    const restoredRom = PS.RomImporter && PS.RomImporter.loadSaved();

    // 刷新后自动恢复上次暂存的经典画板；没有暂存时保持空白且不自动载入模板
    let restoredStash = null;
    try {
      restoredStash = PS.Project && PS.Project.loadAutosave ? PS.Project.loadAutosave() : null;
    } catch (e) { restoredStash = null; }
    if (restoredStash && !PS.getSpec(restoredStash.specId)) restoredStash = null;
    let restoredVdpStash = null;
    try {
      restoredVdpStash = PS.Project && PS.Project.loadVdpStash ? PS.Project.loadVdpStash() : null;
    } catch (e) { restoredVdpStash = null; }
    const startSpec = restoredStash ? PS.getSpec(restoredStash.specId) : PS.getSpec(PS.DEFAULT_SPEC_ID);
    doc = restoredStash || new PS.PixelDocument(startSpec);
    if (!restoredStash) doc.name = restoredRom ? 'PS ROM 素材' : '拓麻新作';
    userEdited = restoredStash ? hasContent(doc) : false;

    view = new PS.CanvasView($('pixCanvas'), doc);
    view.zoom = 8;
    view.applySize();
    // Lightweight hook for diagnostics and the browser self-test.
    PS.getCurrentDoc = () => doc;
    if (restoredRom && !restoredStash) applyCachedClassicTemplate(startSpec);

    tools = new PS.ToolController(doc, view, {
      onChange: onDocChange,
      onColorPicked: (idx) => selectColor(idx),
      onHistoryChange: updateHistoryButtons,
      onHistoryRestore: onHistoryRestore,
      onBeforeEdit: stopFramePlay,
      onSelectionChange: updateSelectionHint,
      onClipboardChange: updateClipboardButtons,
      onHover: (p) => {
        $('cursorPos').textContent = p ? (p.x + ', ' + p.y) : '—';
      },
    });
    tools.onHover = (p) => { $('cursorPos').textContent = p ? (p.x + ', ' + p.y) : '—'; };
    PS.getCurrentTools = () => tools;

    buildSpecSwitcher();
    bindClassicPickButton();
    buildToolbar();
    buildPalette();
    buildPalettePresets();
    bindPalettePresets();
    bindTopBar();
    bindBottomBar();
    bindImportFitModal();
    bindDropImport();
    bindHelp();
    initClothesPreview();
    attrPanel = PS.createAttrPanel({
      host: $('attrPanel'),
      getDoc: () => doc,
      onChange: onDocChange,
      toast: toast,
    });
    accessoryPanel = PS.createAccessoryOffsetPanel ? PS.createAccessoryOffsetPanel({
      host: $('accessoryOffsetPanel'),
      getDoc: () => doc,
      beforeEdit: () => { if (tools) tools._pushHistory(); },
      onChange: onDocChange,
      toast: toast,
    }) : null;
    attrPanel.refresh();
    if (accessoryPanel) accessoryPanel.refresh();
    updateAll();
    let restoredDesigner = false;
    if (PS.VdpDesigner) {
      PS.VdpDesigner.init({
        toast: (msg, type) => toast(msg, type || 'ok'),
        onHistoryChange: updateHistoryButtons,
        onStatus: (text) => updateSaveState(text),
        onStashChange: () => { if (workspace === 'designer') scheduleAutosave(); },
        onZoomChange: (z) => { if (workspace === 'designer') $('zoomLabel').textContent = z + '×'; },
        onGridChange: (on) => { if (workspace === 'designer') $('gridToggle').checked = !!on; },
        isActive: () => workspace === 'designer',
      });
      if (restoredVdpStash && PS.VdpDesigner.restoreStash) {
        try { restoredDesigner = PS.VdpDesigner.restoreStash(restoredVdpStash.snapshot); } catch (e) {
          console.error('恢复自制人物暂存失败：', e);
          restoredDesigner = false;
        }
      }
    }
    bindWorkspaceSwitch();
    // Diagnostics/self-test hook for the frame playback loop.
    PS.framePlay = {
      start: startFramePlay,
      stop: stopFramePlay,
      isPlaying: () => framePlayActive,
      current: () => framePlayIndex,
      sequence: () => framePlaySeq.slice(),
      intervalMs: FRAME_PLAY_MS,
    };
    window.addEventListener('ps:lang-changed', () => {
      try {
        buildPalettePresets();
        syncFramePlayUI();
        if (attrPanel) attrPanel.refresh();
        if (accessoryPanel && accessoryPanel.refresh) accessoryPanel.refresh();
      } catch (e) {}
    });
    window.addEventListener('beforeunload', () => {
      stashCurrentDoc('auto');
      stopFramePlay();
      stopClothesPreview();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopFramePlay(); });
    // Stop playback before the first draw stroke lands on the edit frame.
    window.addEventListener('pointerdown', (e) => {
      if (!framePlayActive) return;
      const canvas = $('pixCanvas');
      if (canvas && (e.target === canvas || canvas.contains(e.target))) stopFramePlay();
    }, true);
    updateSaveState('新作品');
    startAutoStash();
    const stashWs = PS.Project && PS.Project.getStashWorkspace ? PS.Project.getStashWorkspace() : '';
    if (stashWs === 'designer' && restoredDesigner) {
      switchWorkspace('designer');
      const label = stashStatus('已载入暂存', restoredVdpStash && restoredVdpStash.savedAt);
      if (PS.VdpDesigner && PS.VdpDesigner.setStashStatus) PS.VdpDesigner.setStashStatus(label);
    } else if (restoredStash) {
      // 有经典画板暂存时刷新后直接回到经典画板并显示已恢复内容
      switchWorkspace('classic', true);
      updateSaveState(stashStatus('已载入暂存'));
    } else {
      // 顶部 tab 默认选中「自制人物」页面
      switchWorkspace('designer');
      if (restoredDesigner) {
        const label = stashStatus('已载入暂存', restoredVdpStash && restoredVdpStash.savedAt);
        if (PS.VdpDesigner && PS.VdpDesigner.setStashStatus) PS.VdpDesigner.setStashStatus(label);
      }
    }
  }

  // ---- Workspace switch (classic | designer) ----
  function bindWorkspaceSwitch() {
    document.querySelectorAll('.ws-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchWorkspace(btn.dataset.ws));
    });
  }

  function switchWorkspace(ws, force) {
    if (ws === workspace && !force) return;
    stopFramePlay();
    // Dismiss any leftover modals (help / import-fit chooser) so a stale
    // overlay can never leave the new workspace unclickable.
    const help = $('helpModal');
    if (help) help.hidden = true;
    cancelImportFit();
    if (workspace === 'designer' && PS.VdpDesigner) {
      try { PS.VdpDesigner.exit(); } catch (err) { console.error('VdpDesigner.exit failed:', err); }
    }
    document.querySelectorAll('.drop-active, .drop-target, .drop-hover').forEach(
      (el) => el.classList.remove('drop-active', 'drop-target', 'drop-hover'));
    workspace = ws;
    document.body.classList.toggle('ws-vdp', ws === 'designer');
    $('classicWorkspace').hidden = ws !== 'classic';
    $('designerWorkspace').hidden = ws !== 'designer';
    document.querySelectorAll('.ws-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.ws === ws);
      b.setAttribute('aria-selected', b.dataset.ws === ws ? 'true' : 'false');
    });
    if (ws === 'designer') {
      try {
        if (PS.VdpDesigner) PS.VdpDesigner.enter();
      } catch (err) {
        console.error('VdpDesigner.enter failed:', err);
        toast('进入自制人物出错：' + ((err && err.message) || err), 'err');
      }
      const st = PS.VdpDesigner ? PS.VdpDesigner._state() : null;
      $('zoomLabel').textContent = ((st && st.zoom) || 8) + '×';
      $('gridToggle').checked = !!(st && st.gridOn);
      updateSaveState('自制人物 · 人物模板（点左侧「选择人物加载模板」载入）');
    } else {
      updateSaveState(PS.Project.hasAutosave() ? stashStatus('已暂存') : '新作品');
      $('zoomLabel').textContent = view.zoom + '×';
      $('gridToggle').checked = view.showGrid;
      // 经典画布在隐藏状态下初始化时网格几何为 0，重新显示后必须重绘一次
      if (view) {
        view._geomCache = null;
        view.render();
      }
    }
    try { updateClothesPreviewVisibility(); } catch (err) { console.error('updateClothesPreviewVisibility failed:', err); }
    updateHistoryButtons();
  }

  function canUndoCurrent() {
    if (workspace === 'designer' && PS.VdpDesigner) return PS.VdpDesigner.canUndo();
    return tools.canUndo();
  }
  function canRedoCurrent() {
    if (workspace === 'designer' && PS.VdpDesigner) return PS.VdpDesigner.canRedo();
    return tools.canRedo();
  }
  function doUndo() {
    stopFramePlay();
    if (workspace === 'designer' && PS.VdpDesigner) PS.VdpDesigner.undo();
    else tools.undo();
  }
  function doRedo() {
    stopFramePlay();
    if (workspace === 'designer' && PS.VdpDesigner) PS.VdpDesigner.redo();
    else tools.redo();
  }

  // ---- Spec switcher ----
  function buildSpecSwitcher() {
    const host = $('specSwitcher');
    host.innerHTML = '';
    PS.SPECS.filter(spec => CLASSIC_SPEC_IDS.indexOf(spec.id) !== -1).forEach(spec => {
      const wrap = document.createElement('span');
      wrap.className = 'spec-tab-wrap';
      const btn = document.createElement('button');
      btn.className = 'spec-tab' + (spec.id === doc.specId ? ' active' : '');
      btn.dataset.spec = spec.id;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', spec.id === doc.specId ? 'true' : 'false');
      btn.innerHTML = spec.label + '<span class="tab-dim">' + spec.width + '×' + spec.height + '</span>';
      btn.title = spec.note + (spec.tentative ? '（尺寸待核对）' : '');
      btn.addEventListener('click', () => switchSpec(spec.id));
      wrap.appendChild(btn);
      host.appendChild(wrap);
    });
  }

  function syncClassicPickButton() {
    const btn = $('classicPickTplBtn');
    if (!btn) return;
    const spec = currentSpec();
    if (spec) {
      btn.title = '从已导入的 PS ROM 中重新选择「' + spec.label + '」模板';
      btn.setAttribute('aria-label', '重新选择' + spec.label + '模板');
    }
  }

  function bindClassicPickButton() {
    const btn = $('classicPickTplBtn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (PS.RomImporter) PS.RomImporter.openCategoryDialog(doc.specId, 'classic');
    });
  }

  function switchSpec(id) {
    if (id === doc.specId) return;
    const spec = PS.getSpec(id);
    if (!spec) return;
    if (userEdited && !confirm('切换资源类型会重置当前画布，确定继续？')) return;
    stopFramePlay();
    closeColorPopover();
    doc = new PS.PixelDocument(spec);
    doc.name = $('docName').value || '拓麻新作';
    tools.setDoc(doc);
    view.setDoc(doc);
    view.applySize();
    applyCachedClassicTemplate(spec);
    buildSpecSwitcher();
    buildPalette();
    buildFramesStrip();
    if (attrPanel) attrPanel.refresh();
    syncItemNameUI();
    updateAll();
    onDocChange();
    userEdited = false;
    toast('已切换到：' + spec.label + ' (' + spec.width + '×' + spec.height + ')', 'ok');
  }

  function hasContent(d) {
    return d.frames.some(f => f.some(v => v !== 0));
  }

  // ---- Built-in default templates (real P's resource JPG samples) ----
  // 内置默认模板不再自动载入画布；只有被 PS ROM 替换过的模板才继续自动套用。
  function isBuiltinDefaultTemplate(tpl) {
    if (!tpl) return false;
    return !tpl.base64 || /^AI 原创|^无内置美术/.test(String(tpl.source || ''));
  }

  function defaultTemplateResult(spec) {
    if (!PS.CLASSIC_TEMPLATES || !PS.itemImport || !spec) return null;
    const tpl = PS.CLASSIC_TEMPLATES[spec.id];
    if (!tpl || isBuiltinDefaultTemplate(tpl)) return null;
    try {
      const result = PS.itemImport.importResource(tpl.bytes(), spec);
      return result && result.ok ? result : null;
    } catch (e) {
      return null;
    }
  }

  function cloneOffsetTable(t) {
    if (!Array.isArray(t)) return null;
    return t.map(g => Array.isArray(g)
      ? g.map(p => Array.isArray(p) ? [p[0], p[1]] : p)
      : g);
  }

  // Item name written into the exported TAMAGO 0x06 field (UTF-16BE).
  // Priority: user-edited itemName > imported/template sourceName > empty (no built-in template default name).
  function defaultItemName() {
    const meta = doc.meta || {};
    if (meta.itemName) return meta.itemName;
    if (meta.sourceName) return meta.sourceName;
    return '';
  }

  // 从记录 +0x06 的完整文件名（如 DL_iDNS_PS270102.jpg）取出纯显示名回填输入框；
  // 与 spriteEncoder.resolveItemName 的解析规则对称，导出时会再自动拼回 DL_iDNS_<显示名>.jpg。
  function displayNameFromRecordName(name) {
    const s = String(name || '').trim();
    if (!/\.jpg$/i.test(s)) return s;
    const stem = s.slice(0, -4);
    if (!/^DL_/i.test(stem)) return stem;
    const i = stem.lastIndexOf('_');
    return i >= 0 ? stem.slice(i + 1) : stem;
  }

  function syncItemNameUI() {
    const el = $('itemName');
    if (el) el.value = defaultItemName();
  }

  // 仅对真正载入过的模板做刷新/切回恢复；未载入过的画布保持空白
  function applyCachedClassicTemplate(spec) {
    if (!spec || !PS.RomImporter || !PS.RomImporter.isClassicTemplateLoaded) return false;
    if (!PS.RomImporter.isClassicTemplateLoaded(spec.id)) return false;
    const tpl = defaultTemplateResult(spec);
    if (!tpl) return false;
    fillDocFromResult(tpl, true);
    return true;
  }

  function fillDocFromResult(result, fromTemplate) {
    stopFramePlay();
    doc.frames = result.frames.map(f => f.slice());
    if (doc.frameLayout) doc.frameDims = doc.frameLayout.map(f => [f.w, f.h]);
    else if (Array.isArray(result.frameDims) && result.frameDims.length === doc.frames.length) {
      doc.frameDims = result.frameDims.map(d => d.slice());
    } else doc.frameDims = null;
    doc.frameCount = doc.frames.length;
    doc.activeFrame = 0;
    doc._syncActiveDims();
    doc.palette = result.palette.slice();
    if (!doc.meta) doc.meta = {};
    doc.meta.palettePreset = 'custom';
    if (result.name) doc.meta.sourceName = displayNameFromRecordName(result.name);
    if (result.id) doc.meta.sourceId = result.id;
    doc.meta.itemName = null;
    syncItemNameUI();
    if (result.attrs) doc.meta.attrs = result.attrs;
    const accOffsets = result.accessoryOffsets && result.accessoryOffsets.length
      ? cloneOffsetTable(result.accessoryOffsets)
      : null;
    doc.meta.accessoryOffsets = accOffsets;
    doc.meta.accessoryOffsetsOriginal = accOffsets ? cloneOffsetTable(accOffsets) : null;
    doc.meta.accessoryOffsetsOrigin = accOffsets ? (fromTemplate ? 'template' : 'resource') : null;
  }

  // ---- Toolbar ----
  // Mirrors the VDP designer toolbar: icon + text label, with a trailing clear button.
  function buildToolbar() {
    const host = $('toolbar');
    host.innerHTML = '';
    PS.TOOLS.forEach((tool, i) => {
      const btn = document.createElement('button');
      btn.className = 'tool-btn' + (tool.id === tools.tool ? ' active' : '');
      btn.dataset.tool = tool.id;
      btn.title = tool.label + ' (' + tool.key + ')';
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18">' + tool.icon + '</svg>' +
        '<span class="tool-label">' + tool.label + '</span>';
      btn.addEventListener('click', () => selectTool(tool.id));
      host.appendChild(btn);
      if (i === 1 || i === 3) {
        const sep = document.createElement('div');
        sep.className = 'toolbar-sep';
        host.appendChild(sep);
      }
    });
    const sep = document.createElement('div');
    sep.className = 'toolbar-sep';
    host.appendChild(sep);
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'tool-btn tool-clear-btn';
    clearBtn.title = '清空当前画板（可撤销）';
    clearBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18">' +
      '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg><span class="tool-label">清空</span>';
    clearBtn.addEventListener('click', () => {
      stopFramePlay();
      if (tools.clear()) toast('已清空当前画板（可撤销）', 'ok');
    });
    host.appendChild(clearBtn);
    const sep2 = document.createElement('div');
    sep2.className = 'toolbar-sep';
    host.appendChild(sep2);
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
      btn.className = 'tool-btn tool-action-btn';
      btn.dataset.action = act.id;
      btn.title = act.id === 'copy' ? '复制选区 (' + act.key + ')' :
        act.id === 'paste' ? '粘贴到当前选区左上角（无选区则居中）(' + act.key + ')' :
        act.label + '（有框选时只翻转选区，否则翻转整帧）(' + act.key + ')';
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18">' + act.icon + '</svg>' +
        '<span class="tool-label">' + act.label + '</span>';
      btn.addEventListener('click', () => {
        stopFramePlay();
        if (act.id === 'copy') tools.copySelection();
        else if (act.id === 'paste') tools.pasteSelection();
        else if (act.id === 'flipH') tools.flipHorizontal();
        else tools.flipVertical();
      });
      host.appendChild(btn);
    });
    updateClipboardButtons();
  }

  function updateClipboardButtons() {
    if (!tools) return;
    const copy = document.querySelector('#toolbar .tool-btn[data-action="copy"]');
    const paste = document.querySelector('#toolbar .tool-btn[data-action="paste"]');
    if (copy) copy.disabled = !tools.canCopy();
    if (paste) paste.disabled = !tools.canPaste();
  }

  let stageHintDefault = '';
  function updateSelectionHint(sel) {
    const el = $('stageHint');
    if (el) {
      if (!stageHintDefault) stageHintDefault = PS.i18n.originalText ? PS.i18n.originalText(el) : el.textContent;
      if (sel) {
        el.textContent = '选区 ' + sel.w + '×' + sel.h + ' @' + sel.x + ',' + sel.y +
          ' · 拖边调选区范围 / 拖角拉伸内容（松手确认） · 方向键平移 · Ctrl+C/X/V 复制剪切粘贴 · H/V 翻转 · Del 清除 · Esc 取消';
      } else {
        el.textContent = stageHintDefault;
      }
    }
    updateClipboardButtons();
  }

  function selectTool(id) {
    tools.setTool(id);
    document.querySelectorAll('#toolbar .tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === id));
  }

  // ---- Palette ----
  function buildPalette() {
    const host = $('paletteGrid');
    host.innerHTML = '';
    const rule = doc.palette;
    for (let i = 0; i < 16; i++) {
      const sw = document.createElement('div');
      sw.className = 'swatch' + (i === 0 ? ' transparent' : '') + (i === tools.color ? ' active' : '');
      sw.dataset.idx = i;
      if (i === 0) sw.title = '透明色（锁定）';
      else {
        sw.style.background = doc.palette[i];
        sw.title = '颜色 ' + i + ' — ' + doc.palette[i];
      }
      const idxLabel = document.createElement('span');
      idxLabel.className = 'swatch-idx';
      idxLabel.textContent = i;
      sw.appendChild(idxLabel);
      sw.addEventListener('click', () => selectColor(i));
      if (i !== 0) sw.addEventListener('dblclick', (e) => { e.preventDefault(); openColorPopover(i, sw); });
      host.appendChild(sw);
    }
    $('paletteSub').textContent = '15 色 + 透明';
    updateColorEditor();
    syncPresetSelect();
  }

  // ---- Palette presets (20 switchable themes) ----
  function buildPalettePresets() {
    const sel = $('palettePreset');
    if (!sel) return;
    const lang = PS.i18n.getLang();
    sel.innerHTML = '';
    let customOpt = document.createElement('option');
    customOpt.value = 'custom';
    customOpt.textContent = PS.i18n.t('paletteCustom');
    sel.appendChild(customOpt);
    (PS.PALETTES || []).forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = lang === 'en' ? (p.nameEn || p.name) : p.name;
      sel.appendChild(opt);
    });
    syncPresetSelect();
  }

  function syncPresetSelect() {
    const sel = $('palettePreset');
    if (!sel) return;
    const saved = doc.meta && doc.meta.palettePreset;
    let id = (saved && (saved === 'custom' || PS.getPalettePreset(saved))) ? saved : matchPresetId();
    sel.value = id;
    if (doc.meta) doc.meta.palettePreset = id; // persist resolved state for fresh docs
  }

  // Detect which preset the current palette matches exactly (slot 1..15).
  function matchPresetId() {
    if (!Array.isArray(doc.palette)) return 'custom';
    const candidates = PS.PALETTES || [];
    for (let i = 0; i < candidates.length; i++) {
      const p = candidates[i];
      let same = true;
      for (let s = 1; s < 16; s++) {
        if ((doc.palette[s] || '').toLowerCase() !== (p.colors[s - 1] || '').toLowerCase()) { same = false; break; }
      }
      if (same) return p.id;
    }
    return 'custom';
  }

  function bindPalettePresets() {
    const sel = $('palettePreset');
    if (!sel) return;
    sel.addEventListener('change', (e) => {
      const id = e.target.value;
      if (id === 'custom') return; // informational only; editing colours sets this state
      const colors = PS.palettePresetColors(id);
      if (!colors) return;
      colorEditSession = null;
      tools._pushHistory();
      doc.palette = colors;
      if (!doc.meta) doc.meta = {};
      doc.meta.palettePreset = id;
      buildPalette();
      view.render();
      onDocChange();
      tools.onHistoryChange();
      const p = PS.getPalettePreset(id);
      toast('已应用调色板：' + (PS.i18n.getLang() === 'en' ? (p.nameEn || p.name) : p.name), 'ok');
    });
  }

  function selectColor(idx) {
    tools.setColor(idx);
    document.querySelectorAll('.swatch').forEach(s => s.classList.toggle('active', +s.dataset.idx === idx));
    updateColorEditor();
  }

  function updateColorEditor() {
    const idx = tools.color;
    const transparent = idx === 0;
    const hex = transparent ? '#ffffff' : (doc.palette[idx] || '#ffffff');
    $('colorPreview').style.background = transparent
      ? 'repeating-conic-gradient(#d8d2c8 0% 25%, #fff 0% 50%) 50% / 10px 10px'
      : hex;
    $('colorHex').value = hex;
    $('colorPicker').value = hex;
    $('colorPicker').disabled = transparent;
    $('colorHex').disabled = transparent;
  }

  function bindColorEditor() {
    $('colorPicker').addEventListener('input', (e) => applyColorChange(e.target.value, null, { merge: true }));
    $('colorPicker').addEventListener('change', () => { colorEditSession = null; });
    $('colorHex').addEventListener('change', (e) => {
      const h = PS.normalizeHex(e.target.value);
      if (h) applyColorChange(h);
      else updateColorEditor();
    });
  }

  function applyColorChange(hex, idx, opts) {
    idx = (idx == null) ? tools.color : idx;
    if (idx === 0) return; // 透明色索引 0 锁定
    const h = PS.normalizeHex(hex);
    if (!h) return;
    opts = opts || {};
    const sessionKey = 'slot:' + idx;
    // Continuous picker drags share one history entry; each discrete edit gets its own.
    if (!(opts.merge && colorEditSession === sessionKey)) {
      tools._pushHistory();
      colorEditSession = opts.merge ? sessionKey : null;
    }
    doc.palette[idx] = h;
    if (doc.meta) doc.meta.palettePreset = 'custom';
    syncPresetSelect();
    buildPalette();
    view.render();
    onDocChange();
    tools.onHistoryChange();
    syncPopoverFields();
  }

  // ---- Slot colour popover ----
  let popoverSlot = null;
  let colorEditSession = null;
  const QUICK_COLORS = [
    '#FFFFFF', '#F4E3C4', '#E8B87E', '#C96F4A', '#7E3B2A', '#3B2A33', '#5A6E7A', '#9FB8C4',
    '#7ED6C1', '#3E9C8C', '#4A7FC1', '#8FA7E8', '#FF8FB1', '#C95C8A', '#FFC107', '#000000',
  ];

  function bindColorPopover() {
    $('cpPicker').addEventListener('input', (e) => {
      if (popoverSlot != null) applyColorChange(e.target.value, popoverSlot, { merge: true });
    });
    $('cpPicker').addEventListener('change', () => { colorEditSession = null; });
    $('cpHex').addEventListener('change', (e) => {
      const h = PS.normalizeHex(e.target.value);
      if (h && popoverSlot != null) applyColorChange(h, popoverSlot);
      else syncPopoverFields();
    });
    const quick = $('cpQuick');
    QUICK_COLORS.forEach(hex => {
      const chip = document.createElement('div');
      chip.className = 'cp-chip';
      chip.style.background = hex;
      chip.title = hex;
      chip.addEventListener('click', () => {
        if (popoverSlot != null) applyColorChange(hex, popoverSlot);
      });
      quick.appendChild(chip);
    });
    $('cpClose').addEventListener('click', closeColorPopover);
    $('cpDone').addEventListener('click', closeColorPopover);
    document.addEventListener('pointerdown', (e) => {
      const pop = $('colorPopover');
      if (pop.hidden) return;
      if (pop.contains(e.target) || e.target.classList.contains('swatch')) return;
      closeColorPopover();
    });
  }

  function openColorPopover(idx, anchor) {
    if (idx === 0) return;
    colorEditSession = null;
    popoverSlot = idx;
    $('cpSlot').textContent = String(idx);
    syncPopoverFields();
    const pop = $('colorPopover');
    pop.hidden = false;
    // Position near the swatch, clamped to viewport.
    const r = anchor.getBoundingClientRect();
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    let left = r.right + 8;
    if (left + pw > window.innerWidth - 8) left = r.left - pw - 8;
    if (left < 8) left = 8;
    let top = r.top;
    if (top + ph > window.innerHeight - 8) top = window.innerHeight - ph - 8;
    if (top < 8) top = 8;
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }

  function syncPopoverFields() {
    if (popoverSlot == null) return;
    const hex = doc.palette[popoverSlot] || '#ffffff';
    $('cpPicker').value = hex;
    $('cpHex').value = hex;
  }

  function closeColorPopover() {
    $('colorPopover').hidden = true;
    popoverSlot = null;
  }

  // ---- Frames strip (multi-frame board) ----
  function playIcon(isPlaying) {
    return isPlaying
      ? '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/>'
      : '<path d="M8 5l11 7-11 7z" fill="currentColor"/>';
  }

  function syncFramePlayUI() {
    const btn = $('framePlayBtn');
    if (btn) {
      btn.classList.toggle('playing', framePlayActive);
      btn.title = PS.i18n.t(framePlayActive ? 'framePause' : 'framePlay') + ' — ' + PS.i18n.t('framePlayTip');
      btn.setAttribute('aria-pressed', framePlayActive ? 'true' : 'false');
      const ic = btn.querySelector('svg');
      if (ic) ic.innerHTML = playIcon(framePlayActive);
      const lb = btn.querySelector('.frame-play-label');
      if (lb) lb.textContent = PS.i18n.t(framePlayActive ? 'framePause' : 'framePlay');
    }
    const thumbs = document.querySelectorAll('#framesStrip .frame-thumb');
    for (let i = 0; i < thumbs.length; i++) {
      const fi = Number(thumbs[i].dataset.frame);
      thumbs[i].classList.toggle('playing', framePlayActive && fi === framePlayIndex);
    }
  }

  function buildPlaySequence() {
    if (!doc) return [];
    if (doc.frameLayout && doc.frameLayout[doc.activeFrame]) {
      const activeSet = doc.frameLayout[doc.activeFrame].set;
      const base = [];
      for (let i = 0; i < doc.frameLayout.length; i++) {
        const f = doc.frameLayout[i];
        if (f.set === activeSet && f.role === 'base') base.push(i);
      }
      if (base.length > 1) {
        const pos = base.indexOf(doc.activeFrame);
        return pos > 0 ? base.slice(pos).concat(base.slice(0, pos)) : base;
      }
    }
    // Accessory: only the 3 base frames animate; the 44×30 display block is excluded.
    if (doc.frameDims && !doc.frameLayout) {
      const base = [];
      for (let i = 0; i < doc.frameCount; i++) {
        const role = doc.frameRoles && doc.frameRoles[i];
        if (role === 'big') continue;
        if (doc.frameWidth(i) === doc.frameWidth(0) && doc.frameHeight(i) === doc.frameHeight(0)) base.push(i);
      }
      if (base.length > 1) {
        const pos = base.indexOf(doc.activeFrame);
        return pos > 0 ? base.slice(pos).concat(base.slice(0, pos)) : base;
      }
    }
    const n = doc.frameCount;
    if (n <= 1) return [];
    const seq = [];
    for (let k = 0; k < n; k++) seq.push((doc.activeFrame + k) % n);
    return seq;
  }

  function tickFramePlay() {
    if (!doc || framePlaySeq.length <= 1) { stopFramePlay(); return; }
    // One full round: the initial frame + remaining advances are shown once
    // each, then playback stops and returns to the edit frame.
    framePlayPos++;
    if (framePlayPos >= framePlaySeq.length) { stopFramePlay(); return; }
    framePlayIndex = framePlaySeq[framePlayPos];
    view.previewFrame = framePlayIndex;
    view.render();
    syncFramePlayUI();
  }

  function startFramePlay() {
    if (!doc) return;
    if (framePlayActive) return;
    const seq = buildPlaySequence();
    if (seq.length <= 1) return;
    framePlayActive = true;
    framePlaySeq = seq;
    framePlayPos = 0;
    framePlayIndex = framePlaySeq[0];
    view.previewFrame = framePlayIndex;
    view.render();
    syncFramePlayUI();
    framePlayTimer = setInterval(tickFramePlay, FRAME_PLAY_MS);
  }

  function stopFramePlay() {
    if (!framePlayActive) return;
    clearInterval(framePlayTimer);
    framePlayTimer = null;
    framePlayActive = false;
    framePlaySeq = [];
    framePlayPos = 0;
    framePlayIndex = doc ? doc.activeFrame : 0;
    if (view) {
      view.previewFrame = null;
      view.render();
    }
    syncFramePlayUI();
  }

  function makeFrameThumb(i, label, title, role) {
    const f = doc.frameLayout && doc.frameLayout[i];
    const inherited = !!(f && doc.isSetInherited && doc.isSetInherited(f.set));
    const thumb = document.createElement('div');
    thumb.className = 'frame-thumb' +
      (role === 'big' ? ' big' : '') +
      (inherited ? ' inherited' : '') +
      (i === doc.activeFrame ? ' active' : '') +
      (framePlayActive && i === framePlayIndex ? ' playing' : '');
    thumb.dataset.frame = String(i);
    if (role) thumb.dataset.role = role;
    if (inherited) thumb.dataset.inherited = '1';
    const w = doc.frameWidth(i), h = doc.frameHeight(i);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const pixels = doc.effectiveFrame ? doc.effectiveFrame(i) : doc.frames[i];
    const rgba = doc.toRGBA(i, { background: [255, 255, 255], pixels });
    ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
    thumb.appendChild(c);
    if (inherited) {
      const fillTag = document.createElement('span');
      fillTag.className = 'frame-fill-tag';
      fillTag.textContent = '套1';
      thumb.appendChild(fillTag);
    }
    if (role === 'big') {
      const roleTag = document.createElement('span');
      roleTag.className = 'frame-role-tag';
      roleTag.textContent = '展';
      thumb.appendChild(roleTag);
    }
    const idxLabel = document.createElement('span');
    idxLabel.className = 'frame-idx';
    idxLabel.textContent = label;
    thumb.appendChild(idxLabel);
    thumb.title = title + (inherited ? '（套1填充，点击可编辑）' : '');
    thumb.addEventListener('click', () => {
      stopFramePlay();
      if (inherited) {
        tools._pushHistory();
        doc.materializeSet(f.set);
        onDocChange();
        tools.onHistoryChange();
      }
      doc.setActiveFrame(i);
      view.applySize();
      updateSpecLabels();
      updateColorsUsed();
      buildFramesStrip();
      scheduleClothesPreview();
    });
    return thumb;
  }

  function buildFramesStrip() {
    const host = $('framesStrip');
    host.innerHTML = '';
    if (doc.frameCount <= 1) {
      if (framePlayActive) stopFramePlay();
      host.style.display = 'none';
      return;
    }
    host.style.display = 'flex';

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.id = 'framePlayBtn';
    playBtn.className = 'frame-play-btn' + (framePlayActive ? ' playing' : '');
    playBtn.title = PS.i18n.t(framePlayActive ? 'framePause' : 'framePlay') + ' — ' + PS.i18n.t('framePlayTip');
    playBtn.setAttribute('aria-pressed', framePlayActive ? 'true' : 'false');
    playBtn.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12">' + playIcon(framePlayActive) + '</svg>' +
      '<span class="frame-play-label">' + PS.i18n.t(framePlayActive ? 'framePause' : 'framePlay') + '</span>';
    playBtn.addEventListener('click', (e) => {
      e.preventDefault();
      if (framePlayActive) stopFramePlay(); else startFramePlay();
    });
    host.appendChild(playBtn);

    const layout = doc.frameLayout;
    if (layout) {
      const spec = currentSpec();
      const sets = (spec && spec.sets) || [];
      for (const s of sets) {
        const group = document.createElement('div');
        group.className = 'frame-set';
        group.dataset.set = String(s.set);
        group.title = s.caption || s.label;
        const lbl = document.createElement('span');
        lbl.className = 'frame-set-label';
        lbl.textContent = '套' + s.set;
        group.appendChild(lbl);
        const parts = document.createElement('div');
        parts.className = 'frame-parts';
        for (const role of ['base', 'big']) {
          const part = document.createElement('div');
          part.className = 'frame-part ' + role;
          part.dataset.role = role;
          const roleLabel = document.createElement('span');
          roleLabel.className = 'frame-role-label';
          roleLabel.textContent = role === 'base' ? '基础帧' : '展示帧';
          part.appendChild(roleLabel);
          const row = document.createElement('div');
          row.className = 'frame-thumb-row';
          let pos = 0, total = 0;
          for (let i = 0; i < layout.length; i++) {
            if (layout[i].set === s.set && layout[i].role === role) total++;
          }
          for (let i = 0; i < layout.length; i++) {
            const f = layout[i];
            if (f.set !== s.set || f.role !== role) continue;
            pos++;
            row.appendChild(makeFrameThumb(
              i, String(pos),
              (s.label || ('套 ' + s.set)) + ' · ' + roleLabel.textContent + ' ' + pos + '/' + total +
                '（' + f.w + '×' + f.h + '）',
              role
            ));
          }
          part.appendChild(row);
          parts.appendChild(part);
        }
        group.appendChild(parts);
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'frame-set-clear';
        clearBtn.dataset.clearSet = String(s.set);
        clearBtn.textContent = '清空套' + s.set;
        clearBtn.title = '清空套 ' + s.set + ' 的画板' + (s.set === 1 ? '（套 1 为空时其余套不再填充）' : '（清空后按套 1 填充）');
        clearBtn.addEventListener('click', (e) => {
          e.preventDefault();
          stopFramePlay();
          tools._pushHistory();
          doc.clearSet(s.set);
          view.render();
          updateColorsUsed();
          updateSpecLabels();
          tools.onHistoryChange();
          onDocChange();
          toast('已清空套 ' + s.set + (s.set === 1 ? '：其余套不再自动填充' : '：该套将按套 1 填充'));
        });
        group.appendChild(clearBtn);
        host.appendChild(group);
      }
    } else {
      for (let i = 0; i < doc.frameCount; i++) {
        const role = (doc.frameRoles && doc.frameRoles[i]) ||
          (doc.frameDims && (doc.frameWidth(i) !== doc.frameWidth(0) || doc.frameHeight(i) !== doc.frameHeight(0)) ? 'big' : null);
        const label = role === 'big' ? '展' : String(i + 1);
        const title = '帧 ' + (i + 1) + '（' + doc.frameWidth(i) + '×' + doc.frameHeight(i) + '）' +
          (role === 'big' ? ' · 展示块' : '');
        host.appendChild(makeFrameThumb(i, label, title, role));
      }
    }
  }

  // ---- Top bar ----
  function bindTopBar() {
    $('undoBtn').addEventListener('click', () => doUndo());
    $('redoBtn').addEventListener('click', () => doRedo());
    const stashBtn = $('manualStashBtn');
    if (stashBtn) stashBtn.addEventListener('click', () => stashCurrentDoc('manual'));
    const wipeBtn = $('wipeLocalBtn');
    if (wipeBtn) wipeBtn.addEventListener('click', () => {
      if (window.confirm('清空全部本地模板与暂存缓存，恢复纯空白状态？此操作不可撤销。')) wipeAllLocalData();
    });
    $('gridToggle').addEventListener('change', (e) => {
      if (workspace === 'designer' && PS.VdpDesigner) PS.VdpDesigner.toggleGrid(e.target.checked);
      else view.setGrid(e.target.checked);
    });
    $('zoomIn').addEventListener('click', () => adjustZoom(1));
    $('zoomOut').addEventListener('click', () => adjustZoom(-1));
    $('docName').value = doc.name || '拓麻新作';
    $('docName').addEventListener('input', (e) => { doc.name = e.target.value; onDocChange(); });
    if ($('itemName')) {
      $('itemName').value = defaultItemName();
      $('itemName').addEventListener('input', (e) => {
        if (!doc.meta) doc.meta = {};
        doc.meta.itemName = e.target.value;
        e.target.classList.remove('invalid');
        onDocChange();
      });
    }
    bindColorEditor();
    bindColorPopover();

    // ctrl+wheel zoom
    $('pixCanvas').addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      adjustZoom(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });

    // keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 's') {
        e.preventDefault();
        stashCurrentDoc('manual');
        return;
      }
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo(); else doUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doRedo(); return; }
      if (workspace === 'designer' && PS.VdpDesigner) {
        const dt = PS.TOOLS.find(t => t.key.toLowerCase() === k);
        if (dt) PS.VdpDesigner.selectTool(dt.id);
        return;
      }
      const tool = PS.TOOLS.find(t => t.key.toLowerCase() === k);
      if (tool) selectTool(tool.id);
      if (k === 'g' && e.ctrlKey) { e.preventDefault(); view.setGrid(!view.showGrid); $('gridToggle').checked = view.showGrid; }
    });
  }

  function adjustZoom(dir) {
    if (workspace === 'designer' && PS.VdpDesigner) {
      const z = PS.VdpDesigner.adjustZoom(dir);
      $('zoomLabel').textContent = z + '×';
      return;
    }
    const steps = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32];
    let idx = steps.findIndex(z => z >= view.zoom);
    if (idx < 0) idx = steps.length - 1;
    idx = Math.max(0, Math.min(steps.length - 1, idx + dir));
    view.setZoom(steps[idx]);
    $('zoomLabel').textContent = steps[idx] + '×';
    view._drawGrid();
  }

  function updateHistoryButtons() {
    const cu = canUndoCurrent();
    const cr = canRedoCurrent();
    $('undoBtn').disabled = !cu;
    $('redoBtn').disabled = !cr;
    $('undoBtn').style.opacity = cu ? '1' : '.4';
    $('redoBtn').style.opacity = cr ? '1' : '.4';
    updateClipboardButtons();
  }

  const IMPORT_FITS = { shrink: '缩小', fill: '拉伸', tile: '平铺' };
  let importFitChosen = false;
  let pendingImportFit = null;

  function importFitMode() {
    const v = $('importFitSelect') ? $('importFitSelect').value : 'shrink';
    return IMPORT_FITS[v] ? v : 'shrink';
  }

  // First plain-image import lets the user choose how the image fits the frame
  // (shrink / stretch / tile); later imports reuse the chosen mode.
  function requestImportFit(fileList, startAt) {
    const modal = $('importFitModal');
    if (importFitChosen || !modal) { importReferenceImages(fileList, startAt); return; }
    pendingImportFit = { fileList, startAt };
    modal.hidden = false;
  }

  function chooseImportFit(fit) {
    const mode = IMPORT_FITS[fit] ? fit : 'shrink';
    const sel = $('importFitSelect');
    if (sel) sel.value = mode;
    importFitChosen = true;
    const modal = $('importFitModal');
    if (modal) modal.hidden = true;
    const pending = pendingImportFit;
    pendingImportFit = null;
    if (pending) importReferenceImages(pending.fileList, pending.startAt, mode);
  }

  function cancelImportFit() {
    pendingImportFit = null;
    const modal = $('importFitModal');
    if (modal) modal.hidden = true;
  }

  function bindImportFitModal() {
    const modal = $('importFitModal');
    const sel = $('importFitSelect');
    if (sel) sel.addEventListener('change', () => { importFitChosen = true; });
    if (modal) {
      modal.querySelectorAll('.import-fit-opt').forEach((btn) => {
        btn.addEventListener('click', () => chooseImportFit(btn.dataset.fit));
      });
      modal.addEventListener('click', (e) => { if (e.target === modal) cancelImportFit(); });
      const close = $('importFitClose');
      if (close) close.addEventListener('click', cancelImportFit);
    }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal && !modal.hidden) { e.preventDefault(); cancelImportFit(); }
    });
  }

  // ---- Bottom bar ----
  function bindBottomBar() {
    $('importImageBtn').addEventListener('click', () => $('imageFileInput').click());
    $('imageFileInput').addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length) requestImportFit(e.target.files);
      e.target.value = '';
    });

    $('importResourceBtn').addEventListener('click', () => $('resourceFileInput').click());
    $('resourceFileInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (file) {
        try { await importResourceBytes(new Uint8Array(await file.arrayBuffer())); }
        catch (err) { toast('资源 JPG 导入失败：' + err.message, 'err'); }
      }
      e.target.value = '';
    });

    $('exportFrameBtn').addEventListener('click', exportFramePng);
    $('exportAllFramesBtn').addEventListener('click', exportAllFramesPng);
    $('exportResourceBtn').addEventListener('click', exportResource);
  }

  function isImageFile(f) {
    return /^image\//i.test(f.type || '') || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(f.name || '');
  }

  function hasTamagoRecord(bytes) {
    if (!PS.VdpFormat || !PS.VdpFormat.parse) return false;
    try { const p = PS.VdpFormat.parse(bytes); return !!(p && p.ok); } catch (_) { return false; }
  }

  // Import one or more plain images as reference art: starting at `startAt`,
  // fill consecutive frames with a single shared 16-colour palette.
  async function importReferenceImages(fileList, startAt, fit) {
    const imgs = Array.from(fileList || []).filter(isImageFile);
    if (!imgs.length) { toast('没有可导入的图片文件', 'err'); return; }
    stopFramePlay();
    const start = Math.max(0, Math.min(doc.frameCount - 1,
      startAt == null ? doc.activeFrame : Number(startAt) || 0));
    const use = imgs.slice(0, doc.frameCount - start);
    if (!use.length) { toast('当前规格没有可导入的帧', 'err'); return; }
    const mode = IMPORT_FITS[fit] ? fit : importFitMode();
    let palette = null;
    const changes = [];
    try {
      for (let i = 0; i < use.length; i++) {
        const idx = start + i;
        const img = await PS.quantize.loadImageFile(use[i]);
        const rgba = PS.quantize.scaleImageToRGBA(img, doc.frameWidth(idx), doc.frameHeight(idx), mode);
        if (!palette) {
          // 默认从图片自动取 16 色（slot 0 透明 + 15 个图片主色），而不是套用当前
          // 工作台调色板，这样导出颜色才贴合原图；多张时统一用第一张的调色板。
          palette = [null].concat(PS.quantize.extractPalette(rgba, 15));
        }
        changes.push({ idx, indices: PS.quantize.quantizeToPalette(rgba, palette, {}) });
      }
    } catch (err) {
      toast('图片导入失败：' + err.message, 'err');
      if (!changes.length) return;
    }
    tools._pushHistory();
    doc.palette = palette;
    if (doc.meta) doc.meta.palettePreset = 'custom';
    for (const c of changes) doc.frames[c.idx] = c.indices;
    if (start !== doc.activeFrame) {
      doc.setActiveFrame(start);
      view.applySize();
      buildFramesStrip();
    }
    buildPalette();
    syncPresetSelect();
    view.render();
    tools._commit();
    onDocChange();
    const skipped = imgs.length - changes.length;
    let msg = changes.length === 1
      ? '参考图已导入第 ' + (start + 1) + ' 帧（' + IMPORT_FITS[mode] + '），按图片取 16 色并降色到 ' + doc.frameWidth(start) + '×' + doc.frameHeight(start)
      : '已按序' + IMPORT_FITS[mode] + '导入 ' + changes.length + ' 张图片到第 ' + (start + 1) + '–' + (start + changes.length) + ' 帧（统一 16 色调色板）';
    if (skipped > 0) msg += '；超出 ' + skipped + ' 张已忽略';
    toast(msg, 'ok');
  }

  async function importResourceBytes(buf) {
    const spec = currentSpec();
    if (!PS.itemImport) { toast('资源导入模块未加载', 'err'); return; }
    const result = PS.itemImport.importResource(buf, spec);
    if (!result.ok) { toast('资源 JPG 导入失败：' + result.error, 'err'); return; }
    tools._pushHistory();
    fillDocFromResult(result, false);
    if (attrPanel) attrPanel.refresh();
    buildPalette();
    syncPresetSelect();
    view.previewFrame = null;
    view.applySize();
    updateAll();
    tools._commit();
    onDocChange();
    const what = spec.frameLayout ? (doc.frameCount + ' 块') : (doc.frameCount + ' 帧');
    let msg = result.quantized
      ? '资源已导入 ' + what + '（' + result.uniqueColors + ' 色 → 已调整为 15 色）'
      : '资源已导入 ' + what + '（' + result.uniqueColors + ' 色）';
    if (result.warnings && result.warnings.length) {
      toast(msg + '；' + result.warnings.join('；'), result.quantized ? 'warn' : 'ok');
    } else {
      toast(msg, 'ok');
    }
  }

  // Files dropped onto a specific frame thumb: a single P's resource JPG goes
  // through the resource decoder; plain images go through batch reference import
  // starting at the drop target frame.
  async function importDroppedFiles(fileList, startFrame) {
    const list = Array.from(fileList || []).filter(isImageFile);
    if (!list.length) { toast('拖入的文件不是图片，支持 PNG / JPG / WebP / GIF / BMP', 'err'); return; }
    if (list.length === 1 && /\.jpe?g$/i.test(list[0].name || '')) {
      try {
        const buf = new Uint8Array(await list[0].arrayBuffer());
        if (hasTamagoRecord(buf)) { await importResourceBytes(buf); return; }
      } catch (_) {}
    }
    await requestImportFit(list, startFrame);
  }

  // Drop targets are the frame thumbs in #framesStrip (or the single canvas
  // when the spec only has one frame); the drop position, not the selected
  // frame, decides where images are imported.
  function bindDropImport() {
    let depth = 0;
    let hoverEl = null;
    const hasFiles = (e) => {
      const dt = e.dataTransfer;
      if (!dt) return false;
      const types = dt.types;
      if (types && Array.prototype.indexOf.call(types, 'Files') !== -1) return true;
      return !!(dt.files && dt.files.length);
    };
    const setHover = (el) => {
      if (el === hoverEl && (!el || el.classList.contains('drop-hover'))) return;
      if (hoverEl) hoverEl.classList.remove('drop-hover');
      hoverEl = el;
      if (hoverEl) hoverEl.classList.add('drop-hover');
    };
    const clearActive = () => {
      setHover(null);
      const strip = $('framesStrip'), wrap = $('canvasWrap');
      if (strip) strip.classList.remove('drop-active');
      if (wrap) wrap.classList.remove('drop-active');
      document.querySelectorAll('#framesStrip .frame-thumb.drop-target').forEach((el) => el.classList.remove('drop-target'));
    };
    const setActive = () => {
      if (workspace !== 'classic') return;
      const multi = doc.frameCount > 1;
      const host = multi ? $('framesStrip') : $('canvasWrap');
      if (!host || host.classList.contains('drop-active')) return;
      host.classList.add('drop-active');
      if (multi) {
        document.querySelectorAll('#framesStrip .frame-thumb').forEach((el) => el.classList.add('drop-target'));
      }
    };
    const targetEl = (e) => {
      const t = e.target;
      if (!t || !t.closest) return null;
      return doc.frameCount > 1 ? t.closest('#framesStrip .frame-thumb') : t.closest('#canvasWrap');
    };
    const hitFrame = (e) => {
      const t = e.target;
      if (!t || !t.closest) return null;
      if (doc.frameCount <= 1) return t.closest('#canvasWrap') ? 0 : null;
      const thumb = t.closest('#framesStrip .frame-thumb');
      return thumb ? Number(thumb.dataset.frame) : null;
    };
    const updateHover = (e) => {
      const el = targetEl(e);
      setHover(el);
      if (e.dataTransfer) e.dataTransfer.dropEffect = hitFrame(e) !== null ? 'copy' : 'none';
    };
    window.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setActive();
      updateHover(e);
    });
    window.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (workspace === 'classic') { setActive(); updateHover(e); }
    });
    window.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) clearActive();
    });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      clearActive();
      if (workspace === 'designer') return; // handled by VdpDesigner
      const files = e.dataTransfer && e.dataTransfer.files;
      if (!files || !files.length) return;
      const start = hitFrame(e);
      if (start === null) { toast('请把图片拖到下方的帧缩略图上导入', 'warn'); return; }
      importDroppedFiles(files, start);
    });
  }

  function safeName(suffix) {
    const base = (doc.name || '作品').replace(/[\\/:*?"<>|]/g, '_');
    return base + suffix;
  }

  function frameToPngBlob(idx) {
    const w = doc.frameWidth(idx);
    const h = doc.frameHeight(idx);
    const pixels = doc.effectiveFrame ? doc.effectiveFrame(idx) : doc.frames[idx];
    const rgba = doc.toRGBA(idx, { forceOpaque: false, pixels: pixels });
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
    return PS.zip.canvasToBlob(canvas, 'image/png').then(blob => ({ blob, w, h }));
  }

  // Export the active frame as a plain PNG image (transparent, native pixels).
  async function exportFramePng() {
    try {
      const idx = doc.activeFrame || 0;
      const { blob, w, h } = await frameToPngBlob(idx);
      PS.Project.downloadBlob(blob, safeName('_frame' + (idx + 1) + '.png'));
      toast('已导出第 ' + (idx + 1) + ' 帧 PNG（' + w + '×' + h + '）', 'ok');
    } catch (err) {
      toast('单帧图片导出失败：' + err.message, 'err');
    }
  }

  // Multi-frame specs: export every frame as a PNG inside one ZIP archive.
  async function exportAllFramesPng() {
    try {
      const total = doc.frameCount;
      if (total <= 1) return;
      const pad = (n) => String(n).padStart(2, '0');
      const rendered = await Promise.all(Array.from({ length: total }, (_, idx) => frameToPngBlob(idx)));
      const files = rendered.map(({ blob }, idx) => ({ name: safeName('_frame' + pad(idx + 1) + '.png'), blob }));
      const zip = await PS.zip.create(files);
      PS.Project.downloadBlob(zip, safeName('_all_frames.zip'));
      toast('已导出 ' + total + ' 张单帧 PNG（ZIP 打包）', 'ok');
    } catch (err) {
      toast('批量导出失败：' + err.message, 'err');
    }
  }

  async function exportResource() {
    try {
      const spec = currentSpec();
      const name = defaultItemName();
      const check = PS.spriteEncoder && PS.spriteEncoder.resolveItemName
        ? PS.spriteEncoder.resolveItemName(name)
        : { ok: true };
      if (!check.ok) {
        const el = $('itemName');
        if (el) { el.focus(); el.classList.add('invalid'); }
        toast('显示名不符合要求：' + check.error, 'err');
        return;
      }
      const fullName = check.fullName || name;
      const fileName = check.fullName || safeName('_' + spec.id + '.jpg');
      const meta = { title: doc.name, name: fullName };
      const result = await PS.exporters.resource.export(doc, spec, meta, {});
      if (result && result.fallback) {
        PS.Project.downloadBlob(result.blob, fileName.replace(/\.jpg$/i, '.4bit.bmp'));
        toast(result.reason, 'warn');
      } else if (result && result.blob) {
        if (PS.attrs && spec.hasAttrs && doc.meta && result.attrs) {
          doc.meta.attrs = result.attrs;
          if (attrPanel) attrPanel.refresh();
        }
        PS.Project.downloadBlob(result.blob, fileName);
        if (result.warnings && result.warnings.length) {
          toast(result.warnings[0].message, 'warn');
        } else {
          toast(spec.hasAttrs ? '资源 JPG 已导出（属性已写入）' : '资源 JPG 已导出', 'ok');
        }
      } else {
        toast('资源导出暂不可用', 'warn');
      }
    } catch (err) {
      toast('资源导出失败：' + err.message, 'err');
    }
  }

  // ---- Help ----
  function bindHelp() {
    $('helpBtn').addEventListener('click', () => {
      const spec = currentSpec();
      $('helpContent').innerHTML =
        '<p style="color:#c0392b;font-weight:600">使用注意：生成的自制人物尚未经过充分测试，可能存在丢失存档或死机的风险，请谨慎使用。</p>' +
        '<p>拓麻像素工坊是一个纯离线、开源的自制人物与素材像素创作工具，不内置任何模板图案；导入 PS ROM 后可解析替换 16 色人物、食物、饰品与场景素材。所有处理都在本机浏览器完成，不上传任何数据。</p>' +
        '<h3>当前资源：' + spec.label + (spec.frameLayout ? '（4 套 · 28 块）' : '（' + spec.width + '×' + spec.height + '）') + '</h3>' +
        '<p>' + spec.note + '</p>' +
        '<h3>绘制</h3>' +
        '<ul>' +
        '<li><kbd>B</kbd> 画笔，<kbd>E</kbd> 橡皮，<kbd>G</kbd> 填充，<kbd>I</kbd> 吸管，<kbd>M</kbd> 框选</li>' +
        '<li>左键绘制，右键取色，按住拖动连续绘制</li>' +
        '<li><kbd>Ctrl</kbd>+<kbd>Z</kbd> 撤销，<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> 重做</li>' +
        '<li><kbd>Ctrl</kbd>+滚轮缩放，顶部可切换网格</li>' +
        '</ul>' +
        '<h3>框选 · 平移 · 翻转 · 复制粘贴</h3>' +
        '<ul>' +
        '<li><kbd>M</kbd> 框选工具：在画板上拖出矩形选区；在选区内拖动可直接移动选中像素</li>' +
        '<li>方向键 <kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> 按 1 像素平移选区，<kbd>Shift</kbd>+方向键按 4 像素平移</li>' +
        '<li><kbd>H</kbd> 左右翻转，<kbd>V</kbd> 上下翻转（有选区时只翻转选区，无选区时翻转当前整帧）；工具栏也有对应按钮</li>' +
        '<li><kbd>Ctrl</kbd>+<kbd>C</kbd> 复制选区，<kbd>Ctrl</kbd>+<kbd>X</kbd> 剪切，<kbd>Ctrl</kbd>+<kbd>V</kbd> 粘贴到当前选区左上角（无选区则居中）；可连续粘贴，透明像素不覆盖底图，工具栏有复制/粘贴按钮</li>' +
        '<li><kbd>Ctrl</kbd>+<kbd>A</kbd> 全选，<kbd>Delete</kbd> 清除选区内容，<kbd>Esc</kbd> 取消选区</li>' +
        '</ul>' +
        '<h3>拖放导入图片 · 缩放方式</h3>' +
        '<ul>' +
        '<li>把图片文件直接拖到画板下方<b>某个帧缩略图</b>上，松手即导入到那一帧，无需先点选目标；单帧规格拖到画布即可</li>' +
        '<li>第一次导入普通图片时会让你选择缩放方式：<b>缩小</b>（等比缩小到画板内、不裁剪不放大、留白透明）、<b>拉伸</b>（填满画板、不保持比例）、<b>平铺</b>（按原图像素尺寸重复铺满）；之后沿用，可随时在底部「导入缩放」切换</li>' +
        '<li>支持 PNG / JPG / WebP / GIF / BMP；拖入多张普通图片会从落点帧起按序填入连续帧，统一按第一张取 16 色</li>' +
        '<li>拖入单张 P\'s 资源图片会自动拆成全部帧 / 块并填入属性</li>' +
        '<li>底部「导入参考图」按钮也支持一次多选；「自制人物」里把普通图片拖到<b>左侧某个素材缩略图</b>导入到该素材，拖入人物模板文件替换当前内容</li>' +
        '</ul>' +
        '<h3>素材包批量导入 · 缩略图拖拽换位</h3>' +
        '<ul>' +
        '<li>「自制人物」底部「导入素材包」可一次多选图片（也可把多张图片直接拖进自制人物工作区），按图片尺寸与文件名自动匹配到左侧素材（支持「角色帧01」「食物帧02」「壁纸01」「按钮03」「服装套1A1」等命名）；尺寸或命名对不上的图片会跳过并提示。</li>' +
        '<li>在左侧素材缩略图上按住拖动到另一张缩略图，可交换两张图片的位置（要求尺寸与色数相同）。</li>' +
        '</ul>' +
        '<h3>多帧画板（食物 / 零食 / 饰品 / 衣服）</h3>' +
        '<ul>' +
        '<li>食物、零食固定 3 帧 24×24；饰品共 4 帧（3 个 30×20 基础帧 + 1 个 44×30 展示块，展示块按真实像素独立编辑/导入/导出，留空时默认采用 Melody hat 真实展示块）；衣服为 4 套 ×（5 个基础帧 + 2 个大展示帧）共 28 块，每块按真实尺寸编辑（30×12 / 30×16 / 30×18 / 44×16 / 44×24），帧条按套分组，空白块导出时留空。</li>' +
        '<li>帧条缩略图可切换当前编辑帧/块；点「播放」按每秒 1 帧预览当前帧组动画（饰品播放 3 个基础帧、衣服播放当前套的 5 个基础帧），播放一轮后自动停止，不改变当前编辑帧，绘制或切换帧时也会停止。</li>' +
        '<li>「导入资源 JPG」可读入真实壁纸/食物/零食/饰品/衣服资源 JPG：壁纸 1 帧 128×72；食物/零食拆成 3 帧，饰品把 4 个图像块（含 44×30 展示块）按 4 帧完整导入；衣服把 28 块按 4 套 7 帧完整导入；超过 15 色会自动调整为 15 色，导入后可逐帧编辑并重新导出。</li>' +
        '</ul>' +
        '<h3>导出</h3>' +
        '<ul>' +
        '<li><b>资源 JPG</b>：可上传生成下载码、传进 P\'s 的资源文件。壁纸与食物/零食/饰品/衣服/玩具已支持真实编码并携带属性；其余类型会导出为通用图片格式。</li>' +
        '</ul>' +
        '<h3>道具属性</h3>' +
        '<ul>' +
        '<li>食物 / 零食 / 饰品 / 玩具 / 衣服 右侧「属性」面板可调节饱腹度（0–6）、心情值（0–100）、价格（0–65535）与扩展属性。</li>' +
        '<li>导出时会保存价格、饱腹度、心情值与五项成长属性；自定义扩展属性仅随工程保存，不写入导出文件。</li>' +
        '<li>属性随工程 JSON 与自动保存一起持久化，旧工程缺少属性时自动补默认值。</li>' +
        '</ul>' +
        '<p style="font-size:11px;opacity:.7">版本 __VERSION__</p>';
      $('helpModal').hidden = false;
    });
    $('helpClose').addEventListener('click', () => { $('helpModal').hidden = true; });
    $('helpModal').addEventListener('click', (e) => { if (e.target === $('helpModal')) $('helpModal').hidden = true; });
  }

  // ---- State updates ----
  function activeBlockLabel() {
    const spec = currentSpec();
    if (!spec || !spec.frameLayout || !doc.frameLayout || !doc.frameLayout[doc.activeFrame]) return '';
    const f = doc.frameLayout[doc.activeFrame];
    const setInfo = (spec.sets || []).find(s => s.set === f.set);
    let pos = 0, total = 0;
    for (let i = 0; i < doc.frameLayout.length; i++) {
      const x = doc.frameLayout[i];
      if (x.set === f.set && x.role === f.role) {
        total++;
        if (i === doc.activeFrame) pos = total;
      }
    }
    return (setInfo ? setInfo.label : ('套 ' + f.set)) + ' · ' +
      (f.role === 'base' ? '基础帧' : '展示帧') + ' ' + pos + '/' + total;
  }

  function updateSpecLabels() {
    const spec = currentSpec();
    if (spec.frameLayout && doc.frameLayout) {
      $('specBadge').textContent = '4 套 · ' + spec.frameLayout.length + ' 块';
      $('specInfo').textContent = spec.label + ' · ' + activeBlockLabel() + ' ' + doc.width + '×' + doc.height;
    } else if (doc.frameDims && !doc.frameLayout) {
      const baseCount = doc.frameDims.filter(d => d[0] === doc.frameDims[0][0] && d[1] === doc.frameDims[0][1]).length;
      const bigCount = doc.frameDims.length - baseCount;
      $('specBadge').textContent = spec.width + ' × ' + spec.height + ' × ' + baseCount +
        (bigCount ? ' + ' + bigCount + ' 展示块' : '');
      $('specInfo').textContent = spec.label + ' · 帧 ' + (doc.activeFrame + 1) + '/' + doc.frameCount +
        '（' + doc.width + '×' + doc.height + '）';
    } else {
      const frameTag = spec.frames > 1 ? ' · ' + spec.frames + ' 帧' : '';
      $('specBadge').textContent = spec.width + ' × ' + spec.height + frameTag;
      $('specInfo').textContent = spec.label + ' ' + spec.width + '×' + spec.height + frameTag;
    }
  }

  // ---- 经典画板 · 衣服试穿预览 ----
  function clothesPreviewVisible() {
    const isPreviewSpec = doc && (doc.specId === 'clothes' || doc.specId === 'accessory');
    const imported = typeof document !== 'undefined' && document.body &&
      document.body.classList.contains('rom-loaded');
    return workspace === 'classic' && !!isPreviewSpec && !!imported &&
      !!(PS.VdpCharacterAnim && typeof PS.VdpCharacterAnim.getBuiltinCharacterList === 'function');
  }

  function clothesPreviewAnims() {
    const mod = PS.VdpCharacterAnim;
    const base = (mod && mod.BASE_ANIM) || CLOTHES_PREVIEW_BASE_ANIM;
    return [base].concat(mod && mod.ANIMATIONS ? mod.ANIMATIONS : []);
  }

  function currentClothesPreviewAnim() {
    const list = clothesPreviewAnims();
    for (let i = 0; i < list.length; i++) if (list[i].id === clothesPreviewAnimId) return list[i];
    return list[0];
  }

  function drawClothesPreviewThumb(canvas, block, mod) {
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
      const rgb = mod.v565ToRgb(pal[idx] || 0);
      data[i * 4] = rgb[0]; data[i * 4 + 1] = rgb[1]; data[i * 4 + 2] = rgb[2]; data[i * 4 + 3] = 255;
    }
    ctx.putImageData(new ImageData(data, w, h), 0, 0);
  }

  function buildClothesPreviewGrid() {
    const grid = $('clothesPreviewGrid');
    const mod = PS.VdpCharacterAnim;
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
      const canDress = typeof mod.canDressCharacter === 'function' ? mod.canDressCharacter(ch) : ch.clothesType > 0;
      const typeText = ch.clothesType > 0 ? ('服装组 ' + ch.clothesType) : '不叠服装';
      btn.disabled = !canDress;
      btn.title = ch.label + ' · ' + typeText + (ch.inferredType ? '（元数据无此角色，按不叠衣推定）' : '') +
        (canDress ? '' : '（不可换装）');
      btn.setAttribute('aria-label', ch.label + ' ' + typeText + (canDress ? '' : ' 不可换装'));
      const cv = document.createElement('canvas');
      cv.width = 30; cv.height = 36;
      const label = document.createElement('span');
      label.textContent = '#' + ch.id;
      btn.appendChild(cv);
      btn.appendChild(label);
      btn.addEventListener('click', () => {
        clothesPreviewCharId = ch.id;
        clothesPreviewStep = 0;
        updateClothesPreviewGridSelection();
        renderClothesPreview();
      });
      grid.appendChild(btn);
    });
    clothesPreviewThumbsReady = false;
  }

  function updateClothesPreviewGridSelection() {
    const grid = $('clothesPreviewGrid');
    const mod = PS.VdpCharacterAnim;
    if (!grid || !mod) return;
    const panel = $('clothesPreviewPanel');
    if (!clothesPreviewThumbsReady && panel && !panel.hidden && typeof mod.getBuiltinCharacterBlocks === 'function') {
      const btns = grid.querySelectorAll('.ds-anim-char');
      btns.forEach((btn) => {
        const id = Number(btn.dataset.id);
        const blocks = mod.getBuiltinCharacterBlocks(id);
        if (blocks && blocks[0]) drawClothesPreviewThumb(btn.querySelector('canvas'), blocks[0], mod);
      });
      clothesPreviewThumbsReady = true;
    }
    const btns = grid.querySelectorAll('.ds-anim-char');
    btns.forEach((btn) => {
      const on = Number(btn.dataset.id) === clothesPreviewCharId;
      btn.classList.toggle('selected', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function renderClothesPreview() {
    if (!clothesPreviewVisible()) return;
    const mod = PS.VdpCharacterAnim;
    let ch = mod.getBuiltinCharacter(clothesPreviewCharId);
    if (!ch) {
      const list = mod.getBuiltinCharacterList();
      if (!list.length) return;
      ch = list[0];
      clothesPreviewCharId = ch.id;
    }
    const anim = currentClothesPreviewAnim();
    if (!anim || !anim.steps || !anim.steps.length) return;
    if (clothesPreviewStep >= anim.steps.length || clothesPreviewStep < 0) clothesPreviewStep = 0;

    const isAccessory = doc.specId === 'accessory';
    const set = ch.clothesType | 0;
    const pal565 = [];
    const srcPal = doc.palette || [];
    for (let i = 0; i < 16; i++) {
      if (i === 0) { pal565.push(0); continue; }
      const rgb = PS.parseHexToRGB(srcPal[i] || '#FFFFFF');
      pal565.push(PS.spriteEncoder && PS.spriteEncoder.rgbTo565
        ? PS.spriteEncoder.rgbTo565(rgb[0], rgb[1], rgb[2])
        : 0);
    }
    let blocks = [];
    let accessoryBlocks = null;
    let accessoryFrameCount = 0;
    if (isAccessory) {
      // 3 小 + 1 大按固件指针组顺序传入，由 composeFrame 按角色帧固定选帧（0x2537090）。
      const frames = doc.frames || [];
      accessoryFrameCount = frames.length;
      accessoryBlocks = [];
      for (let fi = 0; fi < frames.length; fi++) {
        const aw = doc.frameWidth(fi), ah = doc.frameHeight(fi);
        accessoryBlocks.push({
          w: aw,
          h: ah,
          pixels: frames[fi] || new Uint8Array(aw * ah),
          pal565: pal565,
        });
      }
    } else if (set > 0) {
      const idxs = doc.setFrameIndices(set);
      for (let p = 0; p < 7 && p < idxs.length; p++) {
        const fi = idxs[p];
        const lay = doc.frameLayout[fi];
        blocks.push({
          _slotIndex: 15 + p,
          w: lay.w,
          h: lay.h,
          pixels: doc.effectiveFrame(fi),
          pal565: pal565,
        });
      }
    }
    const res = mod.composeFrame({
      blocks: blocks,
      builtinId: ch.id,
      animation: anim,
      step: clothesPreviewStep,
      showClothes: !isAccessory && set > 0,
      accessoryBlocks: accessoryBlocks || undefined,
      accessoryOffsets: isAccessory && doc.meta ? doc.meta.accessoryOffsets : null,
      width: mod.STAGE_W,
      height: mod.STAGE_H,
      background: mod.BG_RGB,
    });
    const cv = $('clothesPreviewCanvas');
    const ctx = cv && cv.getContext('2d');
    if (ctx) {
      if (cv.width !== res.width || cv.height !== res.height) {
        cv.width = res.width;
        cv.height = res.height;
      }
      ctx.putImageData(new ImageData(res.data, res.width, res.height), 0, 0);
    }

    const title = $('clothesPreviewTitle');
    const sub = $('clothesPreviewSub');
    const charLabel = $('clothesPreviewCharLabel');
    const note = $('clothesPreviewNote');
    if (title) title.textContent = isAccessory ? '饰品试穿预览' : '服饰试穿预览';
    if (sub) sub.textContent = ch.label + (isAccessory ? ' · 饰品' : ' · ' + (set > 0 ? ('服装组 ' + set) : '不叠服装'));
    if (charLabel) charLabel.textContent = ch.inferredType ? '自动识别' : '';
    if (note) {
      const parts = [];
      let warn = false;
      if (isAccessory) {
        const frames = doc.frames || [];
        const nonEmpty = frames.some((fr) => fr && fr.some((v) => v));
        if (!nonEmpty) { parts.push('饰品尚未绘制 · 当前无饰品'); warn = true; }
        else {
          const shownIdx = res.accessoryBlockIndex >= 0 ? res.accessoryBlockIndex : 0;
          parts.push('饰品帧 ' + (shownIdx + 1) + '/' + accessoryFrameCount + ' · 预览随编辑实时同步');
        }
        if (res.accessoryOffsetFromTable && res.accessoryOffset) {
          parts.push('角色帧' + res.frame + ' · 饰品位置 ' + res.accessoryOffset[0] + ',' + res.accessoryOffset[1]);
        } else {
          parts.push('角色帧' + res.frame + ' · 头部装饰位置');
        }
      } else if (set === 0) {
        parts.push('幼年角色不叠加衣服');
      } else {
        const drawn = doc.isSetDrawn(set);
        const inherited = doc.isSetInherited(set);
        if (!drawn && inherited) parts.push('套' + set + ' 未单独绘制 · 自动适配自套1');
        else if (!drawn) { parts.push('套' + set + ' 尚未绘制 · 当前角色无衣服'); warn = true; }
        else parts.push('套' + set + ' · 预览随编辑实时同步');
        parts.push('帧' + res.frame + (res.piece ? ' → ' + mod.getClothesLabel(res.piece) : ' · 不叠衣'));
      }
      note.textContent = parts.join(' · ');
      note.classList.toggle('warn', warn);
    }
    const matchBtn = $('clothesPreviewMatch');
    if (matchBtn) {
      const activeLay = doc.frameLayout && doc.frameLayout[doc.activeFrame];
      const editSet = activeLay ? (activeLay.set | 0) : 0;
      const list = mod.getBuiltinCharacterList();
      let matchChar = null;
      if (editSet > 0 && editSet !== set) {
        for (let i = 0; i < list.length; i++) {
          if ((list[i].clothesType | 0) === editSet) { matchChar = list[i]; break; }
        }
      }
      if (matchChar) {
        matchBtn.hidden = false;
        matchBtn.textContent = '正在编辑套' + editSet + ' → 切到套' + editSet + '角色 ' + matchChar.label;
        matchBtn.dataset.charId = String(matchChar.id);
      } else {
        matchBtn.hidden = true;
        matchBtn.textContent = '';
        delete matchBtn.dataset.charId;
      }
    }
  }

  function startClothesPreview() {
    if (clothesPreviewTimer) return;
    if (!clothesPreviewVisible()) return;
    clothesPreviewTimer = setInterval(() => {
      if (!clothesPreviewVisible()) { stopClothesPreview(); return; }
      if (document.hidden) return;
      const anim = currentClothesPreviewAnim();
      if (anim && anim.steps && anim.steps.length) {
        clothesPreviewStep = (clothesPreviewStep + 1) % anim.steps.length;
      }
      renderClothesPreview();
    }, CLOTHES_PREVIEW_STEP_MS);
  }

  function stopClothesPreview() {
    if (clothesPreviewTimer) {
      clearInterval(clothesPreviewTimer);
      clothesPreviewTimer = null;
    }
  }

  function updateClothesPreviewVisibility() {
    const panel = $('clothesPreviewPanel');
    if (!panel) return;
    const mod = PS.VdpCharacterAnim;
    const list = mod && typeof mod.getBuiltinCharacterList === 'function' ? mod.getBuiltinCharacterList() : [];
    const show = clothesPreviewVisible() && list.length > 0;
    panel.hidden = !show;
    if (show && workspace === 'classic') {
      if (!list.some((c) => c.id === clothesPreviewCharId)) {
        clothesPreviewCharId = list[0].id;
      }
      updateClothesPreviewGridSelection();
      renderClothesPreview();
      startClothesPreview();
    } else {
      stopClothesPreview();
    }
  }

  function scheduleClothesPreview() {
    if (!clothesPreviewVisible()) return;
    if (clothesPreviewRaf) return;
    const run = () => { clothesPreviewRaf = 0; renderClothesPreview(); };
    if (typeof requestAnimationFrame === 'function') clothesPreviewRaf = requestAnimationFrame(run);
    else clothesPreviewRaf = setTimeout(run, 30);
  }

  function initClothesPreview() {
    const mod = PS.VdpCharacterAnim;
    if (!mod || typeof mod.getBuiltinCharacterList !== 'function') return;
    const sel = $('clothesPreviewAnim');
    if (sel) {
      sel.innerHTML = '';
      clothesPreviewAnims().forEach((anim) => {
        const opt = document.createElement('option');
        opt.value = anim.id;
        opt.textContent = anim.label;
        if (anim.hint) opt.title = anim.hint;
        sel.appendChild(opt);
      });
      sel.value = clothesPreviewAnimId;
      sel.addEventListener('change', () => {
        clothesPreviewAnimId = sel.value;
        clothesPreviewStep = 0;
        renderClothesPreview();
      });
    }
    const matchBtn = $('clothesPreviewMatch');
    if (matchBtn) {
      matchBtn.addEventListener('click', () => {
        const id = Number(matchBtn.dataset.charId);
        if (!isFinite(id)) return;
        clothesPreviewCharId = id;
        clothesPreviewStep = 0;
        updateClothesPreviewGridSelection();
        renderClothesPreview();
      });
    }
    buildClothesPreviewGrid();
    const list = mod.getBuiltinCharacterList();
    if (list.length && !list.some((c) => c.id === clothesPreviewCharId)) {
      clothesPreviewCharId = list[0].id;
    }
    updateClothesPreviewGridSelection();
    PS.clothesPreview = {
      render: renderClothesPreview,
      isActive: () => clothesPreviewVisible(),
      getCharId: () => clothesPreviewCharId,
      setCharId: (id) => {
        clothesPreviewCharId = Number(id);
        clothesPreviewStep = 0;
        updateClothesPreviewGridSelection();
        renderClothesPreview();
      },
      getAnimId: () => clothesPreviewAnimId,
      setAnimId: (id) => {
        clothesPreviewAnimId = String(id);
        clothesPreviewStep = 0;
        renderClothesPreview();
      },
      getStep: () => clothesPreviewStep,
      setStep: (step) => {
        const anim = currentClothesPreviewAnim();
        const n = anim && anim.steps ? anim.steps.length : 1;
        clothesPreviewStep = ((Number(step) % n) + n) % n;
        renderClothesPreview();
      },
      tick: () => {
        const anim = currentClothesPreviewAnim();
        if (anim && anim.steps && anim.steps.length) {
          clothesPreviewStep = (clothesPreviewStep + 1) % anim.steps.length;
        }
        renderClothesPreview();
      },
    };
  }

  function updateAll() {
    const spec = currentSpec();
    updateSpecLabels();
    syncClassicPickButton();
    $('zoomLabel').textContent = view.zoom + '×';
    $('gridToggle').checked = view.showGrid;
    const importResBtn = $('importResourceBtn');
    if (importResBtn) importResBtn.hidden = !isDebug();
    const allFramesBtn = $('exportAllFramesBtn');
    if (allFramesBtn) allFramesBtn.hidden = doc.frameCount <= 1;
    updateColorsUsed();
    updateHistoryButtons();
    buildFramesStrip();
    if (accessoryPanel) accessoryPanel.refresh();
    updateClothesPreviewVisibility();
    scheduleClothesPreview();
  }

  function updateColorsUsed() {
    const used = doc.frameLayout ? doc.usedColorsAll() : doc.usedColors();
    $('colorsUsed').textContent = used.length + ' / 15';
  }

  function onDocChange() {
    userEdited = true;
    if (doc.frameLayout) buildFramesStrip();
    updateColorsUsed();
    scheduleClothesPreview();
    scheduleAutosave();
  }

  // Undo/redo can restore palette state, so rebuild the swatches + preset select
  // and anything that renders colours from the palette.
  function onHistoryRestore() {
    if (framePlayActive) stopFramePlay();
    if (view) {
      view.previewFrame = null;
      view.applySize();
    }
    buildPalette();
    updateSpecLabels();
    updateColorsUsed();
    buildFramesStrip();
    if (accessoryPanel) accessoryPanel.refresh();
    updateClothesPreviewVisibility();
    scheduleClothesPreview();
    syncPopoverFields();
  }

  function formatStashTime(ts) {
    const d = new Date(ts || Date.now());
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  function stashStatus(prefix, savedAt) {
    const ts = savedAt || (PS.Project && PS.Project.getAutosaveTime ? PS.Project.getAutosaveTime() : 0);
    return prefix + (ts ? ' ' + formatStashTime(ts) : '');
  }

  function stashDesigner(source) {
    const manual = source === 'manual';
    if (!PS.VdpDesigner || typeof PS.VdpDesigner.serializeStash !== 'function') {
      if (manual) toast('自制人物暂存不可用', 'err');
      return false;
    }
    let snapshot = null;
    try { snapshot = PS.VdpDesigner.serializeStash(); } catch (e) { snapshot = null; }
    if (!snapshot) {
      if (manual) toast('还没有可暂存的自制人物素材，请先载入模板', 'warn');
      return false;
    }
    try {
      const savedAt = PS.Project.saveVdpStash ? PS.Project.saveVdpStash(snapshot) : 0;
      if (!savedAt) throw new Error('storage unavailable');
      if (PS.Project.setStashWorkspace) PS.Project.setStashWorkspace('designer');
      const label = stashStatus(manual ? '已手动暂存' : '已自动暂存', savedAt);
      updateSaveState(label);
      if (PS.VdpDesigner.setStashStatus) PS.VdpDesigner.setStashStatus(label);
      if (manual) toast('自制人物已暂存到浏览器，刷新后自动恢复', 'ok');
      return true;
    } catch (e) {
      updateSaveState('暂存失败');
      if (manual) toast('暂存失败：浏览器存储不可用', 'err');
      return false;
    }
  }

  // 一键彻底清空：删除本工具所有 localStorage 键并阻止 beforeunload / 自动暂存写回，
  // 刷新后回到纯空白状态（不加载任何缓存模板、画板暂存或自制人物暂存）。
  function wipeAllLocalData() {
    if (suppressStash) return;
    suppressStash = true;
    if (autoStashInterval) { clearInterval(autoStashInterval); autoStashInterval = null; }
    clearTimeout(autosaveTimer);
    try {
      const keys = Object.keys(localStorage);
      keys.forEach(k => {
        if (/^(tama_|tuoma_|ps-studio-)/.test(k)) localStorage.removeItem(k);
      });
    } catch (e) { /* 忽略存储不可用 */ }
    try { window.location.reload(); } catch (e) {}
  }
  PS.wipeLocalData = wipeAllLocalData;

  function stashCurrentDoc(source) {
    if (suppressStash) return false;
    const manual = source === 'manual';
    if (workspace === 'designer') return stashDesigner(source);
    try {
      const ok = PS.Project && PS.Project.autosave ? PS.Project.autosave(doc) : false;
      if (!ok) throw new Error('storage unavailable');
      if (PS.Project.setStashWorkspace) PS.Project.setStashWorkspace('classic');
      updateSaveState(stashStatus(manual ? '已手动暂存' : '已自动暂存'));
      if (manual) toast('画板已暂存到浏览器，刷新后自动恢复', 'ok');
      return true;
    } catch (e) {
      updateSaveState('暂存失败');
      if (manual) toast('暂存失败：浏览器存储不可用', 'err');
      return false;
    }
  }

  function startAutoStash() {
    if (autoStashInterval) clearInterval(autoStashInterval);
    autoStashInterval = setInterval(() => { stashCurrentDoc('auto'); }, AUTO_STASH_MS);
  }

  function scheduleAutosave() {
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => { stashCurrentDoc('auto'); }, 400);
  }

  function updateSaveState(text) {
    $('saveState').textContent = text;
  }

  function toast(msg, type) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast' + (type ? ' ' + type : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, type === 'warn' ? 5200 : 2600);
  }

  PS.toast = toast;
  PS.stash = { save: () => stashCurrentDoc('manual'), intervalMs: AUTO_STASH_MS };
  window.addEventListener('ps:templates-changed', (e) => {
    const isAuto = !!(e && e.detail && e.detail.auto);
    const spec = PS.getSpec(doc.specId);
    const tpl = defaultTemplateResult(spec);
    if (tpl) {
      // 已画过内容的画板不被导入模板直接覆盖（所有资源类型一致）
      // 自动导入 ROM 时直接保留；手动「选模板」时先询问，取消则保留
      let applyTpl = true;
      if (hasContent(doc)) {
        if (isAuto) {
          applyTpl = false;
          toast('已保留「' + spec.label + '」当前绘制内容，未套用导入模板', 'warn');
        } else {
          applyTpl = typeof window.confirm !== 'function' ||
            window.confirm('当前「' + spec.label + '」画板已有绘制内容，套用模板会覆盖它，确定继续？');
          if (!applyTpl) toast('已保留「' + spec.label + '」当前绘制内容，未套用模板', 'warn');
        }
      }
      if (applyTpl) {
        fillDocFromResult(tpl, true);
        if (PS.RomImporter && PS.RomImporter.markClassicTemplateLoaded) {
          PS.RomImporter.markClassicTemplateLoaded(spec.id);
        }
        tools.setDoc(doc);
        view.setDoc(doc);
        view.applySize();
        buildPalette();
        buildFramesStrip();
        updateAll();
        onDocChange();
      }
    }
    initClothesPreview();
    renderClothesPreview();
  });
  window.addEventListener('DOMContentLoaded', init);
})(window.PS = window.PS || {});
