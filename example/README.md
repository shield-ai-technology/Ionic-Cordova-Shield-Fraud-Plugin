# Example app

Run these commands from this `example/` directory after cloning the repository:

```sh
npm ci
cordova platform add android
cordova platform add ios
npm run link-plugin
cordova run android         # or: cordova run ios
```

`link-plugin` links the plugin source in the parent directory. The example is nested inside the plugin repository, so a normal local plugin copy would recursively copy the example into itself. Add every platform you need before linking the plugin: the iOS plugin is a Swift package, and adding the iOS platform while the plugin is already linked makes cordova-ios copy the plugin root (including this example) into itself and fail with `ERR_FS_CP_EINVAL`. To add iOS later, remove the plugin first, add the platform, then link again.

On iOS the plugin resolves ShieldFraud through Swift Package Manager (cordova-ios 8+); there is no CocoaPods step. With a linked plugin, Xcode logs a `Conflicting identity for cordova-ios` warning because the plugin's `Package.swift` names the GitHub cordova-ios package while the app uses its local copy. Xcode uses the local copy and the build is unaffected; normal (non-linked) installs do not show the warning.

Create `example/.env` with `SHIELD_SITE_ID` and `SHIELD_SECRET_KEY` before running the app. The build hook generates `www/js/env.js` from those values.

After changing native plugin code, refresh its platform installation:

```sh
cordova plugin rm com.shieldfraud --nosave
npm run link-plugin
```

cordova-ios 8 does not remove a linked Swift package plugin's entry from `platforms/ios/packages/cordova-ios-plugins/Package.swift`, so re-linking would add a duplicate and the iOS build would fail with `Conflicting identity`. The example's `after_plugin_rm` hook (`hooks/remove-stale-spm-plugin-ref.js`) removes the leftover entry, and `npm run update-and-run` in the plugin root does the same.
