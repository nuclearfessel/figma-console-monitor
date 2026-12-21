#!/usr/bin/env node
/**
 * Shared app version for desktop + Android + iOS.
 *
 * Same scheme as TimeIt / ShopIt / MeasureIt (Shopped):
 *   Patch runs 0..9, then minor +1 and patch → 0.
 *   Minor runs 0..9, then major +1 and minor/patch → 0.
 *   9.9.9 → 10.0.0. Never invent free-form patch (no 0.5.10).
 *   versionCode increases by 1 every release.
 *
 * Source of truth in the repo is the *last shipped* marketing version
 * (package.json + android versionName/versionCode + iOS MARKETING/CURRENT).
 * Release CI computes the next version without writing, builds that tag, then
 * --write after a successful publish (so a failed build can retry the same next).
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
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (minor > 9 || patch > 9) {
    throw new Error(
      `Invalid marketing version ${raw}: minor and patch must be 0–9 (TimeIt/ShopIt scheme). Use --write / --print-next.`
    );
  }
  return { major, minor, patch };
}

function formatVersion({ major, minor, patch }) {
  return `${major}.${minor}.${patch}`;
}

/** Patch 0..9 then minor++; minor 0..9 then major++. */
function nextVersion(current) {
  const v = typeof current === 'string' ? parseVersion(current) : { ...current };
  v.patch += 1;
  if (v.patch > 9) {
    v.patch = 0;
    v.minor += 1;
    if (v.minor > 9) {
      v.minor = 0;
      v.major += 1;
    }
  }
  return v;
}

function readPackageVersion() {
  return JSON.parse(fs.readFileSync(PKG, 'utf8')).version;
}

function readVersionCode() {
  const gradle = fs.readFileSync(GRADLE, 'utf8');
  const m = gradle.match(/versionCode\s*=\s*(\d+)/);
  if (!m) throw new Error('android/app/build.gradle.kts missing versionCode');
  return Number(m[1]);
}

function applyVersion(versionStr, code) {
  const formatted = formatVersion(parseVersion(versionStr));
  const versionCode = Number(code);
  if (!Number.isInteger(versionCode) || versionCode < 1) {
    throw new Error(`Invalid versionCode: ${code}`);
  }

  const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'));
  pkg.version = formatted;
  fs.writeFileSync(PKG, `${JSON.stringify(pkg, null, 2)}\n`);

  let gradle = fs.readFileSync(GRADLE, 'utf8');
  if (!/versionName\s*=/.test(gradle) || !/versionCode\s*=/.test(gradle)) {
    throw new Error('android/app/build.gradle.kts missing versionName/versionCode');
  }
  gradle = gradle.replace(/versionCode\s*=\s*\d+/, `versionCode = ${versionCode}`);
  gradle = gradle.replace(/versionName\s*=\s*"[^"]*"/, `versionName = "${formatted}"`);
  fs.writeFileSync(GRADLE, gradle);

  if (fs.existsSync(IOS_PBX)) {
    let pbx = fs.readFileSync(IOS_PBX, 'utf8');
    if (!/MARKETING_VERSION\s*=/.test(pbx) || !/CURRENT_PROJECT_VERSION\s*=/.test(pbx)) {
      throw new Error('ios project.pbxproj missing MARKETING_VERSION/CURRENT_PROJECT_VERSION');
    }
    pbx = pbx.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${formatted};`);
    pbx = pbx.replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${versionCode};`);
    fs.writeFileSync(IOS_PBX, pbx);
  }

  return { version: formatted, versionCode };
}

function computeNext() {
  const version = formatVersion(nextVersion(readPackageVersion()));
  const versionCode = readVersionCode() + 1;
  return { version, versionCode };
}

function writeNext() {
  const next = computeNext();
  return applyVersion(next.version, next.versionCode);
}

function selfTest() {
  const cases = [
    ['0.0.0', '0.0.1'],
    ['0.0.1', '0.0.2'],
    ['0.0.9', '0.1.0'],
    ['0.1.9', '0.2.0'],
    ['0.9.9', '1.0.0'],
    ['1.0.0', '1.0.1'],
    ['1.0.9', '1.1.0'],
    ['1.9.9', '2.0.0'],
    ['0.5.8', '0.5.9'],
    ['0.5.9', '0.6.0'],
  ];
  for (const [cur, want] of cases) {
    const got = formatVersion(nextVersion(cur));
    if (got !== want) throw new Error(`next(${cur})=${got}, want ${want}`);
  }
  let threw = false;
  try {
    parseVersion('0.5.10');
  } catch {
    threw = true;
  }
  if (!threw) throw new Error('0.5.10 should be rejected');
  console.log('bump-shared-version self-test ok');
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`Usage:
  node scripts/bump-shared-version.mjs --print
  node scripts/bump-shared-version.mjs --print-code
  node scripts/bump-shared-version.mjs --print-next
  node scripts/bump-shared-version.mjs --print-next-code
  node scripts/bump-shared-version.mjs --write
  node scripts/bump-shared-version.mjs --bump
  node scripts/bump-shared-version.mjs --set X.Y.Z --code N
  node scripts/bump-shared-version.mjs --self-test

Repo holds the last shipped version. Release CI uses --print-next (no write),
builds that tag, then --write after publish. Do not invent versions by hand.`);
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
    process.stdout.write(String(readVersionCode()));
    return;
  }
  if (args[0] === '--print-next') {
    process.stdout.write(computeNext().version);
    return;
  }
  if (args[0] === '--print-next-code') {
    process.stdout.write(String(computeNext().versionCode));
    return;
  }
  if (args[0] === '--write' || args[0] === '--bump') {
    const out = writeNext();
    console.log(`Wrote shared version ${out.version} (versionCode ${out.versionCode})`);
    return;
  }
  if (args[0] === '--set') {
    const target = args[1];
    const codeIdx = args.indexOf('--code');
    const code = codeIdx >= 0 ? args[codeIdx + 1] : null;
    if (!target) throw new Error('--set requires X.Y.Z');
    if (!code) throw new Error('--set requires --code N (use Release job outputs)');
    const out = applyVersion(target, code);
    console.log(`Set shared version ${out.version} (versionCode ${out.versionCode})`);
    return;
  }

  throw new Error('Pass --print, --print-next, --write, --set --code, or --self-test');
}

main();
