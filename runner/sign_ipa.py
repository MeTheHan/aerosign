#!/usr/bin/env python3
"""
AeroSign Ephemeral Signing Runner
- One-time authenticated fetch of zero-knowledge encrypted credentials
- Decrypts RSA-OAEP-4096 + AES-256-GCM strictly inside RAM (/dev/shm)
- Supports chunked local IPA upload OR direct HTTPS repo URL download
- Patches Info.plist, icons (with Apple CgBI PNG decrusher), PlugIns/Watch, .dylib/.deb tweaks
- Signs with zsign, uploads signed IPA + icon to ephemeral GitHub Release, sends HMAC callbacks
- Guaranteed RAM/disk wipe in finally block
"""

import base64
import hashlib
import hmac
import json
import os
import plistlib
import shutil
import struct
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.parse
import zipfile
import zlib
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from PIL import Image


GH_API = "https://api.github.com"


def sign_hmac_hex(secret: str, payload: bytes) -> str:
    return hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()


def decrypt_envelope(private_key_pem: str, envelope_json: str) -> Dict[str, Any]:
    """Decrypts WebCrypto-compatible RSA-OAEP-256 + AES-256-GCM envelope."""
    env_obj = json.loads(envelope_json)
    if env_obj.get("v") != 1 or env_obj.get("alg") != "RSA-OAEP-256+A256GCM":
        raise ValueError(f"Unsupported envelope format: {env_obj.get('alg')}")

    private_key = serialization.load_pem_private_key(
        private_key_pem.encode("utf-8"),
        password=None,
    )

    ek = base64.b64decode(env_obj["ek"])
    iv = base64.b64decode(env_obj["iv"])
    ct = base64.b64decode(env_obj["ct"])

    aes_key = private_key.decrypt(
        ek,
        padding.OAEP(
            mgf=padding.MGF1(algorithm=hashes.SHA256()),
            algorithm=hashes.SHA256(),
            label=None,
        ),
    )

    plaintext = AESGCM(aes_key).decrypt(iv, ct, None)
    return json.loads(plaintext.decode("utf-8"))


def decrush_cgbi_png(raw: bytes) -> bytes:
    """
    Converts Apple CgBI-crushed iOS PNGs into standard RGBA PNGs.
    If the PNG is already standard, returns it untouched.
    """
    png_sig = b"\x89PNG\r\n\x1a\n"
    if not raw.startswith(png_sig):
        return raw

    pos = 8
    is_cgbi = False
    width = height = 0
    idat_chunks: List[bytes] = []
    other_chunks: List[Tuple[bytes, bytes]] = []

    while pos + 8 <= len(raw):
        length = struct.unpack(">I", raw[pos : pos + 4])[0]
        ctype = raw[pos + 4 : pos + 8]
        cdata = raw[pos + 8 : pos + 8 + length]
        pos += 12 + length

        if ctype == b"CgBI":
            is_cgbi = True
            continue
        if ctype == b"IHDR":
            width, height = struct.unpack(">II", cdata[:8])
            other_chunks.append((ctype, cdata))
        elif ctype == b"IDAT":
            idat_chunks.append(cdata)
        elif ctype == b"IEND":
            break
        else:
            other_chunks.append((ctype, cdata))

    if not is_cgbi:
        return raw

    # Decompress raw deflate stream (window bits = -15)
    raw_idat = b"".join(idat_chunks)
    pixels = bytearray(zlib.decompress(raw_idat, -15))

    # Un-swap BGRA -> RGBA and un-premultiply alpha per scanline (1 filter byte + width*4)
    stride = 1 + width * 4
    if len(pixels) == height * stride:
        for y in range(height):
            row_start = y * stride + 1
            for x in range(width):
                i = row_start + x * 4
                b, g, r, a = pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]
                if 0 < a < 255:
                    r = min(255, int(r * 255 / a))
                    g = min(255, int(g * 255 / a))
                    b = min(255, int(b * 255 / a))
                pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3] = r, g, b, a

    new_idat = zlib.compress(bytes(pixels), level=6)

    def make_chunk(ctype: bytes, cdata: bytes) -> bytes:
        crc = zlib.crc32(ctype + cdata) & 0xFFFFFFFF
        return struct.pack(">I", len(cdata)) + ctype + cdata + struct.pack(">I", crc)

    out = bytearray(png_sig)
    for ctype, cdata in other_chunks:
        out.extend(make_chunk(ctype, cdata))
        if ctype == b"IHDR":
            out.extend(make_chunk(b"IDAT", new_idat))
    out.extend(make_chunk(b"IEND", b""))
    return bytes(out)


def safe_extract_zip(zip_path: Path, dest_dir: Path) -> None:
    """Extracts ZIP/IPA safely while preventing ZipSlip path traversal."""
    dest_resolved = dest_dir.resolve()
    with zipfile.ZipFile(zip_path, "r") as zf:
        for info in zf.infolist():
            target = (dest_dir / info.filename).resolve()
            if not str(target).startswith(str(dest_resolved) + os.sep) and target != dest_resolved:
                raise RuntimeError(f"Unsafe ZIP entry detected: {info.filename}")
            # Preserve symlinks safely inside extracted app bundles
            is_symlink = (info.external_attr >> 16) & 0o170000 == 0o120000
            if is_symlink:
                target.parent.mkdir(parents=True, exist_ok=True)
                link_target = zf.read(info.filename).decode("utf-8")
                if target.exists() or target.is_symlink():
                    target.unlink()
                os.symlink(link_target, target)
            else:
                zf.extract(info, dest_dir)
                # Restore executable permission bits for Mach-O binaries
                perm = (info.external_attr >> 16) & 0o777
                if perm and target.is_file():
                    os.chmod(target, perm)


def extract_deb_dylibs(deb_path: Path, extract_dir: Path) -> List[Path]:
    """Safely extracts .dylib files from an iOS .deb package."""
    extract_dir.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ar", "x", str(deb_path)], cwd=str(extract_dir), check=True)

    data_tar = None
    for candidate in extract_dir.iterdir():
        if candidate.name.startswith("data.tar"):
            data_tar = candidate
            break
    if not data_tar:
        raise RuntimeError("Invalid .deb package: missing data.tar archive.")

    data_out = extract_dir / "data"
    data_out.mkdir(exist_ok=True)
    data_resolved = data_out.resolve()

    with tarfile.open(data_tar, "r:*") as tf:
        for member in tf.getmembers():
            target = (data_out / member.name).resolve()
            if not str(target).startswith(str(data_resolved) + os.sep) and target != data_resolved:
                raise RuntimeError(f"Unsafe tar entry in .deb: {member.name}")
            if member.isfile():
                target.parent.mkdir(parents=True, exist_ok=True)
                src = tf.extractfile(member)
                if src:
                    with open(target, "wb") as dst:
                        shutil.copyfileobj(src, dst)

    return sorted(data_out.rglob("*.dylib"))


def find_app_bundle(work_dir: Path) -> Path:
    payload_dir = work_dir / "Payload"
    if not payload_dir.is_dir():
        raise RuntimeError("Invalid IPA: missing Payload directory.")
    apps = list(payload_dir.glob("*.app"))
    if not apps:
        raise RuntimeError("Invalid IPA: no .app bundle found inside Payload.")
    return apps[0]


def extract_best_icon(app_dir: Path, plist: Dict[str, Any], out_png: Path) -> Optional[Path]:
    """Finds the highest-res app icon, decrushes Apple CgBI if needed, and saves standard 512x512 PNG."""
    candidates: List[str] = []

    for icons_key in ("CFBundleIcons", "CFBundleIcons~ipad"):
        icons_dict = plist.get(icons_key, {})
        if isinstance(icons_dict, dict):
            primary = icons_dict.get("CFBundlePrimaryIcon", {})
            if isinstance(primary, dict):
                files = primary.get("CFBundleIconFiles", [])
                if isinstance(files, list):
                    candidates.extend(str(f) for f in files)
                name = primary.get("CFBundleIconName")
                if isinstance(name, str):
                    candidates.append(name)

    legacy = plist.get("CFBundleIconFiles", [])
    if isinstance(legacy, list):
        candidates.extend(str(f) for f in legacy)

    matched_files: List[Path] = []
    for base in candidates:
        for p in app_dir.glob(f"{base}*.png"):
            if p.is_file():
                matched_files.append(p)

    if not matched_files:
        for p in app_dir.glob("AppIcon*.png"):
            if p.is_file():
                matched_files.append(p)

    if not matched_files:
        return None

    # Pick largest file (highest resolution)
    best = max(matched_files, key=lambda p: p.stat().st_size)
    try:
        clean_bytes = decrush_cgbi_png(best.read_bytes())
        tmp_in = out_png.with_suffix(".raw.png")
        tmp_in.write_bytes(clean_bytes)
        with Image.open(tmp_in) as img:
            img = img.convert("RGBA").resize((512, 512), Image.Resampling.LANCZOS)
            img.save(out_png, format="PNG", optimize=True)
        tmp_in.unlink(missing_ok=True)
        return out_png
    except Exception:
        return None


def apply_custom_icon(app_dir: Path, plist: Dict[str, Any], custom_icon: Path, out_icon: Path) -> Path:
    """Replaces the app's primary icon with a user-uploaded PNG and generates standard icon files."""
    with Image.open(custom_icon) as img:
        rgba = img.convert("RGBA")
        # Save manifest icon (512x512)
        rgba.resize((512, 512), Image.Resampling.LANCZOS).save(out_icon, format="PNG")
        # Save @2x (120x120) and @3x (180x180) inside .app bundle
        rgba.resize((120, 120), Image.Resampling.LANCZOS).save(app_dir / "AeroIcon60x60@2x.png", format="PNG")
        rgba.resize((180, 180), Image.Resampling.LANCZOS).save(app_dir / "AeroIcon60x60@3x.png", format="PNG")

    plist["CFBundleIcons"] = {
        "CFBundlePrimaryIcon": {
            "CFBundleIconFiles": ["AeroIcon60x60"],
            "CFBundleIconName": "AeroIcon",
        }
    }
    plist["CFBundleIcons~ipad"] = plist["CFBundleIcons"]
    return out_icon


def patch_app_bundle(
    app_dir: Path,
    options: Dict[str, Any],
    custom_icon_path: Optional[Path],
    out_icon_path: Path,
) -> Tuple[str, str, str, Optional[Path]]:
    """Applies requested Info.plist, PlugIns, Watch, and Icon patches."""
    info_plist_path = app_dir / "Info.plist"
    with open(info_plist_path, "rb") as f:
        plist = plistlib.load(f)

    old_bundle_id = str(plist.get("CFBundleIdentifier", "com.aerosign.app"))

    # 1. Custom App Name
    new_name = (options.get("appName") or "").strip()
    if new_name:
        plist["CFBundleDisplayName"] = new_name
        plist["CFBundleName"] = new_name

    # 2. Custom Bundle ID (+ recursive PlugIn/Extension update)
    new_bundle_id = (options.get("bundleId") or "").strip()
    if new_bundle_id and new_bundle_id != old_bundle_id:
        plist["CFBundleIdentifier"] = new_bundle_id
        for ext_plist in app_dir.rglob("Info.plist"):
            if ext_plist == info_plist_path:
                continue
            try:
                with open(ext_plist, "rb") as ef:
                    ep = plistlib.load(ef)
                changed = False
                ext_id = ep.get("CFBundleIdentifier")
                if isinstance(ext_id, str) and ext_id.startswith(old_bundle_id + "."):
                    ep["CFBundleIdentifier"] = new_bundle_id + ext_id[len(old_bundle_id) :]
                    changed = True
                if ep.get("WKCompanionAppBundleIdentifier") == old_bundle_id:
                    ep["WKCompanionAppBundleIdentifier"] = new_bundle_id
                    changed = True
                if changed:
                    with open(ext_plist, "wb") as ef:
                        plistlib.dump(ep, ef, fmt=plistlib.FMT_BINARY)
            except Exception:
                pass

    # 3. Custom Version
    new_version = (options.get("bundleVersion") or "").strip()
    if new_version:
        plist["CFBundleShortVersionString"] = new_version
        plist["CFBundleVersion"] = new_version

    # 4. File Sharing (iOS Files app access)
    if options.get("enableFileSharing"):
        plist["UIFileSharingEnabled"] = True
        plist["LSSupportsOpeningDocumentsInPlace"] = True

    # 5. Remove UISupportedDevices restriction
    if options.get("removeSupportedDevices"):
        plist.pop("UISupportedDevices", None)

    # 6. Override MinimumOSVersion
    min_ios = (options.get("minOsVersion") or "").strip()
    if min_ios:
        plist["MinimumOSVersion"] = min_ios

    # 7. Remove Watch App / PlugIns (fixes most Ad-Hoc & personal cert install errors)
    if options.get("removeWatch"):
        watch_dir = app_dir / "Watch"
        if watch_dir.exists():
            shutil.rmtree(watch_dir, ignore_errors=True)
    if options.get("removePlugins"):
        plugins_dir = app_dir / "PlugIns"
        if plugins_dir.exists():
            shutil.rmtree(plugins_dir, ignore_errors=True)

    # 8. Icon handling
    final_icon: Optional[Path] = None
    if custom_icon_path and custom_icon_path.exists():
        final_icon = apply_custom_icon(app_dir, plist, custom_icon_path, out_icon_path)
    else:
        final_icon = extract_best_icon(app_dir, plist, out_icon_path)

    with open(info_plist_path, "wb") as f:
        plistlib.dump(plist, f, fmt=plistlib.FMT_BINARY)

    final_name = str(plist.get("CFBundleDisplayName") or plist.get("CFBundleName") or "Signed App")
    final_bundle_id = str(plist.get("CFBundleIdentifier") or "com.aerosign.app")
    final_version = str(plist.get("CFBundleShortVersionString") or plist.get("CFBundleVersion") or "1.0")
    return final_name, final_bundle_id, final_version, final_icon


class RunnerClient:
    def __init__(self, base_url: str, job_id: str, webhook_secret: str, gh_token: str, gh_repo: str):
        self.base_url = base_url.rstrip("/")
        self.job_id = job_id
        self.webhook_secret = webhook_secret
        self.gh_token = gh_token
        self.gh_repo = gh_repo
        self.gh_headers = {
            "Authorization": f"Bearer {gh_token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }

    def callback(self, payload: Dict[str, Any]) -> None:
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        sig = sign_hmac_hex(self.webhook_secret, raw)
        try:
            requests.post(
                f"{self.base_url}/api/jobs/{self.job_id}/callback",
                data=raw,
                headers={
                    "Content-Type": "application/json",
                    "X-Signature-256": f"sha256={sig}",
                },
                timeout=20,
            )
        except Exception as e:
            print(f"[warn] callback failed: {e}", file=sys.stderr)

    def fetch_secret_job_data(self) -> Dict[str, Any]:
        ts = str(int(time.time()))
        sig = sign_hmac_hex(self.webhook_secret, f"GET_SECRET:{self.job_id}:{ts}".encode("utf-8"))
        res = requests.get(
            f"{self.base_url}/api/jobs/{self.job_id}/secret",
            headers={
                "X-Timestamp": ts,
                "X-Signature-256": f"sha256={sig}",
            },
            timeout=30,
        )
        res.raise_for_status()
        return res.json()

    def list_release_assets(self, release_id: int) -> List[Dict[str, Any]]:
        res = requests.get(
            f"{GH_API}/repos/{self.gh_repo}/releases/{release_id}/assets",
            headers=self.gh_headers,
            timeout=30,
        )
        res.raise_for_status()
        return res.json()

    def download_release_asset(self, asset_id: int, dest: Path) -> None:
        headers = dict(self.gh_headers)
        headers["Accept"] = "application/octet-stream"
        with requests.get(
            f"{GH_API}/repos/{self.gh_repo}/releases/assets/{asset_id}",
            headers=headers,
            stream=True,
            timeout=300,
        ) as r:
            r.raise_for_status()
            with open(dest, "wb") as f:
                for chunk in r.iter_content(chunk_size=1024 * 1024):
                    if chunk:
                        f.write(chunk)

    def delete_release_asset(self, asset_id: int) -> None:
        requests.delete(
            f"{GH_API}/repos/{self.gh_repo}/releases/assets/{asset_id}",
            headers=self.gh_headers,
            timeout=20,
        )

    def upload_release_asset(self, release_id: int, file_path: Path, asset_name: str, content_type: str) -> int:
        upload_url = (
            f"https://uploads.github.com/repos/{self.gh_repo}/releases/{release_id}/assets"
            f"?name={urllib.parse.quote(asset_name)}"
        )
        size = file_path.stat().st_size
        headers = dict(self.gh_headers)
        headers["Content-Type"] = content_type
        headers["Content-Length"] = str(size)
        with open(file_path, "rb") as f:
            res = requests.post(upload_url, headers=headers, data=f, timeout=600)
        res.raise_for_status()
        return int(res.json()["id"])


def download_url_ipa(url: str, dest: Path, max_bytes: int) -> None:
    """Streams an IPA from a public HTTPS URL with strict size enforcement."""
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https":
        raise RuntimeError("Only HTTPS IPA URLs are permitted.")

    with requests.get(url, stream=True, timeout=(15, 300), headers={"User-Agent": "AeroSign/1.0"}) as r:
        r.raise_for_status()
        final_parsed = urllib.parse.urlparse(r.url)
        if final_parsed.scheme != "https":
            raise RuntimeError("Redirected IPA URL must use HTTPS.")
        cl = r.headers.get("Content-Length")
        if cl and int(cl) > max_bytes:
            raise RuntimeError(f"IPA exceeds maximum allowed size ({max_bytes // (1024 * 1024)} MB).")

        downloaded = 0
        with open(dest, "wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    downloaded += len(chunk)
                    if downloaded > max_bytes:
                        raise RuntimeError("IPA download exceeded maximum allowed size.")
                    f.write(chunk)


def secure_wipe_dir(path: Path) -> None:
    """Overwrites files with zeros before unlinking sensitive RAM credentials."""
    if not path.exists():
        return
    for item in path.rglob("*"):
        if item.is_file():
            try:
                size = item.stat().st_size
                with open(item, "r+b") as f:
                    f.write(b"\x00" * size)
                    f.flush()
            except Exception:
                pass
    shutil.rmtree(path, ignore_errors=True)


def main() -> None:
    started_at = time.time()
    job_id = os.environ["JOB_ID"]
    callback_base_url = os.environ["CALLBACK_BASE_URL"]
    webhook_secret = os.environ["CALLBACK_WEBHOOK_SECRET"]
    private_key_pem = os.environ["SIGNING_PRIVATE_KEY"]
    gh_token = os.environ["GITHUB_TOKEN"]
    gh_repo = os.environ["GITHUB_REPOSITORY"]
    zsign_bin = os.environ.get("ZSIGN_BIN", "/tmp/zsign-bin/zsign")

    client = RunnerClient(callback_base_url, job_id, webhook_secret, gh_token, gh_repo)

    # Sensitive credentials strictly in RAM (/dev/shm); large IPA workspace on SSD (/tmp)
    ram_base = Path("/dev/shm") if Path("/dev/shm").is_dir() else Path(tempfile.gettempdir())
    creds_dir = ram_base / f"aerosign_creds_{job_id}"
    work_dir = Path(tempfile.mkdtemp(prefix=f"aerosign_work_{job_id}_"))

    try:
        creds_dir.mkdir(parents=True, exist_ok=True)
        os.chmod(creds_dir, 0o700)

        client.callback({"status": "downloading", "progress": 18, "stageMessage": "Fetching job payload securely..."})
        job_data = client.fetch_secret_job_data()

        # Decrypt zero-knowledge credential envelope in RAM
        secrets = decrypt_envelope(private_key_pem, job_data["encryptedEnvelope"])
        p12_path = creds_dir / "cert.p12"
        prov_path = creds_dir / "profile.mobileprovision"
        p12_path.write_bytes(base64.b64decode(secrets["p12Base64"]))
        prov_path.write_bytes(base64.b64decode(secrets["provisionBase64"]))
        p12_password = str(secrets.get("password", ""))
        options = secrets.get("options") or {}

        release_id = int(job_data["ghReleaseId"])
        max_bytes = int(job_data.get("maxIpaSizeMb", 1536)) * 1024 * 1024

        # Inspect ephemeral release assets (input chunks, optional icon, optional dylib/deb)
        assets = client.list_release_assets(release_id)
        asset_by_name = {a["name"]: a for a in assets}

        input_ipa = work_dir / "input.ipa"
        if job_data["sourceType"] == "url":
            client.callback({"status": "downloading", "progress": 28, "stageMessage": "Downloading IPA from source URL..."})
            download_url_ipa(job_data["sourceUrl"], input_ipa, max_bytes)
        else:
            client.callback({"status": "downloading", "progress": 28, "stageMessage": "Reassembling uploaded IPA..."})
            part_assets = sorted(
                [a for a in assets if a["name"].startswith("input.ipa.part")],
                key=lambda a: a["name"],
            )
            if not part_assets:
                raise RuntimeError("No uploaded IPA parts found.")
            with open(input_ipa, "wb") as out_f:
                for pa in part_assets:
                    part_tmp = work_dir / pa["name"]
                    client.download_release_asset(pa["id"], part_tmp)
                    with open(part_tmp, "rb") as pf:
                        shutil.copyfileobj(pf, out_f)
                    part_tmp.unlink(missing_ok=True)
                    # Clean up input chunk asset from release immediately
                    client.delete_release_asset(pa["id"])

        # Download optional custom icon / tweak assets
        custom_icon_path: Optional[Path] = None
        if "extra_icon.png" in asset_by_name:
            custom_icon_path = work_dir / "extra_icon.png"
            client.download_release_asset(asset_by_name["extra_icon.png"]["id"], custom_icon_path)
            client.delete_release_asset(asset_by_name["extra_icon.png"]["id"])

        dylib_paths: List[Path] = []
        if "extra_tweak.dylib" in asset_by_name:
            tweak_file = work_dir / "extra_tweak.dylib"
            client.download_release_asset(asset_by_name["extra_tweak.dylib"]["id"], tweak_file)
            client.delete_release_asset(asset_by_name["extra_tweak.dylib"]["id"])
            dylib_paths.append(tweak_file)

        if "extra_tweak.deb" in asset_by_name:
            deb_file = work_dir / "extra_tweak.deb"
            client.download_release_asset(asset_by_name["extra_tweak.deb"]["id"], deb_file)
            client.delete_release_asset(asset_by_name["extra_tweak.deb"]["id"])
            dylib_paths.extend(extract_deb_dylibs(deb_file, work_dir / "deb_extract"))

        # Unpack & patch IPA
        client.callback({"status": "patching", "progress": 48, "stageMessage": "Extracting & patching app bundle..."})
        extract_dir = work_dir / "extracted"
        extract_dir.mkdir(exist_ok=True)
        safe_extract_zip(input_ipa, extract_dir)
        input_ipa.unlink(missing_ok=True)

        app_dir = find_app_bundle(extract_dir)
        out_icon_path = work_dir / "manifest_icon.png"
        final_name, final_bundle_id, final_version, final_icon = patch_app_bundle(
            app_dir, options, custom_icon_path, out_icon_path
        )

        # Sign with zsign
        client.callback({"status": "signing", "progress": 68, "stageMessage": "Signing binaries with zsign..."})
        signed_ipa = work_dir / "signed.ipa"
        compression_level = "1" if options.get("fastCompression", True) else "6"

        cmd = [
            zsign_bin,
            "-k",
            str(p12_path),
            "-p",
            p12_password,
            "-m",
            str(prov_path),
            "-z",
            compression_level,
            "-o",
            str(signed_ipa),
        ]
        for dylib in dylib_paths:
            cmd.extend(["-l", str(dylib)])
        cmd.append(str(app_dir))

        proc = subprocess.run(cmd, capture_output=True, text=True)
        # Immediately wipe credentials from RAM as soon as zsign exits
        secure_wipe_dir(creds_dir)

        if proc.returncode != 0 or not signed_ipa.exists():
            # Sanitize output so no password or secret path can ever leak
            raw_err = (proc.stderr or proc.stdout or "zsign returned non-zero exit code").strip()
            safe_err = raw_err.replace(p12_password, "***") if p12_password else raw_err
            safe_err = safe_err[-400:]
            raise RuntimeError(f"Signing failed: {safe_err}")

        # Upload signed IPA + clean PNG icon to ephemeral GitHub Release
        client.callback({"status": "uploading", "progress": 88, "stageMessage": "Publishing signed IPA for OTA install..."})
        signed_asset_id = client.upload_release_asset(
            release_id, signed_ipa, "signed.ipa", "application/octet-stream"
        )
        icon_asset_id: Optional[int] = None
        if final_icon and final_icon.exists():
            icon_asset_id = client.upload_release_asset(release_id, final_icon, "icon.png", "image/png")

        duration_sec = int(time.time() - started_at)
        client.callback(
            {
                "status": "ready",
                "progress": 100,
                "stageMessage": "Ready to install on iPhone!",
                "signedAssetId": signed_asset_id,
                "iconAssetId": icon_asset_id,
                "appName": final_name,
                "bundleId": final_bundle_id,
                "bundleVersion": final_version,
                "fileSize": signed_ipa.stat().st_size,
                "durationSec": duration_sec,
            }
        )
        print(f"[ok] Job {job_id} signed in {duration_sec}s ({final_bundle_id})")

    except Exception as exc:
        duration_sec = int(time.time() - started_at)
        msg = str(exc)[:400]
        print(f"[error] Job {job_id} failed: {msg}", file=sys.stderr)
        client.callback(
            {
                "status": "failed",
                "progress": 100,
                "stageMessage": "Signing failed",
                "errorMessage": msg,
                "durationSec": duration_sec,
            }
        )
        sys.exit(1)

    finally:
        secure_wipe_dir(creds_dir)
        shutil.rmtree(work_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
