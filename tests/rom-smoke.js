#!/usr/bin/env node
// rom-smoke.js — 用真实 PS ROM 做 headless Chrome 端到端解析与模板替换验证。
// 用法：node tests/rom-smoke.js [path/to/ps.bin]
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const romPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, '../tamagotchi/corep4x-tama/golden/roms/ps.bin');
const rom = fs.readFileSync(romPath);
const built = fs.readFileSync(path.join(root, 'dist/TamaPixelStudio.html'), 'utf8');
const tmpFile = path.join(os.tmpdir(), 'tama-rom-smoke-' + process.pid + '.html');

const inject =
  '<script>window.__TEST_ROM_B64__="' + rom.toString('base64') + '";</script>' +
  '<script>\n(function(){\n' +
  '  var out=[]; function ok(c,m){out.push((c?"PASS":"FAIL")+": "+m);}\n' +
  '  window.addEventListener("error",function(e){out.push("FAIL: window-error "+(e&&e.message));});\n' +
  '  window.setTimeout(function start(){\n' +
  '    function finish(){ document.title="ROMSELFTEST::"+out.join(" ;; "); }\n' +
  '    var need=false;\n' +
  '    if(need && (start._n=(start._n||0)+1)<80){\n' +
  '      if(document.querySelectorAll("#dsToolbar .vdp-tool-btn").length && window.PS && window.PS.VdpDesigner){\n' +
  '        try{window.PS.VdpDesigner.loadDefaultTemplate();}catch(e){}\n' +
  '      }\n' +
  '      window.setTimeout(start,100); return;\n' +
  '    }\n' +
  '    try {\n' +
  '      var PS=window.PS, RI=PS.RomImporter;\n' +
  '      ok(!!RI,"RomImporter loaded");\n' +
  '      ok(!!document.getElementById("importRomBtn"),"import PS ROM button mounted");\n' +
  '      var bin=atob(window.__TEST_ROM_B64__);\n' +
  '      var bytes=new Uint8Array(bin.length);\n' +
  '      for(var i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);\n' +
  '      var res=RI.scan(bytes);\n' +
  '      ok(res.info.blocks>1000,"scanned blocks="+res.info.blocks);\n' +
  '      ok(res.info.characters>0,"frame-table characters="+res.info.characters);\n' +
  '      ok(res.categories.length===8,"8 categories");\n' +
  '      var wpCats=res.categories.filter(function(c){return c.id==="wallpaper";})[0].items;\n' +
  '      ok(wpCats.length>=20 && wpCats.length<=96,"room wallpapers parsed ("+wpCats.length+")");\n' +
  '      ok(wpCats.some(function(w){return w.wallKind==="default";}) && wpCats.some(function(w){return w.wallKind==="shop";}),"both default-room & shop wallpapers");\n' +
  '      ok(wpCats.every(function(w){return w.opaque && w.w===128 && w.h===72 && w.pal[0]!==0x07E0;}),"wallpapers are opaque 128x72 (no 0x07E0 scene art)");\n' +
  '      var catOf=function(id){return res.categories.filter(function(c){return c.id===id;})[0].items;};\n' +
  '      var foods=catOf("food"), snacks=catOf("snack");\n' +
  '      ok(foods.length>=15 && snacks.length>=20,"food ("+foods.length+") & snack ("+snacks.length+") unique 3-frame sets from route 8101");\n' +
  '      ok(foods.every(function(it){return it.frames && it.frames.length===3 && it.foodHunger>0 && it.frames[0].px.join(",")!==it.frames[2].px.join(",");}),"food = 3 distinct progressive frames with hunger");\n' +
  '      ok(snacks.every(function(it){return it.frames && it.frames.length===3 && it.foodHunger===0 && it.foodMood>0 && it.frames[0].px.join(",")!==it.frames[2].px.join(",");}),"snack = 3 distinct progressive frames with mood");\n' +
  '      var navs=catOf("nav");\n' +
  '      ok(navs.length>=6 && navs.every(function(it){return it.navPair && it.frames.length===2 && it.frames[0].off<it.frames[1].off && it.frames[0].pal.slice(1).sort().join()===it.frames[1].pal.slice(1).sort().join();}),"nav = top/bottom pairs sharing palette ("+navs.length+")");\n' +
  '      var icons=catOf("icon");\n' +
  '      ok(icons.length===4 && icons.every(function(it){return it.iconSet && it.frames.length===10 && it.frames.every(function(f){return f.w===24 && f.h===28;});}),"icon = 4 themed sets of 10 menu icons ("+icons.length+")");\n' +
  '      ok(icons.every(function(it){ var seen={}; it.frames.forEach(function(f){seen[f.off]=1;}); return Object.keys(seen).length===10; }),"each icon set = 10 distinct 24x28 icons");\n' +
  '      ok(navs.slice(0,4).map(function(it){return it.menuTheme;}).join(",")==="0,1,2,3" && icons.map(function(it){return it.menuTheme;}).join(",")==="0,1,2,3","nav pairs & icon sets share menu theme 0..3");\n' +
  '      ok(!document.getElementById("pickRomTplBtn"),"topbar pick-template button removed");\n' +
  '      var modal=document.getElementById("romImportModal");\n' +
  '      ok(!modal || modal.hidden,"no picker dialog by default");\n' +
  '      var sel=RI.defaultSelection(res), vsel=RI.defaultSelection(res);\n' +
  '      ok(Object.keys(sel).length>=6 && Object.keys(vsel).length>=6,"auto-selected 8 categories");\n' +
  '      RI.openDialog(res);\n' +
  '      var groups=document.querySelectorAll("#romImportModal .rom-group");\n' +
  '      ok(groups.length===2 && /经典画布/.test(groups[0].textContent) && /自制人物/.test(groups[1].textContent),"classic & vdp groups shown");\n' +
  '      ok(document.querySelectorAll("#romImportModal .rom-item.selected").length>=10,"default picks highlighted in both groups");\n' +
  '      var wpTags=Array.prototype.map.call(document.querySelectorAll("#romImportModal .rom-group:first-child .rom-tag"),function(e){return e.textContent;});\n' +
  '      ok(wpTags.some(function(t){return /^默认/.test(t);}) && wpTags.some(function(t){return /^商店\\s*\\d+G/.test(t);}),"wallpaper picker shows default/shop tags");\n' +
  '      ok(wpTags.some(function(t){return /^\\d+G\\s+饱腹\\+.+·3f/.test(t);}) && wpTags.some(function(t){return /^\\d+G\\s+心情\\+.+·3f/.test(t);}),"food/snack picker shows 3-frame tags");\n' +
  '      document.getElementById("romClose").click();\n' +
  '      ok(document.querySelectorAll("#specSwitcher .spec-pick-btn").length===0,"top spec switcher has no pick buttons");\n' +
  '      ok(!!document.getElementById("classicPickTplBtn"),"classic pick-template button placed beside canvas");\n' +
  '      ok(document.querySelectorAll("#dsCats .ds-pick-btn").length===0,"vdp module buttons hidden before ROM import");\n' +
  '      RI.openCategoryDialog("food","classic");\n' +
  '      var catModal=document.getElementById("romCatModal");\n' +
  '      ok(catModal && !catModal.hidden && /经典画布/.test(catModal.querySelector("#romCatTitle").textContent),"classic module picker opens");\n' +
  '      var foodCards=catModal.querySelectorAll(".rom-item");\n' +
  '      ok(foodCards.length>1,"food candidates listed");\n' +
  '      foodCards[1].click();\n' +
  '      ok(catModal.hidden,"classic module picker closes after pick");\n' +
  '      RI.openCategoryDialog("character","vdp");\n' +
  '      ok(!catModal.hidden && /自制人物/.test(catModal.querySelector("#romCatTitle").textContent),"vdp module picker opens");\n' +
  '      var charCards=catModal.querySelectorAll(".rom-item");\n' +
  '      ok(charCards.length>10 && !!catModal.querySelector(".rom-item.selected"),"unified vdp character picker lists clothed + bare candidates and highlights current");\n' +
  '      catModal.querySelector(".rom-close").click();\n' +
  '      ok(catModal.hidden,"vdp module picker closes");\n' +
  '      var applied=RI.applyAuto(res);\n' +
  '      (function(){\n' +
  '        var navSel=vsel.nav;\n' +
  '        var parsed=PS.VdpFormat.parse(PS.VDP_TEMPLATES[0].bytes());\n' +
  '        var dec=PS.VdpRle.decode(parsed.record);\n' +
  '        var arch=PS.VdpArchive.parseArchive(dec.blob), blob=dec.blob;\n' +
  '        function imgOfEntry(e){ var o=e.offset+2,w=blob[o],h=blob[o+1],c=blob[o+2];\n' +
  '          var pal=[]; for(var k=0;k<c;k++) pal.push((blob[o+6+2*k]<<8)|blob[o+6+2*k+1]);\n' +
  '          var d=o+6+2*c, arr=[]; for(var p=0;p<w*h;p++){ var v=(blob[d+(p>>1)]>>((p&1)?4:0))&0xf; arr.push(v?pal[v]:0); } return arr; }\n' +
  '        function imgOfBlk(b){ var arr=[]; for(var p=0;p<b.w*b.h;p++){ var v=b.px[p]; arr.push(v?b.pal[v]:0); } return arr; }\n' +
  '        function eq(a,b){ if(a.length!==b.length) return false; for(var i=0;i<a.length;i++) if(a[i]!==b[i]) return false; return true; }\n' +
  '        var slots=[];\n' +
  '        arch.categories.forEach(function(c){ if(c.index!==7) return; (c.records||[]).forEach(function(rec){ (rec.entries||[]).forEach(function(e){ if(e&&!e.empty&&e.width===128&&e.height===28) slots.push(e); }); }); });\n' +
  '        ok(slots.length===2 && eq(imgOfEntry(slots[0]),imgOfBlk(navSel.frames[0])) && eq(imgOfEntry(slots[1]),imgOfBlk(navSel.frames[1])),"nav template slots = selected top+bottom pair");\n' +
  '        var iconSel=vsel.icon;\n' +
  '        var ics=[];\n' +
  '        arch.categories.forEach(function(c){ if(c.index!==7) return; (c.records||[]).forEach(function(rec){ (rec.entries||[]).forEach(function(e){ if(e&&!e.empty&&e.width===24&&e.height===28) ics.push(e); }); }); });\n' +
  '        function diffPx(got,want){ if(got.length!==want.length) return 9999; var n=0; for(var i=0;i<got.length;i++) if(got[i]!==want[i]) n++; return n; }\n' +
  '        var iconUniq={}; ics.forEach(function(e){ iconUniq[imgOfEntry(e).join(",")]=1; });\n' +
  '        var iconOk = ics.length===10 && Object.keys(iconUniq).length===10 && ics.every(function(e,i){ return diffPx(imgOfEntry(e), imgOfBlk(iconSel.frames[i]))<=20; });\n' +
  '        ok(iconOk,"menu icon slots = 10 distinct icons from selected set");\n' +
  '      })();\n' +
  '      ok(applied.classic===5,"replaced 5 classic templates");\n' +
  '      ok(applied.vdp===1,"replaced 1 character-matched VDP template");\n' +
  '      ok(PS.VDP_TEMPLATES.length===1 && PS.VDP_TEMPLATES[0].id==="dressedTemplate","single VDP template generated from selected clothed character");\n' +
  '      ok(PS.VDP_TEMPLATES[0].label==="\u5e26\u8863\u670d" && PS.VDP_TEMPLATES[0].characterClothed===true && PS.VDP_TEMPLATES[0].characterLabel,"VDP template carries selected character metadata");\n' +
  '      var vdpState=PS.VdpDesigner._state();\n' +
  '      ok(!vdpState.loaded && !vdpState.blocks.length,"designer stays blank after ROM import until template chosen");\n' +
  '      var saved0=JSON.parse(localStorage.getItem("tama_rom_templates_v1")||"{}");\n' +
  '      ok(saved0.ver===8 && Object.keys(saved0.classic||{}).join(",")==="wallpaper" && !Object.keys(saved0.vdp||{}).length && saved0.vdpLast==="","cache only includes templates actually loaded after import (wallpaper; no VDP)");\n' +
  '      ok(document.getElementById("dsAnimEmpty").hidden === false,"animation preview placeholder visible before template load");\n' +
  '      var sw=document.getElementById("dsTplSwitch");\n' +
  '      ok(sw && !sw.hidden && sw.querySelectorAll(".ds-tpl-btn").length===1,"single merged character-template button visible after ROM import");\n' +
  '      window.confirm=function(){return true;};\n' +
  '      sw.querySelector(".ds-tpl-btn").click();\n' +
  '      var cm=document.getElementById("romCatModal");\n' +
  '      ok(cm && !cm.hidden && /人物模板/.test(cm.textContent),"single template button opens unified character picker");\n' +
  '      var chosenClothed=cm.querySelector(".rom-item.selected") || cm.querySelector(".rom-item");\n' +
  '      chosenClothed.click();\n' +
  '      ok(cm.hidden,"character picker closes after choosing character");\n' +
  '      vdpState=PS.VdpDesigner._state();\n' +
  '      ok(vdpState.loaded && vdpState.templateId==="dressedTemplate" && vdpState.blocks.length===44,"choosing clothed character loads dressed template (44 blocks)");\n' +
  '      var saved1=JSON.parse(localStorage.getItem("tama_rom_templates_v1")||"{}");\n' +
  '      ok(saved1.ver===8 && Object.keys(saved1.vdp||{}).join(",")==="dressedTemplate" && saved1.vdpLast==="dressedTemplate","dressed template cached only after user loads it");\n' +
  '      ok(document.getElementById("dsAnimEmpty").hidden === true,"animation preview placeholder hidden after template load");\n' +
  '      ok(vsel.accessory && vsel.accessory.offsets && vsel.accessory.offsets[0][0].join(",")==="0,-7","ROM accessory record real coordinate table extracted (group0 frame0 = 0,-7)");\n' +
  '      ok(vdpState.accRecords && vdpState.accRecords[0] && vdpState.accRecords[0].offsets && vdpState.accRecords[0].offsets[0][0].join(",")==="0,-7","VDP template category8 table = real ROM offset table, not placeholder");\n' +
  '      ok(document.querySelectorAll("#dsCats .ds-pick-btn").length>=7,"7 vdp module pick buttons after template load");\n' +
  '      sw.querySelector(".ds-tpl-btn").click();\n' +
  '      var cm2=document.getElementById("romCatModal");\n' +
  '      var bareCard=cm2 && cm2.querySelector("[data-char-id=\\"10\\"]");\n' +
  '      ok(!!bareCard,"no-default-clothes character candidate available in unified picker");\n' +
  '      bareCard.click();\n' +
  '      var bareState=PS.VdpDesigner._state();\n' +
  '      ok(bareState.loaded && bareState.templateId==="bareTemplate" && bareState.blocks.length===37,"choosing bare character loads bare template (37 blocks)");\n' +
  '      sw.querySelector(".ds-tpl-btn").click();\n' +
  '      var cm3=document.getElementById("romCatModal");\n' +
  '      var dressedDef=catOf("character").filter(function(it){return it.defaultClothes && it.defaultClothes.length===7;})[0];\n' +
  '      var dressedCard=cm3 && cm3.querySelector("[data-char-id=\\""+dressedDef.id+"\\"]");\n' +
  '      ok(!!dressedCard,"clothed character candidate available after switching to bare template");\n' +
  '      dressedCard.click();\n' +
  '      ok(PS.VdpDesigner._state().templateId==="dressedTemplate" && PS.VdpDesigner._state().blocks.length===44,"choosing clothed character again loads dressed template");\n' +
  '      ok(applied.characters>=46,"replaced "+applied.characters+" characters");\n' +
  '      Object.keys(PS.CLASSIC_TEMPLATES).forEach(function(k){\n' +
  '        var r=PS.itemImport.importResource(PS.CLASSIC_TEMPLATES[k].bytes(),PS.getSpec(k));\n' +
  '        ok(r.ok,"new classic import "+k+(r.ok?"":" "+r.error));\n' +
  '        if(k==="accessory") ok(r.accessoryOffsets && r.accessoryOffsets[0][0].join(",")==="0,-7","classic accessory template carries real ROM coordinate table");\n' +
  '      });\n' +
  '      function bgrHex(v){var r=(v&31)<<3,g=((v>>5)&63)<<2,b=((v>>11)&31)<<3;return "#"+[r,g,b].map(function(x){return ("0"+x.toString(16)).slice(-2).toUpperCase();}).join("");}\n' +
  '      var wp=sel.wallpaper;\n' +
  '      var wpPal=PS.itemImport.importResource(PS.CLASSIC_TEMPLATES.wallpaper.bytes(),PS.getSpec("wallpaper")).palette;\n' +
  '      var missing=wp.pal.slice(1).map(bgrHex).filter(function(h){return wpPal.indexOf(h)<0;});\n' +
  '      ok(missing.length===0,"wallpaper BGR565 colours preserved (pal="+wp.pal.length+", got="+wpPal.length+", missing="+missing.join(",")+")");\n' +
  '      PS.VDP_TEMPLATES.forEach(function(t){\n' +
  '        var p=PS.VdpFormat.parse(t.bytes());\n' +
  '        ok(p.ok&&p.checksumOk,"new VDP parse "+t.id);\n' +
  '        var d=PS.VdpRle.decode(p.record);\n' +
  '        ok(d.ok&&PS.VdpArchive.parseArchive(d.blob).summary.countsMatch,"new VDP archive "+t.id);\n' +
  '      });\n' +
  '      PS.VDP_TEMPLATES.forEach(function(t){\n' +
  '        var p=PS.VdpFormat.parse(t.bytes());\n' +
  '        var d=PS.VdpRle.decode(p.record);\n' +
  '        var arch=PS.VdpArchive.parseArchive(d.blob), blob=d.blob;\n' +
  '        function slotSig(e){ var o=e.offset+2,w=blob[o],h=blob[o+1],c=blob[o+2],dd=o+6+2*c;\n' +
  '          var hh=2166136261; for(var i=0;i<Math.ceil(w*h/2);i++){ hh^=blob[dd+i]; hh=Math.imul(hh,16777619);} return hh>>>0; }\n' +
  '        [4,5].forEach(function(ci){\n' +
  '          var cat=arch.categories.filter(function(c){return c.index===ci;})[0];\n' +
  '          var rec=cat \&\& cat.records \&\& cat.records[0];\n' +
  '          if(!rec) return;\n' +
  '          var sigs=(rec.entries||[]).filter(function(e){return e \&\& !e.empty \&\& e.width===24 \&\& e.height===24;}).map(slotSig);\n' +
  '          var uniq={}; sigs.forEach(function(x){uniq[x]=1;});\n' +
  '          ok(sigs.length===3 \&\& Object.keys(uniq).length===3,"VDP "+t.id+" cat"+ci+" = 3 distinct food/snack frames");\n' +
  '        });\n' +
  '      });\n' +
  '      var bc=PS.BuiltinCharacterData.getCharacterBlocks(10);\n' +
  '      ok(bc && bc.length===15 && bc[0].pixels.some(function(v){return v!==0;}),"new character blocks decoded");\n' +
  '      var charItems=catOf("character");\n' +
  '      var withDef=charItems.filter(function(it){return it.defaultClothes \&\& it.defaultClothes.length===7;});\n' +
  '      var noDefVisible=charItems.filter(function(it){return !(it.defaultClothes \&\& it.defaultClothes.length===7) \&\& !RI.isNoClothesHiddenId(it.id);});\n' +
  '      ok(RI.NO_CLOTHES_DEFAULT_ID===10 \&\& RI.NO_CLOTHES_HIDDEN_IDS.join(",")==="0,1,2,3,4,5,6,7,8,9,52","no-clothes hides 0..9/52 and defaults Mametchi(10)");\n' +
  '      ok(noDefVisible.length===14 \&\& noDefVisible[0].id===10 \&\& noDefVisible.every(function(it){return !RI.isNoClothesHiddenId(it.id);}),"no-clothes candidates = 14 visible, starts with Mametchi");\n' +
  '      ok(withDef.length>5 \&\& charItems.every(function(it){return it.clothesGroup!==undefined \&\& ((it.clothesGroup>0)===!!it.defaultClothes);}),"default clothes group (meta+0x1a -> 0x22adb0c): "+withDef.length+"/"+charItems.length);\n' +
  '      var bcd=PS.BuiltinCharacterData;\n' +
  '      var defNow=bcd.CHARACTERS.filter(function(c){return c.clothesFrames \&\& c.clothesFrames.length===7;});\n' +
  '      var dblocks=bcd.getCharacterClothesBlocks(defNow[0].id);\n' +
  '      ok(defNow.length===withDef.length \&\& !!dblocks \&\& dblocks.length===7 \&\& dblocks[0]._slotIndex===15,"builtin characters carry default clothes (7 blocks, slots 15..21)");\n' +
  '      ok(bcd.CHARACTERS.every(function(c){return c.romId!=null;}) \&\& bcd.CHARACTERS.filter(function(c){return c.romId===10;}).length===1,"builtin characters carry ROM id (Mametchi=10)");\n' +
  '      ok(RI.hasSaved(),"persisted to localStorage");\n' +
  '      var done=false;\n' +
  '      function onChanged(){\n' +
  '        if(done) return; done=true;\n' +
  '        window.removeEventListener("ps:templates-changed",onChanged);\n' +
  '        window.setTimeout(function(){\n' +
  '          var t=document.getElementById("toast");\n' +
  '          ok(t && !t.hidden && /已自动套用 PS ROM 模板/.test(t.textContent),"real file-input flow auto-applies");\n' +
  '          var md=document.getElementById("romImportModal");\n' +
  '          ok(!md || md.hidden,"real file-input flow shows no picker");\n' +
  '          var cpb=document.getElementById("classicPickTplBtn");\n' +
  '          ok(!!cpb && getComputedStyle(cpb).display!=="none","title-row pick-template button visible after ROM import");\n' +
  '          finish();\n' +
  '        },0);\n' +
  '      }\n' +
  '      window.addEventListener("ps:templates-changed",onChanged);\n' +
  '      var input=document.getElementById("romFileInput");\n' +
  '      Object.defineProperty(input,"files",{configurable:true,get:function(){return [{name:"ps.bin",arrayBuffer:function(){return Promise.resolve(bytes.buffer);}}];}});\n' +
  '      input.dispatchEvent(new Event("change"));\n' +
  '      window.setTimeout(function(){ if(!done){ ok(false,"real file-input flow did not finish"); finish(); } }, 20000);\n' +
  '    } catch(e){ ok(false,"throw "+(e&&e.message)+" @ "+(e&&e.stack||"").replace(/\\n/g," | ").slice(0,500)); finish(); }\n' +
  '  }, 1400);\n' +
  '})();\n</script>\n';

fs.writeFileSync(tmpFile, built.replace('</body>', inject + '</body>'));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let dom;
try {
  dom = execFileSync(CHROME, [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--virtual-time-budget=60000', '--dump-dom', 'file://' + tmpFile,
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
} finally {
  try { fs.unlinkSync(tmpFile); } catch (_) {}
}
const m = dom.match(/<title>ROMSELFTEST::([^<]*)<\/title>/);
if (!m) { console.error('No selftest output; DOM length=' + dom.length); process.exit(2); }
const lines = m[1].split(' ;; ').map(s => s.trim());
lines.forEach(l => console.log(l));
const failed = lines.filter(l => l.startsWith('FAIL'));
console.log('\n' + lines.filter(l => l.startsWith('PASS')).length + ' passed, ' + failed.length + ' failed');
process.exit(failed.length ? 1 : 0);
