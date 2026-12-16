#!/usr/bin/env python3
"""
Build the 5 open-source libretro cores (FCEUmm, mGBA, Snes9x 2010, Genesis Plus GX, FBNeo)
into isolated dynamic libraries (macOS arm64 for batch testing) or embedded iOS `.framework`
bundles (iphonesimulator / iphoneos arm64) for Retro Pocket / NESPocket.

Usage:
  python3 scripts/build-cores.py --target iossim --cores-dir <dir> --out-dir modules/nes-engine/ios/Frameworks
  python3 scripts/build-cores.py --target macos  --cores-dir <dir> --out-dir build/cores-macos
"""

import argparse
import concurrent.futures
import os
import plistlib
import shutil
import subprocess
import sys


def sdk_path(sdk: str) -> str:
    return subprocess.check_output(["xcrun", "--sdk", sdk, "--show-sdk-path"], text=True).strip()


def package_ios_framework(dylib_path: str, fw_name: str, out_dir: str, platform: str = "iPhoneSimulator", bundle_id_prefix: str = "com.pokoboy.core"):
    fw_dir = os.path.join(out_dir, f"{fw_name}.framework")
    if os.path.exists(fw_dir):
        shutil.rmtree(fw_dir)
    os.makedirs(fw_dir, exist_ok=True)
    bin_path = os.path.join(fw_dir, fw_name)
    shutil.copy2(dylib_path, bin_path)

    # Set install_name to @rpath/CoreX.framework/CoreX
    subprocess.check_call([
        "install_name_tool", "-id", f"@rpath/{fw_name}.framework/{fw_name}", bin_path
    ])
    # Strip local symbols to keep bundle lean
    subprocess.run(["strip", "-x", bin_path], check=False)

    plist = {
        "CFBundleDevelopmentRegion": "en",
        "CFBundleExecutable": fw_name,
        "CFBundleIdentifier": f"{bundle_id_prefix}.{fw_name.lower()}",
        "CFBundleInfoDictionaryVersion": "6.0",
        "CFBundleName": fw_name,
        "CFBundlePackageType": "FMWK",
        "CFBundleShortVersionString": "1.0.0",
        "CFBundleVersion": "1",
        "MinimumOSVersion": "15.0",
        "CFBundleSupportedPlatforms": [platform],
    }
    with open(os.path.join(fw_dir, "Info.plist"), "wb") as f:
        plistlib.dump(plist, f)

    subprocess.check_call(["codesign", "--force", "--sign", "-", "--timestamp=none", fw_dir])
    size_mb = os.path.getsize(bin_path) / (1024 * 1024)
    print(f"  [OK] Packaged {fw_name}.framework ({platform}, {size_mb:.2f} MB)")


def build_make_core(name: str, src_dir: str, makefile: str, target_file: str, target: str, sysroot: str, out_dylib: str, extra_args=None):
    print(f"==> Building {name} ({target})...")
    extra_args = extra_args or []
    env = os.environ.copy()

    # Clean previous object files so arch/SDK never mixes
    subprocess.run(["make", "-f", makefile, "clean"], cwd=src_dir, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    if target == "macos":
        cmd = ["make", "-f", makefile, "platform=osx", "-j8"] + extra_args
    elif target in ("iossim", "iosdev"):
        min_flag = "-mios-simulator-version-min=15.0" if target == "iossim" else "-miphoneos-version-min=15.0"
        cc = f"clang -arch arm64 -isysroot {sysroot} {min_flag}"
        cxx = f"clang++ -arch arm64 -isysroot {sysroot} {min_flag}"
        ld = cxx if name == "CoreFBNeo" else cc
        # Use platform=osx with iOS compiler overrides so Makefile produces a clean Mach-O arm64 dylib.
        cmd = [
            "make", "-f", makefile,
            "platform=osx",
            f"CC={cc}",
            f"CXX={cxx}",
            f"LD={ld}",
            "OSXVER=15",
            "OSX_LT_MAVERICKS=NO",
            "ARCH=arm64",
            "-j8",
        ] + extra_args
    else:
        raise ValueError(f"Unsupported target: {target}")

    r = subprocess.run(cmd, cwd=src_dir, env=env, capture_output=True, text=True)
    built = os.path.join(src_dir, target_file)
    if r.returncode != 0 or not os.path.exists(built):
        print(f"[FAIL] {name} build failed!\nSTDOUT tail:\n{r.stdout[-1500:]}\nSTDERR tail:\n{r.stderr[-1500:]}")
        sys.exit(1)

    shutil.copy2(built, out_dylib)
    print(f"  [OK] Built {name} -> {out_dylib}")


def build_mgba(mgba_dir: str, target: str, sysroot: str, work_dir: str, out_dylib: str):
    print(f"==> Building CoreMGBA ({target})...")
    obj_dir = os.path.join(work_dir, f"mgba-obj-{target}")
    if os.path.exists(obj_dir):
        shutil.rmtree(obj_dir)
    os.makedirs(obj_dir, exist_ok=True)

    ver_c = os.path.join(obj_dir, "version.c")
    with open(ver_c, "w") as f:
        f.write('''#include <mgba/core/version.h>
MGBA_EXPORT const char* const gitCommit = "retro";
MGBA_EXPORT const char* const gitCommitShort = "retro";
MGBA_EXPORT const char* const gitBranch = "master";
MGBA_EXPORT const int gitRevision = 1;
MGBA_EXPORT const char* const binaryName = "mgba";
MGBA_EXPORT const char* const projectName = "mGBA";
MGBA_EXPORT const char* const projectVersion = "0.10.3";
''')

    def collect(sub, exclude_subs=()):
        res = []
        for root, dirs, files in os.walk(os.path.join(mgba_dir, sub)):
            dirs[:] = [
                d for d in dirs
                if d not in ("test", "gui", "image", "scripting", "extra", "sio")
                and not any(ex in os.path.join(root, d) for ex in exclude_subs)
            ]
            for fn in sorted(files):
                if not fn.endswith(".c"):
                    continue
                p = os.path.join(root, fn)
                rel = os.path.relpath(p, mgba_dir)
                if any(ex in rel for ex in exclude_subs):
                    continue
                res.append(p)
        return res

    sources = [ver_c]
    sources += collect("src/core", ("scripting", "directories", "library", "test"))
    sources += collect("src/arm", ("debugger",))
    sources += collect("src/sm83", ("debugger",))
    sources += collect("src/gb", ("debugger", "extra", "sio/lockstep", "sio/joybus"))
    sources += collect("src/gba", ("debugger", "extra", "sio/lockstep", "sio/joybus", "sio/gbp", "renderers/gl"))
    sources += collect(
        "src/util",
        (
            "vfs/", "gui/", "image/", "socket.c", "elf-read.c", "png-io.c",
            "export.c", "text-codec.c", "convolve.c", "patch-ips.c",
            "patch-ups.c", "patch-fast.c", "memory.c",
        ),
    )
    sources += [
        os.path.join(mgba_dir, "src/util/vfs.c"),
        os.path.join(mgba_dir, "src/util/vfs/vfs-mem.c"),
        os.path.join(mgba_dir, "src/util/vfs/vfs-fifo.c"),
        os.path.join(mgba_dir, "src/util/vfs/vfs-fd.c"),
        os.path.join(mgba_dir, "src/platform/posix/memory.c"),
        os.path.join(mgba_dir, "src/third-party/inih/ini.c"),
        os.path.join(mgba_dir, "src/platform/libretro/libretro.c"),
    ]
    for extra in [
        "src/gb/sio.c", "src/gba/sio.c", "src/util/patch.c",
        "src/util/patch-ips.c", "src/util/patch-ups.c", "src/util/patch-fast.c",
        "src/core/directories.c", "src/gb/extra/battlechip.c",
        "src/gba/extra/battlechip.c", "src/gba/extra/audio-mixer.c",
        "src/gba/sio/gbp.c",
    ]:
        ep = os.path.join(mgba_dir, extra)
        if os.path.exists(ep) and ep not in sources:
            sources.append(ep)

    seen = set()
    sources = [s for s in sources if os.path.exists(s) and not (s in seen or seen.add(s))]

    arch_flags = ["-arch", "arm64", "-isysroot", sysroot]
    if target == "iossim":
        arch_flags += ["-mios-simulator-version-min=15.0"]
    elif target == "iosdev":
        arch_flags += ["-miphoneos-version-min=15.0"]

    cflags = arch_flags + [
        "-O2", "-DNDEBUG", "-fPIC", "-std=c99",
        "-D__LIBRETRO__", "-DM_CORE_GBA", "-DM_CORE_GB",
        "-DCOLOR_16_BIT", "-DCOLOR_5_6_5", "-DDISABLE_THREADING",
        "-DMGBA_STANDALONE", "-DENABLE_VFS", "-DENABLE_VFS_FD", "-DMINIMAL_CORE=2",
        "-DHAVE_STRDUP", "-DHAVE_STRLCPY", "-DHAVE_STRNDUP",
        "-DHAVE_SNPRINTF_L", "-DHAVE_LOCALE", "-DHAVE_LOCALTIME_R",
        "-DHAVE_SETLOCALE", "-DHAVE_NEWLOCALE", "-DHAVE_FREELOCALE",
        "-DHAVE_USELOCALE", "-DHAVE_XLOCALE", "-DHAVE_UMASK",
        "-DHAVE_CHMOD", "-DHAVE_UNISTD_H", "-DHAVE_SYS_MMAN_H",
        "-DUSE_PTHREADS=0", "-D_DARWIN_C_SOURCE", "-D_POSIX_C_SOURCE=200809L",
        "-Wno-unused-parameter", "-Wno-sign-compare", "-Wno-missing-field-initializers",
        f"-I{mgba_dir}/include",
        f"-I{mgba_dir}/src",
        f"-I{mgba_dir}/src/third-party/inih",
    ]

    def compile_one(idx_src):
        idx, src = idx_src
        obj = os.path.join(obj_dir, f"{idx:03d}_{os.path.basename(src)}.o")
        r = subprocess.run(["clang", "-c", src, "-o", obj] + cflags, capture_output=True, text=True)
        return (obj, None) if r.returncode == 0 else (src, r.stderr)

    objs, errors = [], []
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        for res, err in ex.map(compile_one, enumerate(sources)):
            if err:
                errors.append((res, err))
            else:
                objs.append(res)

    if errors:
        for s, e in errors[:5]:
            print(f"[FAIL] mGBA compile {s}:\n{e[:600]}")
        sys.exit(1)

    link_cmd = ["clang", "-dynamiclib"] + arch_flags + ["-o", out_dylib] + objs + ["-lm", "-framework", "CoreFoundation"]
    r = subprocess.run(link_cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(f"[FAIL] mGBA link:\n{r.stderr[:2000]}")
        sys.exit(1)
    print(f"  [OK] Built CoreMGBA -> {out_dylib}")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--target", choices=["macos", "iossim", "iosdev"], required=True)
    p.add_argument("--cores-dir", required=True)
    p.add_argument("--fceumm-dir", required=True)
    p.add_argument("--out-dir", required=True)
    p.add_argument("--work-dir", required=True)
    p.add_argument("--only", default="all", help="Comma list: fceumm,mgba,snes9x,genplus,fbneo or all")
    args = p.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    os.makedirs(args.work_dir, exist_ok=True)

    sdk_name = {"macos": "macosx", "iossim": "iphonesimulator", "iosdev": "iphoneos"}[args.target]
    sysroot = sdk_path(sdk_name)
    wanted = set(args.only.split(",")) if args.only != "all" else {"fceumm", "mgba", "snes9x", "genplus", "fbneo"}

    tmp_dylibs = os.path.join(args.work_dir, f"dylibs-{args.target}")
    os.makedirs(tmp_dylibs, exist_ok=True)

    built_map = {}

    if "fceumm" in wanted:
        out = os.path.join(tmp_dylibs, "CoreFCEUmm.dylib")
        build_make_core("CoreFCEUmm", args.fceumm_dir, "Makefile.libretro", "fceumm_libretro.dylib", args.target, sysroot, out)
        built_map["CoreFCEUmm"] = out

    if "mgba" in wanted:
        out = os.path.join(tmp_dylibs, "CoreMGBA.dylib")
        build_mgba(os.path.join(args.cores_dir, "mgba"), args.target, sysroot, args.work_dir, out)
        built_map["CoreMGBA"] = out

    if "snes9x" in wanted:
        out = os.path.join(tmp_dylibs, "CoreSnes9x.dylib")
        build_make_core("CoreSnes9x", os.path.join(args.cores_dir, "snes9x2010"), "Makefile.libretro", "snes9x2010_libretro.dylib", args.target, sysroot, out)
        built_map["CoreSnes9x"] = out

    if "genplus" in wanted:
        out = os.path.join(tmp_dylibs, "CoreGenPlus.dylib")
        build_make_core("CoreGenPlus", os.path.join(args.cores_dir, "genplusgx"), "Makefile.libretro", "genesis_plus_gx_libretro.dylib", args.target, sysroot, out)
        built_map["CoreGenPlus"] = out

    if "fbneo" in wanted:
        out = os.path.join(tmp_dylibs, "CoreFBNeo.dylib")
        # For iOS Simulator, pass CFLAGS/CXXFLAGS override to suppress -mmacosx-version-min conflict if any
        extra = []
        if args.target in ("iossim", "iosdev"):
            extra = ["USE_CYCLONE=0", "USE_DRZ80=0"]
        build_make_core(
            "CoreFBNeo",
            os.path.join(args.cores_dir, "fbneo/src/burner/libretro"),
            "Makefile",
            "fbneo_libretro.dylib",
            args.target,
            sysroot,
            out,
            extra_args=extra,
        )
        built_map["CoreFBNeo"] = out

    if args.target in ("iossim", "iosdev"):
        plat = "iPhoneOS" if args.target == "iosdev" else "iPhoneSimulator"
        for fw_name, dylib in built_map.items():
            package_ios_framework(dylib, fw_name, args.out_dir, platform=plat)
    else:
        for fw_name, dylib in built_map.items():
            dst = os.path.join(args.out_dir, f"{fw_name}.dylib")
            shutil.copy2(dylib, dst)

    print("ALL REQUESTED CORES COMPLETE!")


if __name__ == "__main__":
    main()
