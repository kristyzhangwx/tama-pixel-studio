#!/usr/bin/env node
// i18n-check.js — 中文/英文切换自检（表格完整性 + 无头 Chrome 真实界面遍历）。
const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('PASS: ' + msg); }
  else { fail++; console.log('FAIL: ' + msg); }
}

// ---------- 1. Table + translator unit checks (no DOM) ----------
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'src/i18n-table.js'), 'utf8'), ctx);
ctx.document = undefined;
vm.runInContext(fs.readFileSync(path.join(root, 'src/i18n.js'), 'utf8'), ctx);
const PS = ctx.window.PS;
const i18n = PS.i18n;
const CJK = /[\u4e00-\u9fa5]/;

const ZH = PS.I18N_ZH || {};
const zhKeys = Object.keys(ZH);
ok(zhKeys.length > 500, 'translation table has ' + zhKeys.length + ' entries');
const badValues = zhKeys.filter(k => typeof ZH[k] !== 'string' || !ZH[k] || CJK.test(ZH[k]));
ok(badValues.length === 0, 'no English value contains CJK' + (badValues.length ? ': ' + badValues.slice(0, 5).join(' | ') : ''));
ok((PS.I18N_RULES || []).length > 100, 'dynamic rules loaded: ' + (PS.I18N_RULES || []).length);

const staticSamples = [
  ['网格', 'Grid'], ['经典画布', 'Classic Canvas'], ['自制人物', 'Character Studio'],
  ['调色板', 'Palette'], ['恢复默认', 'Reset defaults'], ['导入 PS ROM', 'Import PS ROM'],
  ['清空', 'Clear'], ['创作', null],
];
ok(i18n.translate('网格') === 'Grid', 'exact lookup 网格 -> Grid');
ok(i18n.translate('经典画布') === 'Classic Canvas', 'exact lookup 经典画布 -> Classic Canvas');
ok(i18n.translate('Hello') === 'Hello', 'plain English passes through');
ok(i18n.translate(' 网格 \n').trim() === 'Grid', 'surrounding whitespace preserved');

// 浏览器语言自动判定（无手动选择时的默认值）
function detectWith(nav) { ctx.navigator = nav; return i18n.detectLang(); }
ok(detectWith({ languages: ['zh-CN', 'zh'], language: 'zh-CN' }) === 'zh', 'browser zh-CN -> zh');
ok(detectWith({ languages: ['zh-Hant-TW'], language: 'zh-TW' }) === 'zh', 'browser zh-TW -> zh');
ok(detectWith({ languages: ['en-US', 'en'], language: 'en-US' }) === 'en', 'browser en-US -> en');
ok(detectWith({ languages: ['ja-JP'], language: 'ja-JP' }) === 'en', 'browser ja-JP -> en');
ok(detectWith({ language: 'en-GB' }) === 'en', 'browser en-GB -> en (no languages list)');
ok(detectWith({}) === 'en', 'missing navigator info -> en');
delete ctx.navigator;

const dynamicSamples = [
  '已导出第 3 帧 PNG（24×24）', '已切换到：壁纸 (128×72)', '位置超出范围 -16–16，已调整为 16',
  '横向 3 / 纵向 -2', '第 1 组 帧1 横向', '帧 3（30×12）', '帧 4（44×24） · 展示块',
  '套 1 · 单角色 · 基础帧 1/5（30×12）', '衣服 · 套 1 · 单角色 · 基础帧 1/5 30×12',
  '128 × 72 × 3 + 2 展示块', '壁纸 · 帧 1/1（128×72）', '食物 24×24 · 3 帧',
  '资源已导入 3 帧（20 色 → 已调整为 15 色）', '已导出 3 张单帧 PNG（ZIP 打包）',
  '已按序平铺导入 3 张图片到第 1–3 帧（统一 16 色调色板）；超出 2 张已忽略',
  '当前「壁纸」画板已有绘制内容，套用模板会覆盖它，确定继续？',
  '切换人物模板会丢弃当前已修改的 2 个素材，继续？', '切换模板会丢弃当前已修改的 2 个素材，继续？',
  '已保留自制人物当前绘制的 3 个素材，未套用导入模板', '已载入 x.vdp：44 个可改素材 / 9 项',
  '参考图已导入「角色帧01」（原图 300×300 原尺寸居中贴入，不缩放），按图片取 16 色并降色到 30×36',
  '8× · 30×20 · 3 色 · 饰品位置表（自带） · 已改 2/44', '切换预览：按钮01 · 按钮图标 24×24',
  '拖动调整饰品位置 · 层型1 帧2 · dx=3, dy=-2', '正在编辑套1 → 切到套1角色 角色 10',
  '成长维度 智力 12 超出范围 0–9，已调整为 9', '价格 需为 0–65535 的数字',
  '第 1 块尺寸不符（套 1 基础帧 需要 30×12，文件为 30×20）',
  '食物资源需要 3 个图像块（24×24 + 24×24），当前文件为 2 个，可能不是食物资源',
  '芯片 ROM · 2.00 MB · 解析出 56 个素材块 / 3 组角色动画。导入时已自动套用默认，下方可分别重挑。',
  '免费 · 3小+1大 · 44×30 · 主题1', '选择 人物模板 · 30×36 · 上下一对',
  '已为「经典画布 · 壁纸」选好素材，菜单图标同步切到主题2', '选择模板 · 自制人物 · 人物',
  '5 类 · 3 个候选 · 点缩略图即刻替换该模块', '记录属性写回失败：bad（该记录保持原样）',
  '已导出当前素材 PNG（30×20）', '已生成 my.jpg', '名字「ABC」含不支持的字符：请用假名/英文/数字/空格等可显示字符改名',
  '角色2服装帧 A 30×12', '指定变身写回失败：未找到 食物（ID 0x1A） 目标记录（保持原样）',
  '已按尺寸和命名导入 3 个素材', '已按尺寸和命名导入 3 个素材，跳过 1 个（尺寸或命名不匹配）',
  '已按尺寸和命名导入 3 个素材，跳过 1 个（尺寸或命名不匹配）：x.png',
  '没有匹配到任何素材（共 3 张）：请检查图片尺寸与命名',
  '已交换「角色帧01」与「角色帧02」的位置', '无法交换「角色帧01」与「食物帧01」：尺寸或色数不一致',
  '请先载入模板或 VDP JPG 再导入素材包', '所选文件不是图片，支持 PNG / JPG / WebP / GIF / BMP',
];
const dynLeft = dynamicSamples.filter(s => CJK.test(i18n.translate(s)));
ok(dynLeft.length === 0, 'dynamic samples translate without leftover CJK' + (dynLeft.length ? ': ' + dynLeft.slice(0, 5).join(' | ') : ''));
// 干扰项（无对应英文的真实句式）：不应抛错，且必须原样返回字符串
const noiseSamples = ['分区 4×3', '已切换资源类型会重置当前画布，确定继续？'];
let noiseOk = true;
for (const s of noiseSamples) {
  try {
    const out = i18n.translate(s);
    if (typeof out !== 'string' || !out) noiseOk = false;
  } catch (e) { noiseOk = false; }
}
ok(noiseOk, 'unknown Chinese phrases pass through without throwing');
ok(i18n.translate('已导出第 3 帧 PNG（24×24）') === 'Exported frame 3 PNG (24×24)', 'dynamic template exact output');
ok(i18n.translate('位置超出范围 -16–16，已调整为 16') === 'Position out of range -16–16, adjusted to 16', 'range message output');

// ---------- 2. Headless Chrome probe ----------
const builtPath = path.join(root, 'dist/TamaPixelStudio.html');
if (!fs.existsSync(builtPath)) {
  console.log('FAIL: dist/TamaPixelStudio.html missing (run node build.js first)');
  process.exit(1);
}
const built = fs.readFileSync(builtPath, 'utf8');
const tmpFile = path.join(os.tmpdir(), 'tama-i18n-' + process.pid + '.html');

const probe = `
<script>
(function () {
  var out = [];
  function ok(c, m){ out.push((c ? 'PASS' : 'FAIL') + ': ' + m); }
  var CJK = /[\\u4e00-\\u9fa5]/;
  function collect() {
    try { if (PS.i18n && PS.i18n.getLang() === 'en') PS.i18n.applyStatic(); } catch (e) {}
    var res = [];
    var skip = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1 };
    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        var p = node.parentNode;
        while (p && p.nodeType === 1) {
          if (skip[p.tagName] || (p.hasAttribute && p.hasAttribute('data-no-i18n'))) return;
          p = p.parentNode;
        }
        if (CJK.test(node.nodeValue || '')) res.push('TEXT(' + (node.parentNode.className || node.parentNode.id || node.parentNode.tagName) + '): ' + node.nodeValue.trim().slice(0, 100));
        return;
      }
      if (node.nodeType !== 1 && node.nodeType !== 9) return;
      if (node.nodeType === 1) {
        if (skip[node.tagName] || (node.hasAttribute && node.hasAttribute('data-no-i18n'))) return;
        ['title', 'placeholder', 'aria-label', 'alt'].forEach(function (a) {
          if (node.hasAttribute && node.hasAttribute(a)) {
            var v = node.getAttribute(a);
            if (CJK.test(v)) res.push('ATTR(' + node.tagName + '[' + a + ']): ' + v.slice(0, 100));
          }
        });
      }
      for (var c = node.firstChild; c; c = c.nextSibling) walk(c);
    }
    walk(document.documentElement);
    return res;
  }
  function report(label, res) {
    ok(res.length === 0, label + ' has no Chinese text' + (res.length ? ' (' + res.length + ': ' + res.slice(0, 6).join(' || ') + ')' : ''));
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  setTimeout(async function () {
    try {
      var PS = window.PS;
      ok(!!(PS && PS.i18n && PS.i18n.getLang), 'i18n API present');
      ok(!!document.getElementById('langBtn'), 'language toggle button present');
      var expected = /^zh(?:$|[-_])/i.test(String(navigator.language || '')) ? 'zh' : 'en';
      ok(PS.i18n.getLang() === expected, 'initial language follows browser (' + expected + ', navigator.language=' + navigator.language + ')');
      ok(localStorage.getItem('tama-pixel-studio.lang') === null, 'auto-detected language is not persisted');

      // 先归一到中文，再统一验证切换路径
      if (PS.i18n.getLang() === 'en') {
        document.getElementById('langBtn').click();
        ok(PS.i18n.getLang() === 'zh', 'clicking #langBtn switches to Chinese');
        ok(document.title === '拓麻像素工坊——PS', 'Chinese title restored');
      }
      ok(PS.i18n.getLang() === 'zh', 'language is Chinese');

      // switch to English via the real button
      document.getElementById('langBtn').click();
      ok(PS.i18n.getLang() === 'en', 'clicking #langBtn switches to English');
      ok(document.documentElement.lang === 'en', 'html lang= en');
      ok(document.title.indexOf('Tama Pixel Studio') >= 0, 'document title translated');
      ok(localStorage.getItem('tama-pixel-studio.lang') === 'en', 'language persisted');
      ok(document.getElementById('langBtn').textContent === '中', 'button label shows 中 in English mode');
      report('designer workspace (EN)', collect());

      // classic workspace + every spec tab
      document.querySelector('.ws-btn[data-ws="classic"]').click();
      report('classic workspace (EN)', collect());
      var tabs = document.querySelectorAll('#specSwitcher .spec-tab');
      ok(tabs.length === 5, '5 classic spec tabs');
      for (var i = 0; i < tabs.length; i++) {
        tabs[i].click();
        report('classic spec ' + tabs[i].dataset.spec + ' (EN)', collect());
      }

      // help modal
      document.getElementById('helpBtn').click();
      report('help modal (EN)', collect());
      document.getElementById('helpBtn').click();

      // import-fit modal
      var fit = document.getElementById('importFitModal');
      fit.hidden = false;
      report('import fit modal (EN)', collect());
      fit.hidden = true;

      // dynamic toast + status（MutationObserver 在微任务里翻译，等一拍再断言）
      PS.toast('已导出第 3 帧 PNG（24×24）', 'ok');
      await wait(40);
      ok(document.getElementById('toast').textContent === 'Exported frame 3 PNG (24×24)', 'dynamic toast translated');
      PS.toast('已切换到：壁纸 (128×72)', 'ok');
      await wait(40);
      ok(document.getElementById('toast').textContent === 'Switched to: Wallpaper (128×72)', 'spec switch toast translated');

      // first frame of spec switch confirm text
      ok(PS.i18n.translate('切换资源类型会重置当前画布，确定继续？').indexOf('Switching the item type') === 0, 'confirm message translated');

      // back to Chinese via the button
      document.getElementById('langBtn').click();
      ok(PS.i18n.getLang() === 'zh', 'clicking #langBtn switches back to Chinese');
      ok(document.title === '拓麻像素工坊——PS', 'Chinese title restored');
      ok(document.querySelector('.brand-text strong').textContent === '拓麻像素工坊——PS', 'Chinese brand restored');
      ok(document.querySelector('[data-t="grid"]').textContent === '网格', 'data-t label restored to Chinese');
      ok(document.getElementById('langBtn').textContent === 'EN', 'button label shows EN in Chinese mode');
      ok(PS.i18n.translate('网格') === 'Grid' && PS.i18n.getLang() === 'zh', 'table still available while in Chinese mode');

      // English again: previously translated nodes still work after re-switch
      document.getElementById('langBtn').click();
      report('classic workspace re-switched (EN)', collect());
      var st = document.getElementById('saveState');
      ok(!CJK.test(st.textContent || ''), 'status text translated after re-switch');
    } catch (e) { ok(false, 'throw ' + (e && e.message)); }
    document.title = 'I18NTEST::' + out.join(' ;; ');
  }, 900);
})();
</script>
`;

fs.writeFileSync(tmpFile, built.replace('</body>', probe + '</body>'));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let dom;
try {
  dom = execFileSync(CHROME, [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--virtual-time-budget=15000', '--dump-dom', 'file://' + tmpFile,
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 });
} finally {
  try { fs.unlinkSync(tmpFile); } catch (_) {}
}
const m = dom.match(/<title>I18NTEST::([^<]*)<\/title>/);
if (!m) {
  console.error('No browser probe output, DOM length=' + dom.length);
  process.exit(2);
}
m[1].split(' ;; ').forEach(l => {
  const line = l.trim();
  if (!line) return;
  if (line.startsWith('PASS')) { pass++; console.log(line); }
  else if (line.startsWith('FAIL')) { fail++; console.log(line); }
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
