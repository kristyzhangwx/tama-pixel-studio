#!/usr/bin/env node
// designer-pack.js — 自制人物「素材包自动匹配导入 + 缩略图拖拽换位」无头 Chrome 端到端测试。
// 用法：node tests/designer-pack.js [path/to/ps.bin]
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const romPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, '../tamagotchi/corep4x-tama/golden/roms/ps.bin');
let rom;
try {
  rom = fs.readFileSync(romPath);
} catch (e) {
  console.log('SKIP: ROM fixture not found: ' + romPath);
  process.exit(0);
}
const builtPath = path.join(root, 'dist/TamaPixelStudio.html');
if (!fs.existsSync(builtPath)) {
  console.log('FAIL: dist/TamaPixelStudio.html missing (run node build.js first)');
  process.exit(1);
}
const built = fs.readFileSync(builtPath, 'utf8');
const tmpFile = path.join(os.tmpdir(), 'tama-designer-pack-' + process.pid + '.html');

const probe = `
<script>window.__ROM_B64__=${JSON.stringify(rom.toString('base64'))};</script>
<script>
(async function () {
  var out = [];
  function ok(c, m) { out.push((c ? 'PASS' : 'FAIL') + ': ' + m); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function finish() { document.title = 'PACKTEST::' + out.join(' ;; '); }
  try {
    await wait(1200);
    var PS = window.PS, RI = PS.RomImporter, D = PS.VdpDesigner;
    ok(!!(PS && RI && D), 'runtime loaded');
    var packBtn = document.getElementById('dsImportPackBtn');
    var packInput = document.getElementById('dsPackFileInput');
    ok(!!packBtn && /导入素材包/.test(packBtn.textContent), 'import asset-pack button present');
    ok(!!packInput && packInput.multiple === true, 'asset-pack file input allows multiple selection');

    var bin = atob(window.__ROM_B64__);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var res = RI.scan(bytes);
    RI.applyAuto(res);
    ok(PS.VDP_TEMPLATES && PS.VDP_TEMPLATES.length > 0, 'ROM templates generated');
    var loaded = D.loadDefaultTemplate(PS.VDP_TEMPLATES[0].id, { silent: true });
    var st = D._state();
    ok(loaded && st.loaded && st.blocks.length > 20, 'template loaded (' + st.blocks.length + ' blocks)');
    ok(document.querySelectorAll('#dsCats .ds-thumb').length === st.blocks.length, 'thumbnail count matches blocks');
    ok(document.querySelector('#dsCats .ds-thumb').draggable === true, 'thumbnails are draggable');

    function blockByLabel(label) {
      return st.blocks.find(function (b) { return b && (b._short || b._cat) === label; });
    }
    function matchLabel(fileName, w, h) {
      var m = D._matchPackBlock(w, h, fileName, new Set());
      return m && m.block ? (m.block._short || m.block._cat) : null;
    }

    // ---- 1. 按尺寸 + 命名匹配 ----
    ok(matchLabel('角色帧01.png', 30, 36) === '角色帧01', 'match 角色帧01 by size+name -> ' + matchLabel('角色帧01.png', 30, 36));
    ok(matchLabel('001_角色帧03.png', 30, 36) === '角色帧03', 'match exported-pack prefix 001_角色帧03 -> ' + matchLabel('001_角色帧03.png', 30, 36));
    ok(matchLabel('壁纸01_128x72.png', 128, 72) === '壁纸', 'match 壁纸01 with size suffix -> ' + matchLabel('壁纸01_128x72.png', 128, 72));
    ok(matchLabel('food_frame_01.png', 24, 24) === '食物帧01', 'match English name food_frame_01 -> ' + matchLabel('food_frame_01.png', 24, 24));
    ok(matchLabel('button_03.png', 24, 28) === '按钮03', 'match English name button_03 -> ' + matchLabel('button_03.png', 24, 28));
    ok(matchLabel('顶部横幅.png', 128, 28) === '顶部横幅', 'match 顶部横幅 -> ' + matchLabel('顶部横幅.png', 128, 28));
    ok(matchLabel('bottom_banner.png', 128, 28) === '底部横幅', 'match bottom_banner -> ' + matchLabel('bottom_banner.png', 128, 28));
    ok(matchLabel('配饰大.png', 44, 30) === '配饰大', 'match 配饰大 -> ' + matchLabel('配饰大.png', 44, 30));
    ok(matchLabel('配饰小2.png', 30, 20) === '配饰小2', 'match 配饰小2 -> ' + matchLabel('配饰小2.png', 30, 20));
    ok(matchLabel('角色帧03.png', 17, 17) === null, 'size mismatch returns null');
    ok(matchLabel('壁纸01.png', 30, 36) === null, 'name/size group conflict returns null');

    // ---- 2. 批量导入素材包（3 张匹配 + 1 张不匹配） ----
    function makeFile(name, w, h, rgb) {
      return new Promise(function (resolve) {
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        var ctx = c.getContext('2d');
        ctx.fillStyle = 'rgb(' + rgb.join(',') + ')';
        ctx.fillRect(0, 0, w, h);
        c.toBlob(function (blob) { resolve(new File([blob], name, { type: 'image/png' })); }, 'image/png');
      });
    }
    var food1 = blockByLabel('食物帧01');
    var food2 = blockByLabel('食物帧02');
    var wall1 = blockByLabel('壁纸');
    var btn2 = blockByLabel('按钮02');
    var char1 = blockByLabel('角色帧01');
    ok(!!(food1 && food2 && wall1 && btn2 && char1), 'required blocks exist');
    var char1PixelsBefore = Array.from(char1.pixels);
    var food1Before = Array.from(food1.pixels);
    var files = await Promise.all([
      makeFile('食物帧01.png', 24, 24, [255, 0, 0]),
      makeFile('壁纸01.png', 128, 72, [0, 255, 0]),
      makeFile('按钮02.png', 24, 28, [0, 0, 255]),
      makeFile('unknown_9x9.png', 9, 9, [255, 255, 0]),
    ]);
    var imp = await D.importAssetPack(files);
    ok(imp.imported === 3 && imp.skipped === 1, 'importAssetPack imported=3 skipped=1 (got ' + imp.imported + '/' + imp.skipped + ')');
    ok(food1.edited === true && wall1.edited === true && btn2.edited === true, 'matched blocks marked edited');
    ok(food1.pixels[0] === 1 && wall1.pixels[0] === 1 && btn2.pixels[0] === 1, 'matched blocks contain imported solid-colour pixels');
    ok(Array.from(food1.pixels).join(',') !== food1Before.join(','), 'food01 pixels replaced');
    ok(Array.from(char1.pixels).join(',') === char1PixelsBefore.join(',') && !char1.edited, 'unmatched/unlisted block untouched');
    var status = document.getElementById('dsStatus').textContent || '';
    ok(/已按尺寸和命名导入 3 个素材，跳过 1 个/.test(status), 'status reports import summary: ' + status.slice(0, 60));
    ok(/unknown_9x9\\.png/.test(status), 'status lists skipped filename');
    var toastText = document.getElementById('toast').textContent || '';
    ok(/已按尺寸和命名导入 3 个素材/.test(toastText), 'toast reports import summary');

    // ---- 3. 同尺寸缩略图拖拽交换位置 ----
    var a = food1, b = food2;
    var aPix = Array.from(a.pixels), bPix = Array.from(b.pixels);
    var aPal = a.pal565.slice(), bPal = b.pal565.slice();
    var swapped = D.swapBlockPositions(a.i, b.i);
    ok(swapped === true, 'swapBlockPositions returns true for same-size blocks');
    ok(Array.from(a.pixels).join(',') === bPix.join(','), 'pixels moved from b to a');
    ok(Array.from(b.pixels).join(',') === aPix.join(','), 'pixels moved from a to b');
    ok(a.pal565.join(',') === bPal.join(',') && b.pal565.join(',') === aPal.join(','), 'palettes swapped with pixels');
    ok(a.edited === true && b.edited === true && a.paletteEdited === true && b.paletteEdited === true, 'both blocks marked edited after swap');
    // 换回原位
    D.swapBlockPositions(a.i, b.i);
    ok(Array.from(a.pixels).join(',') === aPix.join(',') && Array.from(b.pixels).join(',') === bPix.join(','), 'second swap restores pixels');

    // 不同尺寸拒绝交换
    var reject = D.swapBlockPositions(food1.i, char1.i);
    ok(reject === false && Array.from(food1.pixels).join(',') === aPix.join(',') && Array.from(char1.pixels).join(',') === char1PixelsBefore.join(','), 'size mismatch swap rejected without changes');
    ok(/尺寸或色数不一致/.test(document.getElementById('dsStatus').textContent || ''), 'mismatch swap reports reason');

    // 真实拖放事件：dragstart -> dragover -> drop -> dragend
    function thumbOf(idx) {
      return Array.prototype.slice.call(document.querySelectorAll('#dsCats .ds-thumb'))
        .find(function (el) { return +el.dataset.i === idx; });
    }
    var ta = thumbOf(a.i), tb = thumbOf(b.i);
    ok(!!(ta && tb), 'both thumbnails rendered');
    var dt = new DataTransfer();
    var evOpt = { bubbles: true, cancelable: true, dataTransfer: dt };
    ta.dispatchEvent(new DragEvent('dragstart', evOpt));
    tb.dispatchEvent(new DragEvent('dragover', evOpt));
    tb.dispatchEvent(new DragEvent('drop', evOpt));
    ta.dispatchEvent(new DragEvent('dragend', evOpt));
    ok(Array.from(a.pixels).join(',') === bPix.join(',') && Array.from(b.pixels).join(',') === aPix.join(','), 'drag-drop between thumbnails swaps images');
    ok(!document.querySelector('#dsCats .ds-thumb.swap-hover') && !document.querySelector('#dsCats .ds-thumb.swap-dragging'), 'drag CSS classes cleaned up');
  } catch (e) {
    ok(false, 'throw ' + (e && e.stack ? e.stack.split('\\n')[0] : e));
  }
  finish();
})();
</script>
`;

fs.writeFileSync(tmpFile, built.replace('</body>', probe + '</body>'));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let dom;
try {
  dom = execFileSync(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--virtual-time-budget=30000', '--dump-dom', 'file://' + tmpFile,
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
} finally {
  try { fs.unlinkSync(tmpFile); } catch (_) {}
}
const m = dom.match(/<title>PACKTEST::([^<]*)<\/title>/);
if (!m) {
  console.error('No browser probe output, DOM length=' + dom.length);
  process.exit(2);
}
let pass = 0, fail = 0;
m[1].split(' ;; ').forEach(l => {
  const line = l.trim();
  if (!line) return;
  if (line.startsWith('PASS')) { pass++; console.log(line); }
  else if (line.startsWith('FAIL')) { fail++; console.log(line); }
});
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
