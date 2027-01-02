#!/usr/bin/env node
// smoke.js — headless Chrome 端到端冒烟自检（不修改构建产物）。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const built = fs.readFileSync(path.join(root, 'dist/TamaPixelStudio.html'), 'utf8');
const tmpFile = path.join(os.tmpdir(), 'tama-smoke-' + process.pid + '.html');

const probe = `
<script>
(function () {
  var out = [];
  function ok(c, m) { out.push((c ? 'PASS' : 'FAIL') + ': ' + m); }
  window.addEventListener('error', function (e) { out.push('FAIL: window-error ' + (e && e.message)); });
  window.addEventListener('unhandledrejection', function (e) { out.push('FAIL: rejection ' + e.reason); });
  setTimeout(function () {
    try {
      var PS = window.PS;
      ok(!!PS, 'PS runtime loaded');
      ok(document.title.indexOf('拓麻像素工坊') >= 0, ' Tama title');
      ok(document.querySelector('.brand-text strong').textContent === '拓麻像素工坊——PS', 'brand');
      ok(PS.DEFAULT_PALETTE_ID === 'tama', 'default palette tama');
      ok(PS.getCurrentDoc().frames.every(function (f) { return f.every(function (v) { return v === 0; }); }), 'classic canvas starts blank');
      ok((document.getElementById('itemName') || {}).value === '', 'item name starts empty');
      ok(!PS.VdpDesigner._state().loaded, 'designer starts without default template');
      ok(document.getElementById('designerWorkspace').hidden === false && document.getElementById('classicWorkspace').hidden === true, 'self-made character workspace selected by default');
      ok(document.querySelectorAll('.ws-btn')[0].dataset.ws === 'designer' && document.querySelectorAll('.ws-btn')[0].classList.contains('active'), 'top tabs swapped with designer first');
      ok(document.body.innerText.indexOf('\u5c71\u6d77\u7ecf') < 0, 'no legacy copy in visible UI');
      ok(PS.CLASSIC_TEMPLATES && Object.keys(PS.CLASSIC_TEMPLATES).length === 5, '5 classic template shells for ROM');
      Object.keys(PS.CLASSIC_TEMPLATES).forEach(function (k) {
        var t = PS.CLASSIC_TEMPLATES[k];
        ok(!t.base64 && t.bytes().length === 0, 'no built-in classic art: ' + k);
      });
      ok(PS.VDP_TEMPLATES.length === 0, 'no built-in vdp templates at startup');
      ok(PS.VDP_TEMPLATE_BASES && PS.VDP_TEMPLATE_BASES.length === 2, '2 blank vdp skeletons for ROM');
      PS.VDP_TEMPLATE_BASES.forEach(function (base) {
        var pa = PS.VdpFormat.parse(base.bytes());
        var da = PS.VdpRle.decode(pa.record);
        var aa = PS.VdpArchive.parseArchive(da.blob);
        ok(pa.ok && pa.checksumOk && aa.summary.countsMatch, 'blank skeleton valid: ' + base.id);
        ok(aa.summary.mappedNonEmpty === (base.id === 'dressedTemplate' ? 44 : 37), 'blank skeleton slots: ' + base.id);
      });
      document.querySelector('.ws-btn[data-ws="classic"]').click();
      ok(document.getElementById('classicWorkspace').hidden === false, 'classic workspace visible');
      ok(PS.getCurrentDoc().frames.every(function (f) { return f.every(function (v) { return v === 0; }); }), 'classic canvas blank on switch');
      var cgrid = document.querySelector('#canvasWrap .canvas-grid');
      ok(!!cgrid && parseFloat(cgrid.style.width) > 0 && parseFloat(cgrid.style.height) > 0 && cgrid.style.display !== 'none', 'classic wallpaper grid visible after switch');
      ok((document.getElementById('itemName') || {}).value === '', 'item name empty on switch');
      document.querySelector('.ws-btn[data-ws="designer"]').click();
      ok(document.getElementById('designerWorkspace').hidden === false, 'designer workspace visible');
      ok(!PS.VdpDesigner._state().loaded, 'designer stays blank until ROM import');
      ok(document.getElementById('dsTplSwitch').hidden === true, 'template switch hidden without ROM');
      ok(!PS.VdpDesigner.loadDefaultTemplate(), 'no built-in template can be loaded');
      ok(!PS.VdpDesigner._state().loaded, 'designer still blank without ROM');
      ok(PS.BuiltinCharacterData && PS.BuiltinCharacterData.CHARACTERS.length === 0, 'no built-in legacy characters');
      ok(document.querySelectorAll('#dsAnimBuiltinGrid .ds-anim-char').length === 0, 'character grid empty without ROM');
      ok(document.getElementById('dsAnimEmpty') && !document.getElementById('dsAnimEmpty').hidden, 'animation preview placeholder shown without ROM');
      ok(document.querySelectorAll('#dsTplSwitch .ds-tpl-btn').length === 1, 'single character template button ready for ROM');
      var Anim = PS.VdpCharacterAnim;
      var mkAcc = function (w, h, tag) {
        var px = new Uint8Array(w * h); px[0] = 1;
        return { w: w, h: h, pixels: px, pal565: [0, 0x001f], _tag: tag };
      };
      var acc4 = [mkAcc(30, 20, 's1'), mkAcc(30, 20, 's2'), mkAcc(30, 20, 's3'), mkAcc(44, 30, 'big')];
      var accTestAnim = {
        id: 'acc-test', label: 'fixed-frame-test',
        steps: [
          [0x00, 0, 0x40, 0x32], [0x05, 0, 0x40, 0x32],
          [0x06, 0, 0x40, 0x32], [0x09, 0, 0x40, 0x32],
          [0x0a, 0, 0x40, 0x32], [0x0b, 0, 0x40, 0x32],
          [0x0c, 0, 0x40, 0x32], [0x0d, 0, 0x62, 0x36],
          [0x0e, 0, 0x62, 0x36],
        ],
      };
      var accExpect = [0, 0, 1, 1, 0, -1, 2, 3, 3];
      var accMapOk = true, accBigOk = true;
      for (var ai = 0; ai < accExpect.length; ai++) {
        var ar = Anim.composeFrame({
          animation: accTestAnim, step: ai, blocks: [], builtinId: 10,
          accessoryBlocks: acc4,
        });
        var gotIdx = ar.accessoryBlock ? acc4.indexOf(ar.accessoryBlock) : -1;
        if (gotIdx !== accExpect[ai]) accMapOk = false;
        if (accExpect[ai] === 3 && !ar.accessoryBigBlock) accBigOk = false;
      }
      ok(accMapOk, 'accessory fixed frame mapping follows character frame (0x2537090)');
      ok(accBigOk, 'accessory big 44x30 block used on character frames 13/14');
      // 性别设置：角色块 +0x06（0=男 / 1=女）
      var genderSel = document.getElementById('dsGender');
      ok(!!genderSel && genderSel.options.length === 2 && genderSel.options[0].value === '0' && genderSel.options[1].value === '1', 'gender selector 男/女 present');
      ok(typeof PS.VdpDesigner.setGender === 'function' && typeof PS.VdpDesigner.parseCharGender === 'function' && typeof PS.VdpDesigner.applyGenderToBlob === 'function', 'gender helpers exposed');
      var gBlob = new Uint8Array(0x1c + 3 * 0x180 + 8);
      var gArch = { header: { charCount: 3 } };
      gBlob[0x1c + 0x06] = 1;
      ok(PS.VdpDesigner.parseCharGender(gBlob, gArch) === 1, 'parseCharGender reads first char block +0x06');
      gBlob[0x1c + 0x06] = 0;
      ok(PS.VdpDesigner.parseCharGender(gBlob, gArch) === 0, 'parseCharGender reads male 0');
      var st = PS.VdpDesigner._state();
      st.loaded = true; st.itemMode = false; st.archive = gArch; st.blob = gBlob;
      st.gender = 1; st.genderDirty = true;
      PS.VdpDesigner.applyGenderToBlob(gBlob);
      ok(gBlob[0x1c + 0x06] === 1 && gBlob[0x1c + 0x180 + 0x06] === 1 && gBlob[0x1c + 2 * 0x180 + 0x06] === 1, 'applyGenderToBlob writes +0x06 on all char blocks');
      st.genderDirty = false;
      gBlob[0x1c + 0x06] = 0;
      PS.VdpDesigner.applyGenderToBlob(gBlob);
      ok(gBlob[0x1c + 0x06] === 0, 'applyGenderToBlob no-op when not dirty');
      // 指定变身往返：写回 +0x2A=1（零食）后导回应解析为 snack 而非回退 food
      ok(typeof PS.VdpDesigner.parseCharTransform === 'function', 'parseCharTransform exposed');
      gBlob[0x1c + 0x2a] = 1; gBlob[0x1c + 0x2b] = 0;
      ok(PS.VdpDesigner.parseCharTransform(gBlob, gArch) === 'snack', 'parseCharTransform reads +0x2A=1 as snack');
      gBlob[0x1c + 0x2a] = 0;
      ok(PS.VdpDesigner.parseCharTransform(gBlob, gArch) === 'food', 'parseCharTransform reads +0x2A=0 as food');
      // 完整往返：零食记录 → applyTransformToBlob 写回 +0x2A=1 → parseCharTransform 读回 snack
      var rtBlob = new Uint8Array(0x1c + 3 * 0x180 + 0x600);
      var rtArch = { header: { charCount: 3 }, categories: [{ index: 5, records: [{ bodyOffset: 0x500 }] }] };
      rtBlob[0x500 + 0x4e] = 0x81; rtBlob[0x500 + 0x4f] = 0x01; rtBlob[0x500 + 0x51] = 0x02;
      rtBlob[0x500 + 0x5a] = 0x3f; rtBlob[0x500 + 0x5b] = 0x80;
      st.archive = rtArch; st.blob = rtBlob;
      st.transformTrigger = 'snack'; st.transformDirty = true;
      PS.VdpDesigner.applyTransformToBlob(rtBlob);
      ok(rtBlob[0x1c + 0x2a] === 1 && PS.VdpDesigner.parseCharTransform(rtBlob, rtArch) === 'snack', 'snack transform round-trips (export->reimport keeps snack)');
      // 导回后 transformDirty=false：导出时 applyTransformToBlob 跳过，但 blob 原字节 +0x2A=1 原样保留
      st.transformDirty = false;
      var reBlob = new Uint8Array(rtBlob);
      PS.VdpDesigner.applyTransformToBlob(reBlob);
      ok(reBlob[0x1c + 0x2a] === 1 && PS.VdpDesigner.parseCharTransform(reBlob, rtArch) === 'snack', 'dirty=false export keeps existing +0x2A (no revert to food)');
      // 内部编号自动生成：idn_O + 时间戳前 6 位 + _01，无需用户填写
      ok(PS.VdpDesigner.composeSelfId('123') === 'idn_O000123_01' && PS.VdpDesigner.composeSelfId('123456') === 'idn_O123456_01' && PS.VdpDesigner.composeSelfId('123456').length === 14, 'composeSelfId pads 6 digits into 14-char id');
      ok(PS.VdpDesigner.parseSelfIdDigits('idn_O123456_01') === '123456' && PS.VdpDesigner.parseSelfIdDigits('idn_od02020_01') === '' && PS.VdpDesigner.parseSelfIdDigits('idn_O12345_01') === '', 'parseSelfIdDigits matches only idn_O######_01');
      ok(typeof PS.VdpDesigner.nextSelfIdDigits === 'function' && typeof PS.VdpDesigner.makeSelfId === 'function', 'auto id helpers exposed');
      var sd1 = PS.VdpDesigner.nextSelfIdDigits(), sd2 = PS.VdpDesigner.nextSelfIdDigits();
      ok(/^\\d{6}$/.test(sd1) && /^\\d{6}$/.test(sd2) && sd1 !== sd2, 'auto id digits are 6 digits and differ each call');
      ok(/^idn_O\\d{6}_01$/.test(PS.VdpDesigner.makeSelfId()), 'makeSelfId builds idn_O######_01');
      ok(!!document.getElementById('dsId') && document.getElementById('dsIdLabel').hidden === true && !document.getElementById('dsIdComposite') && !document.getElementById('dsIdValue') && !document.getElementById('dsIdNum'), 'internal id UI hidden in persona mode');
      // 选中人物素材块 → 对应的动画预览帧号（角色帧 0..12 / 成人立绘 13..14 / 服装按部件映射）
      ok(typeof PS.VdpDesigner.frameForCharacterBlock === 'function', 'frameForCharacterBlock exposed');
      var cb = PS.VdpDesigner.frameForCharacterBlock;
      ok(cb({ _group: 'character', _slotIndex: 0, _short: '角色帧01' }) === 0 &&
        cb({ _group: 'character', _slotIndex: 8, _short: '角色帧09' }) === 8 &&
        cb({ _group: 'character', _slotIndex: 13, _short: '成人立绘1' }) === 13 &&
        cb({ _group: 'character', _slotIndex: 14, _short: '成人立绘2' }) === 14, 'character frame blocks map to frame numbers');
      ok(cb({ _group: 'character', _slotIndex: 15, _short: '服装A1' }) === 0 &&
        cb({ _group: 'character', _slotIndex: 19, _short: '服装A5' }) === 9 &&
        cb({ _group: 'character', _slotIndex: 20, _short: '服装B1' }) === 13 &&
        cb({ _group: 'character', _slotIndex: 21, _short: '服装B2' }) === 14, 'clothes blocks map to a matching frame');
      ok(cb({ _group: 'character', _slotIndex: null, _short: '服装B2' }) === 14 &&
        cb({ _group: 'character', _slotIndex: null, _short: '角色帧03' }) === 2, 'legacy blocks fall back to labels');
      ok(cb({ _group: 'food', _slotIndex: 0, _short: '食物帧01' }) === null &&
        cb({ _group: 'character', _slotIndex: 15, _short: '角色2服A1' }) === null, 'non character blocks are not pinned');
      ok(PS.VdpDesigner._state().anim.pinnedFrame === null, 'anim pinnedFrame defaults to null');
      // 下载图标（前导记录 extra#1 的 24×24 图标）：载入 / 占位物化 / 写回 / 校验和 / 无前导区
      ok(document.querySelector('.ds-left .vdp-panel-head h2').textContent.indexOf('9 项') >= 0, 'persona panel title says 9 items');
      var baseBytes = PS.VDP_TEMPLATE_BASES[0].bytes();
      PS.VdpDesigner.loadBytes(baseBytes, 'bare.jpg', { template: 'bare', templateId: 'bare' });
      var dst = PS.VdpDesigner._state();
      var dlCat = dst.cats.filter(function (c) { return c.key === 'downloadIcon'; })[0];
      ok(!!dlCat && dlCat.label === '下载图标' && dlCat.blocks.length === 1, 'downloadIcon category present with placeholder block');
      var dlBlock = dlCat && dlCat.blocks[0];
      ok(!!dlBlock && dlBlock.w === 24 && dlBlock.h === 24 && dlBlock.c === 11 &&
        dlBlock._placeholder === true && dlBlock.offset === 19674, 'skeleton reserved 316-byte slot exposed as blank 24x24 (max 11 colors)');
      ok(dst.blocks.filter(function (b) { return b._group === 'downloadIcon'; }).length === 1, 'download icon block included in state blocks');
      ok(!!PS.VdpDesigner._packGateError(), 'pack gate still requires accessory edit before any edit');
      var uneditedBlob = PS.VdpDesigner._buildEditedBlob();
      var uneditedArch = PS.VdpArchive.parseArchive(uneditedBlob);
      var uneditedEntry = uneditedArch.extraRecords[1].entries[2];
      ok(uneditedEntry && uneditedEntry.width === 2 && uneditedEntry.height === 2 && uneditedEntry.empty === true, 'unedited placeholder stays 2x2 empty on export');
      dlBlock.pal565[1] = 0xf800;
      dlBlock.pixels[0] = 1; dlBlock.pixels[1] = 1; dlBlock.pixels[24] = 1;
      dlBlock.edited = true; dlBlock.paletteEdited = true;
      ok(PS.VdpDesigner._packGateError() === null, 'editing download icon alone satisfies pack gate');
      var editedBlob = PS.VdpDesigner._buildEditedBlob();
      var editedArch = PS.VdpArchive.parseArchive(editedBlob);
      var editedEntry = editedArch.extraRecords[1].entries[2];
      ok(editedEntry && editedEntry.width === 24 && editedEntry.height === 24 && editedEntry.colors === 2 &&
        editedEntry.sz === 316 && editedEntry.offset === 19674, 'edited placeholder materializes 24x24 icon in place');
      var editedPalOff = editedEntry.offset + 8;
      var editedPixOff = editedPalOff + 2 * editedEntry.colors;
      ok((editedBlob[editedPixOff] & 0x0f) === 1 && (editedBlob[editedPixOff] >> 4) === 1 &&
        ((editedBlob[editedPalOff + 2] << 8) | editedBlob[editedPalOff + 3]) === 0xf800, 'download icon pixels and palette written back');
      ok(editedBlob.length === uneditedBlob.length, 'download icon writeback preserves blob length');
      var u16be = function (a, o) { return (a[o] << 8) | a[o + 1]; };
      var u32be = function (a, o) { return ((a[o] << 24) | (a[o + 1] << 16) | (a[o + 2] << 8) | a[o + 3]) >>> 0; };
      var extraChecksumsOk = function (arch, blob) {
        var list = arch.extraRecords || [];
        for (var ri = 0; ri < list.length; ri++) {
          var r = list[ri];
          var len = u32be(blob, r.bodyOffset + 0x48);
          if (len < 0x102 || r.bodyOffset + len > blob.length) return false;
          var sum = 0;
          for (var i = r.bodyOffset; i < r.bodyOffset + len - 2; i++) sum = (sum + blob[i]) & 0xffff;
          if (u16be(blob, r.bodyOffset + len - 2) !== sum) return false;
        }
        return true;
      };
      ok(extraChecksumsOk(editedArch, editedBlob), 'extra record checksum recomputed after download icon write');
      var repackVdp = function (origBytes, newBlob) {
        var pa = PS.VdpFormat.parse(origBytes);
        var da = PS.VdpRle.decode(pa.record);
        var script = PS.VdpRle.encode(newBlob, da.variant);
        var headLen = da.scriptOffset;
        var total = headLen + script.length + 2;
        if (total > 0x8000) throw new Error('repack too large');
        var rec = new Uint8Array(total);
        rec.set(pa.record.subarray(0, headLen), 0);
        rec.set(script, headLen);
        var oldMeta = (pa.record[0x32] << 8) | pa.record[0x33];
        if (oldMeta === pa.record.length) { rec[0x32] = (total >> 8) & 255; rec[0x33] = total & 255; }
        rec[0x48] = (total >>> 24) & 255; rec[0x49] = (total >>> 16) & 255;
        rec[0x4a] = (total >>> 8) & 255; rec[0x4b] = total & 255;
        var sum = 0;
        for (var i = 0; i < total - 2; i++) sum = (sum + rec[i]) & 0xffff;
        rec[total - 2] = (sum >> 8) & 255; rec[total - 1] = sum & 255;
        var out = new Uint8Array(pa.jpeg.length + total);
        out.set(pa.jpeg, 0); out.set(rec, pa.jpeg.length);
        return out;
      };
      var withIconBytes = repackVdp(baseBytes, editedBlob);
      PS.VdpDesigner.loadBytes(withIconBytes, 'with-icon.jpg', {});
      var dst2 = PS.VdpDesigner._state();
      var dl2 = dst2.blocks.filter(function (b) { return b._group === 'downloadIcon'; })[0];
      ok(!!dl2 && dl2.w === 24 && dl2.h === 24 && dl2.c === 2 && !dl2._placeholder, 'existing 24x24 extra icon loads as editable block with native colors');
      ok(!!dl2 && dl2.pixels[0] === 1 && dl2.pixels[1] === 1 && dl2.pixels[24] === 1 && dl2.pal565[1] === 0xf800, 'existing icon pixels/palette decoded');
      if (dl2) {
        dl2.pixels[2] = 1; dl2.pal565[1] = 0x07e0; dl2.edited = true; dl2.paletteEdited = true;
        var blob2 = PS.VdpDesigner._buildEditedBlob();
        var arch2 = PS.VdpArchive.parseArchive(blob2);
        var e2 = arch2.extraRecords[1].entries[2];
        ok(!!e2 && e2.width === 24 && e2.height === 24 && e2.offset === 19674 && e2.sz === 316, 'existing download icon edited in place');
        var p2 = e2.offset + 8 + 2 * e2.colors;
        ok((blob2[p2 + 1] & 0x0f) === 1, 'existing download icon changed pixel written back');
        ok(extraChecksumsOk(arch2, blob2) && blob2.length === dst2.blob.length, 'existing download icon writeback keeps length and checksum');
      }
      // 无前导区旧卡：downloadIcon 分类显示缺失提示，不抛错
      var baseParse = PS.VdpFormat.parse(baseBytes);
      var baseDec = PS.VdpRle.decode(baseParse.record);
      var baseBlob = baseDec.blob;
      var baseArch = PS.VdpArchive.parseArchive(baseBlob);
      var chainBaseOff = 0x1000 + baseArch.header.offset16;
      var chainStartOff = chainBaseOff + baseArch.header.offset12;
      var noExtraBlob = new Uint8Array(baseBlob.length - (chainStartOff - chainBaseOff));
      noExtraBlob.set(baseBlob.subarray(0, chainBaseOff), 0);
      noExtraBlob.set(baseBlob.subarray(chainStartOff), chainBaseOff);
      noExtraBlob[0x12] = 0; noExtraBlob[0x13] = 0; noExtraBlob[0x14] = 0; noExtraBlob[0x15] = 0;
      var noExtraBytes = repackVdp(baseBytes, noExtraBlob);
      try {
        PS.VdpDesigner.loadBytes(noExtraBytes, 'no-extra.jpg', {});
        var dst3 = PS.VdpDesigner._state();
        var c3 = dst3.cats.filter(function (c) { return c.key === 'downloadIcon'; })[0];
        ok(!!c3 && c3.blocks.length === 0 && c3.missing.indexOf('没有') >= 0, 'card without extra region shows download icon missing note');
      } catch (eNoExtra) {
        ok(false, 'card without extra region loads: ' + (eNoExtra && eNoExtra.message));
      }
      // ===== 玩具动画帧 / 四类新建记录 / 逐玩具指定变身 / 草稿恢复 =====
      PS.VdpDesigner.loadBytes(baseBytes, 'bare.jpg', { template: 'bare', templateId: 'bare' });
      var st = PS.VdpDesigner._state();
      var toyCat0 = st.cats.filter(function (c) { return c.key === 'toy'; })[0];
      ok(!!toyCat0 && toyCat0.label === '玩具' && toyCat0.blocks.length === 0, 'toy category present; skeleton placeholder record has no editable frames');
      ['food', 'snack', 'toy', 'accessory', 'wall'].forEach(function (k) {
        var addBtn = document.querySelector('.ds-cat[data-item="' + k + '"] .ds-add-btn');
        ok(!!addBtn, 'add-record button rendered for ' + k);
      });
      ok(!document.querySelector('.ds-cat[data-item="button"] .ds-add-btn'),
        'button category has no add-record button');
      // 通过 UI 按钮新增食物
      document.querySelector('.ds-cat[data-item="food"] .ds-add-btn').click();
      ok(st.addedRecords.length === 1 && st.addedRecords[0].category === 4, 'clicking food add button creates added record');
      var fblocks = st.blocks.filter(function (b) { return b._group === 'food' && b._virtualNew; });
      ok(fblocks.length === 3 && fblocks.every(function (b) {
        return b.w === 24 && b.h === 24 && b.offset === -1 && b.c === 16 && b._slot.record >= 1000;
      }), 'new food record has 3 virtual 24x24 frames');
      fblocks[0].pixels[0] = 1; fblocks[0].pal565[1] = 0xf800; fblocks[0].edited = true; fblocks[0].paletteEdited = true;
      var fdesc = st.addedRecords[0];
      ok(st.recordAttrKey === 'added:' + fdesc.key, 'new record virtual attrs selected in record panel');
      var recName = document.getElementById('dsRecName');
      recName.value = 'HOTFOOD'; recName.dispatchEvent(new Event('change', { bubbles: true }));
      ok(fdesc.name === 'HOTFOOD', 'editing record name syncs added descriptor');
      var recPrice = document.getElementById('dsRecPrice');
      recPrice.value = '123'; recPrice.dispatchEvent(new Event('change', { bubbles: true }));
      ok(fdesc.price === 123, 'editing record price syncs added descriptor');
      // 其余三类新增
      var snackDesc = PS.VdpDesigner.addNewRecord(5);
      var accDesc = PS.VdpDesigner.addNewRecord(8);
      var toy1 = PS.VdpDesigner.addNewRecord(6);
      var toy2 = PS.VdpDesigner.addNewRecord(6);
      ok(!!snackDesc && snackDesc.category === 5 && snackDesc.frames.length === 3 &&
        !!accDesc && accDesc.category === 8 && accDesc.frames.length === 4 &&
        !!toy1 && toy1.category === 6 && toy1.frames.length === 1 &&
        !!toy2 && toy2.category === 6 && toy2.frames.length === 1, 'addNewRecord creates snack/accessory/toy records with template frame counts');
      ok(new Set(st.addedRecords.map(function (d) { return d.id; })).size === st.addedRecords.length &&
        st.addedRecords.every(function (d) { return d.id > 0 && d.id <= 0xffff; }), 'new record IDs are nonzero and unique');
      ok(toy1.id !== toy2.id, 'two new toy records get distinct IDs');
      var toy2Blocks = st.blocks.filter(function (b) { return b._group === 'toy' && b._addedKey === toy2.key; });
      ok(toy2Blocks.length === 1 && toy2Blocks[0].w === 32 && toy2Blocks[0].h === 30, 'new toy record has one 32x30 editable frame');
      var toy2Block = toy2Blocks[0];
      toy2Block.pixels[0] = 1; toy2Block.pal565[1] = 0x001f; toy2Block.edited = true; toy2Block.paletteEdited = true;
      var accBlock = st.blocks.filter(function (b) { return b._group === 'accessory' && b._virtualNew; })[0];
      accBlock.pixels[0] = 1; accBlock.pal565[1] = 0x07e0; accBlock.edited = true; accBlock.paletteEdited = true;
      // 每条玩具记录独立指定变身
      var toyBtns = document.querySelectorAll('.ds-cat[data-item="toy"] .ds-transform-btn');
      ok(toyBtns.length === 2, 'two toy records render two independent transform buttons');
      ok(Number(toyBtns[1].dataset.recordId) === toy2.id && Number(toyBtns[0].dataset.recordId) === toy1.id, 'toy transform buttons carry record IDs');
      toyBtns[1].click();
      ok(st.transformTrigger === 'toy' && st.transformTargetId === toy2.id && st.transformDirty, 'clicking a toy transform button sets toy target + dirty');
      ok(toyBtns[1].classList.contains('active') && !toyBtns[0].classList.contains('active'), 'only chosen toy transform button is active');
      PS.VdpDesigner.selectBlock(toy2Block.i);
      var toyName = document.getElementById('dsRecName');
      toyName.value = 'TOYTWO'; toyName.dispatchEvent(new Event('change', { bubbles: true }));
      ok(toy2.name === 'TOYTWO', 'toy virtual record name edit syncs descriptor');
      // 同步物化并检查记录链
      var blob = PS.VdpDesigner._buildEditedBlob();
      var arch = PS.VdpArchive.parseArchive(blob);
      ok(!!arch && arch.summary.countsMatch, 'materialized archive countsMatch');
      var counts = {};
      arch.categories.forEach(function (c) { counts[c.index] = c.records.length; });
      ok(counts[4] === 2 && counts[5] === 2 && counts[6] === 3 && counts[8] === 2,
        'new records inserted into chain (cat4/5/6/8 = 2/2/3/2)');
      var attrs = PS.VdpRecordAttrs.parseArchive(blob, arch);
      ok(attrs.every(function (r) { return r.checksumOk; }), 'all chain records checksums valid after insertion');
      var newF = attrs.filter(function (r) { return r.category === 4 && r.recordIndex === 1; })[0];
      ok(!!newF && newF.name === 'HOTFOOD' && newF.price === 123 && newF.nameEditable, 'new food record attrs persisted');
      var toyRecs = arch.categories.filter(function (c) { return c.index === 6; })[0].records;
      var t2rec = toyRecs[2], t2b = t2rec.bodyOffset;
      var t2route = [blob[t2b + 0x4e], blob[t2b + 0x4f], blob[t2b + 0x51]].join(',');
      var t2id = (blob[t2b + 0x5a] << 8) | blob[t2b + 0x5b];
      ok(t2route === '129,4,1' && t2id === toy2.id, 'new toy record keeps route 81 04 01 and its unique ID');
      ok(t2rec.entries.length === 1 && t2rec.entries[0].width === 32 && t2rec.entries[0].height === 30 &&
        t2rec.entries[0].colors === 2, 'new toy record writes 32x30 frame with used colors');
      var t2attr = attrs.filter(function (r) { return r.category === 6 && r.recordIndex === 2; })[0];
      ok(!!t2attr && t2attr.name === 'TOYTWO' && t2attr.checksumOk, 'new toy record attrs persisted');
      var accRecs = arch.categories.filter(function (c) { return c.index === 8; })[0].records;
      var newAcc = accRecs[1];
      ok(!!newAcc && newAcc.entries.length === 4 &&
        newAcc.entries[0].width === 30 && newAcc.entries[0].height === 20 &&
        newAcc.entries[3].width === 44 && newAcc.entries[3].height === 30, 'new accessory record has 3 small + 1 big slots');
      ok(blob[0x1c + 0x2a] === 2 && blob[0x1c + 0x2b] === 0 &&
        (blob[0x1c + 0x2c] | (blob[0x1c + 0x2d] << 8)) === toy2.id, 'toy transform written to char block +0x2A=2 and +0x2C=target ID');
      ok(PS.VdpDesigner.parseCharTransform(blob, arch) === 'toy' &&
        PS.VdpDesigner.parseCharTransformTarget(blob, arch).id === toy2.id, 'parseCharTransform reads toy target back');
      // 草稿保存/恢复保留新增记录、虚拟属性和玩具变身目标
      var snap = PS.VdpDesigner.serializeStash();
      PS.VdpDesigner.addNewRecord(4);
      ok(st.addedRecords.length === 6, 'extra record added after stash snapshot');
      var restored = PS.VdpDesigner.restoreStash(snap);
      ok(restored && st.addedRecords.length === 5, 'restoreStash restores added records');
      ok(st.transformTrigger === 'toy' && st.transformTargetId === toy2.id, 'restoreStash restores toy transform target');
      var rtoy = st.blocks.filter(function (b) { return b._group === 'toy' && b._addedKey === toy2.key; })[0];
      ok(!!rtoy && rtoy.pixels[0] === 1 && rtoy.pal565[1] === 0x001f && rtoy.edited, 'restoreStash restores virtual toy pixels/palette');
      var rfood = st.addedRecords.filter(function (d) { return d.category === 4; })[0];
      ok(!!rfood && rfood.name === 'HOTFOOD' && rfood.price === 123, 'restoreStash restores added record attrs');
      // 封包后再解析 + 重新载入
      var exportedBytes2 = repackVdp(baseBytes, PS.VdpDesigner._buildEditedBlob());
      var paf = PS.VdpFormat.parse(exportedBytes2);
      ok(paf.ok && paf.checksumOk, 'new records repack to valid VDP JPG bytes');
      PS.VdpDesigner.loadBytes(exportedBytes2, 'with-new-records.jpg', {});
      var stReload = PS.VdpDesigner._state();
      ok(stReload.addedRecords.length === 0, 'reloaded exported card materializes added records as ordinary chain records');
      var reloadTf = PS.VdpDesigner.parseCharTransformTarget(stReload.blob, stReload.archive);
      ok(reloadTf.kind === 'toy' && reloadTf.id === toy2.id, 'reloaded card parses toy transform ID');
      var reloadToyBtns = document.querySelectorAll('.ds-cat[data-item="toy"] .ds-transform-btn');
      var activeToyBtns = document.querySelectorAll('.ds-cat[data-item="toy"] .ds-transform-btn.active');
      ok(reloadToyBtns.length === 2 && activeToyBtns.length === 1 && Number(activeToyBtns[0].dataset.recordId) === toy2.id,
        'reloaded card shows two toy records with the specified one active');
      var reloadToy2Blocks = stReload.blocks.filter(function (b) { return b._group === 'toy'; });
      ok(reloadToy2Blocks.length === 2 && reloadToy2Blocks.every(function (b) { return b.w === 32 && b.h === 30; }),
        'reloaded card exposes all toy animation frames at native size');

      // ===== 食物/零食逐记录指定变身 / 虚拟新增目标 / 草稿恢复 / 回显 =====
      PS.VdpDesigner.loadBytes(baseBytes, 'bare.jpg', { template: 'bare', templateId: 'bare' });
      var stTF = PS.VdpDesigner._state();
      ok(!document.querySelector('.ds-cat[data-item="food"] .ds-cat-head .ds-transform-btn') &&
        !document.querySelector('.ds-cat[data-item="snack"] .ds-cat-head .ds-transform-btn') &&
        !document.querySelector('.ds-cat[data-item="toy"] .ds-cat-head .ds-transform-btn'),
        'category heads no longer carry transform buttons');
      var nf = PS.VdpDesigner.addNewRecord(4);
      var ns = PS.VdpDesigner.addNewRecord(5);
      ok(!!nf && !!ns && stTF.addedRecords.length === 2, 'added virtual food and snack records for transform test');
      var tfFoodBtns = document.querySelectorAll('.ds-cat[data-item="food"] .ds-rec-head .ds-transform-btn');
      var tfSnackBtns = document.querySelectorAll('.ds-cat[data-item="snack"] .ds-rec-head .ds-transform-btn');
      ok(tfFoodBtns.length === 2 && tfSnackBtns.length === 2, 'each food/snack record (existing + new) renders its own transform button');
      ok(Array.prototype.every.call(tfFoodBtns, function (b) { return b.dataset.trigger === 'food' && Number(b.dataset.recordId) > 0; }) &&
        Array.prototype.every.call(tfSnackBtns, function (b) { return b.dataset.trigger === 'snack' && Number(b.dataset.recordId) > 0; }),
        'food/snack transform buttons carry trigger kind and record ID');
      var tfNfBtn = Array.prototype.filter.call(tfFoodBtns, function (b) { return Number(b.dataset.recordId) === nf.id; })[0];
      var tfNsBtn = Array.prototype.filter.call(tfSnackBtns, function (b) { return Number(b.dataset.recordId) === ns.id; })[0];
      ok(!!tfNfBtn && !!tfNsBtn, 'new food/snack record buttons expose virtual record IDs');
      tfNfBtn.click();
      ok(stTF.transformTrigger === 'food' && stTF.transformTargetId === nf.id && stTF.transformDirty,
        'clicking virtual food button sets food target ID + dirty');
      ok(tfNfBtn.classList.contains('active') && !tfNsBtn.classList.contains('active') &&
        document.querySelectorAll('#dsCats .ds-transform-btn.active').length === 1,
        'only chosen food transform button is active');
      var tfFoodBlob = new Uint8Array(stTF.blob);
      PS.VdpDesigner.applyTransformToBlob(tfFoodBlob);
      ok(tfFoodBlob[0x1c + 0x2a] === 0 && tfFoodBlob[0x1c + 0x2b] === 0 &&
        (tfFoodBlob[0x1c + 0x2c] | (tfFoodBlob[0x1c + 0x2d] << 8)) === nf.id,
        'virtual food target writes +0x2A=0 and +0x2C=food ID');
      var tfFp = PS.VdpDesigner.parseCharTransformTarget(tfFoodBlob, stTF.archive);
      ok(tfFp.kind === 'food' && tfFp.id === nf.id, 'parseCharTransformTarget reads virtual food target ID');
      tfNsBtn.click();
      ok(stTF.transformTrigger === 'snack' && stTF.transformTargetId === ns.id && stTF.transformDirty,
        'clicking virtual snack button sets snack target ID + dirty');
      ok(tfNsBtn.classList.contains('active') && !tfNfBtn.classList.contains('active') &&
        document.querySelectorAll('#dsCats .ds-transform-btn.active').length === 1,
        'switching to snack greys out the food button');
      var tfSnackBlob = new Uint8Array(stTF.blob);
      PS.VdpDesigner.applyTransformToBlob(tfSnackBlob);
      ok(tfSnackBlob[0x1c + 0x2a] === 1 && tfSnackBlob[0x1c + 0x2b] === 0 &&
        (tfSnackBlob[0x1c + 0x2c] | (tfSnackBlob[0x1c + 0x2d] << 8)) === ns.id,
        'virtual snack target writes +0x2A=1 and +0x2C=snack ID');
      var tfSp = PS.VdpDesigner.parseCharTransformTarget(tfSnackBlob, stTF.archive);
      ok(tfSp.kind === 'snack' && tfSp.id === ns.id, 'parseCharTransformTarget reads virtual snack target ID');
      // 草稿保存/恢复：虚拟新增零食变身目标在重建后正确回显
      var tfStash = PS.VdpDesigner.serializeStash();
      ok(!!tfStash && tfStash.transformTrigger === 'snack' && tfStash.transformTargetId === ns.id,
        'stash stores snack transform target ID');
      PS.VdpDesigner.addNewRecord(4);
      ok(PS.VdpDesigner.restoreStash(tfStash), 'restoreStash restores snack virtual snapshot');
      ok(stTF.transformTrigger === 'snack' && stTF.transformTargetId === ns.id && stTF.addedRecords.length === 2,
        'restoreStash restores snack virtual target with added records');
      var tfRestoredActive = document.querySelectorAll('.ds-cat[data-item="snack"] .ds-rec-head .ds-transform-btn.active');
      ok(tfRestoredActive.length === 1 && Number(tfRestoredActive[0].dataset.recordId) === ns.id,
        'restored virtual snack target is highlighted');
      // 导出→重新载入：按角色块类型与记录 ID 回显并高亮
      var tfExportBytes = repackVdp(baseBytes, PS.VdpDesigner._buildEditedBlob());
      var tfParsed = PS.VdpFormat.parse(tfExportBytes);
      ok(tfParsed.ok && tfParsed.checksumOk, 'snack-target card with new records repacks valid');
      PS.VdpDesigner.loadBytes(tfExportBytes, 'snack-echo.jpg', {});
      var tfEcho = PS.VdpDesigner._state();
      ok(tfEcho.transformTrigger === 'snack' && tfEcho.transformTargetId === ns.id,
        'loadBytes restores snack target ID from char block');
      var tfEchoSnackBtns = document.querySelectorAll('.ds-cat[data-item="snack"] .ds-rec-head .ds-transform-btn');
      var tfEchoSnackActive = document.querySelectorAll('.ds-cat[data-item="snack"] .ds-rec-head .ds-transform-btn.active');
      ok(tfEchoSnackBtns.length === 2 && tfEchoSnackActive.length === 1 &&
        Number(tfEchoSnackActive[0].dataset.recordId) === ns.id,
        'reloaded card highlights the specified snack record');
      ok(document.querySelectorAll('#dsCats .ds-transform-btn.active').length === 1,
        'only the specified record button is active after reload');
      var tfEchoFoodBtn = document.querySelector('.ds-cat[data-item="food"] .ds-rec-head .ds-transform-btn[data-record-id="' + nf.id + '"]');
      ok(!!tfEchoFoodBtn, 'reloaded card exposes food record button for same ID');
      tfEchoFoodBtn.click();
      ok(tfEcho.transformTrigger === 'food' && tfEcho.transformTargetId === nf.id,
        'reloaded card food button switches target to food record');
      var tfFoodBlobE = new Uint8Array(tfEcho.blob);
      PS.VdpDesigner.applyTransformToBlob(tfFoodBlobE);
      ok(tfFoodBlobE[0x1c + 0x2a] === 0 && tfFoodBlobE[0x1c + 0x2b] === 0 &&
        (tfFoodBlobE[0x1c + 0x2c] | (tfFoodBlobE[0x1c + 0x2d] << 8)) === nf.id,
        'switched food target writes +0x2A=0 and +0x2C=food ID');

      // ===== 新增记录删除（删除按钮位于指定变身之前） =====
      PS.VdpDesigner.loadBytes(baseBytes, 'bare.jpg', { template: 'bare', templateId: 'bare' });
      var stDel = PS.VdpDesigner._state();
      var dFood1 = PS.VdpDesigner.addNewRecord(4);
      var dFood2 = PS.VdpDesigner.addNewRecord(4);
      var dSnack = PS.VdpDesigner.addNewRecord(5);
      var dToy = PS.VdpDesigner.addNewRecord(6);
      var dFoodGroups = document.querySelectorAll('.ds-cat[data-item="food"] .ds-rec-group');
      ok(dFoodGroups.length === 3, 'food catalog shows existing + 2 added record groups');
      var dDelBtn0 = dFoodGroups[0].querySelector('.ds-rec-head .ds-del-btn');
      var dTrBtn0 = dFoodGroups[0].querySelector('.ds-rec-head .ds-transform-btn');
      ok(!!dDelBtn0 && Number(dDelBtn0.dataset.deleteCategory) === 4 && Number(dDelBtn0.dataset.deleteRecord) === 0 &&
        dDelBtn0.nextElementSibling === dTrBtn0, 'existing chain record exposes delete button before transform');
      var dDelBtn2 = dFoodGroups[2].querySelector('.ds-rec-head .ds-del-btn');
      var dTrBtn2 = dFoodGroups[2].querySelector('.ds-rec-head .ds-transform-btn');
      ok(!!dDelBtn2 && !!dTrBtn2 && dDelBtn2.nextElementSibling === dTrBtn2 &&
        dTrBtn2.previousElementSibling === dDelBtn2, 'added record delete button sits immediately before transform button');
      ok(!!document.querySelector('.ds-cat[data-item="snack"] .ds-del-btn') &&
        !!document.querySelector('.ds-cat[data-item="toy"] .ds-del-btn'), 'snack/toy records (existing or added) expose delete buttons');
      // 先把新增玩具指定为变身目标并选中其帧，再删除
      var dToyGroups = document.querySelectorAll('.ds-cat[data-item="toy"] .ds-rec-group');
      var dToyGroup = dToyGroups[dToyGroups.length - 1];
      dToyGroup.querySelector('.ds-transform-btn').click();
      ok(stDel.transformTrigger === 'toy' && stDel.transformTargetId === dToy.id && stDel.transformDirty,
        'virtual toy target set before delete');
      var dToyBlocks = stDel.blocks.filter(function (b) { return b._addedKey === dToy.key; });
      PS.VdpDesigner.selectBlock(dToyBlocks[0].i);
      dToyGroup.querySelector('.ds-del-btn').click();
      ok(stDel.addedRecords.length === 3 && !stDel.addedRecords.some(function (d) { return d.key === dToy.key; }),
        'delete removes added record descriptor');
      ok(!stDel.blocks.some(function (b) { return b._addedKey === dToy.key; }),
        'delete removes virtual blocks');
      ok(stDel.blocks.every(function (b, i) { return b.i === i; }),
        'block indices reindexed after delete');
      ok(!stDel.recordAttrs.some(function (r) { return r.addedKey === dToy.key; }) &&
        !stDel.recordAttrDirty.has('added:' + dToy.key) &&
        stDel.recordAttrKey !== 'added:' + dToy.key,
        'delete removes virtual record attrs and dirty marker');
      ok(stDel.transformTargetId === null && stDel.transformDirty === false &&
        document.querySelectorAll('#dsCats .ds-transform-btn.active').length === 0,
        'deleting transform target clears target and pending transform write');
      ok(stDel.current >= 0 && !!stDel.blocks[stDel.current] && stDel.blocks[stDel.current]._addedKey !== dToy.key,
        'deleting selected record selects a valid fallback block');
      var dFood1Blocks = stDel.blocks.filter(function (b) { return b._addedKey === dFood1.key; });
      var dFood2Blocks = stDel.blocks.filter(function (b) { return b._addedKey === dFood2.key; });
      ok(dFood1Blocks.length === 3 && dFood2Blocks.length === 3 &&
        dFood1Blocks.every(function (b) { return b._slot.record === 1000; }) &&
        dFood2Blocks.every(function (b) { return b._slot.record === 1001; }),
        'remaining virtual records reindexed sequentially');
      document.querySelectorAll('.ds-cat[data-item="food"] .ds-rec-group')[2]
        .querySelector('.ds-rec-head .ds-del-btn').click();
      var dFood3 = PS.VdpDesigner.addNewRecord(4);
      var dFood3Blocks = stDel.blocks.filter(function (b) { return b._addedKey === dFood3.key; });
      var dSnackBlocks = stDel.blocks.filter(function (b) { return b._addedKey === dSnack.key; });
      ok(dFood3Blocks.length === 3 && dFood3Blocks.every(function (b) { return b._slot.record === 1002; }) &&
        dSnackBlocks.length === 3 && dSnackBlocks.every(function (b) { return b._slot.record === 1001; }),
        'new record after delete gets fresh recordIndex without collision');
      var dVirtDel = Array.prototype.filter.call(document.querySelectorAll('#dsCats .ds-del-btn'), function (b) {
        return !!b.dataset.deleteAdded;
      });
      ok(document.querySelectorAll('.ds-cat[data-item="food"] .ds-rec-head .ds-transform-btn').length === 3 &&
        document.querySelectorAll('.ds-cat[data-item="food"] .ds-rec-head .ds-del-btn').length === 3 &&
        document.querySelectorAll('.ds-cat[data-item="snack"] .ds-rec-head .ds-del-btn').length === 2 &&
        dVirtDel.length === 3,
        'catalog rebuilds with delete buttons for existing and added records');
      var dStash = PS.VdpDesigner.serializeStash();
      ok(!!dStash && dStash.addedRecords.length === 3 &&
        !dStash.addedRecords.some(function (d) { return d.key === dToy.key; }),
        'stash excludes deleted added record');
      var dBlob = PS.VdpDesigner._buildEditedBlob();
      var dArch = PS.VdpArchive.parseArchive(dBlob);
      var dCounts = {};
      dArch.categories.forEach(function (c) { dCounts[c.index] = c.records.length; });
      ok(dCounts[4] === 3 && dCounts[5] === 2 && dCounts[6] === 1,
        'deleted records omitted from exported chain counts (cat4/5/6 = 3/2/1)');
      var dRecIds = [];
      dArch.categories.forEach(function (c) {
        if (c.index < 4 || c.index > 6) return;
        c.records.forEach(function (rec) {
          dRecIds.push((dBlob[rec.bodyOffset + 0x5a] << 8) | dBlob[rec.bodyOffset + 0x5b]);
        });
      });
      ok(dRecIds.indexOf(dToy.id) < 0, 'deleted toy record ID omitted from exported chain');
      ok(new Set(dRecIds).size === dRecIds.length, 'exported chain record IDs remain unique after delete');
      ok(dRecIds.indexOf(dFood1.id) >= 0 && dRecIds.indexOf(dSnack.id) >= 0 && dRecIds.indexOf(dFood3.id) >= 0,
        'kept added record IDs present in exported chain');
      var dParsedTf = PS.VdpDesigner.parseCharTransformTarget(dBlob, dArch);
      ok(!(dParsedTf.kind === 'toy' && dParsedTf.id === dToy.id),
        'deleted transform target is not written on export');

      // ===== 已有链记录删除：按钮、导出重建链、草稿恢复、变身目标清理 =====
      PS.VdpDesigner.loadBytes(baseBytes, 'bare.jpg', { template: 'bare', templateId: 'bare' });
      var stEx = PS.VdpDesigner._state();
      var exCounts0 = {};
      stEx.archive.categories.forEach(function (c) { exCounts0[c.index] = c.records.length; });
      ok(exCounts0[4] === 1 && exCounts0[5] === 1 && exCounts0[8] === 1,
        'base card has one existing food/snack/accessory record');
      ok(stEx.transformTrigger === 'snack' && stEx.transformTargetId === 7729,
        'base card loads baked snack transform target');
      var exSnackGroup = document.querySelector('.ds-cat[data-item="snack"] .ds-rec-group');
      var exSnackDel = exSnackGroup && exSnackGroup.querySelector('.ds-rec-head .ds-del-btn');
      var exSnackTr = exSnackGroup && exSnackGroup.querySelector('.ds-rec-head .ds-transform-btn');
      ok(!!exSnackDel && !!exSnackTr && exSnackDel.nextElementSibling === exSnackTr &&
        Number(exSnackDel.dataset.deleteCategory) === 5 && Number(exSnackDel.dataset.deleteRecord) === 0,
        'existing snack record exposes delete button before transform');
      ok(exSnackTr.classList.contains('active'), 'baked snack transform target is highlighted before delete');
      var exSnackBlocks = stEx.blocks.filter(function (b) {
        return b._slot && b._slot.category === 5 && b._slot.record === 0;
      });
      PS.VdpDesigner.selectBlock(exSnackBlocks[0].i);
      exSnackDel.click();
      ok(stEx.deletedRecords.length === 1 && stEx.deletedRecords[0].category === 5 &&
        stEx.deletedRecords[0].recordIndex === 0 && stEx.deletedRecords[0].id === 7729,
        'delete existing record tracks deletion descriptor');
      ok(!stEx.blocks.some(function (b) { return b._slot && b._slot.category === 5 && b._slot.record === 0; }),
        'delete existing record removes its blocks');
      ok(!stEx.recordAttrs.some(function (r) { return !r.virtual && r.category === 5 && r.recordIndex === 0; }),
        'delete existing record removes its record attrs');
      ok(stEx.blocks.every(function (b, i) { return b.i === i; }), 'block indices reindexed after existing delete');
      ok(stEx.current >= 0 && !!stEx.blocks[stEx.current], 'existing delete keeps a valid selected block');
      ok(stEx.transformTargetId === null && stEx.transformDirty === false && stEx.transformClear === true,
        'deleting baked transform target clears target and marks char transform clear');
      ok(!document.querySelector('.ds-cat[data-item="snack"] .ds-rec-group'),
        'snack catalog shows no record group after deleting its only record');
      var exStash = PS.VdpDesigner.serializeStash();
      ok(!!exStash && exStash.deletedRecords.length === 1 && exStash.deletedRecords[0].category === 5 &&
        exStash.transformClear === true, 'stash stores deleted record and transformClear');
      PS.VdpDesigner.addNewRecord(4);
      ok(PS.VdpDesigner.restoreStash(exStash), 'restoreStash restores existing-deletion snapshot');
      ok(stEx.deletedRecords.length === 1 && stEx.deletedRecords[0].category === 5 &&
        !stEx.blocks.some(function (b) { return b._slot && b._slot.category === 5 && b._slot.record === 0; }) &&
        !document.querySelector('.ds-cat[data-item="snack"] .ds-rec-group') &&
        stEx.addedRecords.length === 0 && stEx.transformClear === true,
        'restoreStash replays existing record deletion and transformClear');
      var exBlob = PS.VdpDesigner._buildEditedBlob();
      var exArch = PS.VdpArchive.parseArchive(exBlob);
      ok(!!exArch && exArch.summary && exArch.summary.countsMatch,
        'deleting existing record keeps archive countsMatch');
      var exCounts = {};
      exArch.categories.forEach(function (c) { exCounts[c.index] = c.records.length; });
      ok(exCounts[4] === 1 && exCounts[5] === 0 && exCounts[6] === 1 && exCounts[8] === 1,
        'existing deletion decrements category count only for deleted record');
      ok(exBlob[0x1c + 0x2a] === 0 && exBlob[0x1c + 0x2b] === 0 &&
        exBlob[0x1c + 0x2c] === 0 && exBlob[0x1c + 0x2d] === 0,
        'deleted baked transform target cleared from exported char block');
      var exRecIds = [];
      [4, 5, 8].forEach(function (ci) {
        exArch.categories.filter(function (c) { return c.index === ci; })[0].records.forEach(function (rec) {
          exRecIds.push((exBlob[rec.bodyOffset + 0x5a] << 8) | exBlob[rec.bodyOffset + 0x5b]);
        });
      });
      ok(exRecIds.indexOf(7729) < 0 && exRecIds.indexOf(7731) >= 0 && exRecIds.indexOf(7734) >= 0,
        'exported chain omits deleted existing snack record but keeps others');
      var exAttrs = PS.VdpRecordAttrs.parseArchive(exBlob, exArch);
      ok(exAttrs.every(function (r) { return r.checksumOk; }), 'existing deletion keeps all record checksums valid');
      var exBytes = repackVdp(baseBytes, exBlob);
      var exParsed = PS.VdpFormat.parse(exBytes);
      ok(exParsed.ok && exParsed.checksumOk, 'card with deleted existing record repacks valid');
      PS.VdpDesigner.loadBytes(exBytes, 'ex-deleted.jpg', {});
      var stExReload = PS.VdpDesigner._state();
      var exLoadCounts = {};
      stExReload.archive.categories.forEach(function (c) { exLoadCounts[c.index] = c.records.length; });
      ok(exLoadCounts[5] === 0 && exLoadCounts[4] === 1 && exLoadCounts[8] === 1 &&
        !document.querySelector('.ds-cat[data-item="snack"] .ds-rec-group'),
        'reloaded exported card has deleted record removed');
      var exTfReload = PS.VdpDesigner.parseCharTransformTarget(stExReload.blob, stExReload.archive);
      ok(exTfReload.kind === 'food' && exTfReload.id === 0,
        'reloaded exported card has cleared transform fields');
      var exFoodGroup2 = document.querySelector('.ds-cat[data-item="food"] .ds-rec-group');
      var exFoodDel2 = exFoodGroup2 && exFoodGroup2.querySelector('.ds-rec-head .ds-del-btn');
      ok(!!exFoodDel2 && Number(exFoodDel2.dataset.deleteCategory) === 4 &&
        Number(exFoodDel2.dataset.deleteRecord) === 0, 'reloaded card exposes existing food delete button');
      exFoodDel2.click();
      ok(stExReload.deletedRecords.length === 1 && stExReload.deletedRecords[0].category === 4 &&
        !document.querySelector('.ds-cat[data-item="food"] .ds-rec-group'),
        'existing food record deletion removes its catalog group');
      var exFoodBlob = PS.VdpDesigner._buildEditedBlob();
      var exFoodArch = PS.VdpArchive.parseArchive(exFoodBlob);
      var exFoodCounts = {};
      exFoodArch.categories.forEach(function (c) { exFoodCounts[c.index] = c.records.length; });
      ok(exFoodCounts[4] === 0 && exFoodArch.summary.countsMatch &&
        PS.VdpRecordAttrs.parseArchive(exFoodBlob, exFoodArch).every(function (r) { return r.checksumOk; }),
        'deleting existing food record exports valid empty food category');
      PS.VdpDesigner.loadBytes(baseBytes, 'bare.jpg', { template: 'bare', templateId: 'bare' });
      var stAcc = PS.VdpDesigner._state();
      var accDel = document.querySelector('.ds-cat[data-item="accessory"] .ds-rec-group .ds-rec-head .ds-del-btn');
      ok(!!accDel && Number(accDel.dataset.deleteCategory) === 8 && Number(accDel.dataset.deleteRecord) === 0,
        'existing accessory record exposes delete button');
      accDel.click();
      ok(stAcc.deletedRecords.length === 1 && stAcc.deletedRecords[0].category === 8 &&
        stAcc.deletedRecords[0].id === 7734, 'existing accessory deletion tracked');
      var accBlob = PS.VdpDesigner._buildEditedBlob();
      var accArch = PS.VdpArchive.parseArchive(accBlob);
      var accCounts = {};
      accArch.categories.forEach(function (c) { accCounts[c.index] = c.records.length; });
      ok(accCounts[8] === 0 && accArch.summary.countsMatch &&
        PS.VdpRecordAttrs.parseArchive(accBlob, accArch).every(function (r) { return r.checksumOk; }),
        'deleting existing accessory raw record exports valid chain');
      var accBytes = repackVdp(baseBytes, accBlob);
      var accReloadOk = true;
      try { PS.VdpDesigner.loadBytes(accBytes, 'acc-deleted.jpg', {}); } catch (eAcc) { accReloadOk = false; }
      ok(accReloadOk && !document.querySelector('.ds-cat[data-item="accessory"] .ds-rec-group'),
        'card without accessory record reloads cleanly');

      // ===== 壁纸：按记录分组、可新增 / 可删除 =====
      PS.VdpDesigner.loadBytes(baseBytes, 'bare.jpg', { template: 'bare', templateId: 'bare' });
      var stW = PS.VdpDesigner._state();
      var wallCat0 = stW.archive.categories.filter(function (c) { return c.index === 13; })[0];
      var wallId0 = (stW.blob[wallCat0.records[0].bodyOffset + 0x5a] << 8) |
        stW.blob[wallCat0.records[0].bodyOffset + 0x5b];
      var wallAddBtn = document.querySelector('.ds-cat[data-item="wall"] .ds-add-btn');
      ok(!!wallAddBtn, 'wall category exposes add-record button');
      var wallGroups0 = document.querySelectorAll('.ds-cat[data-item="wall"] .ds-rec-group');
      ok(wallGroups0.length === 1, 'wall category renders existing record as record group');
      var wallDel0 = wallGroups0[0].querySelector('.ds-rec-head .ds-del-btn');
      ok(!!wallDel0 && Number(wallDel0.dataset.deleteCategory) === 13 &&
        Number(wallDel0.dataset.deleteRecord) === 0 &&
        !wallGroups0[0].querySelector('.ds-rec-head .ds-transform-btn'),
        'existing wall record exposes delete button and no transform button');
      ok(stW.recordAttrs.some(function (r) { return !r.virtual && r.category === 13 && r.recordIndex === 0; }),
        'existing wall record attrs available in record panel');
      wallAddBtn.click();
      ok(stW.addedRecords.length === 1 && stW.addedRecords[0].category === 13,
        'clicking wall add button creates category 13 added record');
      var wdesc = stW.addedRecords[0];
      var wBlocks = stW.blocks.filter(function (b) { return b._addedKey === wdesc.key; });
      ok(wBlocks.length === 1 && wBlocks[0].w === 128 && wBlocks[0].h === 72 &&
        wBlocks[0]._group === 'wall' && wBlocks[0]._virtualNew && wBlocks[0]._slot.record >= 1000,
        'new wall record has one virtual 128x72 wall block');
      ok(stW.recordAttrKey === 'added:' + wdesc.key &&
        stW.recordAttrs.some(function (r) { return r.virtual && r.addedKey === wdesc.key && r.category === 13; }),
        'new wall record virtual attrs selected in record panel');
      ok(stW.wallIndex === wBlocks[0].i, 'new wall block becomes active wall preview');
      var wallGroups1 = document.querySelectorAll('.ds-cat[data-item="wall"] .ds-rec-group');
      ok(wallGroups1.length === 2, 'wall catalog shows existing + added record groups');
      var wDelBtn = wallGroups1[1].querySelector('.ds-rec-head .ds-del-btn');
      ok(!!wDelBtn && !!wDelBtn.dataset.deleteAdded &&
        !wallGroups1[1].querySelector('.ds-rec-head .ds-transform-btn'),
        'added wall record exposes delete button in its header');
      wDelBtn.click();
      ok(stW.addedRecords.length === 0 && !stW.blocks.some(function (b) { return b._addedKey === wdesc.key; }) &&
        !document.querySelector('.ds-cat[data-item="wall"] .ds-rec-group .ds-del-btn[data-delete-added]'),
        'deleting added wall record removes its block and button');
      ok(stW.wallIndex < 0 || (stW.blocks[stW.wallIndex] && stW.blocks[stW.wallIndex].w === 128 &&
        stW.blocks[stW.wallIndex].h === 72), 'deleting selected wall remaps preview wall index');
      document.querySelector('.ds-cat[data-item="wall"] .ds-add-btn').click();
      var wdesc2 = stW.addedRecords[0];
      ok(!!wdesc2 && wdesc2.category === 13, 'wall add works again after deletion');
      var wBlob = PS.VdpDesigner._buildEditedBlob();
      var wArch = PS.VdpArchive.parseArchive(wBlob);
      ok(!!wArch && wArch.summary && wArch.summary.countsMatch, 'wall export keeps archive countsMatch');
      var wCounts = {};
      wArch.categories.forEach(function (c) { wCounts[c.index] = c.records.length; });
      ok(wCounts[13] === 2 && wCounts[4] === 1 && wCounts[8] === 1,
        'wall export increments category 13 count without touching others');
      var wCat = wArch.categories.filter(function (c) { return c.index === 13; })[0];
      var wRecs = wCat.records.map(function (rec) {
        return {
          kind: rec.kind,
          id: (wBlob[rec.bodyOffset + 0x5a] << 8) | wBlob[rec.bodyOffset + 0x5b],
          entries: rec.entries.map(function (e) { return { w: e.width, h: e.height }; }),
          checksumOk: PS.VdpRecordAttrs.parseRecord(wBlob, rec.bodyOffset, 13).checksumOk,
        };
      });
      ok(wRecs.length === 2 && wRecs[0].id === wallId0 && wRecs[1].id === wdesc2.id,
        'exported wall records keep existing record and append new wall ID');
      ok(wRecs.every(function (r) { return r.kind === 'img' && r.checksumOk && r.entries.length === 1 &&
        r.entries[0].w === 128 && r.entries[0].h === 72; }),
        'exported wall records are valid 128x72 img records with checksums');
      var wAttrs = PS.VdpRecordAttrs.parseArchive(wBlob, wArch);
      var wNewAttr = wAttrs.filter(function (r) { return r.category === 13 && r.recordIndex === 1; })[0];
      ok(!!wNewAttr && wNewAttr.name === 'NEW WALL',
        'exported new wall record carries encoded default display name');
      var wBytes = repackVdp(baseBytes, wBlob);
      var wParsed = PS.VdpFormat.parse(wBytes);
      ok(wParsed.ok && wParsed.checksumOk, 'card with added wall record repacks valid');
      PS.VdpDesigner.loadBytes(wBytes, 'wall-added.jpg', {});
      var stWReload = PS.VdpDesigner._state();
      var wReloadCat = stWReload.archive.categories.filter(function (c) { return c.index === 13; })[0];
      var wReloadBlocks = stWReload.blocks.filter(function (b) { return b._group === 'wall'; });
      ok(wReloadCat.records.length === 2 && wReloadBlocks.length === 2 &&
        wReloadBlocks.every(function (b) { return b.w === 128 && b.h === 72; }) &&
        document.querySelectorAll('.ds-cat[data-item="wall"] .ds-rec-group').length === 2,
        'reloaded card shows existing and new wall records');
      var wReloadGroups = document.querySelectorAll('.ds-cat[data-item="wall"] .ds-rec-group');
      var wExistBlock = stWReload.blocks.filter(function (b) {
        return b._slot && b._slot.category === 13 && b._slot.record === 0;
      })[0];
      PS.VdpDesigner.selectBlock(wExistBlock.i);
      var wExistDel = wReloadGroups[0].querySelector('.ds-rec-head .ds-del-btn');
      wExistDel.click();
      ok(stWReload.deletedRecords.length === 1 && stWReload.deletedRecords[0].category === 13 &&
        stWReload.deletedRecords[0].recordIndex === 0 && stWReload.deletedRecords[0].id === wallId0,
        'existing wall deletion tracked with category 13 record index');
      ok(!stWReload.blocks.some(function (b) { return b._slot && b._slot.category === 13 && b._slot.record === 0; }) &&
        !stWReload.recordAttrs.some(function (r) { return !r.virtual && r.category === 13 && r.recordIndex === 0; }) &&
        document.querySelectorAll('.ds-cat[data-item="wall"] .ds-rec-group').length === 1,
        'existing wall deletion removes its block, attrs and catalog group');
      ok(stWReload.wallIndex < 0 || (stWReload.blocks[stWReload.wallIndex] &&
        stWReload.blocks[stWReload.wallIndex].w === 128 && stWReload.blocks[stWReload.wallIndex].h === 72),
        'existing wall deletion keeps preview wall index valid');
      var wDelBlob = PS.VdpDesigner._buildEditedBlob();
      var wDelArch = PS.VdpArchive.parseArchive(wDelBlob);
      var wDelCounts = {};
      wDelArch.categories.forEach(function (c) { wDelCounts[c.index] = c.records.length; });
      ok(wDelCounts[13] === 1 && wDelArch.summary.countsMatch &&
        PS.VdpRecordAttrs.parseArchive(wDelBlob, wDelArch).every(function (r) { return r.checksumOk; }),
        'deleting existing wall record exports valid chain with one wall left');
      var wDelCat = wDelArch.categories.filter(function (c) { return c.index === 13; })[0];
      var wDelRemainId = (wDelBlob[wDelCat.records[0].bodyOffset + 0x5a] << 8) |
        wDelBlob[wDelCat.records[0].bodyOffset + 0x5b];
      ok(wDelRemainId === wdesc2.id, 'deleted existing wall omitted from exported chain');
      var wDelBytes = repackVdp(baseBytes, wDelBlob);
      var wDelReloaded = true, wDelErr = '';
      try { PS.VdpDesigner.loadBytes(wDelBytes, 'wall-deleted.jpg', {}); } catch (eW) { wDelReloaded = false; wDelErr = eW.message; }
      ok(wDelReloaded && document.querySelectorAll('.ds-cat[data-item="wall"] .ds-rec-group').length === 1,
        'card after deleting existing wall reloads cleanly' + (wDelReloaded ? '' : ' [' + wDelErr + ']'));
      PS.VdpDesigner.loadBytes(baseBytes, 'bare.jpg', { template: 'bare', templateId: 'bare' });
      var stWEmpty = PS.VdpDesigner._state();
      document.querySelector('.ds-cat[data-item="wall"] .ds-rec-group .ds-rec-head .ds-del-btn').click();
      ok(!!document.querySelector('.ds-cat[data-item="wall"] .ds-cat-missing') &&
        !!document.querySelector('.ds-cat[data-item="wall"] .ds-add-btn'),
        'empty wall category shows missing note and add button after deleting last wall');
      document.querySelector('.ds-cat[data-item="wall"] .ds-add-btn').click();
      ok(stWEmpty.addedRecords.length === 1 && stWEmpty.addedRecords[0].category === 13,
        'wall can be added when category has no existing records');
      var wOnlyBlob = PS.VdpDesigner._buildEditedBlob();
      var wOnlyArch = PS.VdpArchive.parseArchive(wOnlyBlob);
      var wOnlyCounts = {};
      wOnlyArch.categories.forEach(function (c) { wOnlyCounts[c.index] = c.records.length; });
      ok(wOnlyCounts[13] === 1 && wOnlyArch.summary.countsMatch &&
        PS.VdpRecordAttrs.parseArchive(wOnlyBlob, wOnlyArch).every(function (r) { return r.checksumOk; }),
        'recreated wall category exports valid chain with one wall record');
    } catch (e) {
      ok(false, 'throw ' + (e && e.message));
    }
    if (window.PS && window.PS.i18n) window.PS.i18n.applyStatic();
    document.title = 'SELFTEST::' + out.join(' ;; ');
  }, 1200);
})();
</script>
`;

fs.writeFileSync(tmpFile, built.replace('</body>', probe + '</body>'));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let dom;
try {
  dom = execFileSync(CHROME, [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--virtual-time-budget=20000', '--dump-dom', 'file://' + tmpFile,
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 });
} finally {
  try { fs.unlinkSync(tmpFile); } catch (_) {}
}
const m = dom.match(/<title>SELFTEST::([^<]*)<\/title>/);
if (!m) { console.error('No selftest output, DOM length=' + dom.length); process.exit(2); }
const lines = m[1].split(' ;; ').map(s => s.trim());
lines.forEach(l => console.log(l));
const failed = lines.filter(l => l.startsWith('FAIL'));
console.log('\n' + lines.filter(l => l.startsWith('PASS')).length + ' passed, ' + failed.length + ' failed');
process.exit(failed.length ? 1 : 0);
