"""Build and check the Carolina Control app image (NEEO Revived, Dec 2026) into data/firmware/<build>/.

The stock app image the Brain serves (data/firmware/stock/neeo_release.bin, checked against its pinned sha256), with:
  - the code patches in data/firmware/<build>/patches.json (written by the add-on from src/fwpatch.js CODE_PATCHES, the
    same pins the firmware gate checks): each site must hold the pinned stock bytes before it is changed;
  - the start-up logo /images/bootlogo.png replaced by assets/carolina-control.png, cut to its drawing, LOGO_W wide,
    64 colours, 8-bit RGBA, IHDR IDAT IEND like the stock one, decoding to under 32 kB (the Generic32k picture class
    the stock 186 x 36 word used: docs/FIRMWARE-V13.md upstream);
  - /gui/startup.xml.gz: only the x / y of the six bootlogo <image>s, the logo centred where the stock word sat.
kc2 on (Dec 23): data/firmware/<build>/romcode.json (from src/fwpatch.js ROM_CODE) lists code kept in the ROMFS
region's zero padding (upstream v18's P42). Then every stock gzip file but jn.bin and Naneye is deflated again (pigz
-11, lossless, as upstream's v2 did for every font) so the ROMFS ends before that code, and the bytes between the
ROMFS's end and the stock ROMFS end are zero but for that code.
Nothing else: the header keeps version 0.53.8 (kc1, kc2: no remote ever starts NEEO's own update path for them; kc3 on
pins its own version string, P21, so it can install itself on the dock: src/fwself.js), the length
stays, code outside the pinned sites and everything after the ROMFS are stock byte for byte, the recovery and
bootloader images are never read or written. If the ROMFS does not fit, the stock gzip files of upstream's v9 are
deflated again (pigz -11, lossless). verify.json says passed only when every check below holds.

usage: python3 tools/fw/build_kc.py <build>
"""
import sys, os, re, io, json, gzip, zlib, struct, hashlib, subprocess, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from neeofw import Image, cksum

ROOT = os.path.dirname(os.path.dirname(HERE))
FW = os.path.join(ROOT, 'data', 'firmware')
STOCK_SHA, STOCK_SIZE, STOCK_CRC = '41b3c82015990096f9c47997107ee6a111867b730b15b9af0cca514f49ae6c78', 1065468, 0x1e6eea06
LOGO_SRC = os.path.join(ROOT, 'assets', 'carolina-control.png')
LOGO_W, LOGO_COLOURS, LOGO_MAX = 320, 64, 32768 - 1024
STOCK_X, STOCK_H = 147, 36          # where the stock 186 x 36 NEEO word sits (x; its height)
REPACK = ['/fonts/xlargelight.font.gz', '/fonts/large.font.gz', '/fonts/normal.font.gz', '/fonts/small.font.gz',
          '/images/spinner-white-plain.png.gz', '/images/bg-dithered.jpg.gz']
NEVER = ['/jn.bin.gz', '/Naneye_top_bitmap.bin.gz']   # as upstream v9: never repacked, byte for byte stock
VSLOT = 0x853d4                      # the app's own version string "0.53.8" (file offset): must stay


def gz_header_len(gz):
    assert gz[:3] == b'\x1f\x8b\x08'
    flg, p = gz[3], 10
    if flg & 4: p += 2 + struct.unpack_from('<H', gz, p)[0]
    if flg & 8: p = gz.index(b'\0', p) + 1
    if flg & 16: p = gz.index(b'\0', p) + 1
    if flg & 2: p += 2
    return p


def deflate(data):
    if shutil.which('pigz'):
        z = subprocess.run(['pigz', '-11', '-n', '-c'], input=data, capture_output=True, check=True).stdout
        return z[gz_header_len(z):-8]
    c = zlib.compressobj(9, zlib.DEFLATED, -15, 9)
    return c.compress(data) + c.flush()


def regz(gz, raw=None):
    """`gz` deflated again, keeping its header; `raw` replaces the content. Without raw: the smaller of old and new."""
    hl, data = gz_header_len(gz), (gzip.decompress(gz) if raw is None else raw)
    body = deflate(data)
    assert zlib.decompress(body, -15) == data
    out = gz[:hl] + body + struct.pack('<II', zlib.crc32(data) & 0xffffffff, len(data) & 0xffffffff)
    assert gzip.decompress(out) == data
    return out if raw is not None or len(out) < len(gz) else gz


def make_logo(colours=LOGO_COLOURS):
    from PIL import Image as P
    im = P.open(LOGO_SRC).convert('RGBA')
    bb = im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    im = im.crop(bb)
    w, h = LOGO_W, round(im.height * LOGO_W / im.width)
    r = im.resize((w, h), P.LANCZOS)
    px = r.load()
    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 0:
                px[x, y] = (0, 0, 0, 0)
    q = r.quantize(colours, method=P.Quantize.FASTOCTREE, dither=P.Dither.NONE).convert('RGBA')
    b = io.BytesIO()
    q.save(b, 'PNG', optimize=True)
    return b.getvalue(), w, h


def move_logos(xml, w, h):
    """Only the x / y of each bootlogo <image>: centred, with the logo's middle where the stock word's was."""
    out, n = [], 0
    for line in xml.split('\n'):
        if 'contentId="bootlogo.png"' in line:
            m = re.search(r'<image x="(\d+)" y="(\d+)" ', line)
            assert m and int(m.group(1)) == STOCK_X, line
            y = int(m.group(2)) + (STOCK_H - h) // 2
            line, n = line[:m.start()] + f'<image x="{(480 - w) // 2}" y="{y}" ' + line[m.end():], n + 1
        out.append(line)
    assert n == 6, f'{n} bootlogos, expected 6'
    return '\n'.join(out)


def main(build):
    out_dir = os.path.join(FW, build)
    checks = {}
    stock = open(os.path.join(FW, 'stock', 'neeo_release.bin'), 'rb').read()
    checks['stock is the pinned stock image'] = (len(stock) == STOCK_SIZE and hashlib.sha256(stock).hexdigest() == STOCK_SHA
                                                 and cksum(stock) == STOCK_CRC)
    assert checks['stock is the pinned stock image'], 'data/firmware/stock/neeo_release.bin is not the stock image'
    patches = json.load(open(os.path.join(out_dir, 'patches.json')))
    rp = os.path.join(out_dir, 'romcode.json')
    romcode = json.load(open(rp)) if os.path.exists(rp) else []
    img = Image(stock)
    assert img.header_ok() and img.version == bytes([0, 53, 8, 0])

    # ROMFS: the logo and its places
    rom = img.romfs()
    again = bytearray(rom.build())
    struct.pack_into('<I', again, 8, img.rom_size)
    assert bytes(again) == stock[img.rom_off:img.rom_off + img.rom_used], 'stock ROMFS does not rebuild byte-identical'
    nodes = {p: rom.nodes[i] for p, i, _ in rom.walk()}
    old_xml = gzip.decompress(nodes['/gui/startup.xml.gz'].data).decode('utf-8')
    repack = REPACK
    if romcode:   # every stock gzip file but the two that stay byte for byte
        repack = [p for p in nodes if p.endswith('.gz') and p not in NEVER and p != '/gui/startup.xml.gz' and nodes[p].data is not None]
    stock_gz = {p: nodes[p].data for p in repack + ['/gui/startup.xml.gz']}
    limit = min([r['at'] for r in romcode], default=img.rom_off + img.rom_used) - img.rom_off   # where the ROMFS must end
    repacked = []
    # the logo with as many colours as fit: 64, else 32, else 16 (the stock files deflated again first)
    for colours in (LOGO_COLOURS, 32, 16):
        logo, w, h = make_logo(colours)
        new_xml = move_logos(old_xml, w, h)
        nodes['/images/bootlogo.png'].data = logo
        nodes['/gui/startup.xml.gz'].data = regz(stock_gz['/gui/startup.xml.gz'], new_xml.encode('utf-8'))
        blob = rom.build()
        if (len(blob) > img.rom_used or romcode) and not repacked:
            for p in repack:
                nodes[p].data = regz(stock_gz[p]); repacked.append(p)
            blob = rom.build()
        free = limit - len(blob)
        if free >= 0:
            break
    if free < 0:
        sys.exit(f'ROMFS too big by {-free} bytes, even with a 16-colour logo')
    decoded, rows = w * h * 4, h * (1 + w * 4)
    checks['logo decodes under 32 kB'] = decoded <= LOGO_MAX and rows <= LOGO_MAX
    assert rom.size <= img.rom_size
    rom_end = img.rom_off + len(blob)
    blob = bytearray(blob + bytes(img.rom_used - len(blob)))
    struct.pack_into('<I', blob, 8, img.rom_size)
    out = bytearray(img.with_romfs(bytes(blob)))
    # code in the ROMFS region's padding: after this ROMFS, before the stock ROMFS end, on zero bytes, no overlap
    end = rom_end
    for r in sorted(romcode, key=lambda r: r['at']):
        at, new = r['at'], bytes.fromhex(r['new'])
        assert at >= end and at + len(new) <= img.rom_off + img.rom_used and r['old'] == '', r['at']
        assert out[at:at + len(new)] == bytes(len(new)), f'ROMFS-region code at {at:#x}: not zero padding'
        out[at:at + len(new)] = new
        end = at + len(new)

    # code: the pinned sites, each holding the stock bytes first
    end = 0x1000
    for p in sorted(patches, key=lambda p: p['at']):
        at, old, new = p['at'], bytes.fromhex(p['old']), bytes.fromhex(p['new'])
        assert at >= end and len(old) == len(new) and at + len(old) <= img.rom_off, p
        assert bytes(out[at:at + len(old)]) == old, f'site {at:#x}: not the stock bytes'
        out[at:at + len(new)] = new
        end = at + len(old)
    payload = bytes(out[12:])
    out[0:8] = struct.pack('<II', cksum(payload), len(payload))
    out = bytes(out)

    # checks on the result
    ni = Image(out)
    sites = set()
    for p in patches:
        sites.update(range(p['at'], p['at'] + len(p['old']) // 2))
    code_diff = [i for i in range(12, img.rom_off) if out[i] != stock[i]]
    files = ni.romfs().files()
    checks['header right, version 0.53.8, same length'] = ni.header_ok() and out[8:12] == stock[8:12] and len(out) == len(stock)
    vpin = next((p for p in patches if p['at'] == VSLOT), None)
    if vpin:   # kc3 on (Dec 26): its own version, pinned (P21), so it can install by itself
        vs = bytes.fromhex(vpin['new'])
        import re as _re
        checks['version string: the pinned one (%s)' % vs.rstrip(b'\0').decode()] = (out[VSLOT:VSLOT + 8] == vs and len(vs) == 8
            and _re.fullmatch(rb'\d{1,3}\.\d{1,3}\.\d{1,3}\0+', vs) is not None and stock[VSLOT:VSLOT + 8] == b'0.53.8\0\0')
    else:
        checks['version string still 0.53.8'] = out[VSLOT:VSLOT + 8] == stock[VSLOT:VSLOT + 8] == b'0.53.8\0\0'
    checks['code differs only at the pinned sites'] = all(i in sites for i in code_diff) and len(code_diff) > 0
    checks['after the ROMFS: stock'] = out[img.rom_off + img.rom_used:] == stock[img.rom_off + img.rom_used:]
    checks['ROMFS reads back: the logo'] = files.get('/images/bootlogo.png') == logo
    checks['startup.xml: only the logo places changed'] = (
        gzip.decompress(files['/gui/startup.xml.gz']).decode('utf-8') == new_xml
        and [l for l in old_xml.split('\n') if 'bootlogo' not in l] == [l for l in new_xml.split('\n') if 'bootlogo' not in l])
    others = {p: d for p, d in img.romfs().files().items() if p not in ('/images/bootlogo.png', '/gui/startup.xml.gz')}
    checks['every other ROMFS file the same (unpacked)'] = all(
        (gzip.decompress(files[p]) == gzip.decompress(d)) if p.endswith('.gz') else files[p] == d for p, d in others.items())
    checks['jn.bin.gz and Naneye byte for byte stock'] = all(p in others and files.get(p) == others[p] for p in NEVER)
    checks['ROMFS size field stock'] = struct.unpack_from('<I', out, img.rom_off + 8)[0] == img.rom_size
    if romcode:
        rc = {i: b for r in romcode for i, b in enumerate(bytes.fromhex(r['new']), r['at'])}
        pad = range(rom_end, img.rom_off + img.rom_used)
        checks['ROMFS region after the ROMFS: zero but the pinned code'] = all(out[i] == rc.get(i, 0) for i in pad) and all(i in pad for i in rc)
    passed = all(checks.values())

    os.makedirs(out_dir, exist_ok=True)
    open(os.path.join(out_dir, 'neeo_release.bin'), 'wb').write(out)
    meta = dict(build=build, crc='0x%08x' % cksum(out), size=len(out), sha256=hashlib.sha256(out).hexdigest(),
                stock_sha256=STOCK_SHA, patches=len(patches), code_bytes_changed=len(code_diff),
                logo=dict(width=w, height=h, colours=colours, bytes=len(logo), decoded=decoded, sha256=hashlib.sha256(logo).hexdigest(),
                          src_sha256=hashlib.sha256(open(LOGO_SRC, 'rb').read()).hexdigest()),
                romfs_free=free, repacked=repacked, romfs_end='0x%x' % rom_end,
                romcode=[dict(at='0x%x' % r['at'], bytes=len(r['new']) // 2) for r in romcode])
    json.dump(meta, open(os.path.join(out_dir, 'build.json'), 'w'), indent=1)
    json.dump(dict(passed=passed, sha256=meta['sha256'], crc=meta['crc'], checks=checks), open(os.path.join(out_dir, 'verify.json'), 'w'), indent=1)
    print(json.dumps(dict(passed=passed, crc=meta['crc'], logo=f'{w}x{h}', free=free, repacked=len(repacked),
                          failed=[k for k, v in checks.items() if not v])))
    return 0 if passed else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else 'kc1'))
