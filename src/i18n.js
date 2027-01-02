// i18n.js — lightweight Chinese/English localisation runtime.
//
// The app's source text stays Chinese (the single source of truth). When the
// UI language is English the runtime translates DOM text nodes and the
// translatable attributes (title / placeholder / aria-label / alt) on demand,
// including nodes added later through a MutationObserver. Switching back to
// Chinese restores the exact original strings. Native confirm() dialogs are
// wrapped so their message is translated too.
(function (PS) {
  'use strict';

  // Keyed dictionary used by existing PS.i18n.t('key') / [data-t] call sites.
  const DICT = {
    'grid': ['网格', 'Grid'],
    'palette': ['调色板', 'Palette'],
    'info': ['信息', 'Info'],
    'cursor': ['坐标', 'Cursor'],
    'spec': ['规格', 'Spec'],
    'colorsUsed': ['已用颜色', 'Colors used'],
    'saved': ['自动保存', 'Autosave'],
    'currentColor': ['当前颜色', 'Current'],
    'palettePreset': ['预设方案', 'Preset'],
    'paletteCustom': ['自定义', 'Custom'],
    'paletteHint': ['单击选色 · 双击编辑颜色', 'Click to pick · Double-click to edit'],
    'editSlotColor': ['编辑颜色', 'Edit colour'],
    'done': ['完成', 'Done'],
    'importImage': ['导入参考图', 'Import image'],
    'importResource': ['导入资源 JPG', 'Import item JPG'],
    'framePlay': ['播放', 'Play'],
    'framePause': ['暂停', 'Pause'],
    'framePlayTip': ['每秒 1 帧播放当前帧组动画，一轮后自动停止', 'Play current frame group at 1 fps, stops after one round'],
    'saveProject': ['保存工程', 'Save project'],
    'loadProject': ['载入工程', 'Load project'],
    'exportPreview': ['导出预览 JPG', 'Export preview JPG'],
    'exportResource': ['导出资源 JPG', 'Export resource JPG'],
    'stageHint': ['左键绘制 · 右键取色 · 把图片拖到下方帧缩略图导入（可选缩小/拉伸/平铺）· M 框选后方向键平移 / H·V 翻转', 'Left draw · Right pick · Drop images onto a frame thumb (shrink/stretch/tile) · M marquee, arrows to move, H/V flip'],
    'attrTitle': ['属性', 'Attributes'],
    'attrReset': ['恢复默认', 'Reset defaults'],
    'attrPresets': ['价格快捷', 'Price presets'],
    'attrExtended': ['扩展属性', 'Extended'],
    'attrExperimental': ['实验性', 'Experimental'],
    'attrCustomTitle': ['自定义属性', 'Custom attributes'],
    'attrCustomNote': ['仅随工程保存，不写入 JPG', 'Saved with project only, not written to JPG'],
    'attrCustomName': ['属性名称', 'Attribute name'],
    'attrCustomValue': ['数值', 'Value'],
    'attrAdd': ['+ 添加属性', '+ Add attribute'],
    'attrDelete': ['删除属性', 'Delete attribute'],
    'attrWriteHint': ['导出时会写入价格、饱腹、心情等属性', 'Price, hunger and mood are written on export'],
    'attrValid': ['✓ 属性设置完成，导出时生效', '✓ Attributes ready, applied on export'],
    'wsClassic': ['经典画布', 'Classic Canvas'],
    'wsDesigner': ['自制人物', 'Character Studio'],
    'vdpAssetTree': ['素材结构树', 'Asset Tree'],
    'vdpImportJpg': ['导入人物模板', 'Import character template'],
    'vdpEmptyTitle': ['从现成人物模板开始', 'Start from a character template'],
    'vdpEmptyDesc': ['拖入一份 P\'s 人物下载文件（128×72 预览图 + 人物数据），自动拆解角色动画、菜单图标、背景与附带资源。', 'Drop a P\'s character download file (128×72 preview + character data) to split character frames, menu icons, backgrounds and extra assets.'],
    'vdpEmptyPick': ['选择人物模板文件', 'Choose character template file'],
    'vdpEmptyNote': ['支持常见的人物模板文件；未识别的内容会原样保留，不会丢失。', 'Supports common character templates; unrecognized content is preserved as-is.'],
    'vdpScene': ['场景预览 128×72', 'Scene Preview 128×72'],
    'vdpMeta': ['基本信息', 'General'],
    'vdpPalette': ['素材调色板', 'Asset Palette'],
    'vdpPartA': ['预览图', 'Preview Image'],
    'vdpBudget': ['容量预算', 'Size Budget'],
    'vdpChecklist': ['导出前检查', 'Export Checklist'],
    'vdpExportJpg': ['导出人物模板', 'Export character template'],
    'vdpExportBin': ['素材文件', 'Asset file'],
  };

  const CJK = /[\u4e00-\u9fa5]/;
  const STORAGE_KEY = 'tama-pixel-studio.lang';
  const TEXT_ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
  const SKIP_TAGS = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1, CODE: 1 };

  let lang = 'zh';
  let started = false;
  let depth = 0;

  const ZH = PS.I18N_ZH || {};
  const RULES = PS.I18N_RULES || [];

  // Zh → en lookup from the keyed DICT too (so t() copy is consistent with the runtime table).
  const DICT_ZH = {};
  Object.keys(DICT).forEach(function (k) {
    const zh = DICT[k][0], en = DICT[k][1];
    if (!Object.prototype.hasOwnProperty.call(ZH, zh)) DICT_ZH[zh] = en;
  });

  // Longest-first phrase keys used by the fallback scanner (skip single characters).
  const SCAN_KEYS = Object.keys(ZH)
    .filter(function (k) { return k.length >= 2 && CJK.test(k); })
    .sort(function (a, b) { return b.length - a.length; });

  function hasZh(s) { return CJK.test(s); }
  function normText(s) { return String(s).replace(/\s+/g, ' ').trim(); }

  function lookupExact(key) {
    if (Object.prototype.hasOwnProperty.call(ZH, key)) return ZH[key];
    if (Object.prototype.hasOwnProperty.call(DICT_ZH, key)) return DICT_ZH[key];
    return null;
  }

  function scanPhrases(s) {
    let out = '';
    let i = 0;
    while (i < s.length) {
      if (!hasZh(s[i])) { out += s[i]; i++; continue; }
      let hit = null;
      for (let k = 0; k < SCAN_KEYS.length; k++) {
        const key = SCAN_KEYS[k];
        if (s.startsWith(key, i)) { hit = key; break; }
      }
      if (hit) { out += ZH[hit]; i += hit.length; }
      else { out += s[i]; i++; }
    }
    return out;
  }

  function translateCore(core, allowRules) {
    const key = normText(core);
    if (!key || !hasZh(key)) return core;
    const exact = lookupExact(key);
    if (exact != null) return exact;
    let s = key;
    if (allowRules && depth < 4) {
      depth++;
      try {
        for (let i = 0; i < RULES.length && hasZh(s); i++) {
          const re = RULES[i][0], rep = RULES[i][1];
          re.lastIndex = 0;
          if (!re.test(s)) continue;
          re.lastIndex = 0;
          const next = s.replace(re, rep);
          if (next !== s) s = next;
        }
      } finally {
        depth--;
      }
    }
    if (!hasZh(s)) return s;
    return scanPhrases(s);
  }

  function translatePhrase(s) {
    if (s == null) return s;
    const str = String(s);
    if (!hasZh(str)) return str;
    return translateCore(str, true);
  }

  // Translate a piece of text while preserving its surrounding whitespace.
  function translateText(text) {
    if (text == null) return text;
    const str = String(text);
    if (!hasZh(str)) return str;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(str);
    if (!m[2]) return str;
    return m[1] + translateCore(m[2], true) + m[3];
  }

  function t(key) {
    const entry = DICT[key];
    if (!entry) return key;
    return lang === 'en' ? entry[1] : entry[0];
  }

  // ---- DOM runtime ------------------------------------------------------

  const textTrack = new Map(); // Text node -> { orig, out }
  const attrTrack = new Map(); // Element -> Map(attr -> { orig, out })
  let observer = null;

  function inSkipped(node) {
    let p = node.parentNode;
    while (p && p.nodeType === 1) {
      if (SKIP_TAGS[p.tagName]) return true;
      if (p.hasAttribute && p.hasAttribute('data-no-i18n')) return true;
      if (p.isContentEditable) return true;
      p = p.parentNode;
    }
    return false;
  }

  function translateTextNode(node) {
    const cur = node.nodeValue;
    if (!cur || !hasZh(cur)) return;
    if (inSkipped(node)) return;
    const prev = textTrack.get(node);
    if (prev && prev.out === cur) return;
    const out = translateText(cur);
    if (out === cur) return;
    textTrack.set(node, { orig: cur, out: out });
    node.nodeValue = out;
  }

  function translateAttr(el, name) {
    if (!el || el.nodeType !== 1 || !el.hasAttribute || !el.hasAttribute(name)) return;
    if (el.hasAttribute('data-no-i18n')) return;
    const cur = el.getAttribute(name);
    if (!cur || !hasZh(cur)) return;
    let map = attrTrack.get(el);
    if (!map) { map = new Map(); attrTrack.set(el, map); }
    const prev = map.get(name);
    if (prev && prev.out === cur) return;
    const out = translateText(cur);
    if (out === cur) return;
    map.set(name, { orig: cur, out: out });
    el.setAttribute(name, out);
  }

  function walk(node) {
    if (!node) return;
    if (node.nodeType === 3) { translateTextNode(node); return; }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
    if (node.nodeType === 1) {
      if (SKIP_TAGS[node.tagName]) return;
      if (node.hasAttribute && node.hasAttribute('data-no-i18n')) return;
      for (let i = 0; i < TEXT_ATTRS.length; i++) translateAttr(node, TEXT_ATTRS[i]);
    }
    let child = node.firstChild;
    while (child) { walk(child); child = child.nextSibling; }
  }

  function flushRecords() {
    if (!observer) return;
    try { observer.takeRecords(); } catch (e) {}
  }

  function translateDocument() {
    if (lang !== 'en' || typeof document === 'undefined' || !document.documentElement) return;
    walk(document.documentElement);
    flushRecords();
  }

  function restoreAll() {
    if (typeof document === 'undefined') return;
    textTrack.forEach(function (rec, node) {
      if (node.nodeValue === rec.out) node.nodeValue = rec.orig;
    });
    textTrack.clear();
    attrTrack.forEach(function (map, el) {
      map.forEach(function (rec, name) {
        if (el.getAttribute(name) === rec.out) el.setAttribute(name, rec.orig);
      });
    });
    attrTrack.clear();
    flushRecords();
  }

  function startObserver() {
    if (observer || typeof MutationObserver === 'undefined' || !document.body) return;
    observer = new MutationObserver(function (mutations) {
      if (lang !== 'en') return;
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type === 'characterData') translateTextNode(m.target);
        else if (m.type === 'attributes') translateAttr(m.target, m.attributeName);
        else if (m.type === 'childList') {
          for (let j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]);
        }
      }
      flushRecords();
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: TEXT_ATTRS,
    });
  }

  // ---- native dialogs ---------------------------------------------------

  let nativeConfirm = null;
  function installConfirmWrap() {
    if (nativeConfirm) return;
    if (typeof window.confirm !== 'function') return;
    nativeConfirm = window.confirm.bind(window);
    window.confirm = function (msg) {
      const text = lang === 'en' ? translateText(String(msg)) : String(msg);
      return nativeConfirm(text);
    };
  }

  // Returns the original Chinese text of an element that the runtime translated.
  function originalText(el) {
    if (!el) return '';
    if (el.firstChild && el.firstChild.nodeType === 3) {
      const rec = textTrack.get(el.firstChild);
      if (rec) return rec.orig;
    }
    return el.textContent || '';
  }

  // ---- language switching ----------------------------------------------

  function updateLangButton() {
    const btn = document.getElementById('langBtn');
    if (!btn) return;
    btn.textContent = lang === 'en' ? '中' : 'EN';
    const tip = lang === 'en' ? '切换到中文' : 'Switch to English';
    btn.title = tip;
    btn.setAttribute('aria-label', tip);
  }

  function applyStatic() {
    if (typeof document === 'undefined') return;
    if (lang === 'en') translateDocument();
    else restoreAll();
  }

  function setLang(l, opts) {
    const next = l === 'en' ? 'en' : 'zh';
    const prev = lang;
    lang = next;
    if (!opts || opts.persist !== false) {
      try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) {}
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    }
    if (lang === 'en') {
      translateDocument();
      startObserver();
    } else {
      restoreAll();
    }
    updateLangButton();
    if (started && prev !== lang && typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('ps:lang-changed', { detail: { lang: lang, prev: prev } }));
      } catch (e) {}
      // Listeners may have rebuilt UI nodes; apply the language to them too.
      if (lang === 'en') translateDocument();
      else restoreAll();
    }
  }

  // 未手动选择过语言时跟随浏览器：主语言为中文（zh-*）用中文，其余一律英文。
  function detectBrowserLang() {
    let primary = '';
    try {
      if (typeof navigator !== 'undefined') {
        if (navigator.languages && navigator.languages.length) primary = navigator.languages[0] || '';
        else primary = navigator.language || navigator.userLanguage || '';
      }
    } catch (e) {}
    return /^zh(?:$|[-_])/i.test(String(primary)) ? 'zh' : 'en';
  }

  function init() {
    const btn = document.getElementById('langBtn');
    if (btn && !btn._i18nBound) {
      btn._i18nBound = true;
      btn.addEventListener('click', function () { setLang(lang === 'en' ? 'zh' : 'en'); });
    }
    if (started) { applyStatic(); updateLangButton(); return; }
    started = true;
    installConfirmWrap();
    let stored = null;
    try { stored = localStorage.getItem(STORAGE_KEY); } catch (e) {}
    const initial = (stored === 'en' || stored === 'zh') ? stored : detectBrowserLang();
    lang = 'zh';
    // 自动判定不写入 localStorage，只有用户手动切换才记住选择。
    setLang(initial, { persist: false });
  }

  PS.i18n = {
    t: t,
    setLang: setLang,
    detectLang: detectBrowserLang,
    getLang: function () { return lang; },
    applyStatic: applyStatic,
    init: init,
    translate: translateText,
    translateText: translateText,
    translatePhrase: translatePhrase,
    originalText: originalText,
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})(window.PS = window.PS || {});
