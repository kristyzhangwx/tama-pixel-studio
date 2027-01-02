English | [简体中文](README.zh.md)

# Tama Pixel Studio · 拓麻像素工坊 (PS Custom Content Editor)

> A **fully offline, single-file** pixel-art creation platform for Tamagotchi P's custom characters and assets.
> Open one HTML file to draw custom characters, food, snacks, toys, accessories, room wallpapers and clothes, then export TAMAGO resource files installable on a P's. No installation, no network connection, no data uploads.

> **⚠️ Caution**: generated custom characters have not been fully tested and may cause **save data loss** or **device freezes**. Please use with caution and back up your device save data and important data in advance.

![Character Studio workspace](assets/preview/designer-screenshot.png)

![Main interface](assets/preview/app-screenshot.png)

---

## What it is for

This project is aimed at players and pixel artists who want to create original content for the **Tamagotchi P's**, designing custom characters and item assets that can be sent to the device:

- **Character Studio (core)**: start from a P's console ROM or chip ROM and build a complete "custom character card" — character animation frames, adult portraits, clothes A/B, food, snacks, toy animation frames, accessories, room wallpaper, navbar background, 10 button icons and a download icon. You can edit the character name, lines, display name, price, hunger / mood / five growth attributes. Add or delete food, snack, toy, accessory and wallpaper records (including blank template frames), and assign transform targets per food / snack / toy record. Export as a **TAMAGO VDP JPG character template file** (128×72 preview image + installation records), ready to be uploaded for download codes or imported into a real device / compatible emulator.
- **Classic Canvas**: draw the 5 P's asset types individually — room wallpaper (128×72), food (3 frames, 24×24), snack (3 frames, 24×24), accessory (3 small + 1 large), clothes (4 sets × 28 blocks) — and export them as **item JPGs** carrying item attributes, ready to upload for download codes and send to a P's.

**Clear boundaries**:

- This is an **asset editor**, not an emulator and not a ROM flasher. It exports resource files; transfer / flashing must be done with P's download codes or other compatible tools.
- The repository **ships no ROM, official characters or first-party art**, and no third-party images. Every graphic is either parsed locally in the browser from a PS ROM you import, or drawn by you.
- All parsing, encoding and exporting happen locally in your browser. The page never connects to the network and never uploads ROMs or artwork data.

---

## Key features

- **Single-file offline app**: `dist/TamaPixelStudio.html` inlines all CSS/JS; double-click to use it in Chrome / Edge / Firefox, or deploy it as a GitHub Pages site.
- **Blank start, no built-in art**: the canvas is empty on first launch, with no bundled character templates or characters; after importing a PS ROM, the matching skeleton is chosen automatically for the character you pick.
- **Automatic template generation from PS ROM import**: parses raw 4bpp + BGR565 sprite blocks from an 8 MB P's console ROM or 256 KB chip ROM locally (no decryption needed), extracting character animations, food, snacks, toys, accessories, clothes, wallpapers, navbar backgrounds and menu icons, from which templates can be freely chosen.
- **Dual skeletons with / without clothes**: based on the character's default clothing pointer in ROM metadata, automatically matches either the "with clothes" (44 slots, clothes A/B separate) or "without clothes" (37 slots, clothes drawn into character frames) template.
- **Complete pixel editing and preview**: pen / eraser / fill / eyedropper / marquee / move / flip / copy-paste / undo-redo, multi-frame animation, live character dress-up animation preview, 16-colour palette (transparent + 15 colours) with 20 presets, automatic image import quantisation, PNG / ZIP / item JPG export.
- **Board stash and refresh recovery**: manual stash (`Ctrl/Cmd+S`) and auto-stash restore the last workspace, pixels, palette, accessory offsets, text, record attributes and added / deleted records after a page refresh; "Clear local data" resets everything back to blank in one click.

---

## Usage guide

### 1. Open the tool

Pick either option:

- **Online version**: set this repository's Settings → Pages → Source to **GitHub Actions**. Pushing to `main` builds and deploys automatically via `.github/workflows/pages.yml` (the landing page is `TamaPixelStudio.html`).
- **Local single file**: run `node build.js` to generate `dist/TamaPixelStudio.html` and open it directly in a browser; or download the prebuilt single-file release from Releases.

On first launch it opens the blank "**Character Studio**" workspace; the top tabs switch between "Character Studio / Classic Canvas".

### 2. Import your PS ROM (recommended first step)

Click the orange "**Import PS ROM**" button in the top bar and choose a P's console ROM (`8 MB .bin`) or chip ROM (`256 KB .bin`):

- The browser scans and parses assets locally, generating 5 classic canvas templates and the character roster; **Character Studio does not load a template automatically** — pick a character yourself in the next step.
- After importing, a "**Pick template**" button appears next to each asset type so you can re-pick from the parsed assets (navbar background and button icons sync in pairs per firmware theme).
- Only templates actually loaded onto a canvas are cached; "Clear local data" in the top bar clears all local caches and returns to blank.

> Please prepare a ROM file you legally own; this repository provides no ROMs.

### 3. Make a custom character (main workflow)

1. In the "**Character Studio**" workspace, click the only entry on the left, "**Choose a character to load a template**", and pick a character from the list. The tool loads the matching "with clothes (44 slots)" or "without clothes (37 slots)" template based on its default clothing info.
2. Under "Character Studio template · 9 items" on the left, click an asset thumbnail to edit block by block: character (character frames / adult portraits / clothes frames), food, snack, toy, accessory, wallpaper, navbar background, button icons, download icon.
   - You can drop a plain image onto a thumbnail on the left to import it into that asset; drop an existing character template JPG anywhere on the page to replace the current template.
   - **Asset-pack import & thumbnail swap**: click "**Import asset pack**" at the bottom (or drop several images directly into the Character Studio workspace) to select multiple images at once. They are auto-matched to the assets on the left by image size and file name — names such as `角色帧01` / `character_frame_01`, `食物帧02` / `food_frame_02`, `壁纸01`, `button_03`, `顶部横幅` / `top_banner`, `配饰大`, `服装套1A1`, exported-pack names like `001_角色帧03.png` and names with size suffixes like `壁纸01_128x72.png` are supported; unmatched images are skipped and reported in the status bar. Drag one thumbnail onto another to swap the two images' positions (requires the same size and colour count); both slots are marked modified and written on export.
   - **Per-record transform targets**: food (category 4, route `81 01 01`), snack (category 5, route `81 01 02`) and toy (category 6, route `81 04 01`) records are shown in groups. Each record header has its own "Set transform target" button (including newly added records); only the current target is highlighted while other buttons are disabled. On export, the character block `+0x2A` (0=food / 1=snack / 2=toy) and `+0x2C=target record ID` are written back (three uses during adolescence trigger the transform; see `docs/research/vdp-status.md` §125). Reloading a card or restoring a draft restores and highlights the matching record by type and record ID.
   - **Toy animation frames**: category 6 toy records are shown in groups, preserving each record's original frame sizes and all non-empty frames.
   - **Add / delete records**: the food / snack / toy / accessory / wallpaper category headers offer "+ Add" to create a blank record (food and snack 3×24×24, toy 1×32×30, accessory 3×30×20 + 1×44×30, wallpaper 1×128×72), even when the current card has no records of that type. New records immediately appear in the asset list and "Record attributes" panel; on export a valid record is generated and inserted into the record chain, updating category counts, chain length, record length and checksum. Wallpapers are also grouped by record and can be managed individually with name / price / growth attributes. Every record header (existing and new) has a "Delete" button (before the "Set transform target" button): deleting a new record removes it from the pending list; deleting an existing record skips it when rebuilding the record chain on export and reduces category counts, chain length and checksum accordingly. Deleting a record that is set as a transform target also clears the transform target; if the original card's character block references that record, the transform fields are cleared on export as well. Draft stash also preserves deletion state.
   - **Download icon**: when installing / downloading a card, the firmware shows the built-in blue sky background and tiles this 24×24 icon horizontally into a row falling from the sky; editing it replaces that row (in the Memetchi card it is a row of darts). Cards with an icon slot can edit it directly; blank slots reserved in skeletons can be drawn / dropped and are written on export; old cards without a leading section show a missing-slot notice.
   - When you select a character asset (character frame / adult portrait / clothes frame) to edit, the character animation preview automatically pauses and shows the exact frame of that asset; click "Play" to resume the animation loop.
   - The "Character animation preview" on the right offers play / pause, animation preset and speed selection, a clothes visibility toggle and preview model switching.
3. Fill in the work info on the right (work name, internal ID, display name, **gender male/female**), lines and character name (collapsible), record attributes (display name / price / hunger / mood / five growth attributes) and accessory offset table; food / snack / toy each have their own per-record "Set transform target".
   - The **internal ID** has the fixed format `idn_O<6 digits>_01` and is generated automatically (the 6 digits come from the first 6 digits of a timestamp and differ on every load). It is not shown in the UI and needs no input; if a loaded card already has an ID in this format, the original value is kept (single-item card mode still shows an editable ID).
   - **Gender** is written to character block `+0x06` (0=male / 1=female) and is a hard gate for firmware transform logic: a custom character's gender must match the pet's gender to transform from adolescence to adulthood (see `docs/research/evolution-game-logic.md`). Loading a template reads the current gender from the card automatically.
4. Click "**Generate JPG**" in the bottom bar to get `<work name>.jpg` — the P's character template file containing the 128×72 preview image and TAMAGO installation records.
   - Before packing, you must draw / modify at least one asset in "Accessory" (including adjusting the accessory offset after selecting it), or add a record, or modify card text / display name / record attributes / transform target / gender.
   - Only modified asset blocks are written back; other slots stay untouched, and record checksums are recalculated automatically.

### 4. Classic Canvas: make food / snack / accessory / wallpaper / clothes separately

Switch to "**Classic Canvas**", choose an asset type at the top (Wallpaper / Food / Snack / Accessory / Clothes), apply imported ROM assets via "Pick template", or start drawing from blank:

- Multi-frame assets can switch the current frame via the frame strip and preview animation via "Play"; food / snack have 3 frames, accessory has 3 base frames + 1 display block, clothes have 4 sets × 7 blocks.
- On the right you can adjust item attributes (price, hunger, mood, five growth attributes) and the accessory offset table; after importing a ROM, clothes / accessory try-on previews are also available.
- Click "**Export item JPG**" in the bottom bar to get a resource file that can be uploaded for download codes and sent to a P's (wallpaper / food / snack / accessory / clothes support real encoding with attributes; other types export as a generic image format).

### 5. Drawing tools and shortcuts

| Action | Shortcut / notes |
| --- | --- |
| Pen / Eraser / Fill / Eyedropper / Marquee | `B` / `E` / `G` / `I` / `M` |
| Flip horizontal / vertical | `H` / `V` (flips only the selection when one exists) |
| Draw / pick colour | Left-click to draw, right-click to pick a colour with any tool |
| Undo / Redo | `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` (or `Ctrl/Cmd+Y`), 50 steps |
| Move selection | Arrow keys 1 px, `Shift` + arrows 4 px |
| Copy / Cut / Paste / Select all / Delete / Deselect | `Ctrl+C` / `Ctrl+X` / `Ctrl+V` / `Ctrl+A` / `Delete` / `Esc` |
| Zoom / Grid | `Ctrl` + mouse wheel to zoom, grid toggle in the top bar |
| Stash board | `Ctrl/Cmd+S` (also auto-stashes after edits, and every 5 minutes) |

The palette has 16 slots ("transparent + 15 colours"), index 0 locked to transparent; click to pick, double-click to edit a colour (HEX / colour picker), with 20 built-in presets such as "Tama Classic".

### 6. Export files at a glance

| Entry | Output | Purpose |
| --- | --- | --- |
| Character Studio "Generate JPG" | `<work name>.jpg` | 128×72 preview + TAMAGO VDP installation records; P's character template file |
| Character Studio "Export single-frame PNG" / "Export all assets" | Single-block PNG / `*_all_blocks.zip` | Generic pixel asset backup and sharing |
| Classic Canvas "Export item JPG" | `DL_iDNS_<display name>.jpg` | P's item file, uploadable for download codes / sending to a device |
| Classic Canvas "Export single-frame PNG" / "Export all frames" | Single-frame PNG / `*_all_frames.zip` | Generic image assets |

---

## Building and verifying from source

Requires Node.js (build and tests) and Python 3 + Pillow (only when regenerating assets).

```bash
node build.js                    # inline CSS/JS, output dist/TamaPixelStudio.html and check syntax of all scripts
node tests/smoke.js              # headless Chrome end-to-end smoke test (needs local Chrome)
node tests/rom-smoke.js [ps.bin] # PS ROM import end-to-end check
node tests/i18n-check.js         # Chinese/English i18n self-check (table + real UI traversal)
node tests/designer-pack.js      # asset-pack auto-match import & thumbnail drag-swap end-to-end test (needs PS ROM)
```

Regenerate built-in assets and templates:

```bash
python3 tools/gen_tama_assets.py   # generate assets/tama-sprites.json (classic canvas only) and previews
node tools/build_tama_templates.js # pack 5 classic canvas templates + 2 blank Character Studio skeletons with self-checks
node build.js                      # rebuild the single file
```

---

## Project layout

| Path | Description |
| --- | --- |
| `dist/TamaPixelStudio.html` | Build output: single-file offline app (generated by `node build.js` or CI; a built copy is also committed) |
| `CHANGELOG.md` | Changelog: notable changes per version |
| `RELEASE.md` | Release notes for the current version |
| `README.zh.md` | Chinese README |
| `src/` | Pure front-end source: canvas engine, palette, classic canvas, character studio, import/export, i18n |
| `src/ps-rom-importer.js` | Browser-side PS ROM parsing, template candidates and dual-skeleton replacement |
| `src/persona/` | VDP format, RLE / records, character animation and Character Studio designer |
| `src/exporters/` | Item JPG and preview image encoders |
| `tools/` | Classic canvas pixel generator, palette library and template packer |
| `assets/preview/` | UI screenshots |
| `assets/persona-skeletons/` | Blank Character Studio skeletons (with clothes / without clothes, no character art) |
| `tests/` | Browser end-to-end smoke tests, ROM import tests, i18n self-check and asset-pack import / thumbnail swap tests |

---

## Assets and copyright notice

- The built-in classic canvas templates, palettes and theme text are originally generated and contain no official chip ROM, first-party characters or third-party images.
- Character Studio ships no old-theme characters, character gallery or template art; only blank skeleton structures are kept. PS ROM data imported by users is parsed and replaced locally in the browser only, and no ROM is included in the repository.
- Tamagotchi P's is a trademark of Bandai Namco. This tool is a third-party fan-made tool from the player community and is not affiliated with or endorsed by the official brand.

## Contributing

Issues and PRs are welcome: new original assets, improved pixel algorithms, copywriting fixes and tests are all appreciated.

## License

[MIT](LICENSE) — free to use, modify and share, keeping the copyright notice.

See [CHANGELOG.md](CHANGELOG.md) for the change history of each version.
