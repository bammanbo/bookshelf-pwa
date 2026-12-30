#!/usr/bin/env python3
"""Patch the freshly generated Capacitor iOS project for "우리집 책장".

Run from the repository root, after `npx cap add ios` / `npx cap sync ios`
(GitHub Actions does exactly this on a macOS runner):

    python3 scripts/patch-ios.py

What it does
------------
1. ios/App/App/Info.plist
   - NSCameraUsageDescription / NSPhotoLibraryUsageDescription /
     NSPhotoLibraryAddUsageDescription  (barcode scanner, barcode photos, saving images)
   - CFBundleDisplayName = "우리집 책장"
   - ITSAppUsesNonExemptEncryption = false
   - removes UIUserInterfaceStyle so iOS follows the system light/dark setting
2. ios/App/App/Assets.xcassets/AppIcon.appiconset/<1024 icon>.png
   - replaces the Capacitor default icon with public/icons/icon-1024.png
     (1024x1024, RGB, no alpha channel). If icon-1024.png is missing or not a clean
     RGB PNG, the icon is built from public/icons/icon-512.png (Pillow if installed on
     the machine, otherwise the macOS built-in `sips` tool).
3. ios/App/App.xcodeproj/project.pbxproj
   - makes sure PRODUCT_BUNDLE_IDENTIFIER is com.bammanbo.bookshelf

Only the Python standard library is required (Pillow is optional).
"""

import argparse
import json
import plistlib
import re
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

APP_ID = "com.bammanbo.bookshelf"
APP_NAME = "우리집 책장"
DEFAULT_ICON_NAME = "AppIcon-512@2x.png"

# Wording shown by iOS in the permission alerts. Keep them short, polite and specific.
USAGE_DESCRIPTIONS = {
    "NSCameraUsageDescription": "책 뒷면의 ISBN 바코드를 카메라로 스캔하려면 카메라 접근이 필요해요.",
    "NSPhotoLibraryUsageDescription": "사진으로 찍어 둔 책 바코드를 읽으려면 사진 보관함 접근이 필요해요.",
    "NSPhotoLibraryAddUsageDescription": "책 표지 등 책 관련 이미지를 사진 보관함에 저장할 때 이 권한이 필요해요.",
}

REPO_ROOT = Path(__file__).resolve().parent.parent


def fail(msg: str) -> None:
    print(f"\n[ERROR] {msg}", file=sys.stderr)
    sys.exit(1)


def png_info(path: Path):
    """Return width, height, bit depth and PNG colour type from the IHDR chunk."""
    try:
        with open(path, "rb") as f:
            head = f.read(33)
    except OSError:
        return None
    if len(head) < 29 or head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        return None
    width, height, bit_depth, color_type = struct.unpack(">IIBB", head[16:26])
    return {"width": width, "height": height, "bit_depth": bit_depth, "color_type": color_type}


def is_clean_rgb_icon(info, size: int = 1024) -> bool:
    # PNG colour type 2 = truecolour RGB with no alpha channel (what iOS app icons expect).
    return bool(info) and info["width"] == size and info["height"] == size and info["color_type"] == 2


def convert_with_pillow(src: Path, dst: Path, size: int = 1024) -> bool:
    try:
        from PIL import Image  # type: ignore
    except Exception:
        return False
    im = Image.open(src)
    has_alpha = im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info)
    if has_alpha:
        rgba = im.convert("RGBA")
        bg = Image.new("RGB", rgba.size, (255, 255, 255))
        bg.paste(rgba, mask=rgba.split()[3])
        im = bg
    else:
        im = im.convert("RGB")
    if im.size != (size, size):
        im = im.resize((size, size), Image.LANCZOS)
    im.save(dst, format="PNG", optimize=True)
    return True


def convert_with_sips(src: Path, dst: Path, size: int = 1024) -> bool:
    """macOS fallback (GitHub Actions runners have sips but not Pillow)."""
    sips = shutil.which("sips")
    if not sips:
        return False
    devnull = subprocess.DEVNULL
    with tempfile.TemporaryDirectory() as td:
        resized = Path(td) / "resized.png"
        subprocess.run(
            [sips, "-s", "format", "png", "-z", str(size), str(size), str(src), "--out", str(resized)],
            check=True, stdout=devnull, stderr=devnull,
        )
        info = png_info(resized)
        if is_clean_rgb_icon(info, size):
            shutil.copyfile(resized, dst)
            return True
        # sips cannot drop an alpha channel in place; a maximum-quality JPEG round-trip
        # flattens transparency and comes back to PNG as RGB.
        jpg = Path(td) / "flat.jpg"
        subprocess.run(
            [sips, "-s", "format", "jpeg", "-s", "formatOptions", "100", str(resized), "--out", str(jpg)],
            check=True, stdout=devnull, stderr=devnull,
        )
        subprocess.run(
            [sips, "-s", "format", "png", str(jpg), "--out", str(dst)],
            check=True, stdout=devnull, stderr=devnull,
        )
    return is_clean_rgb_icon(png_info(dst), size)


def icon_filename_from_contents(appiconset: Path) -> str:
    contents = appiconset / "Contents.json"
    if contents.is_file():
        try:
            data = json.loads(contents.read_text(encoding="utf-8"))
            for image in data.get("images", []):
                if image.get("size") == "1024x1024" and image.get("filename"):
                    return image["filename"]
        except Exception:
            pass
    return DEFAULT_ICON_NAME


def prepare_icon(icons_dir: Path, appiconset: Path) -> None:
    if not appiconset.is_dir():
        fail(f"AppIcon.appiconset not found: {appiconset}")
    dst = appiconset / icon_filename_from_contents(appiconset)
    icon_1024 = icons_dir / "icon-1024.png"
    icon_512 = icons_dir / "icon-512.png"

    if icon_1024.is_file():
        info = png_info(icon_1024)
        if is_clean_rgb_icon(info, 1024):
            shutil.copyfile(icon_1024, dst)
            print(f"[icon] copied {icon_1024.name} -> {dst.name} (1024x1024, RGB, no alpha)")
            return
        print(f"[icon] {icon_1024.name} is not a clean 1024x1024 RGB PNG ({info}); converting...")
        source = icon_1024
    elif icon_512.is_file():
        print(f"[icon] {icon_1024.name} not found — building a 1024x1024 icon from {icon_512.name}")
        source = icon_512
    else:
        fail(f"neither {icon_1024} nor {icon_512} exists")

    if convert_with_pillow(source, dst, 1024):
        print(f"[icon] converted {source.name} with Pillow -> {dst.name}")
    elif convert_with_sips(source, dst, 1024):
        print(f"[icon] converted {source.name} with sips -> {dst.name}")
    else:
        fail("could not convert the app icon (need Pillow or macOS sips)")

    info = png_info(dst)
    if not is_clean_rgb_icon(info, 1024):
        fail(f"resulting icon is not a 1024x1024 RGB PNG: {info}")
    print(f"[icon] wrote {dst.name} ({info['width']}x{info['height']}, colour type {info['color_type']} = RGB, no alpha)")


def patch_info_plist(plist_path: Path) -> dict:
    if not plist_path.is_file():
        fail(f"Info.plist not found: {plist_path}")
    with open(plist_path, "rb") as f:
        plist = plistlib.load(f)

    changes = []
    if plist.get("CFBundleDisplayName") != APP_NAME:
        changes.append("CFBundleDisplayName")
    plist["CFBundleDisplayName"] = APP_NAME

    for key, text in USAGE_DESCRIPTIONS.items():
        if plist.get(key) != text:
            changes.append(key)
        plist[key] = text

    if plist.get("ITSAppUsesNonExemptEncryption") is not False:
        changes.append("ITSAppUsesNonExemptEncryption")
    plist["ITSAppUsesNonExemptEncryption"] = False

    if "UIUserInterfaceStyle" in plist:
        plist.pop("UIUserInterfaceStyle")
        changes.append("UIUserInterfaceStyle (removed → follows system light/dark)")

    with open(plist_path, "wb") as f:
        plistlib.dump(plist, f, sort_keys=True)

    print(f"[plist] patched {plist_path}")
    for key in changes or ["(already up to date)"]:
        print(f"        - {key}")
    return plist


def patch_pbxproj(pbx_path: Path) -> None:
    if not pbx_path.is_file():
        fail(f"project.pbxproj not found: {pbx_path}")
    text = pbx_path.read_text(encoding="utf-8")
    new_text, count = re.subn(
        r"PRODUCT_BUNDLE_IDENTIFIER = [^;]*;",
        f"PRODUCT_BUNDLE_IDENTIFIER = {APP_ID};",
        text,
    )
    if count == 0:
        fail("PRODUCT_BUNDLE_IDENTIFIER not found in project.pbxproj")
    if new_text != text:
        pbx_path.write_text(new_text, encoding="utf-8")
    print(f"[pbxproj] PRODUCT_BUNDLE_IDENTIFIER = {APP_ID} ({count} entries)")


def main() -> None:
    parser = argparse.ArgumentParser(description="Patch the Capacitor iOS project for 우리집 책장")
    parser.add_argument("--root", default=str(REPO_ROOT), help="repository root (default: parent of scripts/)")
    parser.add_argument("--ios-dir", default="ios", help="Capacitor iOS platform folder (default: ios)")
    parser.add_argument("--icons-dir", default="public/icons", help="PWA icons folder (default: public/icons)")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    ios_dir = (root / args.ios_dir).resolve() if not Path(args.ios_dir).is_absolute() else Path(args.ios_dir)
    icons_dir = (root / args.icons_dir).resolve() if not Path(args.icons_dir).is_absolute() else Path(args.icons_dir)

    plist_path = ios_dir / "App" / "App" / "Info.plist"
    appiconset = ios_dir / "App" / "App" / "Assets.xcassets" / "AppIcon.appiconset"
    pbx_path = ios_dir / "App" / "App.xcodeproj" / "project.pbxproj"

    print("=== Patching Capacitor iOS project for 우리집 책장 ===")
    print(f"ios dir : {ios_dir}")
    prepare_icon(icons_dir, appiconset)
    plist = patch_info_plist(plist_path)
    patch_pbxproj(pbx_path)

    print("\n=== Summary ===")
    print(f"bundle id : {APP_ID}")
    print(f"app name  : {plist.get('CFBundleDisplayName')}")
    print(f"encryption: ITSAppUsesNonExemptEncryption = {plist.get('ITSAppUsesNonExemptEncryption')}")
    print(f"appearance: UIUserInterfaceStyle = {plist.get('UIUserInterfaceStyle', '(not set → system light/dark)')}")
    for key in USAGE_DESCRIPTIONS:
        print(f"{key}: {plist.get(key)}")


if __name__ == "__main__":
    main()
