#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface NesCoreBridge : NSObject

+ (BOOL)initializeWithSystemDir:(NSString *)systemDir;
+ (BOOL)loadRomAtPath:(NSString *)romPath;
+ (BOOL)loadRomAtPath:(NSString *)romPath system:(NSString *)system;
+ (void)unloadRom;
+ (void)reset;
+ (BOOL)isLoaded;

+ (NSString *)activeSystem;
+ (NSString *)activeCoreName;
+ (float)aspectRatio;
+ (double)targetFps;

+ (void)setTouchPadMask:(uint16_t)mask;
+ (void)setHardwarePadMask:(uint16_t)mask;
+ (uint16_t)effectivePadMask;

+ (void)stepFrame;
+ (BOOL)copyFrameRgbaToBuffer:(void *)dstBuffer width:(int *)outWidth height:(int *)outHeight;
+ (NSUInteger)readAudioFramesToBuffer:(int16_t *)dstStereo maxFrames:(NSUInteger)maxFrames;
+ (void)clearAudio;
+ (int)sampleRate;

+ (BOOL)saveStateToPath:(NSString *)filePath;
+ (BOOL)loadStateFromPath:(NSString *)filePath;
+ (BOOL)saveSramToPath:(NSString *)filePath;
+ (BOOL)loadSramFromPath:(NSString *)filePath;

@end

NS_ASSUME_NONNULL_END
