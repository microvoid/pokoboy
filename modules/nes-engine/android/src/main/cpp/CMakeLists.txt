cmake_minimum_required(VERSION 3.18.1)
project(nesengine)

set(CPP_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../../../cpp")
set(FCEU_ROOT "${CPP_ROOT}/fceumm/src")
set(COMM_ROOT "${FCEU_ROOT}/drivers/libretro/libretro-common")

# Isolated NES core shared library (loaded via dlopen alongside prebuilt jniLibs libcore_{mgba,snes9x,genplus,fbneo}.so)
file(GLOB BOARD_SRCS "${FCEU_ROOT}/boards/*.c")
file(GLOB INPUT_SRCS "${FCEU_ROOT}/input/*.c")

set(FCEU_CORE_SRCS
  ${BOARD_SRCS}
  ${INPUT_SRCS}
  ${FCEU_ROOT}/drivers/libretro/libretro.c
  ${FCEU_ROOT}/drivers/libretro/libretro_dipswitch.c
  ${FCEU_ROOT}/cart.c
  ${FCEU_ROOT}/cheat.c
  ${FCEU_ROOT}/crc32.c
  ${FCEU_ROOT}/fceu-endian.c
  ${FCEU_ROOT}/fceu-memory.c
  ${FCEU_ROOT}/fceu.c
  ${FCEU_ROOT}/fds.c
  ${FCEU_ROOT}/fds_apu.c
  ${FCEU_ROOT}/file.c
  ${FCEU_ROOT}/filter.c
  ${FCEU_ROOT}/general.c
  ${FCEU_ROOT}/input.c
  ${FCEU_ROOT}/md5.c
  ${FCEU_ROOT}/nsf.c
  ${FCEU_ROOT}/palette.c
  ${FCEU_ROOT}/ppu.c
  ${FCEU_ROOT}/sound.c
  ${FCEU_ROOT}/state.c
  ${FCEU_ROOT}/video.c
  ${FCEU_ROOT}/vsuni.c
  ${FCEU_ROOT}/ines.c
  ${FCEU_ROOT}/unif.c
  ${FCEU_ROOT}/x6502.c
  ${COMM_ROOT}/compat/compat_posix_string.c
  ${COMM_ROOT}/compat/compat_snprintf.c
  ${COMM_ROOT}/compat/compat_strcasestr.c
  ${COMM_ROOT}/compat/compat_strl.c
  ${COMM_ROOT}/compat/fopen_utf8.c
  ${COMM_ROOT}/encodings/encoding_utf.c
  ${COMM_ROOT}/file/file_path.c
  ${COMM_ROOT}/file/file_path_io.c
  ${COMM_ROOT}/streams/file_stream.c
  ${COMM_ROOT}/streams/file_stream_transforms.c
  ${COMM_ROOT}/string/stdstring.c
  ${COMM_ROOT}/time/rtime.c
  ${COMM_ROOT}/vfs/vfs_implementation.c
)

add_library(core_fceumm SHARED ${FCEU_CORE_SRCS})
target_compile_definitions(core_fceumm PRIVATE
  __LIBRETRO__=1
  PATH_MAX=1024
  FCEU_VERSION_NUMERIC=9900
  FRONTEND_SUPPORTS_RGB888=1
)
target_include_directories(core_fceumm PRIVATE
  ${FCEU_ROOT}
  ${FCEU_ROOT}/boards
  ${FCEU_ROOT}/input
  ${FCEU_ROOT}/drivers/libretro
  ${COMM_ROOT}/include
)
target_link_libraries(core_fceumm m)

# Unified RetroCoreRouter + JNI bridge (dynamically loads libcore_*.so via dlopen)
add_library(nesengine SHARED
  ${CPP_ROOT}/NesCoreWrapper.cpp
  ${CMAKE_CURRENT_SOURCE_DIR}/NesEngineJni.cpp
)
target_include_directories(nesengine PRIVATE ${CPP_ROOT})
find_library(log-lib log)
target_link_libraries(nesengine ${log-lib} dl)
