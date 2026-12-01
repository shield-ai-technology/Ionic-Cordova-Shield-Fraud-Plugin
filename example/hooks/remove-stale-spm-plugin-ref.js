#!/usr/bin/env node

/**
 * after_plugin_rm hook: cordova-ios 8 leaves the Swift package entry of a
 * plugin installed with --link (as `npm run link-plugin` does) in
 * platforms/ios/packages/cordova-ios-plugins/Package.swift. Re-linking would
 * then add a duplicate entry and the iOS build fails with "Conflicting
 * identity". This removes the leftover entry. Copied installs are not affected.
 */

const path = require('path');
const { removeSwiftPackageReferences } = require('../../scripts/update-and-run');

const PLUGIN_ID = 'com.shieldfraud';

module.exports = function (context) {
    const plugins = (context.opts && context.opts.plugins) || [];
    if (!plugins.includes(PLUGIN_ID)) {
        return;
    }
    const projectRoot = context.opts.projectRoot || path.resolve(__dirname, '..');
    const removed = removeSwiftPackageReferences(projectRoot, PLUGIN_ID);
    if (removed > 0) {
        console.log(`[SPM Hook] Removed ${removed} stale ${PLUGIN_ID} Swift package reference(s)`);
    }
};
