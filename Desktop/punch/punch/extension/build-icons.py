"""Generate placeholder PNG icons for the extension."""
import os, struct, zlib

def make_png(size, r, g, b):
    raw = b''
    for _ in range(size):
        row = b'\x00' + bytes([r, g, b, 255] * size)
        raw += row
    compressed = zlib.compress(raw)
    def chunk(tag, data):
        c = struct.pack('>I', len(data)) + tag + data
        return c + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
    ihdr = struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', ihdr)
            + chunk(b'IDAT', compressed)
            + chunk(b'IEND', b''))

os.makedirs('dist/icons', exist_ok=True)
for size in (16, 48, 128):
    with open(f'dist/icons/icon{size}.png', 'wb') as f:
        f.write(make_png(size, 37, 99, 235))
print('Icons created.')
