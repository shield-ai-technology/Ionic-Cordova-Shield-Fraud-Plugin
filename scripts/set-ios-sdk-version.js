#!/usr/bin/env node
/**
 * Set the native ShieldFraud iOS SDK version that this plugin resolves through
 * Swift Package Manager (iOS SDK 2.3.0+ is no longer published to CocoaPods).
 *
 *   node scripts/set-ios-sdk-version.js 2.3.0
 *   npm run set-ios-sdk -- 2.3.0
 *
 * Updates every place the version is pinned, so they cannot drift:
 *   - Package.swift       shieldfraud-spm `exact:` requirement (read by cordova-ios 8+)
 *   - shield-config.json  iosVersion (used by scripts/update-and-run.js)
 *
 * When the SDK version changes, the plugin version in package.json and
 * plugin.xml is bumped by the same level (SDK 2.2.0 → 2.3.0 bumps the plugin
 * 2.6.0 → 2.7.0; a patch SDK release bumps the plugin patch). Re-running with
 * the same SDK version bumps nothing.
 *
 * The version must already be tagged in shieldfraud-spm; otherwise nothing is
 * written. Pass --skip-tag-check to bypass this (e.g. offline).
 *
 * A version lower than the current pin is refused, so an SDK rollback cannot
 * bump the plugin by accident. Pass --allow-downgrade to do it on purpose.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const SPM_URL = 'https://github.com/shield-ai-technology/shieldfraud-spm.git';

const filesFor = (root) => ({
    packageSwift: path.join(root, 'Package.swift'),
    config: path.join(root, 'shield-config.json'),
    packageJson: path.join(root, 'package.json'),
    pluginXml: path.join(root, 'plugin.xml')
});

const FILES = filesFor(ROOT);

const SWIFT_VERSION =
    /(url:\s*"https:\/\/github\.com\/shield-ai-technology\/shieldfraud-spm\.git",\s*exact:\s*")([^"]+)(")/;
const PACKAGE_VERSION = /^(\s*"version":\s*")([^"]+)(")/m;
// The version attribute of the root <plugin> element, not of any child element.
const PLUGIN_XML_VERSION = /(<plugin\b[^>]*?\sversion=")([^"]+)(")/;

// Throws unless `version` is an existing tag in the shieldfraud-spm repository.
const assertSpmTagExists = (version, { run = execFileSync } = {}) => {
    let output;
    try {
        output = run('git', ['ls-remote', '--tags', SPM_URL, `refs/tags/${version}`], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: 30000
        });
    } catch (error) {
        throw new Error(
            `Could not check tags in ${SPM_URL} (${String(error.message).trim()}). ` +
                'Check network/GitHub access, or pass --skip-tag-check.'
        );
    }
    if (!String(output).trim()) {
        throw new Error(
            `ShieldFraud ${version} is not tagged in ${SPM_URL}. ` +
                'Publish the SPM release first, or check the version number.'
        );
    }
};

// Negative when `a` is lower than `b`, 0 when equal, positive when higher.
const compareVersions = (a, b) => {
    const [x, y] = [a, b].map((v) => v.split('.').map(Number));
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

// 'major' | 'minor' | 'patch': the highest semver part that differs.
const bumpLevel = (from, to) => {
    const [a, b] = [from, to].map((v) => v.split('.').map(Number));
    if (a[0] !== b[0]) return 'major';
    if (a[1] !== b[1]) return 'minor';
    return 'patch';
};

const bumpVersion = (version, level) => {
    const [major, minor, patch] = version.split('.').map(Number);
    if (level === 'major') return `${major + 1}.0.0`;
    if (level === 'minor') return `${major}.${minor + 1}.0`;
    return `${major}.${minor}.${patch + 1}`;
};

const replaceOnce = (content, pattern, value, label, what) => {
    if (!pattern.test(content)) {
        throw new Error(`Could not find the ${what} in ${label}.`);
    }
    return content.replace(pattern, `$1${value}$3`);
};

const readIosSdkVersions = (files = FILES) => ({
    packageSwift: fs.readFileSync(files.packageSwift, 'utf8').match(SWIFT_VERSION)?.[2],
    config: JSON.parse(fs.readFileSync(files.config, 'utf8')).iosVersion
});

const readPluginVersions = (files = FILES) => ({
    packageJson: JSON.parse(fs.readFileSync(files.packageJson, 'utf8')).version,
    pluginXml: fs.readFileSync(files.pluginXml, 'utf8').match(PLUGIN_XML_VERSION)?.[2]
});

const setIosSdkVersion = (
    version,
    {
        files = FILES,
        log = console.log,
        checkTag = true,
        allowDowngrade = false,
        bumpPlugin = true,
        assertTag = assertSpmTagExists
    } = {}
) => {
    if (!VERSION_PATTERN.test(version || '')) {
        throw new Error(`iOS SDK version must be in X.Y.Z format (got: ${version}).`);
    }
    const swiftContent = fs.readFileSync(files.packageSwift, 'utf8');
    const previous = swiftContent.match(SWIFT_VERSION)?.[2];
    if (!allowDowngrade && VERSION_PATTERN.test(previous || '') && compareVersions(version, previous) < 0) {
        throw new Error(
            `${version} is lower than the current iOS SDK version ${previous}. ` +
                'Pass --allow-downgrade to downgrade on purpose.'
        );
    }
    if (checkTag) {
        assertTag(version);
        log(`  ✓ ${version} is tagged in shieldfraud-spm`);
    }

    // Validate every file before writing any, so a failure leaves nothing half-updated.
    const swift = replaceOnce(swiftContent, SWIFT_VERSION, version, 'Package.swift', 'ShieldFraud iOS SDK version');
    const config = JSON.parse(fs.readFileSync(files.config, 'utf8'));
    config.iosVersion = version;

    const level = bumpPlugin && VERSION_PATTERN.test(previous || '') && previous !== version
        ? bumpLevel(previous, version)
        : null;
    const pluginFiles = [];
    if (level) {
        const pkgContent = fs.readFileSync(files.packageJson, 'utf8');
        const xmlContent = fs.readFileSync(files.pluginXml, 'utf8');
        const current = pkgContent.match(PACKAGE_VERSION)?.[2];
        const xmlCurrent = xmlContent.match(PLUGIN_XML_VERSION)?.[2];
        if (!VERSION_PATTERN.test(current || '')) {
            throw new Error('Could not read an X.Y.Z version from package.json.');
        }
        if (xmlCurrent !== current) {
            throw new Error(
                `package.json (${current}) and plugin.xml (${xmlCurrent}) versions differ. Align them first.`
            );
        }
        const next = bumpVersion(current, level);
        pluginFiles.push(
            {
                file: files.packageJson,
                current,
                next,
                content: replaceOnce(pkgContent, PACKAGE_VERSION, next, 'package.json', 'plugin version')
            },
            {
                file: files.pluginXml,
                current,
                next,
                content: replaceOnce(xmlContent, PLUGIN_XML_VERSION, next, 'plugin.xml', 'plugin version')
            }
        );
    }

    fs.writeFileSync(files.packageSwift, swift);
    log(`  ✓ Package.swift → ${version}`);
    fs.writeFileSync(files.config, JSON.stringify(config, null, 2) + '\n');
    log(`  ✓ shield-config.json → ${version}`);

    if (previous === version) {
        log(`  • SDK already at ${version}; plugin version unchanged`);
    }
    for (const { file, current, next, content } of pluginFiles) {
        fs.writeFileSync(file, content);
        log(`  ✓ ${path.basename(file)} ${current} → ${next} (${level} bump)`);
    }
    return { previous, level, pluginVersion: pluginFiles[0]?.next || null };
};

if (require.main === module) {
    try {
        const args = process.argv.slice(2);
        setIosSdkVersion(
            args.find((arg) => !arg.startsWith('--')),
            {
                checkTag: !args.includes('--skip-tag-check'),
                allowDowngrade: args.includes('--allow-downgrade')
            }
        );
        console.log(
            '\nNext: re-link the plugin in example/ (cordova plugin rm com.shieldfraud --nosave && npm run link-plugin), then build and run the example.'
        );
    } catch (error) {
        console.error(`Error: ${error.message}`);
        console.error(
            'Usage: node scripts/set-ios-sdk-version.js <X.Y.Z> [--skip-tag-check] [--allow-downgrade]'
        );
        process.exit(1);
    }
}

module.exports = {
    FILES,
    SPM_URL,
    filesFor,
    assertSpmTagExists,
    bumpLevel,
    bumpVersion,
    compareVersions,
    readIosSdkVersions,
    readPluginVersions,
    setIosSdkVersion
};
