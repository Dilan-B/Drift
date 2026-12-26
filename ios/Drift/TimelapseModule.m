//
// TimelapseModule.m
// Obj-C bridge for TimelapseModule.swift.
//
#import <React/RCTBridgeModule.h>
#import <React/RCTViewManager.h>

@interface RCT_EXTERN_MODULE(TimelapseModule, NSObject)
RCT_EXTERN_METHOD(make:(NSArray<NSString *> *)frames
                  times:(NSArray<NSString *> *)times
                  title:(NSString *)title
                  output:(NSString *)output
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(shrink:(NSString *)input
                  output:(NSString *)output
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(TimelapsePlayerManager, RCTViewManager)
RCT_EXPORT_VIEW_PROPERTY(source, NSString)
@end
