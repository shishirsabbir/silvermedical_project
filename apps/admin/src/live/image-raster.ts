// Check dimensions before asking the browser to allocate a decoded bitmap.
export function rasterHeader(bytes: Uint8Array) {
  const invalid = () => { throw new Error('Choose a still JPEG, PNG or WebP image.'); };
  if (bytes.length < 12) return invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (start: number) => String.fromCharCode(...bytes.subarray(start, start + 4));
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    if (bytes.length < 33 || tag(12) !== 'IHDR' || view.getUint32(8) !== 13) return invalid();
    const width = view.getUint32(16), height = view.getUint32(20);
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const type = tag(offset + 4);
      if (type === 'acTL') return invalid();
      if (type === 'IDAT') return { type: 'image/png', width, height };
      offset += view.getUint32(offset) + 12;
    }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 <= bytes.length && bytes[offset++] === 0xff) {
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) {
        return { type: 'image/jpeg', width: view.getUint16(offset + 5), height: view.getUint16(offset + 3) };
      }
      offset += length;
    }
  }
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    const type = tag(12);
    if (type === 'VP8X' && bytes.length >= 30 && !(bytes[20] & 2)) {
      const uint24 = (offset: number) => bytes[offset] + bytes[offset + 1] * 256 + bytes[offset + 2] * 65536;
      return { type: 'image/webp', width: uint24(24) + 1, height: uint24(27) + 1 };
    }
    if (type === 'VP8 ' && bytes.length >= 30) {
      return { type: 'image/webp', width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    }
    if (type === 'VP8L' && bytes.length >= 25) {
      const bits = view.getUint32(21, true);
      return { type: 'image/webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
  }
  return invalid();
}
