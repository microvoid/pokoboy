#!/usr/bin/env python3
"""
Build the 4 extra open-source libretro cores (mGBA, Snes9x 2010, Genesis Plus GX, FinalBurn Neo)
for Android arm64-v8a using the Android NDK LLVM toolchain, outputting stripped shared libraries
into `modules/nes-engine/android/src/main/jniLibs/arm64-v8a/`.
(CoreFCEUmm is compiled directly by CMake in `modules/nes-engine/android/src/main/cpp/CMakeLists.txt`.)

Usage:
  python3 scripts/build-android-cores.py \
    --cores-dir /tmp/pokoboy-cores \
    --out-dir modules/nes-engine/android/src/main/jniLibs/arm64-v8a \
    --work-dir /tmp/pokoboy-android-work
"""

import argparse
import concurrent.futures
import glob
import os
import shutil
import subprocess
import sys


def find_ndk_bin() -> str:
    candidates = []
    for env_key in ("ANDROID_NDK_HOME", "ANDROID_NDK_ROOT", "ANDROID_NDK_LATEST_HOME"):
        v = os.environ.get(env_key)
        if v and os.path.isdir(v):
            candidates.append(v)
    for sdk_key in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        sdk = os.environ.get(sdk_key)
        if sdk and os.path.isdir(os.path.join(sdk, "ndk")):
            ndks = sorted(glob.glob(os.path.join(sdk, "ndk", "*")), reverse=True)
            candidates.extend(ndks)
    for ndk in candidates:
        for host in ("linux-x86_64", "darwin-x86_64", "darwin-arm64"):
            tb = os.path.join(ndk, "toolchains", "llvm", "prebuilt", host, "bin")
            if os.path.isfile(os.path.join(tb, "aarch64-linux-android24-clang")):
                return tb
    raise RuntimeError("Could not locate Android NDK LLVM toolchain (aarch64-linux-android24-clang)")


def run_cmd(cmd, cwd=None, label=""):
    print(f"  $ {' '.join(cmd)}")
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if r.returncode != 0:
        print(f"[FAIL] {label or cmd[0]} failed (rc={r.returncode})")
        print("STDOUT tail:\n" + r.stdout[-2500:])
        print("STDERR tail:\n" + r.stderr[-2500:])
        sys.exit(1)
    return r


def strip_and_install(src_so: str, dst_so: str, strip_bin: str):
    os.makedirs(os.path.dirname(dst_so), exist_ok=True)
    shutil.copy2(src_so, dst_so)
    subprocess.run([strip_bin, "--strip-unneeded", dst_so], check=False)
    size_mb = os.path.getsize(dst_so) / (1024 * 1024)
    print(f"  [OK] Installed {os.path.basename(dst_so)} ({size_mb:.2f} MB)")


def build_mgba_android(mgba_dir: str, cc: str, strip_bin: str, work_dir: str, out_so: str):
    print("==> Building libcore_mgba.so (android arm64-v8a)...")
    obj_dir = os.path.join(work_dir, "mgba-obj-arm64")
    if os.path.exists(obj_dir):
        shutil.rmtree(obj_dir)
    os.makedirs(obj_dir, exist_ok=True)

    ver_c = os.path.join(obj_dir, "version.c")
    with open(ver_c, "w") as f:
        f.write('''#include <mgba/core/version.h>
MGBA_EXPORT const char* const gitCommit = "pokoboy";
MGBA_EXPORT const char* const gitCommitShort = "pokoboy";
MGBA_EXPORT const char* const gitBranch = "main";
MGBA_EXPORT const int gitRevision = 1;
MGBA_EXPORT const char* const binaryName = "mgba";
MGBA_EXPORT const char* const projectName = "mGBA";
MGBA_EXPORT const char* const projectVersion = "0.10.3";
''')

    def collect(sub, exclude_subs=()):
        res = []
        base = os.path.join(mgba_dir, sub)
        if not os.path.isdir(base):
            return res
        for root, dirs, files in os.walk(base):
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

    cflags = [
        "-O2", "-DNDEBUG", "-fPIC", "-std=c99",
        "-D__LIBRETRO__", "-DM_CORE_GBA", "-DM_CORE_GB",
        "-DCOLOR_16_BIT", "-DCOLOR_5_6_5", "-DDISABLE_THREADING",
        "-DMGBA_STANDALONE", "-DENABLE_VFS", "-DENABLE_VFS_FD", "-DMINIMAL_CORE=2",
        "-DHAVE_STRDUP", "-DHAVE_STRLCPY", "-DHAVE_STRNDUP",
        "-DHAVE_LOCALE", "-DHAVE_XLOCALE", "-DHAVE_NEWLOCALE", "-DHAVE_FREELOCALE", "-DHAVE_USELOCALE",
        "-DHAVE_STRTOF_L", "-DHAVE_LOCALTIME_R", "-DHAVE_SETLOCALE", "-DHAVE_UMASK", "-DHAVE_CHMOD",
        "-DHAVE_UNISTD_H", "-DHAVE_SYS_MMAN_H", "-DUSE_PTHREADS=0",
        "-D_POSIX_C_SOURCE=200809L", "-D_GNU_SOURCE",
        "-Wno-unused-parameter", "-Wno-sign-compare", "-Wno-missing-field-initializers",
        f"-I{mgba_dir}/include",
        f"-I{mgba_dir}/src",
        f"-I{mgba_dir}/src/third-party/inih",
    ]

    def compile_one(idx_src):
        idx, src = idx_src
        obj = os.path.join(obj_dir, f"{idx:03d}_{os.path.basename(src)}.o")
        r = subprocess.run([cc, "-c", src, "-o", obj] + cflags, capture_output=True, text=True)
        return (obj, None) if r.returncode == 0 else (src, r.stderr)

    objs, errors = [], []
    workers = max(4, os.cpu_count() or 4)
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        for res, err in ex.map(compile_one, enumerate(sources)):
            if err:
                errors.append((res, err))
            else:
                objs.append(res)

    if errors:
        for s, e in errors[:5]:
            print(f"[FAIL] mGBA compile {s}:\n{e[:800]}")
        sys.exit(1)

    tmp_so = os.path.join(work_dir, "libcore_mgba.so")
    run_cmd(
        [cc, "-shared", "-Wl,-z,max-page-size=16384", "-Wl,-soname,libcore_mgba.so", "-o", tmp_so] + objs + ["-lm", "-llog"],
        label="mGBA link",
    )
    strip_and_install(tmp_so, out_so, strip_bin)


def build_snes9x_android(src_dir: str, cc: str, cxx: str, ar: str, strip_bin: str, out_so: str):
    print("==> Building libcore_snes9x.so (android arm64-v8a)...")
    jobs = str(max(4, os.cpu_count() or 4))
    subprocess.run(["make", "-f", "Makefile.libretro", "clean"], cwd=src_dir, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    run_cmd(
        [
            "make", "-f", "Makefile.libretro",
            "platform=unix",
            f"CC={cc}",
            f"CXX={cxx}",
            f"AR={ar}",
            "SHARED=-shared -Wl,-z,max-page-size=16384 -Wl,--version-script=libretro/link.T -Wl,-soname,libcore_snes9x.so",
            f"-j{jobs}",
        ],
        cwd=src_dir,
        label="Snes9x 2010",
    )
    strip_and_install(os.path.join(src_dir, "snes9x2010_libretro.so"), out_so, strip_bin)


def build_genplus_android(src_dir: str, cc: str, cxx: str, ar: str, strip_bin: str, out_so: str):
    print("==> Building libcore_genplus.so (android arm64-v8a)...")
    jobs = str(max(4, os.cpu_count() or 4))
    subprocess.run(["make", "-f", "Makefile.libretro", "clean"], cwd=src_dir, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    run_cmd(
        [
            "make", "-f", "Makefile.libretro",
            "platform=unix",
            "HAVE_CDROM=0",
            f"CC={cc}",
            f"CXX={cxx}",
            f"AR={ar}",
            "LIBS=-lm -lz",
            "SHARED=-shared -Wl,-z,max-page-size=16384 -Wl,--version-script=libretro/link.T -Wl,--no-undefined -Wl,-soname,libcore_genplus.so",
            f"-j{jobs}",
        ],
        cwd=src_dir,
        label="Genesis Plus GX",
    )
    strip_and_install(os.path.join(src_dir, "genesis_plus_gx_libretro.so"), out_so, strip_bin)


def build_fbneo_android(src_dir: str, cc: str, cxx: str, ar: str, strip_bin: str, out_so: str):
    print("==> Building libcore_fbneo.so (android arm64-v8a)...")
    jobs = str(max(4, os.cpu_count() or 4))
    makefile_dir = os.path.join(src_dir, "src/burner/libretro")
    subprocess.run(["make", "-f", "Makefile", "clean"], cwd=makefile_dir, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    run_cmd(
        [
            "make", "-f", "Makefile",
            "platform=unix",
            "USE_CYCLONE=0",
            "USE_DRZ80=0",
            "CC_SYSTEM=gcc",
            "CXX_SYSTEM=g++",
            f"CC={cc}",
            f"CXX={cxx}",
            f"LD={cxx}",
            f"AR={ar}",
            "SHARED=-shared -Wl,-z,max-page-size=16384 -Wl,-no-undefined -Wl,--version-script=link.T -Wl,-soname,libcore_fbneo.so",
            "LDFLAGS=-static-libstdc++ -fPIC",
            "LIBS=-lm -lz -llog",
            f"-j{jobs}",
        ],
        cwd=makefile_dir,
        label="FinalBurn Neo",
    )
    strip_and_install(os.path.join(makefile_dir, "fbneo_libretro.so"), out_so, strip_bin)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--cores-dir", required=True)
    p.add_argument("--out-dir", required=True)
    p.add_argument("--work-dir", required=True)
    p.add_argument("--only", default="all", help="Comma list: mgba,snes9x,genplus,fbneo or all")
    args = p.parse_args()

    tb = find_ndk_bin()
    cc = os.path.join(tb, "aarch64-linux-android24-clang")
    cxx = os.path.join(tb, "aarch64-linux-android24-clang++")
    ar = os.path.join(tb, "llvm-ar")
    strip_bin = os.path.join(tb, "llvm-strip")
    print(f"Using Android NDK toolchain: {tb}")

    os.makedirs(args.out_dir, exist_ok=True)
    os.makedirs(args.work_dir, exist_ok=True)
    wanted = set(args.only.split(",")) if args.only != "all" else {"mgba", "snes9x", "genplus", "fbneo"}

    if "mgba" in wanted:
        build_mgba_android(os.path.join(args.cores_dir, "mgba"), cc, strip_bin, args.work_dir, os.path.join(args.out_dir, "libcore_mgba.so"))
    if "snes9x" in wanted:
        build_snes9x_android(os.path.join(args.cores_dir, "snes9x2010"), cc, cxx, ar, strip_bin, os.path.join(args.out_dir, "libcore_snes9x.so"))
    if "genplus" in wanted:
        build_genplus_android(os.path.join(args.cores_dir, "genplusgx"), cc, cxx, ar, strip_bin, os.path.join(args.out_dir, "libcore_genplus.so"))
    if "fbneo" in wanted:
        build_fbneo_android(os.path.join(args.cores_dir, "fbneo"), cc, cxx, ar, strip_bin, os.path.join(args.out_dir, "libcore_fbneo.so"))

    print("ALL ANDROID ARM64-V8A CORES COMPLETE!")


if __name__ == "__main__":
    main()
