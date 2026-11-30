#!/usr/bin/env node
/**
 * Shared app version for desktop + Android + iOS.
 * Scheme: 0.0.1 … 0.0.9 → 0.1.0 … 0.9.9 → 1.0.0 → 1.0.1 … (same forever).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PKG = path.join(ROOT, 'package.json');
const GRADLE = path.join(ROOT, 'android', 'app', 'build.gradle.kts');
const IOS_PBX = path.join(ROOT, 'ios', 'FigmaConsoleMonitor.xcodeproj', 'project.pbxproj');

function parseVersion(raw) {
  const m = String(raw || '').trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) throw new Error(`Invalid version: ${raw}`);
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

function formatVersion({ major, minor, patch }) {
  return `${major}.${minor}.${patch}`;
}

/** Patch 1–9 then minor++; minor 0–9 then major++. */
function nextVersion(current) {
  const v = typeof current === 'string' ? parseVersion(current) : { ...current };
  if (v.patch < 9) {
    v.patch += 1;
  } else if (v.minor < 9) {
    v.minor += 1;
    v.patch = 0;
  } else {
    v.major += 1;
    v.minor = 0;
    v.patch = 0;
  }
  return v;
}

function versionCodeFor(v) {
  const { major, minor, patch } = typeof v === 'string' ? parseVersion(v) : v;
  // Stay above legacy Android versionCodes (were ~15) and stay monotonic.
  return 100000 + major * 10000 + minor * 100 + patch;
}

function applyVersion(versionStr) {
  const v = parseVersion(versionStr);
  const formatted = formatVersion(v);
  const code = versionCodeFor(v);

  const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'));
  pkg.version = formatted;
  fs.writeFileSync(PKG, `${JSON.stringify(pkg, null, 2)}\n`);

  let gradle = fs.readFileSync(GRADLE, 'utf8');
  if (!/versionName\s*=/.test(gradle) || !/versionCode\s*=/.test(gradle)) {
    throw new Error('android/app/build.gradle.kts missing versionName/versionCode');
  }
  gradle = gradle.replace(/versionCode\s*=\s*\d+/, `versionCode = ${code}`);
  gradle = gradle.replace(/versionName\s*=\s*"[^"]*"/, `versionName = "${formatted}"`);
  fs.writeFileSync(GRADLE, gradle);

  if (fs.existsSync(IOS_PBX)) {
    let pbx = fs.readFileSync(IOS_PBX, 'utf8');
    if (!/MARKETING_VERSION\s*=/.test(pbx) || !/CURRENT_PROJECT_VERSION\s*=/.test(pbx)) {
      throw new Error('ios project.pbxproj missing MARKETING_VERSION/CURRENT_PROJECT_VERSION');
    }
    pbx = pbx.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${formatted};`);
    pbx = pbx.replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${code};`);
    fs.writeFileSync(IOS_PBX, pbx);
  }

  return { version: formatted, versionCode: code };
}

function readPackageVersion() {
  return JSON.parse(fs.readFileSync(PKG, 'utf8')).version;
}

function selfTest() {
  const cases = [
    ['0.0.1', '0.0.2'],
    ['0.0.9', '0.1.0'],
    ['0.1.9', '0.2.0'],
    ['0.9.9', '1.0.0'],
    ['1.0.0', '1.0.1'],
    ['1.0.9', '1.1.0'],
    ['1.9.9', '2.0.0'],
  ];
  for (const [cur, want] of cases) {
    const got = formatVersion(nextVersion(cur));
    if (got !== want) throw new Error(`next(${cur})=${got}, want ${want}`);
  }
  if (versionCodeFor('0.0.1') !== 100001) throw new Error('versionCode 0.0.1');
  if (versionCodeFor('1.0.0') !== 110000) throw new Error('versionCode 1.0.0');
  console.log('bump-shared-version self-test ok');
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`Usage:
  node scripts/bump-shared-version.mjs --set X.Y.Z
  node scripts/bump-shared-version.mjs --bump
  node scripts/bump-shared-version.mjs --print
  node scripts/bump-shared-version.mjs --print-code
  node scripts/bump-shared-version.mjs --print-next
  node scripts/bump-shared-version.mjs --self-test`);
    process.exit(0);
  }

  if (args[0] === '--self-test') {
    selfTest();
    return;
  }
  if (args[0] === '--print') {
    process.stdout.write(readPackageVersion());
    return;
  }
  if (args[0] === '--print-code') {
    process.stdout.write(String(versionCodeFor(readPackageVersion())));
    return;
  }
  if (args[0] === '--print-next') {
    process.stdout.write(formatVersion(nextVersion(readPackageVersion())));
    return;
  }
  if (args[0] === '--set') {
    const target = args[1];
    if (!target) throw new Error('--set requires X.Y.Z');
    const out = applyVersion(target);
    console.log(`Set shared version ${out.version} (versionCode ${out.versionCode})`);
    return;
  }
  if (args[0] === '--bump') {
    const next = formatVersion(nextVersion(readPackageVersion()));
    const out = applyVersion(next);
    console.log(`Bumped shared version to ${out.version} (versionCode ${out.versionCode})`);
    return;
  }

  throw new Error('Pass --set, --bump, --print, --print-code, --print-next, or --self-test');
}

main();
