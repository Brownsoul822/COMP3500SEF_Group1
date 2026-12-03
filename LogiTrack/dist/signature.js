import {unzlibSync} from './vendor/fflate.js';

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}

export function validSignature(value) {
  if (typeof value !== 'string' || value.length > 180000 ||
      !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  try {
    const bytes = Uint8Array.from(atob(value.slice(22)), char => char.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) return false;
    let rowSize, height, dataSize = 0;
    const chunks = [];
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const size = view.getUint32(offset);
      const end = offset + 12 + size;
      if (end > bytes.length || crc32(bytes.subarray(offset + 4, end - 4)) !== view.getUint32(end - 4)) return false;
      const kind = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
      const data = bytes.subarray(offset + 8, end - 4);
      if (offset === 8) {
        if (kind !== 'IHDR' || size !== 13) return false;
        const width = view.getUint32(offset + 8);
        height = view.getUint32(offset + 12);
        const channels = {0: 1, 2: 3, 4: 2, 6: 4}[data[9]];
        if (!width || width > 1024 || !height || height > 512 || !channels ||
            data[8] !== 8 || data[10] || data[11] || data[12]) return false;
        rowSize = width * channels + 1;
      } else if (kind === 'IDAT') {
        chunks.push(data);
        dataSize += data.length;
      } else if (kind === 'IEND') {
        if (size || end !== bytes.length || !dataSize) return false;
        const compressed = new Uint8Array(dataSize);
        let position = 0;
        for (const chunk of chunks) {
          compressed.set(chunk, position);
          position += chunk.length;
        }
        const pixels = unzlibSync(compressed, {out: new Uint8Array(rowSize * height + 1)});
        if (pixels.length !== rowSize * height) return false;
        let a = 1, b = 0;
        for (const pixel of pixels) { a = (a + pixel) % 65521; b = (b + a) % 65521; }
        if (((b << 16) | a) >>> 0 !== new DataView(compressed.buffer).getUint32(dataSize - 4)) return false;
        for (let row = 0; row < height; row++) if (pixels[row * rowSize] > 4) return false;
        return true;
      } else if (kind !== 'PLTE' && kind.charCodeAt(0) < 97) return false;
      offset = end;
    }
  } catch {
    return false;
  }
  return false;
}
