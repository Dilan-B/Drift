import Foundation
import NetworkExtension

// A system extension's entry point: hand control to NetworkExtension, which
// instantiates FilterDataProvider (named in Info.plist) when the filter starts.
autoreleasepool {
    NEProvider.startSystemExtensionMode()
}
dispatchMain()
