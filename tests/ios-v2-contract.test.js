const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const swift = read("src/ios/ShieldFraudPlugin.swift");
const packageSwift = read("Package.swift");
const pluginXml = read("plugin.xml");
const packageJson = JSON.parse(read("package.json"));
const shieldConfig = JSON.parse(read("shield-config.json"));
const javascript = read("www/js/ShieldFraudPlugin.js");
const android = read("src/android/ShieldFraudPlugin.java");

test("resolves ShieldFraud iOS through Swift Package Manager at the shield-config.json version", () => {
    const pin = packageSwift.match(
        /url:\s*"https:\/\/github\.com\/shield-ai-technology\/shieldfraud-spm\.git",\s*exact:\s*"([^"]+)"/
    );
    assert.ok(pin, "Package.swift must pin shieldfraud-spm with an exact version");
    assert.equal(pin[1], shieldConfig.iosVersion);
    assert.match(packageSwift, /\.product\(name: "ShieldFraud", package: "shieldfraud-spm"\)/);
});

test("no longer uses CocoaPods for iOS", () => {
    assert.doesNotMatch(pluginXml, /<podspec>|<pod\s/);
    assert.ok(!fs.existsSync(path.join(root, "src/ios/Podfile")));
});

test("declares the iOS platform as a Swift package that cordova-ios 8+ can consume", () => {
    assert.match(pluginXml, /<platform name="ios" package="swift">/);
    assert.match(pluginXml, /<engine name="cordova-ios" version=">=8\.0\.0" \/>/);
    assert.ok(packageJson.files.includes("Package.swift"), "Package.swift must be published to npm");
});

test("names the Swift package product after the plugin id, as cordova-ios requires", () => {
    const pluginId = pluginXml.match(/<plugin\b[^>]*\sid="([^"]+)"/)[1];
    assert.match(packageSwift, new RegExp(`\\.library\\(name: "${pluginId.replace(/\./g, "\\.")}"`));
});

test("also names a product after the npm package, as Capacitor SPM requires", () => {
    assert.match(packageSwift, new RegExp(`\\.library\\(name: "${packageJson.name}", targets: \\["ShieldFraudPlugin"\\]\\)`));
});

test("survives the Capacitor 7/8 cap sync rewrite of the cordova-ios dependency", () => {
    // Same text edit as @capacitor/cli 7.x/8.x dist/ios/update.js: the first "apache"
    // in the file, then every "cordova-ios". The first match must be the dependency URL.
    const rewritten = packageSwift.replace("apache", "ionic-team").replaceAll("cordova-ios", "capacitor-swift-pm");
    assert.match(rewritten, /\.package\(url: "https:\/\/github\.com\/ionic-team\/capacitor-swift-pm\.git", branch: "master"\)/);
    assert.doesNotMatch(rewritten, /github\.com\/apache\//);
});

test("depends on cordova-ios on one line so copied installs are rewritten to the local platform copy", () => {
    // cordova-ios rewrites /package\(.+cordova-ios.+\)/ (single line) on non-linked installs.
    // Exact form from the official Cordova iOS plugin guide.
    assert.match(packageSwift, /\.package\(url: "https:\/\/github\.com\/apache\/cordova-ios\.git", branch: "master"\)/);
    assert.match(packageSwift, /\.product\(name: "Cordova", package: "cordova-ios"\)/);
    assert.match(packageSwift, /path: "src\/ios"/);
    assert.match(swift, /#if canImport\(Cordova\)\nimport Cordova\n#endif/);
});

test("keeps plugin.xml and package.json versions aligned", () => {
    assert.equal(pluginXml.match(/<plugin\b[^>]*\sversion="([^"]+)"/)[1], packageJson.version);
});

test("starts the cordova-ios 8 requirement at a major version no later than the current one", () => {
    // `cordova plugin add` reads engines.cordovaDependencies to keep cordova-ios 7 apps on
    // 2.6.x. The SPM-only release is a breaking change, so the entry must sit on a major
    // version (npm ^2.x ranges then never pick it up) and must already cover this version.
    const parse = (v) => v.split(".").map(Number);
    const entries = Object.entries(packageJson.engines.cordovaDependencies)
        .filter(([, deps]) => deps["cordova-ios"] === ">=8.0.0");
    assert.equal(entries.length, 1, "exactly one cordovaDependencies entry must require cordova-ios >=8.0.0");
    const [major, minor, patch] = parse(entries[0][0]);
    assert.ok(major >= 3 && minor === 0 && patch === 0, `${entries[0][0]} must be a major release (3.0.0 or later)`);
    const current = parse(packageJson.version);
    const order = current.map((n, i) => n - [major, minor, patch][i]).find((d) => d !== 0) ?? 0;
    assert.ok(order >= 0, `package.json version ${packageJson.version} must be at or after ${entries[0][0]}`);
});

test("uses the ShieldFraud iOS 2.0 instance API", () => {
    assert.match(swift, /private static var shieldInstance: Shield\?/);
    assert.match(swift, /ShieldConfig\(siteId: siteID, secretKey: key\)/);
    assert.match(swift, /ShieldFactory\.createShield\(config: config\)/);
    assert.match(swift, /shield\.onDeviceResult/);
    assert.match(swift, /shield\.getLatestDeviceResult\(\)\?\.data/);
    assert.match(swift, /shield\.sendAttributes\(screenName: screenName, data: data\)/);
    assert.match(swift, /shield\.sendDeviceSignature\(userData: userData\)/);
});

test("does not use removed ShieldFraud iOS 1.x APIs", () => {
    assert.doesNotMatch(
        swift,
        /Shield\.shared|Shield\.setUp|Configuration\(withSiteId|DeviceShieldCallback|deviceShieldCallback|setDeviceResultStateListener|getErrorResponse/
    );
});

test("preserves the customer-facing JavaScript API", () => {
    assert.match(javascript, /initShieldFraud: function\(config, callbacks, legacyErrorCallback\)/);
    assert.match(javascript, /sendDeviceSignature: function\(screenName, success, error, userId\)/);
});

test("maps partnerId into both native ShieldConfig instances", () => {
    assert.match(swift, /config\.partnerId\s*=\s*partnerId/);
    assert.match(android, /shieldConfig\.setPartnerId\(partnerId\)/);
});

test("maps needBackgroundListener into Android ShieldConfig with the native true default", () => {
    assert.match(
        android,
        /shieldConfig\.setNeedBackgroundListener\(\s*payload\.optBoolean\("needBackgroundListener", true\)\s*\)/
    );
});

test("checks the sendAttributes argument count before Swift array subscripting", () => {
    const methodStart = swift.indexOf("@objc(sendAttributes:)");
    const methodEnd = swift.indexOf("@objc(sendDeviceSignature:)");
    const method = swift.slice(methodStart, methodEnd);
    const countGuard = method.indexOf("command.arguments.count >= 2");
    const firstSubscript = method.indexOf("command.arguments[0]");

    assert.notEqual(methodStart, -1);
    assert.notEqual(methodEnd, -1);
    assert.notEqual(countGuard, -1);
    assert.ok(countGuard < firstSubscript);
});

test("dispatches Android actions without a boundary try-catch", () => {
    const executeStart = android.indexOf("public boolean execute");
    const executeEnd = android.indexOf("public void onReset");
    const executeMethod = android.slice(executeStart, executeEnd);

    assert.ok(executeStart >= 0 && executeEnd > executeStart);
    assert.doesNotMatch(executeMethod, /\btry\b/);
    assert.doesNotMatch(executeMethod, /\bcatch\b/);
    assert.match(executeMethod, /return false;/);
});

test("routes Android device results to the latest Cordova callback context", () => {
    assert.doesNotMatch(android, /DeviceResultCallbackRouter/);
    assert.match(android, /private volatile CallbackContext deviceResultCallbackContext/);
    assert.match(android, /deviceResultCallbackContext = callbackContext/);
    assert.match(android, /CallbackContext currentContext = deviceResultCallbackContext/);
    assert.doesNotMatch(android, /replayCachedResult/);
    assert.match(android, /void onReset\(\)[\s\S]*deviceResultCallbackContext = null/);
});

test("routes iOS device results to the latest saved callback ID", () => {
    assert.match(swift, /private var deviceResultCallbackId: String\?/);
    assert.match(swift, /registerDeviceResultListener\(shield: Shield\)/);
    assert.match(swift, /let callbackId = self\.deviceResultCallbackId/);
    assert.match(swift, /self\.deviceResultCallbackId = command\.callbackId/);
    assert.match(
        swift,
        /if ShieldFraudPlugin\.shieldInstance != nil[\s\S]*if enableDeviceResultListener[\s\S]*self\.deviceResultCallbackId = command\.callbackId/
    );
});

test("reports iOS device-result serialization failures explicitly", () => {
    assert.match(swift, /try JSONSerialization\.data\(withJSONObject: data, options: \[\]\)/);
    assert.match(swift, /catch/);
    assert.match(swift, /Failed to serialize device result:/);
    assert.doesNotMatch(swift, /try\? JSONSerialization\.data/);
});
