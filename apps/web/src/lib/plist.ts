/**
 * Zero-dependency Apple Binary Plist (bplist00) & XML Plist Parser for Browser.
 * Handles iOS Info.plist and .mobileprovision embedded plists without Node polyfills.
 */

export type PlistValue =
  | string
  | number
  | boolean
  | Date
  | Uint8Array
  | PlistValue[]
  | { [key: string]: PlistValue }
  | null;

const APPLE_EPOCH_OFFSET_MS = Date.UTC(2001, 0, 1, 0, 0, 0);

function readUintBE(bytes: Uint8Array, offset: number, size: number): number {
  let val = 0;
  for (let i = 0; i < size; i++) {
    val = val * 256 + bytes[offset + i];
  }
  return val;
}

function parseBinaryPlist(bytes: Uint8Array): PlistValue {
  if (bytes.length < 40) throw new Error('Binary plist too short');
  const trailerOffset = bytes.length - 32;
  const offsetIntSize = bytes[trailerOffset + 6];
  const objectRefSize = bytes[trailerOffset + 7];
  const numObjects = readUintBE(bytes, trailerOffset + 8, 8);
  const topObject = readUintBE(bytes, trailerOffset + 16, 8);
  const offsetTableOffset = readUintBE(bytes, trailerOffset + 24, 8);

  const offsets: number[] = [];
  for (let i = 0; i < numObjects; i++) {
    offsets.push(readUintBE(bytes, offsetTableOffset + i * offsetIntSize, offsetIntSize));
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  function parseObject(objIndex: number): PlistValue {
    const start = offsets[objIndex];
    const marker = bytes[start];
    const type = marker & 0xf0;
    const info = marker & 0x0f;

    if (marker === 0x00) return null;
    if (marker === 0x08) return false;
    if (marker === 0x09) return true;

    const readLength = (): [number, number] => {
      if (info < 0x0f) return [info, start + 1];
      const lenMarker = bytes[start + 1];
      const lenBytes = 1 << (lenMarker & 0x0f);
      return [readUintBE(bytes, start + 2, lenBytes), start + 2 + lenBytes];
    };

    switch (type) {
      case 0x10: {
        // Integer
        const byteCount = 1 << info;
        if (byteCount === 1) return bytes[start + 1];
        if (byteCount === 2) return view.getUint16(start + 1, false);
        if (byteCount === 4) return view.getUint32(start + 1, false);
        if (byteCount === 8) return Number(view.getBigInt64(start + 1, false));
        return readUintBE(bytes, start + 1, byteCount);
      }
      case 0x20: {
        // Real
        const byteCount = 1 << info;
        if (byteCount === 4) return view.getFloat32(start + 1, false);
        if (byteCount === 8) return view.getFloat64(start + 1, false);
        return 0;
      }
      case 0x30: {
        // Date (float64 seconds since 2001-01-01)
        const sec = view.getFloat64(start + 1, false);
        return new Date(APPLE_EPOCH_OFFSET_MS + sec * 1000);
      }
      case 0x40: {
        // Data
        const [len, dataStart] = readLength();
        return bytes.slice(dataStart, dataStart + len);
      }
      case 0x50: {
        // ASCII string
        const [len, strStart] = readLength();
        return new TextDecoder('ascii').decode(bytes.subarray(strStart, strStart + len));
      }
      case 0x60: {
        // UTF-16BE string
        const [charLen, strStart] = readLength();
        return new TextDecoder('utf-16be').decode(bytes.subarray(strStart, strStart + charLen * 2));
      }
      case 0xa0: {
        // Array
        const [count, itemsStart] = readLength();
        const arr: PlistValue[] = [];
        for (let i = 0; i < count; i++) {
          const ref = readUintBE(bytes, itemsStart + i * objectRefSize, objectRefSize);
          arr.push(parseObject(ref));
        }
        return arr;
      }
      case 0xd0: {
        // Dict
        const [count, keysStart] = readLength();
        const valsStart = keysStart + count * objectRefSize;
        const obj: Record<string, PlistValue> = {};
        for (let i = 0; i < count; i++) {
          const keyRef = readUintBE(bytes, keysStart + i * objectRefSize, objectRefSize);
          const valRef = readUintBE(bytes, valsStart + i * objectRefSize, objectRefSize);
          const key = String(parseObject(keyRef) ?? '');
          obj[key] = parseObject(valRef);
        }
        return obj;
      }
      default:
        return null;
    }
  }

  return parseObject(topObject);
}

function parseXmlNode(node: Element): PlistValue {
  switch (node.tagName) {
    case 'string':
      return node.textContent ?? '';
    case 'integer':
      return parseInt(node.textContent ?? '0', 10);
    case 'real':
      return parseFloat(node.textContent ?? '0');
    case 'true':
      return true;
    case 'false':
      return false;
    case 'date':
      return new Date(node.textContent ?? '');
    case 'data': {
      const b64 = (node.textContent ?? '').replace(/\s+/g, '');
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    case 'array':
      return Array.from(node.children).map(parseXmlNode);
    case 'dict': {
      const dict: Record<string, PlistValue> = {};
      const children = Array.from(node.children);
      for (let i = 0; i < children.length; i += 2) {
        if (children[i]?.tagName === 'key' && children[i + 1]) {
          dict[children[i].textContent ?? ''] = parseXmlNode(children[i + 1]);
        }
      }
      return dict;
    }
    default:
      return null;
  }
}

export function parseXmlPlist(xmlString: string): PlistValue {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlString, 'application/xml');
  const plistEl = doc.querySelector('plist');
  if (!plistEl || !plistEl.firstElementChild) {
    throw new Error('Invalid XML plist');
  }
  return parseXmlNode(plistEl.firstElementChild);
}

export function parsePlist(bytes: Uint8Array): PlistValue {
  // Check for "bplist00" magic header
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x62 &&
    bytes[1] === 0x70 &&
    bytes[2] === 0x6c &&
    bytes[3] === 0x69 &&
    bytes[4] === 0x73 &&
    bytes[5] === 0x74
  ) {
    return parseBinaryPlist(bytes);
  }
  const xml = new TextDecoder('utf-8').decode(bytes);
  return parseXmlPlist(xml);
}
