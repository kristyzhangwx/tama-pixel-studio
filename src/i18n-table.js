// i18n-table.js — Chinese → English phrase table + dynamic message patterns.
// The runtime translator in i18n.js looks up whole strings first (ZH), then
// applies RULES to interpolated strings, then falls back to phrase scanning.
(function (PS) {
  'use strict';

  // Exact translations for standalone UI strings (labels, hints, messages, help copy).
  const ZH = {
    "导入主机素材后，点击上方「选择人物加载模板」选择人物，自动载入对应的带衣服 / 不带衣服模板：人物 / 食物 / 零食 / 玩具 / 饰品 / 壁纸 / 导航栏背景 / 按钮图标 / 下载图标。食物、零食、玩具、饰品、壁纸都支持新增 / 删除记录；食物、零食、玩具均按记录单独指定变身。也可直接导入现成的人物模板替换当前内容。": "After importing console assets, click \"Choose character template\" at the top to pick a character; the matching dressed / undressed template loads automatically: character / food / snack / toy / accessory / wallpaper / nav bar background / button icons / download icon. Food, snack, toy, accessory and wallpaper records can be added or deleted; food, snack and toy records can each set a transform target individually. You can also import an existing character template to replace the current content.",
    "人物（角色 · 成人立绘 · 服装 A/B）· 食物 3 帧 · 零食 3 帧 · 玩具动画帧 · 饰品（3 小 + 1 大）· 壁纸 128×72 · 导航栏背景 128×28 · 按钮图标 10 个 · 下载图标 24×24": "Character (frames · adult portrait · outfits A/B) · Food 3 frames · Snack 3 frames · Toy animation frames · Accessory (3 small + 1 big) · Wallpaper 128×72 · Nav bar background 128×28 · 10 button icons · Download icon 24×24",
    "仅支持 a-z、空格、句点、音符 ♪；单段最多 23 字，求婚台词最多 47 字，短路名最多 13 字。部分卡片的长求婚台词与饿了台词共用一栏，此时饿了台词不可编辑；部分卡片的短路名不支持编辑，会自动置灰。": "Only a-z, space, period and ♪ are supported; up to 23 characters per segment, up to 47 for the proposal line and up to 13 for the short name. On some cards the long proposal line shares a field with the hungry line, which then cannot be edited; on some cards the short name is read-only and shown greyed out.",
    "导入主机素材后，点击左侧「选择人物加载模板」选择人物，自动载入对应的带衣服 / 不带衣服模板：单人物 + 食物 + 零食 + 玩具 + 饰品 + 壁纸 + 导航栏背景 + 按钮图标 + 下载图标。": "After importing console assets, click \"Choose character template\" on the left and pick a character; the matching dressed / undressed template loads automatically: one character + food + snack + toy + accessory + wallpaper + nav bar background + button icons + download icon.",
    "食物 · 3 帧动画 24×24 · 支持新增 · 每条食物记录可单独指定变身（路线 81 01 01，+0x2A=0）· 名称 / 价格 / 饱腹 / 心情 / 成长属性可在「记录属性」编辑": "Food · 3-frame animation 24×24 · records can be added · each food record can set its own transform (route 81 01 01, +0x2A=0) · name / price / hunger / mood / growth attributes can be edited under \"Record attributes\"",
    "零食 / 点心 · 3 帧动画 24×24 · 支持新增 · 每条零食记录可单独指定变身（路线 81 01 02，+0x2A=1）· 名称 / 价格 / 心情 / 成长属性可在「记录属性」编辑": "Snack / treat · 3-frame animation 24×24 · records can be added · each snack record can set its own transform (route 81 01 02, +0x2A=1) · name / price / mood / growth attributes can be edited under \"Record attributes\"",
    "头盔/眼镜等饰品，30×20 固定 3 帧基础动画 + 1 个 44×30 展示块（第 4 帧，按实际像素独立编辑/导入/导出）；极少数 24×24 / 36×36 变体。": "Accessories such as helmets/glasses: 30×20, 3 fixed base-animation frames + one 44×30 display block (frame 4, edited/imported/exported by real pixels); a few variants are 24×24 / 36×36.",
    "导入真实壁纸/食物/零食/饰品/衣服资源 JPG：壁纸 1 帧，食物/零食拆成 3 帧，饰品拆成 4 帧（含 44×30 展示块），衣服拆成 4 套 28 块": "Import real wallpaper/food/snack/accessory/clothes item JPGs: wallpaper 1 frame; food/snack split into 3 frames; accessory split into 4 frames (including the 44×30 display block); clothes split into 4 sets × 28 blocks",
    "独立配饰 3 小 + 1 大，多套全部展示 · 支持新增 · 选中可查看 / 调整饰品位置 · 打包前至少画 / 改 1 个": "Standalone accessories: 3 small + 1 big, all sets shown · records can be added · select to view / adjust accessory position · draw or edit at least 1 before packaging",
    "类别 6 玩具动画帧（尺寸随卡）· 支持新增 · 每条玩具记录可单独指定变身（路线 81 04 01，+0x2A=2）": "Category 6: toy animation frames (size depends on card) · records can be added · each toy record can set its own transform (route 81 04 01, +0x2A=2)",
    "只更新修改过的素材，其余保持原样；打包前请在「饰品」中至少画 / 改 1 个素材（含选中饰品后调整饰品位置）。": "Only modified assets are updated, everything else stays as-is; before packaging, draw or edit at least 1 item under \"Accessory\" (including adjusting accessory positions after selecting one).",
    "128×72 房间壁纸，可多张 · 支持新增 / 删除 · 名称 / 价格 / 成长属性可在「记录属性」编辑": "128×72 room wallpaper, multiple allowed · add / delete supported · name / price / growth attributes editable under \"Record attributes\"",
    "将当前画板（经典画布 / 自制人物）暂存到浏览器，刷新后自动恢复（Ctrl+S）；每 5 分钟也会自动暂存": "Stash the current board (Classic Canvas / Character Studio) in the browser and restore it after refresh (Ctrl+S); also autosaved every 5 minutes",
    "左键绘制 · 右键取色 · 把图片拖到下方帧缩略图导入（可选缩小/拉伸/平铺）· 滚轮缩放时按住 Ctrl": "Left draw · Right pick · Drop images onto a frame thumb below to import (shrink/stretch/tile) · Hold Ctrl for wheel zoom",
    "也可以把模板文件直接拖到窗口任意位置替换当前内容，载入后把普通图片拖到左侧某个素材缩略图即可导入到该素材。": "You can also drop a template file anywhere on the window to replace the current content; after loading, drop a plain image onto an asset thumb on the left to import it into that asset.",
    "安装/下载动画中从天而降的一排图案（固件横向重复铺设） · 24×24（当前为空槽，绘制或拖图后生效）": "A row of patterns falling from the sky during install/download animation (tiled horizontally by firmware) · 24×24 (currently an empty slot; applies after drawing or dropping an image)",
    "服装贴图：4 套 ×（5 个基础帧 + 2 个大展示帧），共 28 块；空白块表示未填写的套 / 帧。": "Clothes sheets: 4 sets × (5 base frames + 2 big display frames), 28 blocks total; blank blocks mark unfilled sets / frames.",
    "安装 / 下载动画中从天而降的一排图案（24×24 图标，固件横向重复铺设；蓝色天空背景由固件内置）": "A row of patterns falling from the sky during install / download animation (24×24 icons, tiled horizontally by firmware; blue sky background is built into firmware)",
    "价格/饱腹度/心情值/成长维度写入资源 JPG；自定义扩展属性仅随工程与摘要保存，不写入 JPG。": "Price/hunger/mood/growth values are written into the item JPG; custom extended attributes are saved with the project and summary only, not in the JPG.",
    "导入参考图到当前画板（按图片取 16 色；小于画板按原尺寸居中贴入不缩放，大于画板等比裁切填满）": "Import a reference image into the current board (16 colours sampled from the image; images smaller than the board are centred at original size without scaling, larger ones are cropped to fill)",
    "显示名请用大写字母与空格，长度不超过原有限制；导出时会自动完成保存所需处理，不会改变原有结构。": "Use uppercase letters and spaces for the display name, within the original length limit; export handles the processing needed to save it and does not change the original structure.",
    "单品食物 / 道具卡：仅可编辑文字信息（作品名 / 内部编号 / 道具显示名），不含像素素材。": "Single-food / item card: only text info can be edited (work name / internal code / item display name); it contains no pixel assets.",
    "128×28 · 上下一对（主题 1–4 与菜单图标成对，选中会自动切到同主题那套菜单图标）": "128×28 · top/bottom pair (themes 1–4 pair with the menu icons; selecting one switches the menu icon set to the same theme)",
    "经典画布与自制人物各自选择；自制人物选好人物即可自动匹配模板 · 点「应用所选模板」生效": "Classic Canvas and Character Studio are picked separately; in Character Studio just choose a character to auto-match the template · click \"Apply selected template\" to apply",
    "第一次导入图片，请选择如何放进画板；之后沿用该方式，也可随时在底部「导入缩放」切换。": "First time you import an image, choose how it fits the board; the choice is reused later and can be changed at any time in \"Import fit\" at the bottom.",
    "选择一个人物，按其是否带默认衣服自动生成带衣服或是不带衣服模板（与经典画布独立挑选）": "Choose a character; whether it has a default outfit decides between the dressed and undressed template (chosen independently from Classic Canvas)",
    "拖入的文件不是图片，支持 PNG / JPG / WebP / GIF / BMP": "The dropped file is not an image; supported: PNG / JPG / WebP / GIF / BMP",
    "当前模板没有 128×72 壁纸（可点右侧「+ 新增」创建；不修改时导出保持原样）": "This template has no 128×72 wallpaper (click \"+ Add\" on the right to create one; export keeps it as-is when unmodified)",
    "左键绘制 · 右键取色 · 把图片拖到左侧素材缩略图导入 · Ctrl+滚轮缩放": "Left draw · Right pick · Drop images onto the asset thumbs on the left to import · Ctrl+wheel zoom",
    "打包前请先在「饰品」中至少绘制 / 修改 1 个素材，或修改卡内文本 / 显示名": "Before packaging, draw or edit at least 1 accessory item, or edit the card text / display name",
    "统一透明 + 15 色：第 1 格为透明，缺省颜色以白色占位，可点选后自行改色": "Unified transparent + 15 colours: slot 1 is transparent, missing colours are placeholder white; click a slot to pick it and edit the colour yourself",
    "当前模板没有非空玩具记录（可点右侧「+ 新增」创建；不修改时导出保持原样）": "This template has no non-empty toy records (click \"+ Add\" on the right to create one; export keeps it as-is when unmodified)",
    "只填游戏内要显示的名字，须为假名/英文/数字/空格等可显示字符，≤9 字": "Only the name shown in-game; must use displayable characters such as kana / English / digits / spaces, ≤9 characters",
    "30×20 ×3 + 44×30 · 同一饰品 4 帧 3 小 1 大": "30×20 ×3 + 44×30 · 4 frames per accessory: 3 small + 1 big",
    "房间背景 / 待机壁纸，128×72，可设置价格、心情与五项成长属性。": "Room background / idle wallpaper, 128×72, supports price, mood and five growth attributes.",
    "当前模板没有食物组（可点右侧「+ 新增」创建；不修改时导出保持原样）": "This template has no food group (click \"+ Add\" on the right to create one; export keeps it as-is when unmodified)",
    "当前模板没有零食组（可点右侧「+ 新增」创建；不修改时导出保持原样）": "This template has no snack group (click \"+ Add\" on the right to create one; export keeps it as-is when unmodified)",
    "当前模板没有饰品（可点右侧「+ 新增」创建；不修改时导出保持原样）": "This template has no accessories (click \"+ Add\" on the right to create one; export keeps it as-is when unmodified)",
    "5 类经典画布模板（壁纸 / 食物 / 零食 / 饰品 / 衣服）": "5 classic canvas template types (wallpaper / food / snack / accessory / clothes)",
    "文件中没有有效的 TAMAGO 下载记录（仅 JPEG 预览图）": "No valid TAMAGO download record in the file (JPEG preview only)",
    "拖入 / 导入普通图片时的缩放方式（第一次导入时也可直接选择）": "How plain images are fitted when dragged in / imported (also selectable on the first import)",
    "该饰品没有自带位置表，人物动画预览使用默认位置，无法在此调整。": "This accessory has no built-in position table; the character animation preview uses the default position and cannot be adjusted here.",
    "清空全部本地模板与暂存缓存，恢复纯空白状态？此操作不可撤销。": "Clear all local templates and stash caches and return to a blank state? This cannot be undone.",
    "该资源类型暂不支持导出为资源 JPG，已导出为通用图片格式。": "This item type cannot be exported as an item JPG yet; exported as a generic image format instead.",
    "把当前素材导出为普通 PNG 图片（透明背景，原始像素尺寸）": "Export the current asset as a plain PNG image (transparent background, original pixel size)",
    "导入 P's 主机或芯片的素材文件，导入后自动套用素材模板": "Import a P's console or cartridge asset file; the asset template is applied automatically",
    "把当前帧导出为普通 PNG 图片（透明背景，原始像素尺寸）": "Export the current frame as a plain PNG image (transparent background, original pixel size)",
    "5 小帧 30×16/30×18 + 2 大帧 44×24": "5 small frames 30×16/30×18 + 2 big frames 44×24",
    "resources/拓麻歌子 PS 资料/PS-食物和零食": "resources/Tamagotchi PS docs/PS-Food and Snacks",
    "resources/拓麻歌子 PS 资料/PS-旅游目的地": "resources/Tamagotchi PS docs/PS-Travel Destinations",
    "调整饰品在各帧上的位置；导入饰品时会带出原文件里的位置。": "Adjust accessory positions on each frame; importing an accessory brings in the positions from the original file.",
    "自制人物 · 人物模板（点左侧「选择人物加载模板」载入）": "Character Studio · character template (click \"Choose character template\" on the left to load)",
    "resources/拓麻歌子 PS 资料/PS-游戏中心": "resources/Tamagotchi PS docs/PS-Game Center",
    "24×28 · 菜单图标 10 个一套 × 4 套主题": "24×28 · 10 menu icons per set × 4 theme sets",
    "清除当前导入的 PS ROM 模板并恢复默认空白状态？": "Clear the currently imported PS ROM template and return to the default blank state?",
    "正餐道具，24×24，固定 3 帧动画（喂食/开吃）。": "Meal item, 24×24, fixed 3-frame animation (feeding / starting to eat).",
    "零食道具，24×24，固定 3 帧动画（喂食/开吃）。": "Snack item, 24×24, fixed 3-frame animation (feeding / starting to eat).",
    "resources/拓麻歌子 PS 资料/PS-邮票卡": "resources/Tamagotchi PS docs/PS-Stamp Cards",
    "resources/拓麻歌子 PS 资料/PS-壁纸": "resources/Tamagotchi PS docs/PS-Wallpapers",
    "resources/拓麻歌子 PS 资料/PS-食谱": "resources/Tamagotchi PS docs/PS-Recipes",
    "resources/拓麻歌子 PS 资料/PS-道具": "resources/Tamagotchi PS docs/PS-Items",
    "拖进来（或点底部「导入模板」选文件）替换当前内容：": "Drop it here (or click \"Import template\" at the bottom to pick a file) to replace the current content:",
    "独立服装套装（4 套全部展示，不是人物帧里的服装）": "Standalone outfit sets (all 4 sets shown; these are not the outfits on character frames)",
    "TAMAGO 记录前未找到紧邻的 JPEG 预览图": "No adjacent JPEG preview found before the TAMAGO record",
    "从已导入的 PS ROM 中重新选择当前素材模板": "Pick a different template for the current asset from the imported PS ROM",
    "多帧资源：一键导出全部帧 PNG，打包为 ZIP": "Multi-frame asset: export all frames as PNG in one ZIP",
    "当前模板没有可用的前导下载图标槽（导出保持原样）": "This template has no usable lead download-icon slot (export keeps it as-is)",
    "台词/角色名只支持 a-z、空格、句点、音符 ♪": "Lines / character names only support a-z, space, period and ♪",
    "求婚台词与饿了台词共用一栏，此时只可编辑求婚台词": "The proposal line shares a field with the hungry line; only the proposal line can be edited here",
    "（当前为不带衣服模板，请选择没有默认衣服的角色）": "(Currently an undressed template — choose a character without a default outfit)",
    "按所选角色自动匹配带衣服 / 不带衣服的完整模板": "Auto-match the full dressed / undressed template from the selected character",
    "未识别到可用素材，请确认是 P's 主机素材文件": "No usable assets recognized; make sure this is a P's console asset file",
    "玩具/道具，主流 32×30，少量 24×24。": "Toy/item, mostly 32×30, a few 24×24.",
    "清空全部本地模板与暂存缓存，刷新后回到空白状态": "Clear all local templates and stash caches and return to a blank state after refresh",
    "（当前为带衣服模板，请选择自带默认衣服的角色）": "(Currently a dressed template — choose a character with a default outfit)",
    "5 小帧 30×12 + 2 大帧 44×16": "5 small frames 30×12 + 2 big frames 44×16",
    "5 小帧 30×16 + 2 大帧 44×24": "5 small frames 30×16 + 2 big frames 44×24",
    "完整名称需为 DL_前缀_显示名.jpg 格式": "Full name must be in the form DL_prefix_displayname.jpg",
    "按所选人物加载对应的带衣服 / 不带衣服模板": "Load the matching dressed / undressed template for the selected character",
    "请先载入模板或 VDP JPG 再导入参考图": "Load a template or VDP JPG before importing a reference image",
    "Destination（P's 下载目的地）": "Destination (P's download destination)",
    "该台词已与前一段长台词合并，暂不支持单独编辑": "This line is merged with an earlier long line and cannot be edited separately yet",
    "128×72 · 房间默认壁纸 / 商店壁纸": "128×72 · room default wallpaper / shop wallpaper",
    "24×24 · 商店/咖啡厅 3 帧消耗动画": "24×24 · shop/café 3-frame consumption animation",
    "ROM 中未找到该尺寸素材（将保持当前素材）": "No asset of this size found in the ROM (current asset kept)",
    "导入 PS ROM 或载入 VDP 模板后": "After importing a PS ROM or loading a VDP template",
    "等比缩小到画板内，不裁剪、不放大，留白透明": "Scale down proportionally to fit the board, no cropping, no upscaling, transparent padding",
    "文件中没有有效的资源数据（可能是普通图片）": "No valid item data in the file (it may be a plain image)",
    "下载图标写回失败：槽位空间不足（保持原样）": "Download icon write-back failed: not enough slot space (left as-is)",
    "VDP Recipe（VDP+ 安装配方）": "VDP Recipe (VDP+ install recipe)",
    "调色板调整失败：空间不足以扩展到 16 色": "Palette adjustment failed: not enough space to expand to 16 colours",
    "按所选人物自动匹配带衣服 / 不带衣服模板": "Auto-match the dressed / undressed template from the selected character",
    "请先填写游戏内显示的名字（如 マイホーム）": "Enter the in-game display name first (e.g. マイホーム)",
    "还没有可暂存的自制人物素材，请先载入模板": "No Character Studio assets to stash yet; load a template first",
    "一键导出所有素材 PNG，打包为 ZIP": "Export all asset PNGs as one ZIP file",
    "DRESS ME UP（帧 13/14）": "DRESS ME UP (frames 13/14)",
    "无法识别的文件：缺少 TAMAGO 记录": "Unrecognized file: no TAMAGO record",
    "人物模板（自动匹配带衣服 / 不带衣服）": "Character template (auto-matches dressed / undressed)",
    "请重新导入该 PS ROM 后再选择模板": "Re-import that PS ROM before picking a template",
    "切换资源类型会重置当前画布，确定继续？": "Switching the item type resets the current canvas. Continue?",
    "自制人物已暂存到浏览器，刷新后自动恢复": "Character Studio stashed in the browser; restored automatically after refresh",
    "当前模板没有导航栏横幅（导出保持原样）": "This template has no nav bar banner (export keeps it as-is)",
    "请先导入一份 PS ROM，再挑选模板": "Import a PS ROM first, then pick a template",
    "resources/ps资源/背景墙纸": "resources/ps-assets/background wallpapers",
    "resources/ps资源/旅游场景": "resources/ps-assets/travel scenes",
    "小气泡/叫名字事件（状态 1..3）": "Small bubble / name-call events (states 1..3)",
    "当前模板没有人物素材（导出保持原样）": "This template has no character assets (export keeps it as-is)",
    "当前模板没有按钮图标（导出保持原样）": "This template has no button icons (export keeps it as-is)",
    "没有可用模板，请导入 VDP JPG": "No template available; import a VDP JPG",
    "请把图片拖到左侧某个素材缩略图上导入": "Drop images onto an asset thumb on the left to import",
    "缺少新记录构建模块，无法导出记录变更": "New-record builder module missing; cannot export record changes",
    "资源 JPG 已导出（属性已写入）": "Item JPG exported (attributes written)",
    "画板已暂存到浏览器，刷新后自动恢复": "Board stashed in the browser; restored automatically after refresh",
    "导出时会写入价格、饱腹、心情等属性": "Price, hunger, mood and other attributes are written on export",
    "重做 (Ctrl+Shift+Z)": "Redo (Ctrl+Shift+Z)",
    "导入一份现成的人物模板替换当前内容": "Import an existing character template to replace the current content",
    "拓麻像素工坊——PS · 使用说明": "Tama Pixel Studio — PS · Help",
    "顶部 / 底部 128×28 横幅": "Top / bottom 128×28 banner",
    "该卡片的短路名不支持编辑（已置灰）": "This card's short name is read-only (greyed out)",
    "文件过小，不是有效的 PS ROM": "File is too small to be a valid PS ROM",
    "已从本地恢复的 PS ROM 素材": "PS ROM assets restored from local storage",
    "resources/ps资源/食物": "resources/ps-assets/food",
    "resources/ps资源/零食": "resources/ps-assets/snack",
    "resources/ps资源/饰品": "resources/ps-assets/accessory",
    "resources/ps资源/邮票": "resources/ps-assets/stamp",
    "resources/ps资源/食谱": "resources/ps-assets/recipe",
    "resources/ps资源/玩具": "resources/ps-assets/toy",
    "resources/ps资源/衣服": "resources/ps-assets/clothes",
    "resources/ps资源/信件": "resources/ps-assets/letter",
    "旅游目的地场景（尺寸待样本核对）。": "Travel destination scene (size pending sample verification).",
    "resources/ps资源/游戏": "resources/ps-assets/game",
    "内置小游戏画面（尺寸待样本核对）。": "Built-in minigame screen (size pending sample verification).",
    "（套 1 为空时其余套不再填充）": "(when set 1 is empty, other sets are no longer filled)",
    "请把图片拖到下方的帧缩略图上导入": "Drop images onto the frame thumbnails below to import",
    "（元数据无此角色，按不叠衣推定）": "(character missing from metadata; assumed no outfit)",
    "角色帧 · 成人立绘 · 服装帧": "Character frames · adult portrait · outfit frames",
    "不带衣服（从 ROM 解析替换）": "Undressed (parsed from ROM)",
    "从导入的 PS ROM 解析替换": "Parsed from the imported PS ROM",
    "名称超过 21 字符上限，请缩短": "Name exceeds the 21-character limit; shorten it",
    "轮播当前套的 5 个基础服装帧": "Cycles the 5 base outfit frames of the current set",
    "拉伸填满整个画板，不保持原比例": "Stretch to fill the whole board, aspect ratio not preserved",
    "按原图像素尺寸重复平铺填满画板": "Tile at the original pixel size to fill the board",
    "10 个 24×28 菜单图标": "10 menu icons of 24×28",
    "暂停中 · 可拖动饰品调整坐标": "Paused · drag the accessory to adjust its position",
    "TAMAGO 记录校验和不匹配": "TAMAGO record checksum mismatch",
    "作品名过长（最多 21 字符）": "Work name too long (max 21 characters)",
    "记录链位置无效，无法更新记录链": "Invalid record-chain position; cannot update the record chain",
    "带衣服（从 ROM 解析替换）": "Dressed (parsed from ROM)",
    "饰品尚未绘制 · 当前无饰品": "Accessory not drawn yet · none currently",
    "仅随工程保存，不写入 JPG": "Saved with project only, not written to JPG",
    "✓ 属性设置完成，导出时生效": "✓ Attributes ready, applied on export",
    "请先载入人物模板，再新增记录": "Load a character template before adding records",
    "记录 ID 已耗尽，无法新增": "Record IDs exhausted; cannot add more",
    "记录结构无效，无法更新记录链": "Invalid record structure; cannot update the record chain",
    "调色板调整失败：素材范围重叠": "Palette adjustment failed: asset ranges overlap",
    "调色板调整失败：数据超出范围": "Palette adjustment failed: data out of range",
    "调色板调整失败：素材超出范围": "Palette adjustment failed: asset out of range",
    "缺少档案结构，无法更新记录链": "Archive structure missing; cannot update the record chain",
    "服装店整套 4 套 28 块": "Clothes shop: full 4 sets, 28 blocks",
    "信件配图（尺寸待样本核对）。": "Letter illustration (size pending sample verification).",
    "字形表未加载，无法编码显示名": "Glyph table not loaded; cannot encode the display name",
    "5 基础帧（部件 1–5）": "5 base frames (pieces 1–5)",
    "暂存失败：浏览器存储不可用": "Stash failed: browser storage unavailable",
    "自制人物 · 离线像素创作": "Character Studio · offline pixel art",
    "单击选色 · 双击编辑颜色": "Click to pick · Double-click to edit colour",
    "可在这里试穿和预览人物动画": "Try outfits on and preview character animations here",
    "五项成长属性（各 0–9）": "Five growth attributes (0–9 each)",
    "请先选择要导入参考图的素材": "Select the asset to import a reference image into first",
    "邮件邮票图案，24×24。": "Mail stamp design, 24×24.",
    "已清空当前画板（可撤销）": "Current board cleared (undoable)",
    "（套1填充，点击可编辑）": "(filled from set 1, click to edit)",
    "（清空后按套 1 填充）": "(refills from set 1 after clearing)",
    "（4 套 · 28 块）": "(4 sets · 28 blocks)",
    "如 ichigotchi": "e.g. ichigotchi",
    "自制人物模板 · 9 项": "Character Studio template · 9 items",
    "资源中没有可识别的图像块": "No recognizable image blocks in the item data",
    "导航栏背景 128×28": "Nav bar background 128×28",
    "所有台词与角色名均可编辑": "All lines and character names are editable",
    "叠加显示服装 A/B 帧": "Overlay outfit A/B frames",
    "还没有载入 VDP 文件": "No VDP file loaded yet",
    "生成结果自检失败，请重试": "Generated output failed self-check; please retry",
    "请先导入 VDP JPG": "Import a VDP JPG first",
    "文件内容不完整，无文本区": "Incomplete file: no text section",
    "该卡片的短路名不支持编辑": "This card's short name is read-only",
    "该卡片的显示名不支持编辑": "This card's display name is read-only",
    "调色板调整失败：内容过大": "Palette adjustment failed: content too large",
    "该记录的显示名不支持编辑": "This record's display name is read-only",
    "食谱卡图案，32×32。": "Recipe card design, 32×32.",
    "该素材没有自带位置表。": "This asset has no built-in position table.",
    "恢复自制人物暂存失败：": "Failed to restore Character Studio stash: ",
    "清空当前画板（可撤销）": "Clear current board (undoable)",
    "：该套将按套 1 填充": ": this set will fill from set 1",
    "当前规格没有可导入的帧": "The current spec has no frames to import into",
    "撤销 (Ctrl+Z)": "Undo (Ctrl+Z)",
    "如 ichigotch": "e.g. ichigotch",
    "重置为当前模板初始内容": "Reset to the current template's initial content",
    "自制人物 · 人物模板": "Character Studio · character template",
    "宝箱 たまごっちP's": "Treasure chest たまごっちP's",
    "食物/道具 24×24": "Food/item 24×24",
    "服装帧 A 30×12": "Outfit frame A 30×12",
    "服装帧 B 44×16": "Outfit frame B 44×16",
    "生成的内容超出容量上限": "Generated content exceeds the capacity limit",
    "道具卡生成结果自检失败": "Item card output failed self-check",
    "自制人物暂存恢复失败：": "Failed to restore Character Studio stash: ",
    "Games（游戏资源）": "Games (game assets)",
    "15 帧动画与试穿模特": "15-frame animation and try-on model",
    "：其余套不再自动填充": ": other sets will no longer auto-fill",
    "没有可导入的图片文件": "No importable image files",
    "资源 JPG 已导出": "Item JPG exported",
    "恢复该类型的默认属性": "Restore the default attributes for this type",
    "选择要编辑属性的记录": "Select a record to edit its attributes",
    "拓麻像素工坊——PS": "Tama Pixel Studio — PS",
    "当前模板（自制人物）": "Current template (Character Studio)",
    "按钮图标 24×28": "Button icon 24×28",
    "成人立绘 44×52": "Adult portrait 44×52",
    "· 使用默认饰品位置": "· using default accessory position",
    "暂停后可拖动饰品调位": "Pause to drag and reposition the accessory",
    "请先选择要导出的素材": "Select the asset to export first",
    "资源内容超出容量上限": "Asset content exceeds the capacity limit",
    "· 10 个图标一套": "· 10 icons per set",
    "已恢复导入时的位置": "Restored the position from import",
    "PS ROM 素材": "PS ROM assets",
    "15 色 + 透明": "15 colours + transparent",
    "资源导入模块未加载": "Item import module not loaded",
    "幼年角色不叠加衣服": "Child characters wear no outfit overlay",
    "自制人物暂存不可用": "Character Studio stash unavailable",
    "人物动画预览占位图": "Character animation preview placeholder",
    "播放 / 暂停动画": "Play / pause animation",
    "导入 PS ROM": "Import PS ROM",
    "载入衣服资源后预览": "Load a clothes asset to preview",
    "128×72 预览": "128×72 preview",
    "资源中找不到图像块": "No image blocks found in the item",
    "角色帧(场景内嵌)": "Character frames (embedded in scene)",
    "つうしん 心形电波": "つうしん Heart radio",
    "壁纸 128×72": "Wallpaper 128×72",
    "配饰小 30×20": "Accessory small 30×20",
    "配饰大 44×30": "Accessory big 44×30",
    "透明 + 15 色": "Transparent + 15 colours",
    "当前模板没有服装槽": "This template has no outfit slot",
    "该角色没有默认衣服": "This character has no default outfit",
    "JPEG 编码失败": "JPEG encoding failed",
    "正在生成 JPG…": "Generating JPG…",
    "非 DLC 路由头": "Not a DLC route header",
    "不是有效的资源文件": "Not a valid item file",
    "缺少标准槽构造函数": "Standard slot builder missing",
    "套 1 · 单角色": "Set 1 · single character",
    "套 2 · 双角色": "Set 2 · dual character",
    "套 3 · 双角色": "Set 3 · dual character",
    "套 4 · 单角色": "Set 4 · single character",
    "资源导出暂不可用": "Item export is not available yet",
    "游戏内显示的名字": "Name shown in game",
    "导入图片缩放方式": "Image import fit mode",
    "选择人物加载模板": "Choose character template",
    "自制人物模板文件": "Character Studio template file",
    "导入资源 JPG": "Import item JPG",
    "导出单帧 PNG": "Export frame PNG",
    "导出资源 JPG": "Export item JPG",
    "选择图片导入方式": "Choose image import mode",
    "游戏背景(内嵌)": "Game background (embedded)",
    "おなか 状态仪表": "おなか Status meter",
    "れいぞくこ 冰箱": "れいぞくこ Fridge",
    "おでかけ 红背包": "おでかけ Red bag",
    "おうち 小屋场景": "おうち House scene",
    "てちょう 笔记本": "てちょう Notebook",
    "にこにこ 四叶草": "にこにこ Four-leaf clover",
    "模板预加载失败：": "Template preload failed: ",
    "使用默认饰品位置": "Using default accessory position",
    "载入模板后可预览": "Load a template to preview",
    "单帧图片导出失败": "Single-frame export failed",
    "字符编码表未加载": "Glyph table not loaded",
    "显示名区长度非法": "Invalid display-name field length",
    "未知的新记录类别": "Unknown new-record category",
    "缺少记录属性模块": "Record attribute module missing",
    "·10 图标一套": "· 10 icons per set",
    "PNG 编码失败": "PNG encoding failed",
    "坐标必须是整数": "Coordinates must be integers",
    "已恢复默认位置": "Restored default position",
    "（尺寸待核对）": "(size pending verification)",
    "透明色（锁定）": "Transparent (locked)",
    "调色板预设方案": "Palette preset",
    "大写字母与空格": "Uppercase letters and spaces",
    "载入模板后播放": "Load a template to play",
    "饿了/食物台词": "Hungry / food line",
    "房间待机/走动": "Room idle / walk",
    "成人房间主循环": "Adult room main loop",
    "房间内左右移动": "Move left/right in room",
    "ともだち 伙伴": "ともだち Friends",
    "自带饰品位置表": "Built-in accessory position table",
    "动画模块未加载": "Animation module not loaded",
    "该角色不叠服装": "This character has no outfit overlay",
    "当前模板无服装": "Current template has no outfits",
    "该角色不叠饰品": "This character has no accessory overlay",
    "文件内容不完整": "Incomplete file content",
    "· 上+下一对": "· top+bottom pair",
    "（不可换装）": "(no outfit change)",
    "饰品试穿预览": "Accessory try-on preview",
    "服饰试穿预览": "Outfit try-on preview",
    "+ 添加属性": "+ Add attribute",
    "十六进制色值": "Hex colour value",
    "预览角色来源": "Preview character source",
    "清空本地数据": "Clear local data",
    "人物动画预览": "Character animation preview",
    "等待载入模板": "Waiting for a template",
    "台词与角色名": "Lines and character name",
    "导出全部素材": "Export all assets",
    "生成 JPG": "Generate JPG",
    "无法读取文件": "Unable to read file",
    "资源数据过短": "Item data too short",
    "缺少资源规格": "Missing item spec",
    "食物/零食帧": "Food/snack frames",
    "食物/点心帧": "Food/snack frames",
    "成人立绘眨眼": "Adult portrait blink",
    "トイレ 厕所": "トイレ Toilet",
    "（新增记录）": "(added record)",
    "模板数据损坏": "Template data corrupted",
    "· 不叠服装": "· no outfit",
    "交换服装位置": "Swap outfit position",
    "该帧不叠服装": "No outfit on this frame",
    "缺少服装素材": "Outfit asset missing",
    "该帧不叠饰品": "No accessory on this frame",
    "请先载入模板": "Load a template first",
    "暂存 VDP": "Stash VDP",
    "资源数据无效": "Invalid item data",
    "食物（正餐）": "Food (meal)",
    "记录数据无效": "Invalid record data",
    "拓麻像素工坊": "Tama Pixel Studio",
    "芯片 ROM": "Cartridge ROM",
    "主机 ROM": "Console ROM",
    "· 上下一对": "· top/bottom pair",
    "·10 图标": "· 10 icons",
    "默认模板值": "Default template value",
    "· 已修改": "· modified",
    "恢复资源值": "Restore item value",
    "恢复默认值": "Restore default value",
    "已载入暂存": "Stash loaded",
    "· 展示块": "· display block",
    "· 不叠衣": "· no outfit",
    "已手动暂存": "Manually stashed",
    "已自动暂存": "Autosaved",
    "调色板颜色": "Palette colour",
    "也可把一份": "You can also drop a",
    "素材调色板": "Asset palette",
    "导入参考图": "Import reference image",
    "导入素材包": "Import asset pack",
    "多选素材图片，按尺寸与文件名自动匹配到左侧素材；导入后可拖拽缩略图交换位置": "Select multiple asset images to auto-match them to the assets on the left by size and file name; drag thumbnails to swap positions after import",
    "请先载入模板或 VDP JPG 再导入素材包": "Load a template or VDP JPG before importing an asset pack",
    "所选文件不是图片，支持 PNG / JPG / WebP / GIF / BMP": "Selected files are not images; PNG / JPG / WebP / GIF / BMP are supported",
    "素材包批量导入 · 缩略图拖拽换位": "Batch asset-pack import · drag thumbnails to swap",
    "「自制人物」底部「导入素材包」可一次多选图片（也可把多张图片直接拖进自制人物工作区），按图片尺寸与文件名自动匹配到左侧素材（支持「角色帧01」「食物帧02」「壁纸01」「按钮03」「服装套1A1」等命名）；尺寸或命名对不上的图片会跳过并提示。": "Click “Import asset pack” at the bottom of Character Studio to select several images at once (or drop multiple images directly into the Character Studio workspace); they are auto-matched to the assets on the left by image size and file name (names such as character frame 01, food frame 02, wallpaper 01, button 03 or outfit set 1 A1 are supported). Images whose size or name does not match are skipped with a notice.",
    "在左侧素材缩略图上按住拖动到另一张缩略图，可交换两张图片的位置（要求尺寸与色数相同）。": "Press and drag a thumbnail on the left onto another thumbnail to swap the two images' positions (requires the same size and colour count).",
    "导出全部帧": "Export all frames",
    "服装套装组": "Outfit set group",
    "导航栏背景": "Nav bar background",
    "使用该玩具": "Use this toy",
    "玩具动画帧": "Toy animation frames",
    "缺少字形表": "Glyph table missing",
    "菜单/主题": "Menu / theme",
    "场景/程序": "Scene / program",
    "正在替换…": "Replacing…",
    "已保存值": "Saved value",
    "拓麻新作": "New Tama",
    "左右翻转": "Flip horizontal",
    "上下翻转": "Flip vertical",
    "不叠服装": "No outfit",
    "不可换装": "No outfit change",
    "· 饰品": "· accessory",
    "自动识别": "Auto-detected",
    "暂存失败": "Stash failed",
    "恢复默认": "Reset defaults",
    "价格快捷": "Price presets",
    "扩展属性": "Extended",
    "属性名称": "Attribute name",
    "删除属性": "Delete attribute",
    "资源类型": "Item type",
    "显示网格": "Show grid",
    "绘制工具": "Drawing tools",
    "作品名称": "Project name",
    "显示名称": "Display name",
    "试穿动画": "Try-on animation",
    "选择颜色": "Pick colour",
    "人物模板": "Character template",
    "动画预设": "Animation preset",
    "播放速度": "Playback speed",
    "自制人物": "Character Studio",
    "经典画布": "Classic Canvas",
    "暂存画板": "Stash board",
    "预设方案": "Preset",
    "当前颜色": "Current colour",
    "已用颜色": "Colours used",
    "自动保存": "Autosave",
    "显示服装": "Show outfit",
    "可选角色": "Available characters",
    "记录属性": "Record attributes",
    "选择记录": "Select record",
    "价格 G": "Price G",
    "作品信息": "Work info",
    "内部编号": "Internal code",
    "生日台词": "Birthday line",
    "求婚台词": "Proposal line",
    "零食台词": "Snack line",
    "装扮台词": "Dress-up line",
    "导入缩放": "Import fit",
    "导入模板": "Import template",
    "编辑颜色": "Edit colour",
    "食物组A": "Food group A",
    "食物组B": "Food group B",
    "特殊图组": "Special image group",
    "场景数据": "Scene data",
    "未用11": "Unused 11",
    "未用12": "Unused 12",
    "前导记录": "Lead record",
    "前导图标": "Lead icon",
    "菜单图标": "Menu icons",
    "场景素材": "Scene assets",
    "事件站位": "Event positions",
    "左右走动": "Side walk",
    "按钮图标": "Button icons",
    "下载图标": "Download icon",
    "顶部横幅": "Top banner",
    "底部横幅": "Bottom banner",
    "无 ID": "No ID",
    "(新增)": "(added)",
    "（新增）": "(added)",
    "指定变身": "Set transform",
    "（已改）": "(edited)",
    "（自带）": "(built-in)",
    "不带衣服": "Undressed",
    "水平翻转": "Flip horizontal",
    "垂直翻转": "Flip vertical",
    "未知路由": "Unknown route",
    "记录太短": "Record too short",
    "记录越界": "Record out of bounds",
    "默认 ·": "Default ·",
    "· 上下": "· top/bottom",
    "拓麻经典": "Tama Classic",
    "原厂柔和": "Soft Classic",
    "奶油甜品": "Dessert",
    "蒸汽朋克": "Steampunk",
    "旅游场景": "Travel scene",
    "资源值": "Item value",
    "新作品": "New work",
    "已暂存": "Stashed",
    "基础帧": "Base frame",
    "展示帧": "Display frame",
    "实验性": "Experimental",
    "饱腹度": "Hunger",
    "心情值": "Mood",
    "工作区": "Workspace",
    "显示名": "Display name",
    "选模板": "Pick template",
    "调色板": "Palette",
    "作品名": "Work name",
    "角色名": "Character name",
    "短路名": "Short name",
    "玩台词": "Play line",
    "菜单组": "Menu group",
    "壁纸组": "Wallpaper group",
    "根记录": "Root record",
    "菜单栏": "Menu bar",
    "特殊图": "Special images",
    "食物组": "Food group",
    "零食组": "Snack group",
    "旧样本": "Old sample",
    "透明色": "Transparent",
    "无壁纸": "No wallpaper",
    "位置表": "Position table",
    "不可选": "Unavailable",
    "仅角色": "Character only",
    "无记录": "No records",
    "带衣服": "Dressed",
    "导航栏": "Nav bar",
    "多巴胺": "Dopamine",
    "复古风": "Retro",
    "少女风": "Girly",
    "马卡龙": "Macaron",
    "像素绿": "GameBoy",
    "复制": "Copy",
    "粘贴": "Paste",
    "套1": "Set 1",
    "作品": "Work",
    "属性": "Attributes",
    "数值": "Value",
    "智力": "Intelligence",
    "风格": "Style",
    "魅力": "Charm",
    "美食": "Gourmet",
    "力量": "Strength",
    "价格": "Price",
    "撤销": "Undo",
    "放大": "Zoom in",
    "帮助": "Help",
    "色值": "Colour value",
    "网格": "Grid",
    "信息": "Info",
    "坐标": "Cursor",
    "规格": "Spec",
    "暂停": "Pause",
    "模特": "Model",
    "饱腹": "Hunger",
    "心情": "Mood",
    "性别": "Gender",
    "重置": "Reset",
    "就绪": "Ready",
    "完成": "Done",
    "备用": "Spare",
    "未知": "Unknown",
    "人物": "Character",
    "食物": "Food",
    "零食": "Snack",
    "玩具": "Toy",
    "服装": "Outfit",
    "删除": "Delete",
    "播放": "Play",
    "点心": "Treat",
    "衣服": "Clothes",
    "免费": "Free",
    "糖果": "Candy",
    "森系": "Forest",
    "海洋": "Ocean",
    "天空": "Sky",
    "樱花": "Sakura",
    "和风": "Wafu",
    "霓虹": "Neon",
    "日落": "Sunset",
    "薄荷": "Mint",
    "水墨": "Ink Wash",
    "圣诞": "Christmas",
    "万圣": "Halloween",
    "邮票": "Stamp",
    "食谱": "Recipe",
    "信件": "Letter",
    "游戏": "Game",
    "画笔": "Brush",
    "橡皮": "Eraser",
    "填充": "Fill",
    "吸管": "Eyedropper",
    "展": "D",
    "男": "Male",
    "女": "Female",
    "一": "1",
    "二": "2",
    "三": "3",
    "四": "4",
    "五": "5",
    "六": "6",
    "七": "7",
    "八": "8",
    "九": "9",
    "十": "10",
    // Small connectors and unit words that appear on their own in DOM text nodes.
    "缩小": "Shrink",
    "拉伸": "Stretch",
    "平铺": "Tile",
    "个候选": "candidates",
    "个图标": "icons",
    "块": "blocks",
    "色": "col",
    "帧": "frames",
    "套": "sets",
    "条": "items",
    "项": "items",
    "张": "images",
    "已暂停": "Paused",
    "步": "step",
    "饰品": "Accessory",
    "配饰": "Accessory",
    "记录": "Record",
    "角色": "Character",
    "壁纸": "Wallpaper",
    "按钮": "Button",
    "服装组": "Outfit group",
    "戳": "Stamp",
    "食物组": "Food group",
    "零食组": "Snack group",
    "菜单": "Menu",
    "主题": "Theme",
    "候选": "candidates",
    "默认": "Default",
    "商店": "Shop",
    "自动": "Auto",
    "手动": "Manual",
    "版本": "Version",
    "使用说明": "Help",
    "未命名": "Untitled",
    "套 1": "Set 1",
    "套 2": "Set 2",
    "套 3": "Set 3",
    "套 4": "Set 4",
    // Mixed strings that also appear as standalone UI text.
    "· 饰品位置表": "· accessory position table",
    "饰品位置表": "Accessory position table",
    "默认饰品位置": "Default accessory position",
    "应用所选模板": "Apply selected template",
    "恢复默认模板": "Restore default template",
    "自定义属性": "Custom attributes",
    "自定义": "Custom",
    "成人立绘": "Adult portrait",
    "服装套装": "Outfit set",
    "· 已改": "· edited",
    "角色帧": "Character frame",
    "配饰组": "Accessory set",
    "服装A": "Outfit A",
    "服装B": "Outfit B",
    "配饰小": "Acc small",
    "配饰大": "Acc big",
    "模板": "Template",
    "框选": "Marquee",
    "重做": "Redo",
    "关闭": "Close",
    "选择模板": "Pick template",
    "挑模板": "Pick templates",
    "当前模板": "Current template",
    "自定义属性数值": "Custom attribute value",
    "个自定义属性": "custom attributes",
    "饰品位置": "Accessory position",
    "头部装饰位置": "Head accessory position",
    "吃该": "Eat this ",
    "使用该玩具": "Use this toy",
    "3 次触发变身": " — 3 triggers transform",
    "条记录属性（导出时生效）": " record attributes modified (applied on export)",
    "个素材，继续？": " modified assets. Continue?",
    "张（超出素材数的": " images (extra beyond asset count ",
    "张已忽略）": " ignored)",
    "新增一条": "Add a ",
    "记录（导出时写入记录链）": " record (written to record chain on export)",
    "（导出时写入记录链）": " (written to record chain on export)",
    "记录（导出时不再写入记录链）": " record (no longer written to record chain on export)",
    "），导出时写入记录链": "), written to record chain on export",
    "），导出时不再写入": "); no longer written on export",
    "），导出时从记录链移除": "); removed from record chain on export",
    "（新增记录）": " (added record)",
    "框选 · 平移 · 翻转 · 复制粘贴": "Marquee · move · flip · copy/paste",
    "拖放导入图片 · 缩放方式": "Drag & drop import · fit mode",
    "多帧画板（食物 / 零食 / 饰品 / 衣服）": "Multi-frame boards (food / snack / accessory / clothes)",
    "左侧某个素材缩略图": "an asset thumbnail on the left",
    "某个帧缩略图": "a frame thumbnail",
    "个素材，未套用导入模板": " edited assets; imported template not applied",
    "个素材，未套用模板": " edited assets; template not applied",
    "个素材，继续？": " modified assets. Continue?",
    "张素材 PNG（ZIP 打包）": " asset PNGs (ZIP)",
    "正在导出": "Exporting",
    "已导出": "Exported",
    "批量导出失败：": "Batch export failed: ",
    "资源导出失败：": "Item export failed: ",
    "单帧图片导出失败：": "Single-frame export failed: ",
    "资源 JPG 导入失败：": "Item JPG import failed: ",
    "图片导入失败：": "Image import failed: ",
    "资源 JPG": "Item JPG",
    "导入自检失败:": "import self-check failed:",
    "（从 ROM 解析替换）": " (parsed from ROM)",
    "正在解析 ROM:": "Parsing ROM:",
    "MB · 解析出": "MB · parsed",
    "个素材块": "asset blocks",
    "类经典画布 /": "classic canvas types /",
    "（文本保持原样）": " (text left as-is)",
    "（该记录保持原样）": " (record left as-is)",
    "（保持原样）": " (left as-is)",
    "目标记录（保持原样）": " target record found (left as-is)",
    "显示名写回失败：": "Display name write-back failed: ",
    "道具卡写回失败：": "Item card write-back failed: ",
    "记录属性写回失败：": "Record attribute write-back failed: ",
    "台词写回失败：": "Line write-back failed: ",
    "生成失败：": "Generation failed: ",
    "生成结果自检失败:": "Generated output self-check failed: ",
    "正在生成 JPG…": "Generating JPG…",
    "正在替换…": "Replacing…",
    "暂存失败": "Stash failed",
    "切换预览：": "Switch preview: ",
    "· 预览随编辑实时同步": "· preview updates live while editing",
    "· 基础帧": " · base frame",
    "· 展示帧": " · display frame",
    "· 饰品位置": " · accessory at ",
    "· 头部装饰位置": " · head accessory position",
    "记录属性写回失败：": "Record attribute write-back failed: ",
    "显示名区长度非法": "Invalid display-name field length",
    "大图标": "Large icons",
    "服装帧 A": "Outfit frame A",
    "服装帧 B": "Outfit frame B",
    "小图标": "Small icons",
    "人物组": "Character group",
    "背景组": "Background group",
    // Toolbar / help dialog text segments (split by inline tags in the DOM).
    "清空": "Clear",
    "+ 新增": "+ Add",
    "当前资源：": "Current asset: ",
    "绘制": "Drawing",
    "导出": "Export",
    "道具属性": "Item attributes",
    "版本 __VERSION__": "Version __VERSION__",
    "画笔，": "Brush, ",
    "橡皮，": "Eraser, ",
    "填充，": "Fill, ",
    "吸管，": "Eyedropper, ",
    "左键绘制，右键取色，按住拖动连续绘制": "Left draw, right pick; hold and drag to keep drawing",
    "撤销，": "Undo, ",
    "+滚轮缩放，顶部可切换网格": "+wheel zoom; toggle the grid in the top bar",
    "框选工具：在画板上拖出矩形选区；在选区内拖动可直接移动选中像素": "Marquee tool: drag a rectangular selection on the board; drag inside it to move the selected pixels",
    "方向键": "Arrow keys",
    "按 1 像素平移选区，": "move the selection by 1 px, ",
    "+方向键按 4 像素平移": "+arrows move by 4 px",
    "左右翻转，": "Flip horizontal, ",
    "上下翻转（有选区时只翻转选区，无选区时翻转当前整帧）；工具栏也有对应按钮": "Flip vertical (flips the selection only when a marquee exists, else the whole frame); the toolbar has matching buttons",
    "复制选区，": "Copy selection, ",
    "剪切，": "Cut, ",
    "粘贴到当前选区左上角（无选区则居中）；可连续粘贴，透明像素不覆盖底图，工具栏有复制/粘贴按钮": "Paste at the selection top-left (centred if none); paste repeatedly, transparent pixels do not overwrite the base image; the toolbar has copy/paste buttons",
    "全选，": "Select all, ",
    "清除选区内容，": "clear the selection, ",
    "取消选区": "deselect",
    "把图片文件直接拖到画板下方": "Drag an image file onto",
    "某个帧缩略图": "a frame thumbnail below the board",
    "上，松手即导入到那一帧，无需先点选目标；单帧规格拖到画布即可": "; release to import into that frame without selecting it first; for single-frame specs drop it onto the canvas",
    "第一次导入普通图片时会让你选择缩放方式：": "The first time you import a plain image you choose a fit mode: ",
    "（等比缩小到画板内、不裁剪不放大、留白透明）、": "(scale down proportionally to fit the board, no cropping, no upscaling, transparent padding), ",
    "（填满画板、不保持比例）、": "(fill the board, aspect ratio not preserved), ",
    "（按原图像素尺寸重复铺满）；之后沿用，可随时在底部「导入缩放」切换": "(tile at the original pixel size to fill the board); reused afterwards and changeable any time in “Import fit” at the bottom",
    "支持 PNG / JPG / WebP / GIF / BMP；拖入多张普通图片会从落点帧起按序填入连续帧，统一按第一张取 16 色": "Supports PNG / JPG / WebP / GIF / BMP; dropping several plain images fills consecutive frames in order from the drop frame and samples 16 colours from the first image",
    "拖入单张 P's 资源图片会自动拆成全部帧 / 块并填入属性": "Dropping a single P's item image splits it into all frames / blocks and fills in attributes",
    "底部「导入参考图」按钮也支持一次多选；「自制人物」里把普通图片拖到": "The “Import reference image” button at the bottom also accepts multiple files; in Character Studio, drop a plain image onto",
    "导入到该素材，拖入人物模板文件替换当前内容": "to import it into that asset; drop a character template file to replace the current content",
    "使用注意：生成的自制人物尚未经过充分测试，可能存在丢失存档或死机的风险，请谨慎使用。": "Caution: generated custom characters have not been fully tested and may cause save data loss or device freezes. Please use with caution.",
    "拓麻像素工坊是一个纯离线、开源的自制人物与素材像素创作工具，不内置任何模板图案；导入 PS ROM 后可解析替换 16 色人物、食物、饰品与场景素材。所有处理都在本机浏览器完成，不上传任何数据。": "Tama Pixel Studio is a fully offline, open-source pixel-art tool for custom characters and assets. It ships no template art; after importing a PS ROM it can parse and replace 16-colour character, food, accessory and scene assets. Everything runs in your browser — no data is uploaded.",
    "食物、零食固定 3 帧 24×24；饰品共 4 帧（3 个 30×20 基础帧 + 1 个 44×30 展示块，展示块按真实像素独立编辑/导入/导出，留空时默认采用 Melody hat 真实展示块）；衣服为 4 套 ×（5 个基础帧 + 2 个大展示帧）共 28 块，每块按真实尺寸编辑（30×12 / 30×16 / 30×18 / 44×16 / 44×24），帧条按套分组，空白块导出时留空。": "Food and snack are fixed at 3 frames of 24×24; accessory has 4 frames (3 base frames of 30×20 + one 44×30 display block, edited/imported/exported by real pixels; when left empty the real Melody hat display block is used); clothes are 4 sets × (5 base frames + 2 big display frames) = 28 blocks, each edited at its real size (30×12 / 30×16 / 30×18 / 44×16 / 44×24); the frame strip is grouped by set and blank blocks stay blank on export.",
    "帧条缩略图可切换当前编辑帧/块；点「播放」按每秒 1 帧预览当前帧组动画（饰品播放 3 个基础帧、衣服播放当前套的 5 个基础帧），播放一轮后自动停止，不改变当前编辑帧，绘制或切换帧时也会停止。": "Frame thumbnails switch the frame/block being edited; click “Play” to preview the current frame group at 1 fps (accessory plays its 3 base frames, clothes play the 5 base frames of the current set). Playback stops after one round, does not change the edited frame, and stops when you draw or switch frames.",
    "「导入资源 JPG」可读入真实壁纸/食物/零食/饰品/衣服资源 JPG：壁纸 1 帧 128×72；食物/零食拆成 3 帧，饰品把 4 个图像块（含 44×30 展示块）按 4 帧完整导入；衣服把 28 块按 4 套 7 帧完整导入；超过 15 色会自动调整为 15 色，导入后可逐帧编辑并重新导出。": "“Import item JPG” loads real wallpaper/food/snack/accessory/clothes item JPGs: wallpaper is 1 frame of 128×72; food/snack split into 3 frames; accessory imports all 4 image blocks (including the 44×30 display block) as 4 frames; clothes import all 28 blocks as 4 sets × 7 frames; more than 15 colours are reduced to 15 automatically, and every frame can be edited and re-exported.",
    "：可上传生成下载码、传进 P's 的资源文件。壁纸与食物/零食/饰品/衣服/玩具已支持真实编码并携带属性；其余类型会导出为通用图片格式。": ": an item file that can be uploaded to generate a download code and sent to the P's. Wallpaper, food/snack/accessory/clothes/toy support real encoding with attributes; other types export as a generic image format.",
    "食物 / 零食 / 饰品 / 玩具 / 衣服 右侧「属性」面板可调节饱腹度（0–6）、心情值（0–100）、价格（0–65535）与扩展属性。": "The “Attributes” panel on the right for food / snack / accessory / toy / clothes adjusts hunger (0–6), mood (0–100), price (0–65535) and extended attributes.",
    "导出时会保存价格、饱腹度、心情值与五项成长属性；自定义扩展属性仅随工程保存，不写入导出文件。": "Price, hunger, mood and the five growth attributes are saved on export; custom extended attributes are saved with the project only and not written to exported files.",
    "属性随工程 JSON 与自动保存一起持久化，旧工程缺少属性时自动补默认值。": "Attributes persist with the project JSON and autosave; projects without attributes are filled with defaults automatically.",
    "挑模板 · 经典画布 / 自制人物": "Pick templates · Classic Canvas / Character Studio",
    "导入 ROM 后已自动套用默认素材。下面可分别为「经典画布」和「自制人物」挑选要使用的 ROM 素材，点「应用所选模板」生效。": "Default assets are applied automatically after importing a ROM. Below you can pick ROM assets for “Classic Canvas” and “Character Studio” separately, then click “Apply selected template”.",
    "两块可分别挑选，默认已各选一个最佳候选。": "The two parts are picked separately; a best candidate is preselected for each.",
  };

  // Dynamic message rules: [RegExp, replacement] applied in order.
  // Replacement may be a string ($1..$9) or a function (match, ...groups).
  const RULES = [];
  function rule(re, rep) { RULES.push([re, rep]); }

  function tr(s) { return PS.i18n && PS.i18n.translatePhrase ? PS.i18n.translatePhrase(s) : s; }
  const CN_NUM = { '一': '1', '二': '2', '三': '3', '四': '4', '五': '5', '六': '6', '七': '7', '八': '8', '九': '9', '十': '10' };
  function cnNum(s) { return CN_NUM[s] || s; }

  // ---- accessory offset panel ----
  rule(/^帧(\d+)$/, 'Frame $1');
  rule(/^第 (\d+) 组 帧(\d+) 横向$/, 'Group $1 · Frame $2 · horizontal');
  rule(/^第 (\d+) 组 帧(\d+) 纵向$/, 'Group $1 · Frame $2 · vertical');
  rule(/^第 (\d+) 组$/, 'Group $1');
  rule(/^横向 (-?\d+) \/ 纵向 (-?\d+)$/, 'H $1 / V $2');
  rule(/^位置超出范围 (-?\d+)–(-?\d+)，已调整为 (-?\d+)$/, 'Position out of range $1–$2, adjusted to $3');

  // ---- colour swatches ----
  rule(/^颜色 (\d+) — (#[0-9a-fA-F]+)$/, 'Colour $1 — $2');
  rule(/^颜色 (\d+)：单击选色，改色用下方颜色编辑器$/, 'Colour $1: click to pick; edit it with the colour editor below');
  rule(/^超出该素材调色板（(\d+) 色）$/, "Outside this asset's palette ($1 colours)");
  rule(/^(\d+) 色$/, '$1 colours');

  // ---- toolbar tooltips ----
  rule(/^复制选区 \(([^)]+)\)$/, 'Copy selection ($1)');
  rule(/^粘贴到当前选区左上角（无选区则居中）\(([^)]+)\)$/, 'Paste at the selection top-left (centred if none) ($1)');
  rule(/^(.+)（有框选时只翻转选区，否则翻转整帧）\(([^)]+)\)$/, function (m, a, b) {
    return tr(a) + ' (flips the selection only when a marquee exists, else the whole frame) (' + b + ')';
  });
  rule(/^(.+)（有框选时只翻转选区，否则翻转整块）\(([^)]+)\)$/, function (m, a, b) {
    return tr(a) + ' (flips the selection only when a marquee exists, else the whole block) (' + b + ')';
  });

  // ---- selection hint ----
  rule(/^选区 (\d+)×(\d+) @(-?\d+),(-?\d+) · 拖边调选区范围 \/ 拖角拉伸内容（松手确认） · 方向键平移 · Ctrl\+C\/X\/V 复制剪切粘贴 · H\/V 翻转 · Del 清除 · Esc 取消$/,
    'Selection $1×$2 @$3,$4 · drag edges to resize / corners to stretch (release to apply) · arrows move · Ctrl+C/X/V copy/cut/paste · H/V flip · Del clear · Esc cancel');

  // ---- spec badges / labels ----
  rule(/^(\d+) × (\d+) × (\d+)(?: \+ (\d+) 展示块)?$/, function (m, w, h, n, big) {
    return w + ' × ' + h + ' × ' + n + (big ? ' + ' + big + ' display blocks' : '');
  });
  rule(/^(\d+) × (\d+)(?: · (\d+) 帧)?$/, function (m, w, h, n) {
    return w + ' × ' + h + (n ? ' · ' + n + ' frames' : '');
  });
  rule(/^4 套 · (\d+) 块$/, '4 sets · $1 blocks');
  rule(/^(套 \d+ · (?:单角色|双角色)) · (基础帧|展示帧) (\d+)\/(\d+)$/, function (m, a, r, p, t) {
    return tr(a) + ' · ' + tr(r) + ' ' + p + '/' + t;
  });
  rule(/^(.+) · (套 \d+ · (?:单角色|双角色) · (?:基础帧|展示帧) \d+\/\d+) (\d+×\d+)$/, function (m, a, b, c) {
    return tr(a) + ' · ' + tr(b) + ' ' + c;
  });
  rule(/^(.+) · (基础帧|展示帧) (\d+)\/(\d+)（(\d+)×(\d+)）$/, function (m, a, r, p, t, w, h) {
    return tr(a) + ' · ' + tr(r) + ' ' + p + '/' + t + ' (' + w + '×' + h + ')';
  });
  rule(/^(.+) · 帧 (\d+)\/(\d+)（(\d+)×(\d+)）$/, function (m, a, p, t, w, h) {
    return tr(a) + ' · frame ' + p + '/' + t + ' (' + w + '×' + h + ')';
  });
  rule(/^角色(\d+)服装帧 ([AB]) (\d+)×(\d+)$/, 'Character $1 outfit frame $2 $3×$4');
  rule(/^角色(\d+)服装帧 ([AB])$/, 'Character $1 outfit frame $2');
  rule(/^(.+?) (\d+)×(\d+)( · (\d+) 帧)?$/, function (m, a, w, h, f1, n) {
    return tr(a) + ' ' + w + '×' + h + (n ? ' · ' + n + ' frames' : '');
  });

  // ---- frame strip ----
  rule(/^套(\d+)$/, 'Set $1');
  rule(/^清空套(\d+)$/, 'Clear set $1');
  rule(/^清空套 (\d+) 的画板（套 1 为空时其余套不再填充）$/, 'Clear set $1 canvas (when set 1 is empty, other sets stop filling)');
  rule(/^清空套 (\d+) 的画板（清空后按套 1 填充）$/, 'Clear set $1 canvas (refills from set 1 after clearing)');
  rule(/^已清空套 (\d+)：其余套不再自动填充$/, 'Set $1 cleared: other sets will no longer auto-fill');
  rule(/^已清空套 (\d+)：该套将按套 1 填充$/, 'Set $1 cleared: this set will fill from set 1');
  rule(/^帧 (\d+)（(\d+)×(\d+)）( · 展示块)?$/, function (m, n, w, h, big) {
    return 'Frame ' + n + ' (' + w + '×' + h + ')' + (big ? ' · display block' : '');
  });
  rule(/^套([一二三四五六七八九十]+)$/, function (m, cn) { return 'Set ' + cnNum(cn); });

  // ---- toasts & status messages (app.js) ----
  rule(/^进入自制人物出错：(.+)$/, function (m, e) { return 'Character Studio error: ' + tr(e); });
  rule(/^从已导入的 PS ROM 中重新选择「(.+)」模板$/, function (m, l) { return 'Pick a different “' + tr(l) + '” template from the imported PS ROM'; });
  rule(/^重新选择(.+)模板$/, function (m, l) { return 'Choose a different ' + tr(l) + ' template'; });
  rule(/^已切换到：(.+) \((\d+)×(\d+)\)$/, function (m, l, w, h) { return 'Switched to: ' + tr(l) + ' (' + w + '×' + h + ')'; });
  rule(/^已应用调色板：(.+)$/, function (m, n) { return 'Palette applied: ' + tr(n); });
  rule(/^资源 JPG 导入失败：(.+)$/, function (m, e) { return 'Item JPG import failed: ' + tr(e); });
  rule(/^图片导入失败：(.+)$/, function (m, e) { return 'Image import failed: ' + tr(e); });
  rule(/^参考图已导入第 (\d+) 帧（(.+)），按图片取 16 色并降色到 (\d+)×(\d+)$/, function (m, n, fit, w, h) {
    return 'Reference image imported into frame ' + n + ' (' + tr(fit) + '), 16 colours sampled and reduced to ' + w + '×' + h;
  });
  rule(/^已按序(.+)导入 (\d+) 张图片到第 (\d+)–(\d+) 帧（统一 16 色调色板）/, function (m, fit, n, a, b) {
    return 'Imported ' + n + ' images in order (' + tr(fit) + ') into frames ' + a + '–' + b + ' (unified 16-colour palette)';
  });
  rule(/；超出 (\d+) 张已忽略/, '; $1 extra ignored');
  rule(/^资源已导入 (\d+) (帧|块)（(\d+) 色 → 已调整为 15 色）$/, function (m, n, u, c) {
    return 'Item imported: ' + n + ' ' + (u === '块' ? 'blocks' : 'frames') + ' (' + c + ' colours → reduced to 15)';
  });
  rule(/^资源已导入 (\d+) (帧|块)（(\d+) 色）$/, function (m, n, u, c) {
    return 'Item imported: ' + n + ' ' + (u === '块' ? 'blocks' : 'frames') + ' (' + c + ' colours)';
  });
  rule(/^已导出第 (\d+) 帧 PNG（(\d+)×(\d+)）$/, 'Exported frame $1 PNG ($2×$3)');
  rule(/^单帧图片导出失败：(.+)$/, function (m, e) { return 'Single-frame export failed: ' + tr(e); });
  rule(/^已导出 (\d+) 张单帧 PNG（ZIP 打包）$/, 'Exported $1 single-frame PNGs (ZIP)');
  rule(/^批量导出失败：(.+)$/, function (m, e) { return 'Batch export failed: ' + tr(e); });
  rule(/^显示名不符合要求：(.+)$/, function (m, e) { return 'Invalid display name: ' + tr(e); });
  rule(/^资源导出失败：(.+)$/, function (m, e) { return 'Item export failed: ' + tr(e); });
  rule(/^当前资源：(.+)（4 套 · 28 块）$/, function (m, l) { return 'Current asset: ' + tr(l) + ' (4 sets · 28 blocks)'; });
  rule(/^当前资源：(.+)（(\d+)×(\d+)）$/, function (m, l, w, h) { return 'Current asset: ' + tr(l) + ' (' + w + '×' + h + ')'; });
  rule(/^已保留「(.+)」当前绘制内容，未套用导入模板$/, function (m, l) { return 'Kept the current “' + tr(l) + '” drawing; imported template not applied'; });
  rule(/^已保留「(.+)」当前绘制内容，未套用模板$/, function (m, l) { return 'Kept the current “' + tr(l) + '” drawing; template not applied'; });
  rule(/^当前「(.+)」画板已有绘制内容，套用模板会覆盖它，确定继续？$/, function (m, l) {
    return 'The “' + tr(l) + '” canvas already has content and applying a template will overwrite it. Continue?';
  });

  // ---- clothes / accessory try-on preview ----
  rule(/^服装组 (\d+)$/, 'Outfit group $1');
  rule(/^默认衣服 组(\d+)$/, 'Default outfit group $1');
  rule(/^(.+) · 服装组(\d+)$/, function (m, a, b) { return tr(a) + ' · outfit group ' + b; });
  rule(/^(.+) · (服装组 \d+|不叠服装)$/, function (m, a, b) { return tr(a) + ' · ' + (b === '不叠服装' ? 'no outfit' : tr(b).toLowerCase()); });
  rule(/^(.+) · 饰品$/, function (m, a) { return tr(a) + ' · accessory'; });
  rule(/^饰品帧 (\d+)\/(\d+) · 预览随编辑实时同步$/, 'Accessory frame $1/$2 · preview updates live while editing');
  rule(/^角色帧(\d+) · 饰品位置 (-?\d+),(-?\d+)$/, 'Character frame $1 · accessory at $2,$3');
  rule(/^角色帧(\d+) · 头部装饰位置$/, 'Character frame $1 · head accessory position');
  rule(/^套(\d+) 未单独绘制 · 自动适配自套1$/, 'Set $1 not drawn separately · auto-fits from set 1');
  rule(/^套(\d+) 尚未绘制 · 当前角色无衣服$/, 'Set $1 not drawn yet · this character has no outfit');
  rule(/^套(\d+) · 预览随编辑实时同步$/, 'Set $1 · preview updates live while editing');
  rule(/^帧(\d+) → (.+)$/, function (m, n, l) { return 'Frame ' + n + ' → ' + tr(l); });
  rule(/^服装 ([AB])(\d+)$/, 'Outfit $1$2');
  rule(/^帧(\d+) · 不叠衣$/, 'Frame $1 · no outfit');
  rule(/^正在编辑套(\d+) → 切到套(\d+)角色 (.+)$/, function (m, a, b, c) {
    return 'Editing set ' + a + ' → switched to set ' + b + ' character ' + c;
  });

  // ---- character animation panel ----
  rule(/^已暂停 · 帧 (\d+)$/, 'Paused · frame $1');
  rule(/^(\d+) 步 · (\d+)ms\/步$/, '$1 steps · $2 ms/step');
  rule(/^步 (\d+)\/(\d+)$/, 'Step $1/$2');
  rule(/^缺少角色帧 (\d+)$/, 'Missing character frame $1');
  rule(/^饰品：(.+)$/, function (m, a) { return 'Accessory: ' + tr(a); });
  rule(/^饰品位置（第 (\d+) 组 帧(\d+)） (.+)$/, function (m, g, f, pos) {
    return 'Accessory position (group ' + g + ' frame ' + f + ') ' + pos;
  });
  rule(/^默认饰品位置 (.+)$/, 'Default accessory position $1');
  rule(/^菜单按钮：(.+)$/, function (m, a) { return 'Menu button: ' + tr(a); });
  rule(/^帧 (\d+)$/, 'Frame $1');

  // ---- persona-designer catalogue labels / details ----
  rule(/^(食物|零食|玩具)(\d*)帧(\d+)$/, function (m, base, idx, n) {
    return tr(base) + (idx ? ' #' + idx : '') + ' frame ' + n;
  });
  rule(/^服装套(\d+)([AB]\d+)$/, 'Outfit set $1 $2');
  rule(/^配饰(\d+)-大(\d*)$/, function (m, n, b) { return 'Acc ' + n + ' big' + (b ? ' ' + b : ''); });
  rule(/^配饰大(\d*)$/, function (m, b) { return 'Acc big' + (b ? ' ' + b : ''); });
  rule(/^配饰(\d+)-小(\d+)$/, 'Acc $1 small $2');
  rule(/^配饰小(\d+)$/, 'Acc small $1');
  rule(/^壁纸(\d+)$/, 'Wallpaper $1');
  rule(/^按钮(\d+)$/, 'Button $1');
  rule(/^角色帧(\d+)$/, 'Character frame $1');
  rule(/^成人立绘(\d+)$/, 'Adult portrait $1');
  rule(/^服装A(\d+)$/, 'Outfit A$1');
  rule(/^服装B(\d+)$/, 'Outfit B$1');
  rule(/^角色(\d+)服A(\d+)$/, 'Char $1 outfit A$2');
  rule(/^角色(\d+)服B(\d+)$/, 'Char $1 outfit B$2');
  rule(/^角色(\d+)服装帧 A (\d+)×(\d+)$/, 'Character $1 outfit frame A $2×$3');
  rule(/^角色(\d+)服装帧 B (\d+)×(\d+)$/, 'Character $1 outfit frame B $2×$3');
  rule(/^(食物组|零食组|玩具动画帧)(?: · 记录(\d+))? (\d+)×(\d+)$/, function (m, base, rec, w, h) {
    return tr(base) + (rec ? ' · record ' + rec : '') + ' ' + w + '×' + h;
  });
  rule(/^服装套装 (\d+) · ([AB]\d+) (\d+)×(\d+)$/, 'Outfit set $1 · $2 $3×$4');
  rule(/^配饰组 (\d+) · (配饰大|配饰小) (\d+)×(\d+)$/, function (m, set, kind, w, h) {
    return 'Accessory set ' + set + ' · ' + tr(kind) + ' ' + w + '×' + h;
  });
  rule(/^安装\/下载动画中从天而降的一排图案（固件横向重复铺设） · (\d+)×(\d+)$/, 'A row of patterns falling from the sky during install/download animation (tiled horizontally by firmware) · $1×$2');
  rule(/^(角色帧|成人立绘|配饰小|配饰大|食物\/道具|按钮图标|导航栏背景|服装帧 A|服装帧 B) (\d+)×(\d+)$/, function (m, a, w, h) {
    return tr(a) + ' ' + w + '×' + h;
  });
  rule(/^按钮图标 · (.+)$/, function (m, a) { return 'Button icon · ' + tr(a); });
  rule(/^按钮 (\d+)$/, 'Button $1');

  // ---- persona-designer records & status ----
  // asset pack import / thumbnail drag swap
  rule(/^已按尺寸和命名导入 (\d+) 个素材$/, 'Imported $1 assets by size and name');
  rule(/^已按尺寸和命名导入 (\d+) 个素材，跳过 (\d+) 个（尺寸或命名不匹配）$/, 'Imported $1 assets by size and name; skipped $2 (size or name mismatch)');
  rule(/^已按尺寸和命名导入 (\d+) 个素材，跳过 (\d+) 个（尺寸或命名不匹配）：(.+)$/, 'Imported $1 assets by size and name; skipped $2 (size or name mismatch): $3');
  rule(/^没有匹配到任何素材（共 (\d+) 张）：请检查图片尺寸与命名$/, 'No assets matched (out of $1 images): check image sizes and file names');
  rule(/^已交换「(.+)」与「(.+)」的位置$/, function (m, a, b) { return 'Swapped positions of “' + tr(a) + '” and “' + tr(b) + '”'; });
  rule(/^无法交换「(.+)」与「(.+)」：尺寸或色数不一致$/, function (m, a, b) { return 'Cannot swap “' + tr(a) + '” and “' + tr(b) + '”: size or colour count differs'; });
  rule(/^已保留自制人物当前绘制的 (\d+) 个素材，未套用导入模板$/, 'Kept $1 edited Character Studio assets; imported template not applied');
  rule(/^切换人物模板会丢弃当前已修改的 (\d+) 个素材，继续？$/, 'Switching character templates discards $1 modified assets. Continue?');
  rule(/^切换模板会丢弃当前已修改的 (\d+) 个素材，继续？$/, 'Switching templates discards $1 modified assets. Continue?');
  rule(/^超出可用 (\d+) 字符$/, 'Exceeds the available $1 characters');
  rule(/^显示名非法：(.+)$/, function (m, e) { return 'Invalid display name: ' + tr(e); });
  rule(/^导入失败：(.+)$/, function (m, e) { return 'Import failed: ' + tr(e); });
  rule(/^载入(.+)模板$/, function (m, k) { return 'Load ' + tr(k) + ' template'; });
  rule(/^选择人物后自动加载对应的带衣服 \/ 不带衣服模板（(.+)）$/, function (m, k) {
    return 'Picking a character auto-loads the matching dressed / undressed template (' + tr(k) + ')';
  });
  rule(/^载入当前人物模板：(.+) · (.*)$/, function (m, a, b) {
    return 'Load current character template: ' + tr(a) + (b ? ' · ' + b : '');
  });
  rule(/^已指定：(.+)（(.+) ID (.+)）3 次触发变身$/, function (m, verb, what, id) {
    return 'Assigned: ' + tr(verb) + ' (' + tr(what) + ' ID ' + id + ') — triggers transform after 3 uses';
  });
  rule(/^点此指定该(.+)（ID (.+)）为变身触发物（(.+) 3 次触发变身）$/, function (m, what, id, verb) {
    return 'Click to set this ' + tr(what) + ' (ID ' + id + ') as the transform trigger (' + tr(verb) + ' — 3 triggers transform)';
  });
  rule(/^请选择要指定的(.+)记录（记录 ID 无效）$/, function (m, what) { return 'Select the ' + tr(what) + ' record to assign (invalid record ID)'; });
  rule(/^未找到路线为 (.+) 的该(.+)记录$/, function (m, sig, what) { return 'No ' + tr(what) + ' record with route ' + sig + ' found'; });
  rule(/^已指定变身触发物：(.+)，导出时生效$/, function (m, l) { return 'Transform trigger set: ' + tr(l) + ' (applied on export)'; });
  rule(/^指定变身写回失败：未找到 (.+)(.*) 目标记录（保持原样）$/, function (m, what, extra) {
    return 'Transform write-back failed: no target ' + tr(what) + tr(extra) + ' record found (left as-is)';
  });
  rule(/^已指定角色性别：(.+)，导出时写回角色块 \+0x06$/, function (m, g) {
    return 'Character gender set: ' + tr(g) + ' (written to character block +0x06 on export)';
  });
  rule(/^模板载入失败：(.+)$/, function (m, e) { return 'Template load failed: ' + tr(e); });
  rule(/^已载入 (.+)：(\d+) 个可改素材 \/ (\d+) 项$/, function (m, f, a, b) { return 'Loaded ' + f + ': ' + a + ' editable assets / ' + b + ' items'; });
  rule(/^已载入单品道具卡 (.+)：可编辑作品名 \/ 内部编号 \/ 道具显示名$/, function (m, f) {
    return 'Loaded item card ' + f + ': work name / internal code / item display name are editable';
  });
  rule(/^(.+) · 新增记录 (\d+)×(\d+)（导出时写入记录链）$/, function (m, l, w, h) {
    return tr(l) + ' · new record ' + w + '×' + h + ' (written to record chain on export)';
  });
  rule(/^已新增(.+)记录（(\d+) 帧，ID (0x[0-9A-Fa-f]+)），导出时写入记录链$/, function (m, what, n, id) {
    return 'Added ' + tr(what) + ' record (' + n + ' frames, ID ' + id + '), written to record chain on export';
  });
  rule(/^已删除新增(.+)记录（ID (.+)），导出时不再写入$/, function (m, what, id) {
    return 'Deleted added ' + tr(what) + ' record (ID ' + id + '); no longer written on export';
  });
  rule(/^已删除(.+)记录（ID (.+)），导出时从记录链移除$/, function (m, what, id) {
    return 'Deleted ' + tr(what) + ' record (ID ' + id + '); removed from record chain on export';
  });
  rule(/^已修改 (\d+) 条记录属性（导出时生效）$/, '$1 record attributes modified (applied on export)');
  rule(/^显示名过长（可用 (\d+) 字符）$/, 'Display name too long ($1 characters available)');
  rule(/^(.+) 块$/, function (m, n) { return n + ' blocks'; });
  rule(/^新增一条(.+)记录（导出时写入记录链）$/, function (m, what) { return 'Add a ' + tr(what) + ' record (written to record chain on export)'; });
  rule(/^删除该新增(.+)记录（导出时不再写入记录链）$/, function (m, what) { return 'Delete this added ' + tr(what) + ' record (no longer written to record chain on export)'; });
  rule(/^删除该(.+)记录（导出时从记录链移除，第 (\d+) 条）$/, function (m, what, n) {
    return 'Delete this ' + tr(what) + ' record (removed from record chain on export, #' + n + ')';
  });
  rule(/^该(.+)记录缺少有效 ID \/ 路线，无法指定变身$/, function (m, what) {
    return 'This ' + tr(what) + ' record lacks a valid ID / route; cannot assign a transform';
  });
  rule(/^已导入 (\d+) 张（超出素材数的 (\d+) 张已忽略）$/, 'Imported $1 images ($2 extra beyond asset count ignored)');
  rule(/^参考图已导入「(.+)」（原图 (\d+)×(\d+) 原尺寸居中贴入，不缩放），按图片取 16 色并降色到 (\d+)×(\d+)$/, function (m, n, w, h, a, b) {
    return 'Reference image imported into “' + tr(n) + '” (original ' + w + '×' + h + ' centred at original size, no scaling), 16 colours sampled and reduced to ' + a + '×' + b;
  });
  rule(/^参考图已导入「(.+)」（原图 (\d+)×(\d+) 原尺寸居中贴入，超出画板部分已裁剪，不缩放），按图片取 16 色并降色到 (\d+)×(\d+)$/, function (m, n, w, h, a, b) {
    return 'Reference image imported into “' + tr(n) + '” (original ' + w + '×' + h + ' centred at original size, clipped to the board, no scaling), 16 colours sampled and reduced to ' + a + '×' + b;
  });
  rule(/^参考图已导入「(.+)」，按图片取 16 色并降色到 (\d+)×(\d+)$/, function (m, n, a, b) {
    return 'Reference image imported into “' + tr(n) + '”, 16 colours sampled and reduced to ' + a + '×' + b;
  });
  rule(/^参考图导入失败：(.+)$/, function (m, e) { return 'Reference image import failed: ' + tr(e); });
  rule(/· 饰品位置表（已改）/, ' · accessory position table (edited)');
  rule(/· 饰品位置表（自带）/, ' · accessory position table (built-in)');
  rule(/· 饰品位置表/, ' · accessory position table');
  rule(/^记录属性写回失败：(.+)（该记录保持原样）$/, function (m, e) { return 'Record attribute write-back failed: ' + tr(e) + ' (record left as-is)'; });
  rule(/^台词写回失败：(.+)（文本保持原样）$/, function (m, e) { return 'Line write-back failed: ' + tr(e) + ' (text left as-is)'; });
  rule(/^显示名写回失败：(.+)$/, function (m, e) { return 'Display name write-back failed: ' + tr(e); });
  rule(/^已导出当前素材 PNG（(\d+)×(\d+)）$/, 'Exported the current asset PNG ($1×$2)');
  rule(/^正在导出 (\d+) 张素材 PNG…$/, 'Exporting $1 asset PNGs…');
  rule(/^已导出 (\d+) 张素材 PNG（ZIP 打包）$/, 'Exported $1 asset PNGs (ZIP)');
  rule(/^已生成 (.+)$/, function (m, n) { return 'Generated ' + n; });
  rule(/^生成结果自检失败：(.+)$/, function (m, e) { return 'Generated output self-check failed: ' + tr(e); });
  rule(/^生成失败：(.+)$/, function (m, e) { return 'Generation failed: ' + tr(e); });
  rule(/^道具卡写回失败：(.+)$/, function (m, e) { return 'Item card write-back failed: ' + tr(e); });
  rule(/^(\d+) 类$/, '$1 types');
  rule(/· 上下一对/, '· top/bottom pair');
  rule(/上下一对/, 'top/bottom pair');
  rule(/·10 图标/, '· 10 icons');
  rule(/· 上下/, '· top/bottom');
  rule(/^(\d+×) · (\d+)×(\d+) · (\d+) 色(.*) · 已改 (\d+)\/(\d+)$/, function (m, z, w, h, c, acc, e, t) {
    return z + ' · ' + w + '×' + h + ' · ' + c + ' colours' + (acc ? tr(acc) : '') + ' · edited ' + e + '/' + t;
  });
  rule(/^切换预览：(.+)$/, function (m, l) { return 'Switch preview: ' + tr(l); });
  rule(/^拖动调整饰品位置 · 层型(\d+) 帧(\d+) · dx=(-?\d+), dy=(-?\d+)$/, 'Drag to move accessory · layer $1 frame $2 · dx=$3, dy=$4');
  rule(/^拖动调整饰品位置 · 层型(\d+) 帧(\d+)$/, 'Drag to move accessory · layer $1 frame $2');
  rule(/^饰品 (-?\d+),(-?\d+)$/, 'Accessory $1,$2');
  rule(/^(.+) · 记录(\d+)$/, function (m, a, n) { return tr(a) + ' · record ' + n; });
  rule(/^(.+) · (.+) · (\d+)×(\d+) · (\d+) 色(?: · (.+))?$/, function (m, cat, short_, w, h, c, detail) {
    return tr(cat) + ' · ' + tr(short_) + ' · ' + w + '×' + h + ' · ' + c + ' colours' + (detail ? ' · ' + tr(detail) : '');
  });

  // ---- attribute panel / schema warnings ----
  rule(/^(.+)（0–9）$/, function (m, l) { return tr(l) + ' (0–9)'; });
  rule(/^成长维度 (.+)$/, function (m, l) { return 'Growth: ' + tr(l); });
  rule(/^成长维度 (.+) (-?\d+) 超出范围 0–9，已调整为 (-?\d+)$/, function (m, l, v, c) {
    return 'Growth ' + tr(l) + ' ' + v + ' out of range 0–9, adjusted to ' + c;
  });
  rule(/^(.+) 需为 (-?\d+–-?\d+) 的数字$/, function (m, l, r) { return tr(l) + ' must be a number in ' + r; });
  rule(/^(.+) (-?\d+) 超出范围 (-?\d+–-?\d+)，已调整为 (-?\d+)$/, function (m, l, v, r, c) {
    return tr(l) + ' ' + v + ' out of range ' + r + ', adjusted to ' + c;
  });
  rule(/^价格已设为 (\d+) G$/, 'Price set to $1 G');
  rule(/^已恢复 (.+) 默认属性$/, function (m, l) { return 'Restored default attributes for ' + tr(l); });
  rule(/^自定义属性数值 (-?\d+) 超出范围 (-?\d+–-?\d+)，已调整为 (-?\d+)$/, 'Custom attribute value $1 out of range $2, adjusted to $3');
  rule(/^最多添加 (\d+) 个自定义属性$/, 'Up to $1 custom attributes');
  rule(/^(.+) 不是有效数字，已使用默认值 (.+)$/, function (m, l, d) { return tr(l) + ' is not a valid number; using default ' + d; });
  rule(/^自定义属性 (.+) (-?\d+) 超出范围 (-?\d+–-?\d+)，已调整为 (-?\d+)$/, function (m, n, v, r, c) {
    return 'Custom attribute ' + n + ': ' + v + ' out of range ' + r + ', adjusted to ' + c;
  });

  // ---- item import ----
  rule(/^三帧合并共 (\d+) 色，超过 15 色，已自动量化到 15 色（部分颜色会合并）$/, 'Three merged frames total $1 colours; over 15, auto-quantized to 15 (some colours merged)');
  rule(/^合并 (\d+) 块共 (\d+) 色，超过 15 色，已自动量化到 15 色（部分颜色会合并）$/, 'Merged $1 blocks total $2 colours; over 15, auto-quantized to 15 (some colours merged)');
  rule(/^(.+)资源需要 (\d+) 个图像块（4 套 × 7），当前文件为 (\d+) 个，可能不是(.+)资源$/, function (m, a, n, got, b) {
    return tr(a) + ' needs ' + n + ' image blocks (4 sets × 7) but the file has ' + got + ' — it may not be a ' + tr(b) + ' item';
  });
  rule(/^(.+)资源需要 (\d+) 个图像块（(.+)），当前文件为 (\d+) 个，可能不是(.+)资源$/, function (m, a, n, dims, got, b) {
    return tr(a) + ' needs ' + n + ' image blocks (' + dims + ') but the file has ' + got + ' — it may not be a ' + tr(b) + ' item';
  });
  rule(/^第 (\d+) 块尺寸不符（(.+) (基础帧|展示帧) 需要 (\d+)×(\d+)，文件为 (\d+)×(\d+)）$/, function (m, n, set, role, w, h, fw, fh) {
    return 'Block ' + n + ' size mismatch (' + tr(set) + ' ' + tr(role) + ' needs ' + w + '×' + h + ', file has ' + fw + '×' + fh + ')';
  });
  rule(/^第 (\d+) 块尺寸不符（需要 (\d+)×(\d+)，文件为 (\d+)×(\d+)）$/, 'Block $1 size mismatch (needs $2×$3, file has $4×$5)');
  rule(/^发现 (\d+) 处空白块，已按空白帧导入（导出时仍留空）$/, 'Found $1 blank blocks, imported as blank frames (kept blank on export)');
  rule(/^发现 (\d+) 处空白块，已按空白帧导入$/, 'Found $1 blank blocks, imported as blank frames');
  rule(/^图像块尺寸与当前规格不符（需要 (\d+)×(\d+)，文件为 (.+)）$/, 'Image block size does not match the current spec (needs $1×$2, file has $3)');
  rule(/^文件含 (\d+) 个 (\d+)×(\d+) 图像块，仅取前 (\d+) 帧$/, 'File contains $1 image blocks of $2×$3; only the first $4 frames are used');
  rule(/^仅解析到 (\d+) 帧，其余 (\d+) 帧补为空帧$/, 'Only $1 frames parsed; the remaining $2 frames are filled as blank');
  rule(/^已忽略 (\d+) 个非 (\d+)×(\d+) 图像块（(.+)）；展示块导出时由第 1 帧放大派生$/, 'Ignored $1 non-$2×$3 image blocks ($4); the display block is derived by scaling frame 1 on export');

  // ---- codec / format errors ----
  rule(/^不支持的字符: (.+)$/, function (m, c) { return 'Unsupported character: ' + tr(c); });
  rule(/^花括号占位符格式不正确: (.+)$/, function (m, c) { return 'Malformed brace placeholder: ' + tr(c); });
  rule(/^角色名\/台词只支持 a-z、空格、句点、音符 ♪: (.+)$/, function (m, c) { return 'Character name/line only supports a-z, space, period and ♪: ' + tr(c); });
  rule(/^短路名过长（最多 (\d+) 字，当前 (\d+) 字）$/, 'Short name too long (max $1 characters, now $2)');
  rule(/^台词过长（最多 (\d+) 字，当前 (\d+) 字）$/, 'Line too long (max $1 characters, now $2)');
  rule(/^显示名过长（可用 (\d+) 字符，实际 (\d+)）$/, 'Display name too long ($1 characters available, $2 used)');
  rule(/^缺少 (.+) 记录模板$/, function (m, t) { return 'Missing ' + tr(t) + ' record template'; });
  rule(/^未识别路由 0x([0-9a-f]+)\/0x([0-9a-f]+)$/, 'Unrecognized route 0x$1/0x$2');
  rule(/^路由：(.+)$/, function (m, r) { return 'Route: ' + tr(r); });
  rule(/^TAMAGO 记录校验和正确（(\d+) 字节）$/, 'TAMAGO record checksum OK ($1 bytes)');
  rule(/^Part A 预览图为有效 JPEG（(\d+) 字节）$/, 'Part A preview is a valid JPEG ($1 bytes)');
  rule(/^记录占用 (\d+) \/ (\d+) 字节（(\d+)%）$/, 'Record usage $1 / $2 bytes ($3%)');
  rule(/^名字「(.+)」含不支持的字符：请用假名\/英文\/数字\/空格等可显示字符改名$/, function (m, n) {
    return 'Name “' + n + '” contains unsupported characters: use displayable characters such as kana / English / digits / spaces';
  });
  rule(/^名字「(.+)」过长（(\d+)\/(\d+) 字），请缩短改名$/, function (m, n, a, b) {
    return 'Name “' + n + '” is too long (' + a + '/' + b + ' characters); shorten it';
  });

  // ---- PS ROM importer ----
  rule(/^默认 · /, 'Default · ');
  rule(/^商店 (\d+)G · /, 'Shop $1G · ');
  rule(/· 3小\+1大 ·/, '· 3 small + 1 big ·');
  rule(/饱腹\+(\d+)/, 'hunger +$1');
  rule(/心情\+(\d+)/, 'mood +$1');
  rule(/· 主题(\d+)/, '· theme $1');
  rule(/· 上\+下一对/, '· top+bottom pair');
  rule(/·10 图标一套/, '· 10 icons per set');
  rule(/^(.+) · 主题(\d+)$/, function (m, a, n) { return a + ' · theme ' + n; });
  rule(/^(.+) 编码校验失败$/, function (m, id) { return tr(id) + ' encoding check failed'; });
  rule(/^(.+) 导入自检失败: (.+)$/, function (m, id, e) { return tr(id) + ' import self-check failed: ' + tr(e); });
  rule(/^人物模板解析失败: (.+)$/, function (m, id) { return 'Character template parse failed: ' + id; });
  rule(/^VDP RLE 解码失败: (.+)$/, 'VDP RLE decode failed: $1');
  rule(/^VDP 记录超出容量: (.+)$/, 'VDP record exceeds capacity: $1');
  rule(/^新 VDP 校验失败: (.+)$/, 'New VDP checksum failed: $1');
  rule(/^新 VDP RLE 回环失败: (.+)$/, 'New VDP RLE round-trip failed: $1');
  rule(/^VDP 落盘自检失败: (.+)$/, 'VDP write-back self-check failed: $1');
  rule(/^(.+)（从 ROM 解析替换）$/, function (m, a) { return tr(a) + ' (parsed from ROM)'; });
  rule(/^角色 (\d+)$/, 'Character $1');
  rule(/^挑模板 · 经典画布 \/ 自制人物$/, 'Pick templates · Classic Canvas / Character Studio');
  rule(/^导入 ROM 后已自动套用默认素材。下面可分别为「经典画布」和「自制人物」挑选要使用的 ROM 素材，点「应用所选模板」生效。$/, 'Default assets are applied automatically after importing a ROM. Below you can pick ROM assets for “Classic Canvas” and “Character Studio” separately, then click “Apply selected template”.');
  rule(/^两块可分别挑选，默认已各选一个最佳候选。$/, 'The two parts are picked separately; a best candidate is preselected for each.');
  rule(/^恢复默认模板$/, 'Restore default template');
  rule(/^应用所选模板$/, 'Apply selected template');
  rule(/^PS ROM 模板已更新：(\d+) 类经典画布 \/ (\d+) 套自制人物模板（按所选人物自动匹配带衣服 \/ 不带衣服）\/ (\d+) 只角色$/, function (m, a, b, c) {
    return 'PS ROM templates updated: ' + a + ' classic canvas types / ' + b + ' Character Studio templates (dressed / undressed auto-matched to characters) / ' + c + ' characters';
  });
  rule(/^已自动套用 PS ROM 模板：(\d+) 类经典画布 \/ (\d+) 套自制人物模板（按所选人物自动匹配带衣服 \/ 不带衣服）\/ (\d+) 只角色$/, function (m, a, b, c) {
    return 'PS ROM templates applied automatically: ' + a + ' classic canvas types / ' + b + ' Character Studio templates (dressed / undressed auto-matched to characters) / ' + c + ' characters';
  });
  rule(/^替换失败：(.+)$/, function (m, e) { return 'Replace failed: ' + tr(e); });
  rule(/^PS ROM 解析失败：(.+)$/, function (m, e) { return 'PS ROM parse failed: ' + tr(e); });
  rule(/^(芯片 ROM|主机 ROM) · ([\d.]+) MB · 解析出 (\d+) 个素材块(?: \/ (\d+) 组角色动画)?。导入时已自动套用默认，下方可分别重挑。$/, function (m, kind, size, blocks, chars) {
    return tr(kind) + ' · ' + size + ' MB · parsed ' + blocks + ' asset blocks' + (chars ? ' / ' + chars + ' character animation sets' : '') + '. Defaults were applied on import; you can re-pick them below.';
  });
  rule(/^(\d+) 个候选 · 点缩略图即刻替换该模块$/, '$1 candidates · click a thumbnail to replace this module immediately');
  rule(/^(.+) · (\d+) 个候选 · 点缩略图即刻替换该模块$/, function (m, d, n) {
    return tr(d) + ' · ' + n + ' candidates · click a thumbnail to replace this module immediately';
  });
  rule(/^选择模板 · (.+) · (.+)$/, function (m, g, c) { return 'Pick template · ' + tr(g) + ' · ' + tr(c); });
  rule(/^选择 (.+) · (\d+)×(\d+)(?: · (.+))?$/, function (m, l, w, h, extra) {
    return 'Choose ' + tr(l) + ' · ' + w + '×' + h + (extra ? ' · ' + tr(extra) : '');
  });
  rule(/^已为「(.+) · (.+)」选好素材(?:，菜单图标同步切到主题(\d+))?$/, function (m, g, c, th) {
    return 'Selected an asset for “' + tr(g) + ' · ' + tr(c) + '”' + (th ? ', menu icons switched to theme ' + th : '');
  });
  rule(/^展开其余 (\d+) 个候选$/, 'Show $1 more candidates');
  rule(/^已按所选人物加载(?:「(.+)」模板|模板)$/, function (m, l) {
    return 'Loaded ' + (l ? 'the “' + tr(l) + '” template' : 'the template') + ' for the selected character';
  });
  rule(/^已替换「(.+) · (.+)」模板(?:，菜单图标同步切到主题(\d+))?$/, function (m, g, p, th) {
    return 'Replaced the “' + tr(g) + ' · ' + tr(p) + '” template' + (th ? ', menu icons switched to theme ' + th : '');
  });
  rule(/^正在解析 ROM: (.+) …$/, 'Parsing ROM: $1 …');
  rule(/^(.+) · (\d+) 个候选$/, function (m, d, n) { return tr(d) + ' · ' + n + ' candidates'; });
  rule(/^(\d+)×(\d+)$/, '$1×$2');

  PS.I18N_ZH = ZH;
  PS.I18N_RULES = RULES;
})(window.PS = window.PS || {});
