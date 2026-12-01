const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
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
} = require('../set-ios-sdk-version');
const { parseCliArgs } = require('../update-and-run');

// Tag lookups are stubbed so tests never touch the network.
const tagged = () => {};
const quiet = () => {};

describe('setIosSdkVersion', () => {
    let dir;
    let files;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shield-ios-sdk-'));
        files = filesFor(dir);
        for (const key of Object.keys(files)) {
            fs.copyFileSync(FILES[key], files[key]);
        }
    });

    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    // Puts the SDK pin and the plugin at known versions.
    const startAt = (sdk, plugin) => {
        setIosSdkVersion(sdk, { files, log: quiet, checkTag: false, allowDowngrade: true, bumpPlugin: false });
        const pkg = fs.readFileSync(files.packageJson, 'utf8');
        fs.writeFileSync(files.packageJson, pkg.replace(/("version":\s*")[^"]+(")/, `$1${plugin}$2`));
        const xml = fs.readFileSync(files.pluginXml, 'utf8');
        fs.writeFileSync(files.pluginXml, xml.replace(/(<plugin\b[^>]*?\sversion=")[^"]+(")/, `$1${plugin}$2`));
    };

    test('updates Package.swift and shield-config.json together, touching only the pin', () => {
        startAt('2.2.0', '2.6.0');
        const before = fs.readFileSync(files.packageSwift, 'utf8').split('\n');
        const configBefore = JSON.parse(fs.readFileSync(files.config, 'utf8'));

        setIosSdkVersion('2.3.0', { files, log: quiet, assertTag: tagged });

        assert.deepStrictEqual(readIosSdkVersions(files), { packageSwift: '2.3.0', config: '2.3.0' });
        const changed = fs
            .readFileSync(files.packageSwift, 'utf8')
            .split('\n')
            .filter((line, i) => line !== before[i]);
        assert.deepStrictEqual(changed, ['            exact: "2.3.0"']);
        const configAfter = JSON.parse(fs.readFileSync(files.config, 'utf8'));
        assert.deepStrictEqual({ ...configAfter, iosVersion: configBefore.iosVersion }, configBefore);
    });

    test('bumps the plugin minor version in package.json and plugin.xml for a minor SDK release', () => {
        startAt('2.2.0', '2.6.0');
        const result = setIosSdkVersion('2.3.0', { files, log: quiet, assertTag: tagged });
        assert.strictEqual(result.level, 'minor');
        assert.strictEqual(result.pluginVersion, '2.7.0');
        assert.deepStrictEqual(readPluginVersions(files), { packageJson: '2.7.0', pluginXml: '2.7.0' });
    });

    test('bumps only the plugin patch for a patch SDK release', () => {
        startAt('2.3.0', '2.7.0');
        setIosSdkVersion('2.3.1', { files, log: quiet, assertTag: tagged });
        assert.deepStrictEqual(readPluginVersions(files), { packageJson: '2.7.1', pluginXml: '2.7.1' });
    });

    test('does not bump the plugin again when the SDK version is unchanged', () => {
        startAt('2.3.0', '2.7.0');
        setIosSdkVersion('2.3.0', { files, log: quiet, assertTag: tagged });
        setIosSdkVersion('2.3.0', { files, log: quiet, assertTag: tagged });
        assert.deepStrictEqual(readPluginVersions(files), { packageJson: '2.7.0', pluginXml: '2.7.0' });
    });

    test('changes only the plugin version in plugin.xml, not other version attributes', () => {
        startAt('2.2.0', '2.6.0');
        const before = fs.readFileSync(files.pluginXml, 'utf8');
        setIosSdkVersion('2.3.0', { files, log: quiet, assertTag: tagged });
        assert.strictEqual(
            fs.readFileSync(files.pluginXml, 'utf8'),
            before.replace('id="com.shieldfraud" version="2.6.0"', 'id="com.shieldfraud" version="2.7.0"')
        );
        assert.match(fs.readFileSync(files.pluginXml, 'utf8'), /<engine name="cordova-ios" version=">=8\.0\.0" \/>/);
    });

    test('rejects versions that are not X.Y.Z', () => {
        assert.throws(() => setIosSdkVersion('2.3', { files, log: quiet, assertTag: tagged }), /X\.Y\.Z/);
        assert.throws(() => setIosSdkVersion(undefined, { files, log: quiet, assertTag: tagged }), /X\.Y\.Z/);
    });

    test('writes nothing when Package.swift no longer contains the version pin', () => {
        fs.writeFileSync(files.packageSwift, '// no dependency here\n');
        const config = fs.readFileSync(files.config, 'utf8');
        assert.throws(
            () => setIosSdkVersion('9.0.0', { files, log: quiet, assertTag: tagged }),
            /Package\.swift/
        );
        assert.strictEqual(fs.readFileSync(files.config, 'utf8'), config);
    });

    test('writes nothing when the version is not tagged in shieldfraud-spm', () => {
        const before = readIosSdkVersions(files);
        const untagged = () => {
            throw new Error('ShieldFraud 9.9.9 is not tagged');
        };
        assert.throws(
            () => setIosSdkVersion('9.9.9', { files, log: quiet, assertTag: untagged }),
            /not tagged/
        );
        assert.deepStrictEqual(readIosSdkVersions(files), before);
    });

    test('writes nothing when package.json and plugin.xml versions differ', () => {
        startAt('2.2.0', '2.6.0');
        const xml = fs.readFileSync(files.pluginXml, 'utf8');
        fs.writeFileSync(files.pluginXml, xml.replace('version="2.6.0"', 'version="2.5.0"'));
        assert.throws(
            () => setIosSdkVersion('2.3.0', { files, log: quiet, assertTag: tagged }),
            /versions differ/
        );
        assert.deepStrictEqual(readIosSdkVersions(files), { packageSwift: '2.2.0', config: '2.2.0' });
    });

    test('can skip the tag check explicitly', () => {
        let called = false;
        setIosSdkVersion('9.0.0', {
            files,
            log: quiet,
            checkTag: false,
            assertTag: () => {
                called = true;
            }
        });
        assert.strictEqual(called, false);
        assert.strictEqual(readIosSdkVersions(files).packageSwift, '9.0.0');
    });

    test('refuses an SDK downgrade and writes nothing', () => {
        startAt('2.3.0', '2.7.0');
        let tagChecked = false;
        assert.throws(
            () =>
                setIosSdkVersion('2.2.1', {
                    files,
                    log: quiet,
                    assertTag: () => {
                        tagChecked = true;
                    }
                }),
            /--allow-downgrade/
        );
        assert.strictEqual(tagChecked, false);
        assert.deepStrictEqual(readIosSdkVersions(files), { packageSwift: '2.3.0', config: '2.3.0' });
        assert.deepStrictEqual(readPluginVersions(files), { packageJson: '2.7.0', pluginXml: '2.7.0' });
    });

    test('downgrades the SDK when allowDowngrade is passed', () => {
        startAt('2.3.0', '2.7.0');
        setIosSdkVersion('2.2.1', { files, log: quiet, assertTag: tagged, allowDowngrade: true });
        assert.strictEqual(readIosSdkVersions(files).packageSwift, '2.2.1');
    });
});

describe('bumpLevel / bumpVersion / compareVersions', () => {
    test('follows the highest SDK version part that changed', () => {
        assert.strictEqual(bumpLevel('2.2.0', '3.0.0'), 'major');
        assert.strictEqual(bumpLevel('2.2.0', '2.3.0'), 'minor');
        assert.strictEqual(bumpLevel('2.3.0', '2.3.1'), 'patch');
        assert.strictEqual(bumpVersion('2.6.4', 'major'), '3.0.0');
        assert.strictEqual(bumpVersion('2.6.4', 'minor'), '2.7.0');
        assert.strictEqual(bumpVersion('2.6.4', 'patch'), '2.6.5');
    });

    test('compares versions numerically', () => {
        assert.ok(compareVersions('2.2.1', '2.3.0') < 0);
        assert.ok(compareVersions('2.10.0', '2.9.0') > 0);
        assert.strictEqual(compareVersions('2.3.0', '2.3.0'), 0);
    });
});

describe('assertSpmTagExists', () => {
    test('asks git for exactly that tag in shieldfraud-spm', () => {
        const calls = [];
        assertSpmTagExists('2.2.0', {
            run: (...args) => {
                calls.push(args);
                return 'abc123\trefs/tags/2.2.0\n';
            }
        });
        assert.strictEqual(calls[0][0], 'git');
        assert.deepStrictEqual(calls[0][1], ['ls-remote', '--tags', SPM_URL, 'refs/tags/2.2.0']);
    });

    test('fails when the tag does not exist', () => {
        assert.throws(() => assertSpmTagExists('9.9.9', { run: () => '' }), /ShieldFraud 9\.9\.9 is not tagged/);
    });

    test('fails with a clear message when GitHub cannot be reached', () => {
        const run = () => {
            throw new Error('Could not resolve host: github.com');
        };
        assert.throws(() => assertSpmTagExists('2.3.0', { run }), /--skip-tag-check/);
    });

    test('checks the same repository Package.swift uses', () => {
        assert.ok(fs.readFileSync(FILES.packageSwift, 'utf8').includes(`"${SPM_URL}"`));
    });
});

describe('update-and-run CLI', () => {
    test('parses --allow-downgrade', () => {
        assert.strictEqual(parseCliArgs(['--allow-downgrade']).allowDowngrade, true);
        assert.strictEqual(parseCliArgs([]).allowDowngrade, undefined);
    });
});

describe('removeSwiftPackageReferences', () => {
    const { removeSwiftPackageReferences } = require('../update-and-run');
    const template = '// swift-tools-version:5.9\nlet package = Package(\n    name: "CordovaPlugins"\n)\n';
    const entry = (id, pluginPath) =>
        `\npackage.dependencies.append(.package(name: "${id}", path: "${pluginPath}"))\n` +
        `package.targets.first?.dependencies.append(.product(name: "${id}", package: "${id}"))\n`;
    let dir;
    let file;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shield-spm-refs-'));
        file = path.join(dir, 'platforms', 'ios', 'packages', 'cordova-ios-plugins', 'Package.swift');
        fs.mkdirSync(path.dirname(file), { recursive: true });
    });

    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    test('removes duplicate linked entries left by cordova-ios and keeps other plugins', () => {
        const other = entry('cordova-plugin-other', '../cordova-plugin-other');
        fs.writeFileSync(file, template + entry('com.shieldfraud', '../../../../..') + other + entry('com.shieldfraud', '../../../../..'));
        assert.strictEqual(removeSwiftPackageReferences(dir), 2);
        assert.strictEqual(fs.readFileSync(file, 'utf8'), template + other);
    });

    test('restores the exact template so repeated link cycles do not grow the file', () => {
        fs.writeFileSync(file, template);
        for (let i = 0; i < 3; i++) {
            fs.appendFileSync(file, entry('com.shieldfraud', '../../../../..'));
            removeSwiftPackageReferences(dir);
        }
        assert.strictEqual(fs.readFileSync(file, 'utf8'), template);
    });

    test('does nothing without an iOS platform or an entry', () => {
        assert.strictEqual(removeSwiftPackageReferences(path.join(dir, 'missing')), 0);
        fs.writeFileSync(file, template);
        assert.strictEqual(removeSwiftPackageReferences(dir), 0);
        assert.strictEqual(fs.readFileSync(file, 'utf8'), template);
    });
});
