// Firmware patch gate (docs/REMOTE-ASSETS.md §10). Decides whether the remote may be offered the patched APP image
// (data/firmware/poc/neeo_release.bin: stock code, fonts added to its ROMFS) instead of the brain's stock one.
//
// The rule that matters: the running app rewrites its RECOVERY and BOOTLOADER when the manifest or the files it is
// given differ from what is installed, and a bad bootloader write bricks the remote. So nothing here ever builds,
// stores or alters a recovery or bootloader image. They are only ever relayed from the brain, and with the switch on
// they are additionally compared with the stock values pinned below; on ANY doubt the answer is "refuse": the caller
// then relays the brain's own manifest and files untouched, exactly as with the switch off.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// The brain's /opt/tr2 files (dated 2019-02-01), checked against the brain on 2026-12-15.
export const STOCK = Object.freeze({
  version: '0.53.8',
  versionBytes: '00350800',
  app: Object.freeze({ file: 'neeo_release.bin', size: 1065468, crc: '0x1e6eea06', sha256: '41b3c82015990096f9c47997107ee6a111867b730b15b9af0cca514f49ae6c78' }),
  recovery: Object.freeze({ file: 'recovery_release.bin', size: 415616, crc: '0xf78e7c6a', sha256: 'd96322d458218cf88d7c234c689ed8995887c479fe8c6ad05a214e51959697f4' }),
  bootloader: Object.freeze({ file: 'bootloader_release.bin', size: 253952, crc: '0x4aa8d510', sha256: '84127e5750abbcdb48bc7e1df8d8b5b8eb7f34cdca035e55fd0263d729a30e47' }),
  romOff: 0x8ce28,    // the ROMFS inside the app image (file offset) ...
  romUsed: 390230,    // ... and the bytes it occupies; only these (and the header cksum) may differ from stock
  slot: 0x08200000 - 0x080E0000 // an app image must end before 0x08200000
});

// Code patches a build may carry (docs/FIRMWARE-V3.md, tools/fw/v3_patches.py), pinned here and never read from the
// build's own files: file offset, the stock bytes that must be there, and the bytes the build puts there. Outside these
// exact sites, the ROMFS and the header cksum, a patched image must equal stock byte for byte.
const P = (at, old, nu, what) => Object.freeze({ at, old, new: nu, what });
export const CODE_PATCHES = {
  v3: Object.freeze([
    P(0x0b9ea, 'ced4', '00bf', 'P2a poll queue every StateManager tick'),
    P(0x0dc40, '4ff4fa72', '4ff0c802', 'P3 first poll after a key at +200 ms'),
    P(0x0e16c, '4ff49670', '4ff01400', 'P1 20 ms (was 300) after each picture'),
    P(0x0ea16, '4ff4fa70', '4ff03200', 'P6 reconnect wait in 50 ms steps'),
    P(0x2198e, '4ff47a70002139f0eefe14f0ff0401d0002ee3d1', '002e07d04ff47a70002139f0ecfee4b2002ce3d1', 'P5 no 1 s sleep after a good ping')
  ])
};
// v4 = v3 plus the see-through widget patches (docs/FIRMWARE-V4.md, tools/fw/v4_patches.py): a background colour with
// alpha 0 and a value other than 0 ("#00RRGGBB", RRGGBB not 000000) paints nothing, and such a widget is redrawn with the
// whole screen (picture first) instead of alone.
CODE_PATCHES.v4 = Object.freeze([...CODE_PATCHES.v3,
  P(0x3a294, '90f87300', '40f008bd', 'P12 see-through dirty widget: full redraw next frame'),
  P(0x40c96, '2de9ff47', '39f0efbf', 'P10 FillRect: see-through colour paints nothing'),
  P(0x41602, '2de9f04f', '39f045bb', 'P11 rounded box: see-through colour paints nothing'),
  P(0x7ac78,
    '50ea010208bf704730b54ff000050ae050ea010208bf704730b511f0004502d5404261eb41014ff4806404f132045fea915c3ff4d8ae4ff003025feadc0c18bf03325feadc0c18bf033202ebdc02c2f1200300fa03fc20fa02f001fa03fe40ea',
    'ddf804c01cf07f4f02d1bcf1000f23d12de9ff47c6f705b8ddf804c01cf07f4f02d1bcf1000f17d12de9f04fc6f7afbc93f8730083f8732070b15a6b0ab1120e03d09a6b42b1120e06d1044a12681ab1012082f8c8090020704700bf40220020',
    'P9 code for P10-P12 over the unused __aeabi_ul2d/__aeabi_l2d')
]);
// v5 = v4 plus the Wi-Fi power-policy patches (docs/FIRMWARE-V5.md, tools/fw/v5_patches.py): the CC3100 gets
// SL_LOW_LATENCY_POLICY instead of SL_NORMAL_POLICY, applied once by raising the CC3100 config version from 2 to 3.
// v3w = v3 plus the same three patches (the fallback if v4 fails on the device). Pins must stay in offset order.
const WIFI_PATCHES = [
  P(0x2c248, '2146', '0121', 'P13 CC3100 power policy LOW_LATENCY (was NORMAL)'),
  P(0x2c2f6, '0220', '0320', 'P15 CC3100 config version written: 3 (was 2)'),
  P(0x2c3dc, '0228', '0328', 'P14 CC3100 config update unless version 3 (was 2)')
];
const sorted = (pins) => Object.freeze([...pins].sort((a, b) => a.at - b.at));
CODE_PATCHES.v5 = sorted([...CODE_PATCHES.v4, ...WIFI_PATCHES]);
CODE_PATCHES.v3w = sorted([...CODE_PATCHES.v3, ...WIFI_PATCHES]);
// v6 = v5 with only the font /rom/fonts/ico28 rebuilt, 41 glyphs instead of 38 (docs/FIRMWARE-V6.md): the same code.
CODE_PATCHES.v6 = CODE_PATCHES.v5;
// NEEO Revived (Dec 22): kc1 = the stock image (its fonts and icons) with the Carolina Control start-up logo
// (tools/fw/build_kc.py) and upstream danieledge/neeo's speed patches only, copied from its src/fwpatch.js (Dec 21) as
// pinned there: v3's picture pacing, poll queue and reconnect (P1, P2a, P5, P6), v11's timing (P22 StateManager tick
// 200 ms with its four jobs kept at their period, P3 first poll after a key at once, P23 idle dim 150 ms) and v12's
// picture and drawing patches (P24-P28). Not: v4 see-through widgets, v5 Wi-Fi LOW_LATENCY (battery), v7 keepalive,
// v8 dock, P21 version string (kc1 keeps 0.53.8, so no remote starts NEEO's own update path). Every `old` is the stock
// bytes (checked again here, by checkPatchedImage, and by the build).
CODE_PATCHES.kc1 = sorted([
  P(0x0b4c4, '34f0ccf8', 'aff30080', 'P26 no SetVariable tr2.wifi_rssi each StateManager tick (nop.w)'),
  P(0x0b98a, '6307', '2307', 'P22a ambient light every 16 ticks (was 8): 3.2 s kept'),
  P(0x0b994, '9b09', 'db09', 'P22b logs and memory info: n / 240 (was 120): 48 s kept'),
  P(0x0b99a, 'b4ebc30f', 'b4eb031f', 'P22b logs and memory info: n == q * 240'),
  P(0x0b9ae, '9b09', 'db09', 'P22c TR2_STATS: n / 1200 (was 600): 240 s kept'),
  P(0x0b9b0, '4ff41672', '4ff49662', 'P22c TR2_STATS: n - q * 1200'),
  P(0x0b9c2, '5b0c', '9b0c', 'P22d logSlabInfo: n / 345600 (was 172800): 19.2 h kept'),
  P(0x0b9ce, '4ff4c870', '4ff0c800', 'P22 StateManager tick 200 ms (was 400)'),
  P(0x0b9ea, 'ced4', '00bf', 'P2a poll queue every StateManager tick'),
  P(0x0ba06, '6307', '2307', 'P22a ambient light every 16 ticks (second path)'),
  P(0x0ba94, '00a30200', '00460500', 'P22d logSlabInfo literal 345600 (was 172800)'),
  P(0x0dc40, '4ff4fa72', '4ff00002', 'P3 first poll after a key at +0 ms (next 200 ms tick)'),
  P(0x0df9e, '4ff49670', '4ff00100', 'P24 picture threads: cyg_thread_delay(1) (was 300) before waiting for work'),
  P(0x0e16c, '4ff49670', '4ff01400', 'P1 20 ms (was 300) after each picture'),
  P(0x0ea16, '4ff4fa70', '4ff03200', 'P6 reconnect wait in 50 ms steps'),
  P(0x10bbc, '4ff4fa71', '4ff09601', 'P23 idle dim fade-out 150 ms (was 500)'),
  P(0x2198e, '4ff47a70002139f0eefe14f0ff0401d0002ee3d1', '002e07d04ff47a70002139f0ecfee4b2002ce3d1', 'P5 no 1 s sleep after a good ping'),
  P(0x28ecc, '10b5054c', '52f07eba', 'P27 vsync wait: b.w to the P28 code'),
  P(0x36fe6, '4ff49670', '4ff03200', 'P25 slide step: SetPause(50) on the picture queue (was 300)'),
  P(0x7b3cc,
    '7f4118bf494292ea030f3fd0a2f1010241fa03fc10eb0c00c3f1200301fa03f100f0004302d5494260eb4000b0f5000f13d3b0f1807f06d340084fea',
    '70b50d4ca36c5b070ed46569c5f30a05666cb6b25f36ae4207d201200021e0f7c3f9a36c5b07f0d570bda36c5b07fbd4ebf7c0fcf9e700bf00680140',
    'P28 vsync wait: sleep 1 ms ticks until 2 ms before the vsync, then poll as stock (dead __aeabi_fadd body)')
]);
// NEEO Revived (Dec 23): kc2 = kc1 plus, copied from upstream danieledge/neeo's src/fwpatch.js (a14f30a) as pinned
// there, for ONE remote (fw_remote names its build): v4's see-through widget code (P9-P11; v16's P35 hands every other
// widget on to v4's P12 code), v14's whole-image download and ReloadGUI after a failed update (P29-P31), v15 / v16's
// live picture redrawn alone (P32-P35), and v18's docked screen (P40, P41 here, its code P42 in the ROMFS region's
// padding: KC_ROM below). Not: v5 Wi-Fi LOW_LATENCY (battery), v7 keepalive, v8 dock polls, P21 version string (kc2
// keeps 0.53.8 like kc1: installed by hand, never NEEO's own update path), v17 Wi-Fi move. Checked Dec 23: no branch or
// literal in this set reaches a patch left out. Every `old` is the stock bytes.
CODE_PATCHES.kc2 = sorted([...CODE_PATCHES.kc1,
  P(0x0ba2e, '0af029fa', 'def059fc', 'P41 the StateManager\'s brightness call: BRIGHT (P42)'),
  P(0x0e150, 'faf7f2ff', '6df064f9', 'P32 the picture loop: the queue item\'s "done" goes through P33'),
  P(0x16d12, '04900690089006ab04aacdf8008012a920468df814708df81c708df82470', 'cde904000690089006ab04aacdf8008012a920468df81c708df8247000bf', 'P29 Upgrade: the app image holder split 0 (strd r0, r0, [sp, #0x10]); recovery and bootloader split 1 as stock'),
  P(0x16d42, '02f083fd', '64f061fb', 'P30 Upgrade failure: bl P31 instead of the logger'),
  P(0x19154, 'fff7a6fa', 'd1f0b2f8', 'P40 UpdateFromGuiXml: also dockLcdOff, dockMin, dockMax (READS, P42)'),
  P(0x3a294, '90f87300', '42f09ab8', 'P34 ShouldDraw\'s layer-0 path: P35 first, then v4\'s P12'),
  P(0x40c96, '2de9ff47', '39f0efbf', 'P10 FillRect: see-through colour paints nothing'),
  P(0x41602, '2de9f04f', '39f045bb', 'P11 rounded box: see-through colour paints nothing'),
  P(0x7ac78,
    '50ea010208bf704730b54ff000050ae050ea010208bf704730b511f0004502d5404261eb41014ff4806404f132045fea915c3ff4d8ae4ff003025feadc0c18bf03325feadc0c18bf033202ebdc02c2f1200300fa03fc20fa02f001fa03fe40ea',
    'ddf804c01cf07f4f02d1bcf1000f23d12de9ff47c6f705b8ddf804c01cf07f4f02d1bcf1000f17d12de9f04fc6f7afbc93f8730083f8732070b15a6b0ab1120e03d09a6b42b1120e06d1044a12681ab1012082f8c8090020704700bf40220020',
    'P9 code for P10-P12 over the unused __aeabi_ul2d/__aeabi_l2d'),
  P(0x7b408, '310102f10102fe2a51d2b1f1004f40ebc25008bf', '10b5029c82b000949ef71cfa02b096f7f5ff10bd', 'P31 the failure log line, then the ReloadGUI action (dead __aeabi_fadd body after P28)'),
  P(0x7b41c,
    '20f0010040ea03007047490040eb000010f4000fa2f10102edd1b0fa80fcacf1080cb2eb0c0200fa0cf0aabf00ebc25052421843bcbfd0401843704792f0000f81f4000106bf80f400000132013bb5e74fea41037fea226c18bf7fea236c21d092ea030f04d092f0000f08bf0846704790ea010f1cbf0020704712f07f4f04d1400028bf40f00040704712f100723cbf00f50000704700f0004343f0fe4040f4000070477fea226216bf08467fea23630146420206bf5fea412390ea010f40f4800070474ff0000304e000bf10f0004348bf40425fea000c08bf704743f0964301464ff000001ce0',
    '2de9ff418846364f4a69042a5fd30b69134453f8043c314a934258d1d7f8940194f7eaff07f2141095f752fc002000900190384608f10c016a4695f72ff92046694692f7c5fc0546009810b103685b689847002d3bd02348ebf710fcd7f8b000406800f6d00606f1240008f10c01cdf775feb16af26a1144884221d006692846cdf7b0fd02903046cdf7acfd0299884216d1706803689b689847014668680368d3f82cc00022029be047012386f839300c48ebf7f9fb284603685b689847ade70848ebf7f1fb284603685b689847206841468df723febde8ff8100bf6c69766560140020f0220020',
    'P33 the live picture loop: each frame copied, then the stored picture marked (no redraw of the whole screen)'),
  P(0x7c3cc,
    'e0ec0201e0ec0211e0ec0221e0ec0231e0ec0241e0ec0251e0ec0261e0ec0271e0ec0281e0ec0291',
    '1868084a90420ad1d3f8300138b190f8392022b1002280f83920bdf750bf0022fef75cbc687f1d08',
    'P35 ShouldDraw: a Button whose picture is marked draws now (dead __gnu_Unwind_Save_WMMXD: iWMMXt, never reached)')
]);
// NEEO Revived (Dec 26): kc3 = kc2 plus upstream's v19 P43 (the LTDC underrun logged as an uploaded error) and v20
// (src/fwpatch.js at f0bb113): P32 to LIVE (P46: a live frame copied, or swapped in when its address ends in "swap":
// no memcpy, so the full 448 x 252 stays steady), P40 to RD20 (v19's GAP: dma2dGap, absent = untouched; then varLocal),
// P45 (varLocal), their code P44 and P46 after P42 in the ROMFS region's padding; and its own version, 0.55.3 (P21), so
// it can install by itself (fwself.js) and the next build can too. Checked Dec 26 on the stock image: no branch or
// literal reaches a patch left out; every site's bytes are upstream v20's.
CODE_PATCHES.kc3 = sorted([...CODE_PATCHES.kc2.filter((p) => ![0x0e150, 0x19154].includes(p.at)),
  P(0x0e150, 'faf7f2ff', 'dcf064f9', 'P32 the picture loop\'s "done": LIVE (P46: copy or swap) instead of v16\'s P33'),
  P(0x19154, 'fff7a6fa', 'd1f0e1f9', 'P40 UpdateFromGuiXml: RD20 (v19\'s GAP, then varLocal -> key 0x24; P46)'),
  P(0x28f18, '0949074b22220320', '0649074b23220620', 'P43 checkForError: the LTDC FIFO underrun logged as ERR (level 6, uploaded), not INF'),
  P(0x39710, '7ff459af', '70f00d8f', 'P45 the render: a changed guidata variable goes through VARLOC (varLocal 1: no full redraw)'),
  P(0x853d4, '302e35332e380000', '302e35352e330000', 'P21 the app version string "0.53.8" -> "0.55.3" (8-byte slot): kc3 can install by itself')
]);
Object.freeze(CODE_PATCHES);

const KC_P42 = P(0xea2bc, '', '08b5384b22460b2128462ef7edf9364b2246212128462ef7e7f9344b2246222128462ef7e1f908bd70b504460d462b4b9b7f052b27d1637923bb222000f029f800f036f8064601301dd0642e00d96426212000f01ef800f02bf8411c00d10020b04200d93046082d00d90825311a6943c90846183ff7c6fdb04203d03046fa213ff778fd70bd20462946bde870402bf79bbd134b59689a680a44914206d20b78834201d01431f8e7081d70470020704710b580b18168426869b103290bd800200a241378303b092b05d86043c01801320139f6d110bd0020013810bd741500201c160020aca31c08b8a31c08c0a31c08646f636b4c63644f66660000646f636b4d696e00646f636b4d617800', 'P42 READS, BRIGHT: the docked screensaver');
/** Code a build keeps in the ROMFS region's zero padding (after its own ROMFS, before the stock ROMFS end: bytes the
 *  gate lets differ from stock), pinned byte for byte as the code patches are (upstream's ROM_CODE). */
const KC_P44 = P(0xea3c8, '', '08b5fff777ff0f4b2246232128462ef765f92320fff7b7fffff7c4ff411c0bd0ff2800d9ff20054b1b681b0204d5010200b10131024b196008bd00bf303802404cb0024010a41c08646d61326447617000000000', 'P44 GAP: dma2dGap -> DMA2D_AMTCR, its literals and string');
const KC_P46 = P(0xea41c, '', '2de9ff4188464c4f4a69042a71d30b69134453f8043c464a934204d0454a934267d1012200e000220392d7f8940125f7e3ff07f2141026f74bfc002000900190384608f10c016a4626f728f92046694623f7befc0546009810b103685b689847002d46d035487cf709fcd7f8b000406800f6d00606f1240008f10c015ef76efeb16af26a114488422cd0066928465ef7a9fd029030465ef7a5fd0299884221d1039b43b1287a317a084304d168687168706069600be0706803689b689847014668680368d3f82cc00022029be047012386f8393019487cf7e7fb284603685b689847a2e715487cf7dffb284603685b689847206841461ef711febde8ff8108b5fff754ff0e4b2246242128462ef7bcf808bd2420fff70dfffff71aff012801d04ff743b828464ff7abff4ff747b800bf6c6976657377617060140020f022002060a51c087661724c6f63616c00000000', 'P46 LIVE (the live loop: copy or swap), RD20, VARLOC, literals and string');
export const ROM_CODE = Object.freeze({ kc2: Object.freeze([KC_P42]), kc3: Object.freeze([KC_P42, KC_P44, KC_P46]) });

/** The version each build reports (its compiled string) and is offered as; every other build says 0.53.8. */
export const FW_VERSIONS = Object.freeze({ kc3: '0.55.3' });
export const buildVersion = (build) => (build && FW_VERSIONS[build]) || STOCK.version;
const VERSION_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
/** A version the remote reads right: three numbers, each 0..127 (it keeps them as int8). */
export const goodVersion = (v) => { const m = VERSION_RE.exec(String(v ?? '')); return !!m && m.slice(1).every((n) => +n <= 127); };
/** The manifest with only the text of <v> changed to `v` (upstream's manifestWithVersion: refused unless everything
 *  else reads back unchanged; an empty <rec> and <git> stay empty). */
export function manifestWithVersion(xml, v) {
  if (!goodVersion(v)) refuse(`bad manifest version ${v}`);
  const m = parseManifest(xml);
  if (m.v === v) return xml;
  const tag = `<v>${m.v}</v>`, at = xml.indexOf(tag);
  if (at < 0 || xml.indexOf('<v>', at + 1) >= 0) refuse('no single <v> element');
  const out = xml.slice(0, at) + `<v>${v}</v>` + xml.slice(at + tag.length);
  const o = parseManifest(out);
  if (o.v !== v || o.f !== m.f || o.r !== m.r || o.b !== m.b || o.crc !== m.crc || o.rcrc !== STOCK.recovery.crc || o.bcrc !== STOCK.bootloader.crc) refuse('manifest with version does not read back right');
  return out;
}

export class FwRefused extends Error {}
const refuse = (why) => { throw new FwRefused(why); };

const TABLE = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04C11DB7 : c << 1; t[i] = c >>> 0; } return t; })();
/** POSIX cksum of a buffer, as `cksum` prints it and as the manifest's crc/rcrc/bcrc give it. */
export function cksum(buf) {
  let c = 0;
  for (let i = 0; i < buf.length; i++) c = ((c << 8) ^ TABLE[(c >>> 24) ^ buf[i]]) >>> 0;
  for (let n = buf.length; n > 0; n = Math.floor(n / 256)) c = ((c << 8) ^ TABLE[(c >>> 24) ^ (n & 0xFF)]) >>> 0;
  return (~c) >>> 0;
}
const hex8 = (n) => '0x' + n.toString(16).padStart(8, '0');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

const MANIFEST = /^<fw xv="1"><v>([0-9.]+)<\/v><f>(\/[0-9a-f]{40}\/neeo_release\.bin)<\/f><crc>(0x[0-9a-f]{8})<\/crc><r>(\/[0-9a-f]{40}\/recovery_release\.bin)<\/r><rcrc>(0x[0-9a-f]{8})<\/rcrc><b>(\/[0-9a-f]{40}\/bootloader_release\.bin)<\/b><bcrc>(0x[0-9a-f]{8})<\/bcrc><rec><\/rec><git><\/git><\/fw>\n?$/;
/** The manifest's fields, or a refusal if it is not exactly the shape the brain serves. */
export function parseManifest(xml) {
  const m = MANIFEST.exec(xml);
  if (!m) refuse('the manifest is not in the expected form');
  const [, v, f, crc, r, rcrc, b, bcrc] = m;
  if (f.slice(0, 41) !== r.slice(0, 41) || f.slice(0, 41) !== b.slice(0, 41)) refuse('the three firmware paths are not in one folder');
  return { v, f, crc, r, rcrc, b, bcrc };
}

/** The manifest to offer instead of the brain's: the brain's own bytes with only the text inside <crc> changed.
 *  Refuses unless version, rcrc, bcrc (and the brain's app crc) are the stock values. */
export function patchedManifest(brainXml, patchedCrc) {
  if (typeof brainXml !== 'string') refuse('no manifest');
  const m = parseManifest(brainXml);
  if (m.v !== STOCK.version) refuse(`manifest version ${m.v}, not ${STOCK.version}`);
  if (m.rcrc !== STOCK.recovery.crc) refuse(`manifest rcrc ${m.rcrc} is not the stock recovery's ${STOCK.recovery.crc}`);
  if (m.bcrc !== STOCK.bootloader.crc) refuse(`manifest bcrc ${m.bcrc} is not the stock bootloader's ${STOCK.bootloader.crc}`);
  if (m.crc !== STOCK.app.crc) refuse(`the brain's app crc ${m.crc} is not the stock ${STOCK.app.crc}`);
  if (!/^0x[0-9a-f]{8}$/.test(patchedCrc) || patchedCrc === STOCK.app.crc) refuse(`bad patched crc ${patchedCrc}`);
  const at = brainXml.indexOf(`<crc>${m.crc}</crc>`);
  if (at < 0 || brainXml.indexOf(`<crc>`, at + 1) >= 0) refuse('no single <crc> element');
  const out = brainXml.slice(0, at + 5) + patchedCrc + brainXml.slice(at + 5 + m.crc.length);
  // belt and braces: read back what will be sent
  const o = parseManifest(out);
  if (o.v !== m.v || o.f !== m.f || o.r !== m.r || o.b !== m.b || o.rcrc !== STOCK.recovery.crc || o.bcrc !== STOCK.bootloader.crc || o.crc !== patchedCrc) refuse('patched manifest does not read back right');
  if (out.length !== brainXml.length) refuse('patched manifest changed length');
  for (let i = 0; i < out.length; i++) if (out[i] !== brainXml[i] && (i < at + 5 || i >= at + 5 + patchedCrc.length)) refuse(`patched manifest differs from the brain's outside <crc> at ${i}`);
  return out;
}

/** A recovery or bootloader image as the brain serves it must be the pinned stock file, bit for bit. */
export function checkStockFile(kind, buf) {
  const s = STOCK[kind];
  if (!s || !s.sha256) refuse(`unknown image ${kind}`);
  if (!Buffer.isBuffer(buf)) refuse(`${s.file}: no data`);
  if (buf.length !== s.size) refuse(`${s.file}: ${buf.length} bytes, stock is ${s.size}`);
  if (hex8(cksum(buf)) !== s.crc) refuse(`${s.file}: cksum ${hex8(cksum(buf))}, stock is ${s.crc}`);
  if (sha(buf) !== s.sha256) refuse(`${s.file}: sha256 is not the stock file's`);
  return true;
}

/** The patched app image: stock everywhere outside the ROMFS (bar the pinned code patches `codePatches`, if any), a
 *  right header, the stock version, the offline verification passed for exactly this file. Returns its manifest crc. */
export function checkPatchedImage(img, stockApp, verify, codePatches = [], romCode = []) {
  checkStockFile('app', stockApp);
  if (!Buffer.isBuffer(img)) refuse('no patched image');
  if (img.length !== STOCK.app.size || img.length > STOCK.slot) refuse(`patched image is ${img.length} bytes, stock is ${STOCK.app.size}`);
  if (img.subarray(8, 12).toString('hex') !== STOCK.versionBytes) refuse('patched image does not carry version 0.53.8');
  if (img.readUInt32LE(4) !== img.length - 12) refuse('patched image: header length wrong');
  if (img.readUInt32LE(0) !== cksum(img.subarray(12))) refuse('patched image: header cksum wrong');
  const a = STOCK.romOff, b = STOCK.romOff + STOCK.romUsed;
  if (img.subarray(a, a + 4).toString('latin1') !== '.moR' || stockApp.subarray(a, a + 4).toString('latin1') !== '.moR') refuse('no ROMFS where it should be');
  const want = Buffer.from(stockApp.subarray(0, a));
  let end = 0x1000;                                   // never the header or the vector table; sites in order, no overlap
  for (const p of codePatches) {
    const old = Buffer.from(p.old, 'hex'), nu = Buffer.from(p.new, 'hex');
    if (!Number.isInteger(p.at) || p.at < end || p.at + old.length > a || old.length !== nu.length || !old.length) refuse(`bad code patch at ${p.at}`);
    if (!want.subarray(p.at, p.at + old.length).equals(old)) refuse(`code patch at ${p.at}: stock bytes are not ${p.old}`);
    nu.copy(want, p.at);
    end = p.at + old.length;
  }
  if (!img.subarray(4, a).equals(want.subarray(4, a))) refuse('patched image differs from stock before the ROMFS (code!)');
  if (!img.subarray(b).equals(stockApp.subarray(b))) refuse('patched image differs from stock after the ROMFS');
  if (img.equals(stockApp)) refuse('the "patched" image is the stock image');
  // code in the ROMFS region's padding (ROM_CODE): there, byte for byte, and only inside the stock ROMFS region
  for (const p of romCode) {
    const nu = Buffer.from(p.new, 'hex');
    if (!Number.isInteger(p.at) || p.at < a || p.at + nu.length > b || !nu.length) refuse(`bad ROMFS-region code at ${p.at}`);
    if (!img.subarray(p.at, p.at + nu.length).equals(nu)) refuse(`ROMFS-region code at ${p.at} is not the pinned bytes`);
  }
  const crc = hex8(cksum(img));
  if (!verify || verify.passed !== true || verify.sha256 !== sha(img) || verify.crc !== crc) refuse('the offline verification (tools/fw/verify_poc.py, verify_v2.py, verify_v3.py, verify_v4.py, verify_v5.py or verify_v6.py) has not passed for this exact file');
  return crc;
}

/** The whole gate. `get(path)` fetches a path from the real brain (Buffer). Returns what to serve, or throws FwRefused. */
export async function fwGate({ get, manifestPath, patchedImage, verify, codePatches = [], romCode = [] }) {
  const xml = (await get(manifestPath)).toString('latin1');
  const m = parseManifest(xml);
  if (!manifestPath.startsWith(m.f.slice(0, 41))) refuse('the manifest names another folder than the one asked for');
  const [recovery, bootloader, stockApp] = await Promise.all([get(m.r), get(m.b), get(m.f)]);
  checkStockFile('recovery', recovery);
  checkStockFile('bootloader', bootloader);
  const crc = checkPatchedImage(patchedImage, stockApp, verify, codePatches, romCode);
  const manifest = patchedManifest(xml, crc);
  return { manifest: Buffer.from(manifest, 'latin1'), brainManifest: xml, image: patchedImage, crc, paths: m, recovery, bootloader };
}

const DIR = new URL('../data/', import.meta.url);
/** The switch, data/brain/fw-patch, read on every request. `on` = the first patched image (data/firmware/poc, the
 *  PoC of 2026-12-15), `v2` = data/firmware/v2 (adds the app logo fonts and the two disc fonts), `v3` = data/firmware/v3
 *  (v2 plus the pinned CODE_PATCHES.v3), `v4` = data/firmware/v4 (v3 plus CODE_PATCHES.v4, see-through widgets), `v5` =
 *  data/firmware/v5 (v4 plus the Wi-Fi LOW_LATENCY policy), `v3w` = data/firmware/v3w (v3 plus the same), `v6` =
 *  data/firmware/v6 (v5 with three more glyphs in ico28: sofa, lbpause, lbrestore). Anything
 *  else, or no file: off. Returns the folder under data/firmware/ to serve from, or null. */
export const FW_BUILDS = { on: 'poc', v2: 'v2', v3: 'v3', v4: 'v4', v5: 'v5', v3w: 'v3w', v6: 'v6', kc1: 'kc1', kc2: 'kc2', kc3: 'kc3' };
export function fwPatchWhich(file = new URL('brain/fw-patch', DIR)) {
  try { const w = readFileSync(file, 'utf8').trim(); return Object.hasOwn(FW_BUILDS, w) ? FW_BUILDS[w] : null; } catch { return null; }
}
export const fwPatchOn = (file) => fwPatchWhich(file) !== null;
export function loadPatched(build = 'poc') {
  if (!Object.values(FW_BUILDS).includes(build)) refuse(`no such patched build: ${build}`);
  const dir = new URL(`firmware/${build}/`, DIR);
  return { patchedImage: readFileSync(new URL('neeo_release.bin', dir)), verify: JSON.parse(readFileSync(new URL('verify.json', dir), 'utf8')), codePatches: CODE_PATCHES[build] ?? [], romCode: ROM_CODE[build] ?? [] };
}
export const FW_PATH = /^\/[0-9a-f]{40}\/(neeo\.xml|neeo_release\.bin|recovery_release\.bin|bootloader_release\.bin)$/;

/** What to do with the brain's answer `buf` (status, Content-Range) to a firmware GET while the switch is on.
 *  Returns the body to send; throws FwRefused if a recovery/bootloader answer is not stock (the caller answers 502). */
export function fwBody(kind, gate, status, contentRange, buf) {
  const want = kind === 'neeo.xml' ? gate.manifest : kind === 'neeo_release.bin' ? gate.image : kind === 'recovery_release.bin' ? gate.recovery : gate.bootloader;
  const stock = kind === 'neeo.xml' ? Buffer.from(gate.brainManifest, 'latin1') : kind === 'neeo_release.bin' ? null : want;
  let a = 0, b = want.length;
  if (status === 206) {
    const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(contentRange ?? '');
    if (!m || +m[3] !== want.length || +m[2] < +m[1] || +m[2] >= want.length) refuse(`${kind}: unexpected Content-Range ${contentRange}`);
    a = +m[1]; b = +m[2] + 1;
  } else if (status !== 200) refuse(`${kind}: brain answered ${status}`);
  if (buf.length !== b - a) refuse(`${kind}: brain sent ${buf.length} bytes, expected ${b - a}`);
  if (stock && !buf.equals(stock.subarray(a, b))) refuse(`${kind}: the brain's bytes changed since the check`);
  return want.subarray(a, b);
}
