"""Look in the stock app image for the remote's beep (NEEO Revived, Dec 22): read only, serves and changes nothing.

Writes data/firmware/beep-scan.json and prints a short summary for the add-on log:
  - every string that names a sound (beep, buzzer, tone, melody, sound, pwm, piezo, chime, alarm...), with its
    address and the places in the code that load it (literal-pool words holding that address);
  - the screen actions the firmware knows: the strings around the known ones (ChangeScreen, TriggerAction, KeepAwake,
    ReloadGUI, PowerOff...), in case there are more than the ones in use;
  - the dock and charging strings, since the beep plays when the remote is docked.
Addresses: file offset + 0x080E0000 (upstream's convention, docs/FIRMWARE-V3.md).

usage: python3 tools/fw/scan_beep.py
"""
import os, re, json, struct, hashlib, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
FW = os.path.join(ROOT, 'data', 'firmware')
BASE = 0x080E0000
STOCK_SHA = '41b3c82015990096f9c47997107ee6a111867b730b15b9af0cca514f49ae6c78'
SOUND = re.compile(rb'beep|buzz|tone|melod|sound|piezo|chime|alarm|speaker|audio|pwm|ring|play|vibr|haptic|bell|click', re.I)
ACTIONS = [b'ChangeScreen', b'PreviousScreen', b'TriggerAction', b'ActivateScenario', b'ShowPopup', b'HidePopup',
           b'KeepAwake', b'ReloadGUI', b'PowerOff']
DOCK = re.compile(rb'dock|charg', re.I)


def strings(d, n=4):
    for m in re.finditer(rb'[\x20-\x7e]{%d,}\x00' % n, d):
        yield m.start(), m.group()[:-1]


def refs(d, addr):
    """Places (word-aligned) whose 32-bit value is addr: a literal pool entry the code loads."""
    want, out = struct.pack('<I', addr), []
    i = d.find(want)
    while i != -1 and len(out) < 12:
        if i % 4 == 0:
            out.append(BASE + i)
        i = d.find(want, i + 1)
    return out


def main():
    d = open(os.path.join(FW, 'stock', 'neeo_release.bin'), 'rb').read()
    if hashlib.sha256(d).hexdigest() != STOCK_SHA:
        print('scan: data/firmware/stock/neeo_release.bin is not the stock image'); return 1
    all_s = list(strings(d))
    sound = [(o, s) for o, s in all_s if SOUND.search(s) and len(s) < 120]
    dock = [(o, s) for o, s in all_s if DOCK.search(s) and len(s) < 120]
    acts = {}
    for name in ACTIONS:
        for o, s in all_s:
            if s == name:
                acts[name.decode()] = BASE + o
    # the strings within 1.5 kB of the known action names: the table they sit in may name more
    near = []
    if acts:
        lo, hi = min(acts.values()) - BASE - 1536, max(acts.values()) - BASE + 1536
        near = [(o, s) for o, s in all_s if lo <= o <= hi and re.fullmatch(rb'[A-Za-z][A-Za-z0-9_]{3,40}', s)]
    rep = {
        'sound': [{'addr': '0x%08x' % (BASE + o), 'text': s.decode(), 'refs': ['0x%08x' % r for r in refs(d, BASE + o)]} for o, s in sound],
        'actions_known': {k: '0x%08x' % v for k, v in acts.items()},
        'near_actions': [{'addr': '0x%08x' % (BASE + o), 'text': s.decode()} for o, s in near],
        'dock': [{'addr': '0x%08x' % (BASE + o), 'text': s.decode(), 'refs': ['0x%08x' % r for r in refs(d, BASE + o)]} for o, s in dock],
    }
    os.makedirs(FW, exist_ok=True)
    json.dump(rep, open(os.path.join(FW, 'beep-scan.json'), 'w'), indent=1)
    # a short summary for the log
    print(f"scan: {len(sound)} sound strings, {len(dock)} dock / charging strings, {len(acts)} known actions, {len(near)} names near them")
    for e in rep['sound'][:60]:
        print(f"scan sound {e['addr']} {e['text'][:90]!r} refs {','.join(e['refs'][:4]) or '-'}")
    for e in rep['dock'][:30]:
        print(f"scan dock {e['addr']} {e['text'][:90]!r} refs {','.join(e['refs'][:4]) or '-'}")
    print('scan actions ' + ' '.join(e['text'] for e in rep['near_actions'])[:1500])
    return 0


if __name__ == '__main__':
    sys.exit(main())
