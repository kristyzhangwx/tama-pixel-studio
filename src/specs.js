// specs.js — resource type registry (config-driven, extension without core changes)
// All sizes are measured from real P's resource JPG samples in tamagotchi/resources.
(function (PS) {
  'use strict';

  // Shared palette rules: 16 slots, index 0 is transparent and pinned to top.
  const PALETTE_RULE = { size: 16, transparentIndex: 0, editable: true };

  // 20 preset palettes for quick switching. Each entry is 15 usable colours
  // (slots 1..15); slot 0 is always the transparent sentinel added below.
  // Colours are ordered light -> mid -> dark so pixel art keeps a usable ramp.
  const PALETTES = [
    { id: 'tama', name: '拓麻经典', nameEn: 'Tama Classic', colors: [
      '#1A1C2C', '#2B3A55', '#3E6B9E', '#6BB3C4', '#7FC8A9', '#457A5E',
      '#F6F1E3', '#D8C9A8', '#A47146', '#D94F3D', '#F28C4B', '#F5C85B',
      '#C74B7A', '#8E6396', '#566273',
    ] },
    { id: 'dopamine', name: '多巴胺', nameEn: 'Dopamine', colors: [
      '#FFFFFF', '#FFE066', '#FF9F1C', '#FF6B35', '#FF3B6B', '#FF70A6', '#B983FF', '#7B61FF',
      '#4CC9F0', '#2EC4B6', '#43AA8B', '#90BE6D', '#6A4C93', '#3D2C5A', '#1A1423',
    ] },
    { id: 'retro', name: '复古风', nameEn: 'Retro', colors: [
      '#F7F0DC', '#E8D5A8', '#D4A15D', '#B5653A', '#8C3F2E', '#5E2B24', '#3A2420', '#7C8256',
      '#A39B6B', '#6B705C', '#8A9A9B', '#5C6B73', '#8C6A7A', '#B08A72', '#2B2622',
    ] },
    { id: 'girly', name: '少女风', nameEn: 'Girly', colors: [
      '#FFFFFF', '#FFF0F5', '#FFD6E8', '#FFB3D1', '#FF8FB8', '#F06292', '#FFE4B5', '#FFDAB9',
      '#E6C8FF', '#C9A7E8', '#B5E8D0', '#A0D8C8', '#9B7BA8', '#7A5C78', '#4A3547',
    ] },
    { id: 'classic', name: '原厂柔和', nameEn: 'Soft Classic', colors: [
      '#FFFFFF', '#F4E3C4', '#E8B87E', '#C96F4A', '#7E3B2A', '#3B2A33', '#5A6E7A', '#9FB8C4',
      '#7ED6C1', '#3E9C8C', '#4A7FC1', '#8FA7E8', '#FF8FB1', '#C95C8A', '#FFC107',
    ] },
    { id: 'candy', name: '糖果', nameEn: 'Candy', colors: [
      '#FFFFFF', '#FFF3B0', '#FFD84D', '#FF9F68', '#FF6B8A', '#FF4D79', '#E83E8C', '#C77DFF',
      '#9D7BFF', '#6FC3FF', '#41D3C4', '#5FD38C', '#8C5A9E', '#5A3A6B', '#2E1E38',
    ] },
    { id: 'macaron', name: '马卡龙', nameEn: 'Macaron', colors: [
      '#FFFFFF', '#FFF7F0', '#FFE2D9', '#FFC9B9', '#F7B2B2', '#FFE9F0', '#F4C6E0', '#E2C6ED',
      '#C9D8F0', '#AECBEA', '#D4EDD6', '#AFE0C4', '#BA9CC7', '#8E7A9E', '#5E5268',
    ] },
    { id: 'forest', name: '森系', nameEn: 'Forest', colors: [
      '#F4F1E1', '#DEE3B8', '#BFD49A', '#95B86A', '#6B9B4E', '#4A7A3A', '#345C30', '#233F28',
      '#D9C68C', '#B59A5C', '#8A6F3C', '#6B5330', '#9CB79B', '#5C7A63', '#2A3A2C',
    ] },
    { id: 'ocean', name: '海洋', nameEn: 'Ocean', colors: [
      '#F7FBFF', '#DCEEF7', '#B4DCEC', '#7FC6E0', '#4AA3CB', '#2C7BA8', '#1B5A82', '#123C5E',
      '#FFF0D4', '#F3D9A0', '#D9B87C', '#7FCFC0', '#48A99B', '#2E6B6B', '#1C3B4A',
    ] },
    { id: 'sky', name: '天空', nameEn: 'Sky', colors: [
      '#FFFFFF', '#EAF6FF', '#C9E8FF', '#9AD2F5', '#6BB8EA', '#4395D1', '#2C6FAB', '#1D4A7A',
      '#FFE9B0', '#FFD07A', '#FFB088', '#F49FB6', '#8E86C9', '#5C5A9E', '#2E2E57',
    ] },
    { id: 'sakura', name: '樱花', nameEn: 'Sakura', colors: [
      '#FFFFFF', '#FFF5F8', '#FFE4EC', '#FFC9DA', '#FFA9C6', '#F78FB2', '#E86A96', '#FFE9C6',
      '#F5D9A8', '#E8C4C8', '#D9B7D4', '#BC9CC4', '#A67C9B', '#7E5A7A', '#4E364F',
    ] },
    { id: 'wafu', name: '和风', nameEn: 'Wafu', colors: [
      '#F5F1E6', '#E6DDC6', '#CCB992', '#AE8F5F', '#8C6239', '#6B4423', '#4A2E1B', '#2E1F16',
      '#C0392B', '#9E2B25', '#6E3B3B', '#3E4A5A', '#2B3A4A', '#7A8B8A', '#8FA89B',
    ] },
    { id: 'neon', name: '霓虹', nameEn: 'Neon', colors: [
      '#FFFFFF', '#F0E8FF', '#E0A9FF', '#C77DFF', '#9D4EDD', '#7B2CBF', '#FF5EDB', '#FF2E88',
      '#FF9E00', '#FFE600', '#39FF14', '#00FFD5', '#08BBE5', '#5B2A86', '#1A0B2E',
    ] },
    { id: 'gameboy', name: '像素绿', nameEn: 'GameBoy', colors: [
      '#E0F8CF', '#9ADC5F', '#6BAA3E', '#306B2E', '#0F380F', '#FFFFFF', '#D8E8C0', '#88B84A',
      '#4A7A32', '#1E4A1E', '#FFD166', '#EF6F6C', '#8E7CC3', '#5A5A7A', '#2B2B3D',
    ] },
    { id: 'sunset', name: '日落', nameEn: 'Sunset', colors: [
      '#FFF3E0', '#FFE0B2', '#FFC078', '#FF9F43', '#FF7043', '#F4511B', '#E5383B', '#C1123C',
      '#9D2B78', '#7A2E8E', '#5A2A82', '#3E2468', '#2B1E52', '#6B4C6E', '#24183A',
    ] },
    { id: 'mint', name: '薄荷', nameEn: 'Mint', colors: [
      '#FFFFFF', '#F0FFF8', '#D6F5E9', '#B2EAD4', '#85D9BC', '#57C7A3', '#36A98A', '#258570',
      '#1B6659', '#FFF4C2', '#F3E3A0', '#C9E8D8', '#9AC9BE', '#6E9C93', '#3A5A57',
    ] },
    { id: 'dessert', name: '奶油甜品', nameEn: 'Dessert', colors: [
      '#FFFBF5', '#FFF3E2', '#F5DFC0', '#E5C39A', '#CDA06C', '#AE7B4E', '#8A5A36', '#633C24',
      '#FFE0EC', '#F7B8CF', '#E88FAF', '#C86A90', '#FFF0B3', '#E8C87A', '#4A2E22',
    ] },
    { id: 'steampunk', name: '蒸汽朋克', nameEn: 'Steampunk', colors: [
      '#F2E8D5', '#DCC9A6', '#C4A46A', '#A6813F', '#8A6230', '#6B4423', '#4A2E1B', '#2E1F16',
      '#B87333', '#8C5A2B', '#6E3B1E', '#7A7A6E', '#5A5A50', '#3E3E38', '#24221E',
    ] },
    { id: 'ink', name: '水墨', nameEn: 'Ink Wash', colors: [
      '#FFFFFF', '#F2F2F2', '#E0E0E0', '#CCCCCC', '#B3B3B3', '#999999', '#808080', '#666666',
      '#4D4D4D', '#333333', '#1A1A1A', '#000000', '#8C6E5A', '#6E8C8A', '#3A4A5A',
    ] },
    { id: 'christmas', name: '圣诞', nameEn: 'Christmas', colors: [
      '#FFFFFF', '#F5F5E8', '#E8E4C8', '#FFD166', '#D4AF37', '#E63946', '#C1122B', '#8B1E2D',
      '#2A9D5C', '#1E7A48', '#14532D', '#6BB7A8', '#8E6E53', '#5E4632', '#2B2B2B',
    ] },
    { id: 'halloween', name: '万圣', nameEn: 'Halloween', colors: [
      '#F7F0DC', '#E8D9A8', '#FF9F1C', '#F47B20', '#D95F11', '#A83E09', '#7B2CBF', '#5A189A',
      '#3C096C', '#9DFF4F', '#6ABB3A', '#3E5A2A', '#4A4A5A', '#2E2E3A', '#14141C',
    ] },
  ];

  // New documents start with the Tama Classic set (index 0 = transparent).
  const DEFAULT_PALETTE_ID = 'tama';
  const DEFAULT_PALETTE = [null].concat(PALETTES[0].colors);

  // Each spec: id, label, size, frames, allowedSizes, sample dirs, notes.
  // `previewOnly: true` means the resource-JPG encoder is not yet reverse
  // engineered for this type (stage 2/3) — preview JPG export still works.

  // Clothes resource JPG sample layout (45/45 samples in resources/ps资源/衣服):
  // 28 image blocks = 4 sets × (5 base frames + 2 big display frames).
  // Sets 1/4 are the single-character variant (30×12 + 44×16); sets 2/3 are
  // the dual-character variant (30×16/30×18 + 44×24).
  function makeClothesSet(set, caption, bases, bigs) {
    const list = [];
    bases.forEach(d => list.push({ set, role: 'base', w: d[0], h: d[1] }));
    bigs.forEach(d => list.push({ set, role: 'big', w: d[0], h: d[1] }));
    list.caption = caption;
    return list;
  }
  const CLOTHES_SETS = [
    { set: 1, label: '套 1 · 单角色', caption: '5 小帧 30×12 + 2 大帧 44×16' },
    { set: 2, label: '套 2 · 双角色', caption: '5 小帧 30×16/30×18 + 2 大帧 44×24' },
    { set: 3, label: '套 3 · 双角色', caption: '5 小帧 30×16 + 2 大帧 44×24' },
    { set: 4, label: '套 4 · 单角色', caption: '5 小帧 30×12 + 2 大帧 44×16' },
  ];
  const CLOTHES_LAYOUT = [].concat(
    makeClothesSet(1, '套 1 · 单角色', [[30, 12], [30, 12], [30, 12], [30, 12], [30, 12]], [[44, 16], [44, 16]]),
    makeClothesSet(2, '套 2 · 双角色', [[30, 16], [30, 18], [30, 16], [30, 18], [30, 16]], [[44, 24], [44, 24]]),
    makeClothesSet(3, '套 3 · 双角色', [[30, 16], [30, 16], [30, 16], [30, 16], [30, 16]], [[44, 24], [44, 24]]),
    makeClothesSet(4, '套 4 · 单角色', [[30, 12], [30, 12], [30, 12], [30, 12], [30, 12]], [[44, 16], [44, 16]])
  );

  const SPECS = [
    {
      id: 'wallpaper', label: '壁纸', labelEn: 'Wallpaper',
      width: 128, height: 72, frames: 1,
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/背景墙纸', 'resources/拓麻歌子 PS 资料/PS-壁纸'],
      allowedSizes: [[128, 72]],
      hasAttrs: true,
      meta: ['title', 'serial', 'attrs'],
      note: '房间背景 / 待机壁纸，128×72，可设置价格、心情与五项成长属性。',
      priority: 1,
    },
    {
      id: 'food', label: '食物', labelEn: 'Meal',
      width: 24, height: 24, frames: 3,
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/食物', 'resources/拓麻歌子 PS 资料/PS-食物和零食'],
      allowedSizes: [[24, 24]],
      hasAttrs: true,
      meta: ['title', 'serial', 'attrs'],
      note: '正餐道具，24×24，固定 3 帧动画（喂食/开吃）。',
      priority: 2,
    },
    {
      id: 'snack', label: '零食', labelEn: 'Snack',
      width: 24, height: 24, frames: 3,
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/零食'],
      allowedSizes: [[24, 24]],
      hasAttrs: true,
      meta: ['title', 'serial', 'attrs'],
      note: '零食道具，24×24，固定 3 帧动画（喂食/开吃）。',
      priority: 3,
    },
    {
      id: 'accessory', label: '饰品', labelEn: 'Accessory',
      width: 30, height: 20, frames: 4,
      frameDims: [[30, 20], [30, 20], [30, 20], [44, 30]],
      frameRoles: ['base', 'base', 'base', 'big'],
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/饰品'],
      allowedSizes: [[30, 20], [44, 30], [24, 24]],
      hasAttrs: true,
      meta: ['title', 'serial', 'attrs'],
      note: '头盔/眼镜等饰品，30×20 固定 3 帧基础动画 + 1 个 44×30 展示块（第 4 帧，按实际像素独立编辑/导入/导出）；极少数 24×24 / 36×36 变体。',
      priority: 4,
    },
    {
      id: 'stamp', label: '邮票', labelEn: 'Stamp',
      width: 24, height: 24, frames: 1,
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/邮票', 'resources/拓麻歌子 PS 资料/PS-邮票卡'],
      allowedSizes: [[24, 24]],
      meta: ['title'],
      note: '邮件邮票图案，24×24。',
      priority: 5,
    },
    {
      id: 'recipe', label: '食谱', labelEn: 'Recipe',
      width: 32, height: 32, frames: 1,
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/食谱', 'resources/拓麻歌子 PS 资料/PS-食谱'],
      allowedSizes: [[32, 32]],
      meta: ['title'],
      note: '食谱卡图案，32×32。',
      priority: 6,
    },
    {
      id: 'toy', label: '玩具', labelEn: 'Toy',
      width: 32, height: 30, frames: 1,
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/玩具', 'resources/拓麻歌子 PS 资料/PS-道具'],
      allowedSizes: [[32, 30], [24, 24]],
      hasAttrs: true,
      meta: ['title', 'serial', 'attrs'],
      note: '玩具/道具，主流 32×30，少量 24×24。',
      priority: 7,
    },
    {
      id: 'clothes', label: '衣服', labelEn: 'Clothes',
      width: 30, height: 12, frames: 28,
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/衣服'],
      allowedSizes: [[30, 12], [30, 16], [30, 18], [44, 16], [44, 24]],
      hasAttrs: true,
      meta: ['title', 'serial', 'attrs'],
      frameLayout: CLOTHES_LAYOUT,
      sets: CLOTHES_SETS,
      note: '服装贴图：4 套 ×（5 个基础帧 + 2 个大展示帧），共 28 块；空白块表示未填写的套 / 帧。',
      priority: 8,
    },
    {
      id: 'letter', label: '信件', labelEn: 'Letter',
      width: 64, height: 48, frames: 1,
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/信件'],
      allowedSizes: [[64, 48]],
      meta: ['title'],
      note: '信件配图（尺寸待样本核对）。',
      priority: 10, tentative: true,
    },
    {
      id: 'scenery', label: '旅游场景', labelEn: 'Scenery',
      width: 128, height: 72, frames: 1,
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/旅游场景', 'resources/拓麻歌子 PS 资料/PS-旅游目的地'],
      allowedSizes: [[128, 72]],
      meta: ['title'],
      note: '旅游目的地场景（尺寸待样本核对）。',
      priority: 11, tentative: true,
    },
    {
      id: 'game', label: '游戏', labelEn: 'Game',
      width: 128, height: 72, frames: 1,
      palette: PALETTE_RULE,
      samples: ['resources/ps资源/游戏', 'resources/拓麻歌子 PS 资料/PS-游戏中心'],
      allowedSizes: [[128, 72]],
      meta: ['title'],
      note: '内置小游戏画面（尺寸待样本核对）。',
      priority: 12, tentative: true,
    },
  ];

  SPECS.sort((a, b) => a.priority - b.priority);

  function getSpec(id) {
    return SPECS.find(s => s.id === id) || null;
  }

  function getPalettePreset(id) {
    return PALETTES.find(p => p.id === id) || null;
  }

  // Build the 16-slot array (transparent slot 0 + 15 colours) for a preset id.
  function palettePresetColors(id) {
    const p = getPalettePreset(id);
    return p ? [null].concat(p.colors) : null;
  }

  PS.SPECS = SPECS;
  PS.PALETTES = PALETTES;
  PS.getSpec = getSpec;
  PS.getPalettePreset = getPalettePreset;
  PS.palettePresetColors = palettePresetColors;
  PS.DEFAULT_SPEC_ID = 'wallpaper';
  PS.DEFAULT_PALETTE_ID = DEFAULT_PALETTE_ID;
  PS.DEFAULT_PALETTE = DEFAULT_PALETTE;
})(window.PS = window.PS || {});
