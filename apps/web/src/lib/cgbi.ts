/**
 * Pure Browser Apple CgBI PNG Decrusher.
 * Converts Xcode-crushed iOS app icons (CgBI + raw deflate + BGRA premultiplied alpha)
 * into standard RGBA PNGs using native browser CompressionStream / DecompressionStream.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function runStream(
  data: Uint8Array,
  stream: DecompressionStream | CompressionStream
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(new Uint8Array(data)).then(() => writer.close());
  const chunks: Uint8Array[] = [];
  const reader = stream.readable.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  await writePromise;
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const ch of chunks) {
    out.set(ch, off);
    off += ch.length;
  }
  return out;
}

function makePngChunk(typeStr: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = typeStr.charCodeAt(i);
  out.set(data, 8);
  const crcVal = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crcVal, false);
  return out;
}

export async function decrushCgbiPng(raw: Uint8Array): Promise<Uint8Array> {
  if (raw.length < 33 || raw[0] !== 0x89 || raw[1] !== 0x50 || raw[2] !== 0x4e || raw[3] !== 0x47) {
    return raw;
  }

  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  let pos = 8;
  let isCgbi = false;
  let width = 0;
  let height = 0;
  const idatParts: Uint8Array[] = [];
  const keptChunks: Array<{ type: string; data: Uint8Array }> = [];

  while (pos + 8 <= raw.length) {
    const len = view.getUint32(pos, false);
    const type = String.fromCharCode(raw[pos + 4], raw[pos + 5], raw[pos + 6], raw[pos + 7]);
    const data = raw.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;

    if (type === 'CgBI') {
      isCgbi = true;
      continue;
    }
    if (type === 'IHDR') {
      width = view.getUint32(data.byteOffset - raw.byteOffset, false);
      height = view.getUint32(data.byteOffset - raw.byteOffset + 4, false);
      keptChunks.push({ type, data });
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      break;
    } else {
      keptChunks.push({ type, data });
    }
  }

  if (!isCgbi || typeof DecompressionStream === 'undefined') {
    return raw;
  }

  try {
    const totalIdat = idatParts.reduce((s, p) => s + p.length, 0);
    const mergedIdat = new Uint8Array(totalIdat);
    let offset = 0;
    for (const p of idatParts) {
      mergedIdat.set(p, offset);
      offset += p.length;
    }

    const pixels = await runStream(mergedIdat, new DecompressionStream('deflate-raw'));
    const stride = 1 + width * 4;
    if (pixels.length === height * stride) {
      for (let y = 0; y < height; y++) {
        const row = y * stride + 1;
        for (let x = 0; x < width; x++) {
          const i = row + x * 4;
          const b = pixels[i];
          const g = pixels[i + 1];
          const r = pixels[i + 2];
          const a = pixels[i + 3];
          if (a > 0 && a < 255) {
            pixels[i] = Math.min(255, Math.round((r * 255) / a));
            pixels[i + 1] = Math.min(255, Math.round((g * 255) / a));
            pixels[i + 2] = Math.min(255, Math.round((b * 255) / a));
          } else {
            pixels[i] = r;
            pixels[i + 1] = g;
            pixels[i + 2] = b;
          }
          pixels[i + 3] = a;
        }
      }
    }

    const recompressed = await runStream(pixels, new CompressionStream('deflate'));
    const pngSig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const parts: Uint8Array[] = [pngSig];
    for (const ch of keptChunks) {
      parts.push(makePngChunk(ch.type, ch.data));
      if (ch.type === 'IHDR') {
        parts.push(makePngChunk('IDAT', recompressed));
      }
    }
    parts.push(makePngChunk('IEND', new Uint8Array(0)));

    const totalLen = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(totalLen);
    let cursor = 0;
    for (const p of parts) {
      out.set(p, cursor);
      cursor += p.length;
    }
    return out;
  } catch {
    return raw;
  }
}

export function uint8ToDataUrl(bytes: Uint8Array, mime = 'image/png'): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}
