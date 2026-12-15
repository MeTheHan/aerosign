export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface ManifestOptions {
  ipaUrl: string;
  iconUrl?: string | null;
  bundleId: string;
  bundleVersion: string;
  appName: string;
}

/**
 * Generates an Apple iOS OTA (itms-services://) manifest.plist.
 */
export function buildInstallManifestPlist(opts: ManifestOptions): string {
  const iconAssets = opts.iconUrl
    ? `
        <dict>
          <key>kind</key>
          <string>display-image</string>
          <key>needs-shine</key>
          <false/>
          <key>url</key>
          <string>${escapeXml(opts.iconUrl)}</string>
        </dict>
        <dict>
          <key>kind</key>
          <string>full-size-image</string>
          <key>needs-shine</key>
          <false/>
          <key>url</key>
          <string>${escapeXml(opts.iconUrl)}</string>
        </dict>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>items</key>
  <array>
    <dict>
      <key>assets</key>
      <array>
        <dict>
          <key>kind</key>
          <string>software-package</string>
          <key>url</key>
          <string>${escapeXml(opts.ipaUrl)}</string>
        </dict>${iconAssets}
      </array>
      <key>metadata</key>
      <dict>
        <key>bundle-identifier</key>
        <string>${escapeXml(opts.bundleId)}</string>
        <key>bundle-version</key>
        <string>${escapeXml(opts.bundleVersion)}</string>
        <key>kind</key>
        <string>software</string>
        <key>title</key>
        <string>${escapeXml(opts.appName)}</string>
      </dict>
    </dict>
  </array>
</dict>
</plist>
`;
}

/**
 * Generates a read-only iOS Profile Service (.mobileconfig) to read device UDID, model, and iOS version.
 */
export function buildUdidMobileConfig(callbackUrl: string, host: string): string {
  const uuid = crypto.randomUUID().toUpperCase();
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <dict>
    <key>URL</key>
    <string>${escapeXml(callbackUrl)}</string>
    <key>DeviceAttributes</key>
    <array>
      <string>UDID</string>
      <string>PRODUCT</string>
      <string>VERSION</string>
    </array>
  </dict>
  <key>PayloadOrganization</key>
  <string>AeroSign</string>
  <key>PayloadDisplayName</key>
  <string>AeroSign UDID Finder</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
  <key>PayloadUUID</key>
  <string>${uuid}</string>
  <key>PayloadIdentifier</key>
  <string>com.aerosign.udid.${escapeXml(host)}</string>
  <key>PayloadDescription</key>
  <string>Reads your device UDID and iOS model to check provisioning profile compatibility. Nothing is installed permanently.</string>
  <key>PayloadType</key>
  <string>Profile Service</string>
</dict>
</plist>
`;
}

/**
 * Extracts UDID, PRODUCT, and VERSION from the CMS/PKCS#7-wrapped plist sent by iOS.
 */
export function parseUdidCallbackPayload(rawText: string): {
  udid: string;
  product: string;
  version: string;
} {
  const start = rawText.indexOf('<plist');
  const end = rawText.indexOf('</plist>');
  if (start === -1 || end === -1) {
    throw new Error('Plist payload not found in iOS callback.');
  }

  const xml = rawText.slice(start, end + 8);
  const extractKey = (key: string): string => {
    const regex = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`, 'i');
    const match = xml.match(regex);
    return match ? match[1].trim() : '';
  };

  return {
    udid: extractKey('UDID'),
    product: extractKey('PRODUCT'),
    version: extractKey('VERSION'),
  };
}
