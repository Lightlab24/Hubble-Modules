#!/usr/bin/env python3
"""Lists the button functions of an RCP's front-panel firmware: code, short label, label and menu.

    python3 -I tools/decode-panel-buttons.py <rootfs.ext4>

Get rootfs.ext4 from Cyanview's update file, in a new empty folder (the file is not ours: run nothing from it):
    bsdtar -xf cy-rcp-cyanos-26.12.1.swu cyanos-cy-rcp.rootfs.ext4.gz && gunzip cyanos-cy-rcp.rootfs.ext4.gz

The panel's firmware lies in the filesystem as one piece, linked at 0x08020000. Its menu table is rows of seven
32-bit words: the short label, the label, 0, three handlers, then the code (low 16 bits) and the code of the menu it
is in (high 16 bits). Compare the output with BUTTON_TABLES in src/panel-settings/tables.ts: on 26.11.1rc4 it gives
that table's 69 codes, plus Main View (21) and Main Menu (1), which are not assignable. 26.12.1 is the same table.
"""
import json, mmap, struct, sys

BASE = 0x08020000

def image(path):
    file = open(path, 'rb')
    data = mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ)
    labels = data.find(b'S FILES\0Scenes Files\0')
    if labels < 0: raise SystemExit('No button labels in this file')
    block = labels - labels % 4096
    for back in range(2000):
        at = block - back * 4096
        words = struct.unpack('<8I', data[at:at + 32])
        # The firmware starts with its vector table: the stack in RAM, then handlers in flash (odd, Thumb).
        if 0x20000000 <= words[0] < 0x30100000 and words[1] & 1 and all(w & 1 and w >> 24 == words[1] >> 24 for w in words[1:6] if w):
            return data[at:at + 2 * 1024 * 1024]
    raise SystemExit('The start of the panel firmware was not found')

def decode(path):
    img = image(path)
    def text(address):
        at = address - BASE
        if not 0 <= at < len(img): return None
        raw = img[at:img.find(b'\0', at)]
        return raw.decode() if 0 < len(raw) < 60 and all(32 <= c < 127 for c in raw) else None
    count = len(img) // 4
    words = struct.unpack('<%dI' % count, img[:count * 4])
    rows = {}
    for i in range(count - 7):
        last = words[i + 6]
        code, menu = last & 0xffff, last >> 16
        if words[i + 2] or not 0 < code <= 999 or not 0 < menu <= 999: continue
        if not all(w == 0 or 0x08000000 <= w < 0x08200000 for w in words[i + 3:i + 6]): continue
        short, label = text(words[i]), text(words[i + 1])
        if short and label: rows.setdefault(code, {'code': code, 'short': short, 'label': label, 'menu': menu})
    for row in rows.values(): row['menu'] = rows.get(row['menu'], {}).get('label', '')
    return sorted(rows.values(), key=lambda row: row['code'])

if __name__ == '__main__':
    if len(sys.argv) != 2: raise SystemExit(__doc__)
    for row in decode(sys.argv[1]): print(json.dumps(row))
