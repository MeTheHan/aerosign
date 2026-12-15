/**
 * Real-time Apple OCSP Certificate Revocation Checker (RFC 6960)
 * Pure WebCrypto + minimal ASN.1 DER encoder/decoder.
 * Privacy: Receives ONLY public certificate serial + issuer info (NEVER private keys).
 */

export interface OcspCheckRequest {
  serialHex: string;
  issuerCn?: string;
  issuerOrgUnit?: string;
  ocspUrl?: string;
}

export interface OcspCheckResult {
  status: 'good' | 'revoked' | 'unknown';
  revokedAt?: string;
  ocspUrl: string;
  issuerUsed: string;
  checkedAt: string;
  detail?: string;
}

const APPLE_WWDR_MAP: Record<string, { label: string; cerUrl: string; defaultOcsp: string }> = {
  G3: {
    label: 'Apple WWDR G3',
    cerUrl: 'https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer',
    defaultOcsp: 'http://ocsp.apple.com/ocsp03-wwdrg3',
  },
  G4: {
    label: 'Apple WWDR G4',
    cerUrl: 'https://www.apple.com/certificateauthority/AppleWWDRCAG4.cer',
    defaultOcsp: 'http://ocsp.apple.com/ocsp03-wwdrg4',
  },
  G6: {
    label: 'Apple WWDR G6',
    cerUrl: 'https://www.apple.com/certificateauthority/AppleWWDRCAG6.cer',
    defaultOcsp: 'http://ocsp.apple.com/ocsp03-wwdrg6',
  },
  G2: {
    label: 'Apple WWDR G2',
    cerUrl: 'https://www.apple.com/certificateauthority/AppleWWDRCAG2.cer',
    defaultOcsp: 'http://ocsp.apple.com/ocsp03-wwdrg2',
  },
};

function selectAppleIssuer(req: OcspCheckRequest) {
  const hint = `${req.ocspUrl || ''} ${req.issuerOrgUnit || ''} ${req.issuerCn || ''}`.toLowerCase();
  if (hint.includes('wwdrg6') || hint.includes('g6')) return APPLE_WWDR_MAP.G6;
  if (hint.includes('wwdrg4') || hint.includes('g4')) return APPLE_WWDR_MAP.G4;
  if (hint.includes('wwdrg2') || hint.includes('g2')) return APPLE_WWDR_MAP.G2;
  return APPLE_WWDR_MAP.G3;
}

function sanitizeAppleOcspUrl(rawUrl: string | undefined, fallback: string): string {
  if (!rawUrl) return fallback;
  try {
    const parsed = new URL(rawUrl);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname.toLowerCase().endsWith('.apple.com')
    ) {
      return parsed.toString();
    }
  } catch {
    // Fallback below
  }
  return fallback;
}

// --- Minimal ASN.1 DER Reader ---

interface DerNode {
  tag: number;
  start: number;
  headerLen: number;
  contentLen: number;
  end: number;
}

function readDerNode(buf: Uint8Array, offset: number): DerNode {
  if (offset >= buf.length) throw new Error('DER out of bounds');
  const tag = buf[offset];
  let lenByte = buf[offset + 1];
  let headerLen = 2;
  let contentLen = 0;

  if (lenByte < 0x80) {
    contentLen = lenByte;
  } else {
    const numOctets = lenByte & 0x7f;
    headerLen = 2 + numOctets;
    for (let i = 0; i < numOctets; i++) {
      contentLen = (contentLen << 8) | buf[offset + 2 + i];
    }
  }

  return {
    tag,
    start: offset,
    headerLen,
    contentLen,
    end: offset + headerLen + contentLen,
  };
}

function readDerChildren(buf: Uint8Array, parent: DerNode): DerNode[] {
  const children: DerNode[] = [];
  let cursor = parent.start + parent.headerLen;
  while (cursor < parent.end) {
    const child = readDerNode(buf, cursor);
    children.push(child);
    cursor = child.end;
  }
  return children;
}

// --- Minimal ASN.1 DER Writer ---

function encodeDerLength(len: number): Uint8Array {
  if (len < 0x80) return new Uint8Array([len]);
  const bytes: number[] = [];
  let v = len;
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v >>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function derWrap(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
  const lenBytes = encodeDerLength(totalLen);
  const out = new Uint8Array(1 + lenBytes.length + totalLen);
  out[0] = tag;
  out.set(lenBytes, 1);
  let offset = 1 + lenBytes.length;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function hexToDerInteger(hex: string): Uint8Array {
  let clean = hex.replace(/[^0-9a-fA-F]/g, '');
  if (clean.length % 2 === 1) clean = '0' + clean;
  const raw = new Uint8Array(clean.length / 2);
  for (let i = 0; i < raw.length; i++) {
    raw[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  // Strip leading 0x00 bytes except last one, then prepend 0x00 if MSB >= 0x80
  let start = 0;
  while (start < raw.length - 1 && raw[start] === 0) start++;
  const trimmed = raw.slice(start);
  const value = trimmed[0] >= 0x80 ? new Uint8Array([0x00, ...trimmed]) : trimmed;
  return derWrap(0x02, value);
}

/**
 * Extracts Issuer Subject DER + SubjectPublicKey BIT STRING from Apple WWDR DER cert.
 */
async function getIssuerHashes(cerUrl: string): Promise<{ nameHash: Uint8Array; keyHash: Uint8Array }> {
  const res = await fetch(cerUrl, {
    cf: { cacheTtl: 86400, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`Failed to fetch Apple WWDR cert (${res.status})`);

  const der = new Uint8Array(await res.arrayBuffer());
  const certSeq = readDerNode(der, 0);
  const tbsCert = readDerChildren(der, certSeq)[0];
  const tbsFields = readDerChildren(der, tbsCert);

  // X.509 v3 TBSCertificate: [0]version, serial, sigAlg, issuer, validity, subject, spki
  const hasExplicitVersion = tbsFields[0].tag === 0xa0;
  const subjectIdx = hasExplicitVersion ? 5 : 4;
  const spkiIdx = hasExplicitVersion ? 6 : 5;

  const subjectNode = tbsFields[subjectIdx];
  const subjectDer = der.slice(subjectNode.start, subjectNode.end);

  const spkiNode = tbsFields[spkiIdx];
  const spkiChildren = readDerChildren(der, spkiNode);
  const pubKeyBitString = spkiChildren[1]; // BIT STRING (0x03)
  // RFC 6960: issuerKeyHash = SHA-1 of BIT STRING value excluding the leading unused-bits octet
  const pubKeyContent = der.slice(
    pubKeyBitString.start + pubKeyBitString.headerLen + 1,
    pubKeyBitString.end
  );

  const nameHash = new Uint8Array(await crypto.subtle.digest('SHA-1', subjectDer));
  const keyHash = new Uint8Array(await crypto.subtle.digest('SHA-1', pubKeyContent));
  return { nameHash, keyHash };
}

function buildOcspRequestDer(nameHash: Uint8Array, keyHash: Uint8Array, serialHex: string): Uint8Array {
  // AlgorithmIdentifier: SHA-1 (OID 1.3.14.3.2.26) + NULL
  const sha1Oid = new Uint8Array([0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a]);
  const asnNull = new Uint8Array([0x05, 0x00]);
  const hashAlg = derWrap(0x30, sha1Oid, asnNull);

  const certId = derWrap(
    0x30,
    hashAlg,
    derWrap(0x04, nameHash),
    derWrap(0x04, keyHash),
    hexToDerInteger(serialHex)
  );
  const request = derWrap(0x30, certId);
  const requestList = derWrap(0x30, request);
  const tbsRequest = derWrap(0x30, requestList);
  return derWrap(0x30, tbsRequest);
}

function parseOcspResponseDer(der: Uint8Array): { status: 'good' | 'revoked' | 'unknown'; revokedAt?: string } {
  const root = readDerNode(der, 0);
  const rootChildren = readDerChildren(der, root);
  // responseStatus ENUMERATED (0x0a): 0 = successful
  const statusNode = rootChildren[0];
  const respStatus = der[statusNode.start + statusNode.headerLen];
  if (respStatus !== 0 || rootChildren.length < 2) {
    return { status: 'unknown' };
  }

  // [0] responseBytes -> SEQUENCE { responseType OID, response OCTET STRING }
  const respBytesWrapper = rootChildren[1];
  const respBytesSeq = readDerChildren(der, respBytesWrapper)[0];
  const respOctet = readDerChildren(der, respBytesSeq)[1];
  const basicBytes = der.slice(respOctet.start + respOctet.headerLen, respOctet.end);

  // BasicOCSPResponse -> SEQUENCE { tbsResponseData, ... }
  const basicRoot = readDerNode(basicBytes, 0);
  const tbsResp = readDerChildren(basicBytes, basicRoot)[0];
  const tbsFields = readDerChildren(basicBytes, tbsResp);

  // Find responses SEQUENCE (last SEQUENCE before optional [1] responseExtensions)
  let responsesSeq: DerNode | null = null;
  for (const f of tbsFields) {
    if (f.tag === 0x30) {
      responsesSeq = f;
    }
  }
  if (!responsesSeq) return { status: 'unknown' };

  const singleResponses = readDerChildren(basicBytes, responsesSeq);
  if (singleResponses.length === 0) return { status: 'unknown' };

  // SingleResponse: certID, certStatus, thisUpdate, ...
  const singleFields = readDerChildren(basicBytes, singleResponses[0]);
  const certStatusNode = singleFields[1];

  // RFC 6960 CertStatus CHOICE:
  // [0] IMPLICIT NULL -> 0x80 (good)
  // [1] IMPLICIT RevokedInfo -> 0xa1 (revoked)
  // [2] IMPLICIT UnknownInfo -> 0x82 (unknown)
  if (certStatusNode.tag === 0x80) {
    return { status: 'good' };
  }
  if (certStatusNode.tag === 0xa1) {
    let revokedAt: string | undefined;
    try {
      const revokedChildren = readDerChildren(basicBytes, certStatusNode);
      const timeNode = revokedChildren[0]; // GeneralizedTime (0x18)
      if (timeNode && timeNode.tag === 0x18) {
        const rawTime = new TextDecoder().decode(
          basicBytes.slice(timeNode.start + timeNode.headerLen, timeNode.end)
        );
        // Convert YYYYMMDDHHMMSSZ -> ISO 8601
        if (/^\d{14}Z$/.test(rawTime)) {
          revokedAt = `${rawTime.slice(0, 4)}-${rawTime.slice(4, 6)}-${rawTime.slice(6, 8)}T${rawTime.slice(8, 10)}:${rawTime.slice(10, 12)}:${rawTime.slice(12, 14)}Z`;
        } else {
          revokedAt = rawTime;
        }
      }
    } catch {
      // Ignore optional timestamp parsing issues
    }
    return { status: 'revoked', revokedAt };
  }

  return { status: 'unknown' };
}

export async function checkAppleCertOcsp(req: OcspCheckRequest): Promise<OcspCheckResult> {
  const cleanSerial = req.serialHex.replace(/[^0-9a-fA-F]/g, '');
  if (!cleanSerial || cleanSerial.length > 64) {
    throw new Error('Invalid certificate serial number.');
  }

  const issuer = selectAppleIssuer(req);
  const ocspUrl = sanitizeAppleOcspUrl(req.ocspUrl, issuer.defaultOcsp);
  const checkedAt = new Date().toISOString();

  try {
    const { nameHash, keyHash } = await getIssuerHashes(issuer.cerUrl);
    const ocspReqDer = buildOcspRequestDer(nameHash, keyHash, cleanSerial);

    const res = await fetch(ocspUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/ocsp-request',
        Accept: 'application/ocsp-response',
      },
      body: ocspReqDer,
    });

    if (!res.ok) {
      return {
        status: 'unknown',
        ocspUrl,
        issuerUsed: issuer.label,
        checkedAt,
        detail: `Apple OCSP returned HTTP ${res.status}`,
      };
    }

    const respDer = new Uint8Array(await res.arrayBuffer());
    const parsed = parseOcspResponseDer(respDer);

    return {
      status: parsed.status,
      revokedAt: parsed.revokedAt,
      ocspUrl,
      issuerUsed: issuer.label,
      checkedAt,
    };
  } catch (err) {
    return {
      status: 'unknown',
      ocspUrl,
      issuerUsed: issuer.label,
      checkedAt,
      detail: err instanceof Error ? err.message : 'OCSP check failed',
    };
  }
}
