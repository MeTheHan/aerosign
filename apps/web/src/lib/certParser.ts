import forge from 'node-forge';
import { parseXmlPlist } from './plist';

export interface ParsedCertificateSummary {
  profileName: string;
  teamName: string;
  teamId: string;
  commonName: string;
  serialHex: string;
  fingerprintSha1: string;
  issuerCn: string;
  issuerOrgUnit: string;
  ocspUrl?: string;
  createdAt: string;
  expiresAt: string;
  isExpired: boolean;
  daysRemaining: number;
  isEnterprise: boolean;
  provisionedDevices: string[];
  entitlements: string[];
}

export interface P12ValidationResult {
  status: 'verified' | 'wrong_password' | 'mismatch' | 'modern_unverified';
  p12FingerprintSha1?: string;
  p12CommonName?: string;
  detail?: string;
}

function bytesToBinaryString(bytes: Uint8Array): string {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

function extractOcspUrlFromCert(cert: forge.pki.Certificate): string | undefined {
  try {
    const aiaExt = cert.getExtension('authorityInfoAccess') as { value?: string } | null;
    if (!aiaExt?.value) return undefined;
    const match = aiaExt.value.match(/https?:\/\/[a-zA-Z0-9.-]+\.apple\.com\/[^\s\x00-\x1f]+/i);
    return match ? match[0] : undefined;
  } catch {
    return undefined;
  }
}

function certSha1Fingerprint(cert: forge.pki.Certificate): string {
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const md = forge.md.sha1.create();
  md.update(der);
  return md.digest().toHex().toUpperCase();
}

export function parseMobileProvision(bytes: Uint8Array): {
  summary: ParsedCertificateSummary;
  certFingerprints: string[];
} {
  // Decode as latin1 so binary CMS wrapper doesn't corrupt byte offsets before <plist
  const text = new TextDecoder('latin1').decode(bytes);
  const start = text.indexOf('<plist');
  const end = text.indexOf('</plist>');
  if (start === -1 || end === -1) {
    throw new Error('Invalid .mobileprovision file: XML plist not found.');
  }

  // Re-decode just the XML slice as UTF-8 for international team/profile names
  const xmlBytes = bytes.slice(start, end + 8);
  const xmlText = new TextDecoder('utf-8').decode(xmlBytes);
  const plist = parseXmlPlist(xmlText) as Record<string, unknown>;

  const profileName = String(plist.Name || 'Provisioning Profile');
  const teamName = String(plist.TeamName || 'Unknown Team');
  const teamIds = Array.isArray(plist.TeamIdentifier) ? plist.TeamIdentifier.map(String) : [];
  const teamId = teamIds[0] || '';
  const isEnterprise = Boolean(plist.ProvisionsAllDevices);
  const provisionedDevices = Array.isArray(plist.ProvisionedDevices)
    ? plist.ProvisionedDevices.map((d) => String(d).trim())
    : [];

  const creationDate = plist.CreationDate instanceof Date ? plist.CreationDate : new Date();
  const expirationDate = plist.ExpirationDate instanceof Date ? plist.ExpirationDate : new Date();
  const now = Date.now();
  const daysRemaining = Math.ceil((expirationDate.getTime() - now) / (86400 * 1000));
  const isExpired = expirationDate.getTime() < now;

  const entitlementsObj = (plist.Entitlements as Record<string, unknown>) || {};
  const entitlements = Object.keys(entitlementsObj).filter((k) => {
    const v = entitlementsObj[k];
    return v !== false && v !== null && v !== undefined;
  });

  // Parse embedded DeveloperCertificates
  const devCertsRaw = Array.isArray(plist.DeveloperCertificates)
    ? (plist.DeveloperCertificates as Uint8Array[])
    : [];

  const certFingerprints: string[] = [];
  let commonName = teamName;
  let serialHex = '';
  let issuerCn = '';
  let issuerOrgUnit = '';
  let ocspUrl: string | undefined;

  for (const certBytes of devCertsRaw) {
    if (!(certBytes instanceof Uint8Array)) continue;
    try {
      const asn1 = forge.asn1.fromDer(bytesToBinaryString(certBytes));
      const cert = forge.pki.certificateFromAsn1(asn1);
      const fp = certSha1Fingerprint(cert);
      certFingerprints.push(fp);

      if (!serialHex) {
        serialHex = cert.serialNumber.toUpperCase();
        const cnAttr = cert.subject.getField('CN');
        if (cnAttr?.value) commonName = String(cnAttr.value);
        const iCn = cert.issuer.getField('CN');
        const iOu = cert.issuer.getField('OU');
        if (iCn?.value) issuerCn = String(iCn.value);
        if (iOu?.value) issuerOrgUnit = String(iOu.value);
        ocspUrl = extractOcspUrlFromCert(cert);
      }
    } catch {
      // Skip malformed cert entry
    }
  }

  return {
    summary: {
      profileName,
      teamName,
      teamId,
      commonName,
      serialHex,
      fingerprintSha1: certFingerprints[0] || '',
      issuerCn,
      issuerOrgUnit,
      ocspUrl,
      createdAt: creationDate.toISOString(),
      expiresAt: expirationDate.toISOString(),
      isExpired,
      daysRemaining,
      isEnterprise,
      provisionedDevices,
      entitlements,
    },
    certFingerprints,
  };
}

/**
 * Validates .p12 password locally in the browser & verifies it matches the .mobileprovision.
 * Gracefully handles modern OpenSSL 3 AES-256-CBC PBES2 .p12 exports that node-forge doesn't support.
 */
export function validateP12AgainstProvision(
  p12Bytes: Uint8Array,
  password: string,
  provisionFingerprints: string[]
): P12ValidationResult {
  try {
    const p12Der = bytesToBinaryString(p12Bytes);
    const p12Asn1 = forge.asn1.fromDer(p12Der);
    const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password);

    const certBags = p12.getBags({ bagType: forge.pki.oids.certBag });
    const bags = certBags[forge.pki.oids.certBag] || [];
    const certs = bags.map((b) => b.cert).filter((c): c is forge.pki.Certificate => Boolean(c));

    if (certs.length === 0) {
      return { status: 'modern_unverified', detail: 'No certificate bag found locally.' };
    }

    const p12Fingerprints = certs.map((c) => certSha1Fingerprint(c));
    const matched =
      provisionFingerprints.length === 0 ||
      p12Fingerprints.some((fp) => provisionFingerprints.includes(fp));

    const firstCn = certs[0].subject.getField('CN')?.value;

    if (!matched) {
      return {
        status: 'mismatch',
        p12FingerprintSha1: p12Fingerprints[0],
        p12CommonName: firstCn ? String(firstCn) : undefined,
      };
    }

    return {
      status: 'verified',
      p12FingerprintSha1: p12Fingerprints[0],
      p12CommonName: firstCn ? String(firstCn) : undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const lower = msg.toLowerCase();

    if (
      lower.includes('invalid password') ||
      lower.includes('mac could not be verified') ||
      lower.includes('pkcs#12 mac')
    ) {
      return { status: 'wrong_password', detail: msg };
    }

    // Modern OpenSSL 3 PBES2 / AES-256-CBC or unknown OID: don't falsely block valid Apple certs!
    return {
      status: 'modern_unverified',
      detail: msg,
    };
  }
}
