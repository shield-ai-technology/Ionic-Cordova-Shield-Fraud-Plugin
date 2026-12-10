// swift-tools-version:5.9
import PackageDescription

// ShieldFraud iOS is distributed through Swift Package Manager only (no
// CocoaPod from iOS SDK 2.3.0 onwards). cordova-ios 8+ consumes this manifest
// because plugin.xml declares <platform name="ios" package="swift">.
//
// Two library products expose the same target:
// - com.shieldfraud (the plugin id): the name cordova-ios uses when it adds the
//   plugin to the app's CordovaPlugins package.
// - shield-fraud-plugin (the npm package name): the name Capacitor uses when it
//   adds a Cordova Swift package plugin to CapApp-SPM.
// On a normal (copied) install cordova-ios also rewrites the cordova-ios
// dependency below to the platform's local copy; a linked install (--link)
// resolves it to that same local copy through Xcode's local package override.
// The cordova-ios dependency uses the exact form the official Cordova iOS
// plugin guide requires (url + branch: "master").
// Keep URLs and organisation names out of these comments: Capacitor 7/8
// `cap sync` edits this file as plain text and replaces only the first match
// of the organisation name, which must be the one in the dependency below.
//
// Change the ShieldFraud version with `npm run set-ios-sdk -- <X.Y.Z>`, which
// keeps this file and shield-config.json in sync.
let package = Package(
    name: "com.shieldfraud",
    platforms: [.iOS(.v13)],
    products: [
        .library(name: "com.shieldfraud", targets: ["ShieldFraudPlugin"]),
        .library(name: "shield-fraud-plugin", targets: ["ShieldFraudPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/apache/cordova-ios.git", branch: "master"),
        .package(
            url: "https://github.com/shield-ai-technology/shieldfraud-spm.git",
            exact: "2.2.0"
        )
    ],
    targets: [
        .target(
            name: "ShieldFraudPlugin",
            dependencies: [
                .product(name: "Cordova", package: "cordova-ios"),
                .product(name: "ShieldFraud", package: "shieldfraud-spm")
            ],
            path: "src/ios"
        )
    ]
)
