Pod::Spec.new do |s|
  s.name           = 'NesEngine'
  s.version        = '2.0.0'
  s.summary        = '100% Native Multi-System Retro Emulator Engine (FCEUmm, mGBA, Snes9x, Genesis Plus GX, FBNeo) and Zero-Bridge Gamepad'
  s.description    = 'Dual-platform React Native Expo Module routing 5 isolated open-source libretro cores (NES, GBA, GBC/GB, SNES, MD, Arcade) with native UIKit/Kotlin multi-touch gamepads, CoreHaptics, AudioUnit, and GCController.'
  s.author         = 'PokoBoy'
  s.homepage       = 'https://github.com/pokoboy/pokoboy'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.frameworks = 'UIKit', 'QuartzCore', 'AVFoundation', 'AudioToolbox', 'CoreHaptics', 'GameController'
  s.libraries  = 'c++'

  s.swift_version = '5.9'

  # Native Swift + ObjC++ module sources + unified dlopen RetroCoreRouter
  s.source_files = [
    'ios/**/*.{h,m,mm,swift}',
    'cpp/NesCoreWrapper.{h,cpp}',
    'cpp/libretro.h'
  ]
  s.public_header_files = [
    'ios/NesEngineBridge.h',
    'cpp/NesCoreWrapper.h'
  ]
  s.private_header_files = [
    'cpp/libretro.h'
  ]

  # 5 isolated open-source libretro cores embedded as universal XCFrameworks (iPhone arm64 + Simulator arm64)
  s.vendored_frameworks = [
    'ios/Frameworks/CoreFCEUmm.xcframework',
    'ios/Frameworks/CoreMGBA.xcframework',
    'ios/Frameworks/CoreSnes9x.xcframework',
    'ios/Frameworks/CoreGenPlus.xcframework',
    'ios/Frameworks/CoreFBNeo.xcframework'
  ]

  # Bundled curated open-source / freeware starter games & real pixel thumbnails
  s.resource_bundles = {
    'NesStarterRoms' => ['assets/starter-roms/*']
  }

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17',
    'HEADER_SEARCH_PATHS' => '"$(PODS_TARGET_SRCROOT)/cpp"'
  }
end
