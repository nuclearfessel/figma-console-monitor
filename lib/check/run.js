/**
 * Generalized Check! for whatever design system the monitor profile points at.
 */
const fs = require('fs');
const path = require('path');
const { loadCheckProfile } = require('./load-profile');
const { runLanes } = require('./lanes');
const { buildPack } = require('./build-pack');

/**
 * @param {object} [opts]
 * @param {string} [opts.profilePath]
 * @param {string} [opts.dsRoot]
 * @param {boolean} [opts.writePack=true]
 * @param {boolean} [opts.ignoreSnapshot]
 */
function runCheck(opts = {}) {
  const loaded = loadCheckProfile(opts);
  const { profile, profilePath, dsRoot, monitorRoot } = loaded;

  const { lanes, details, failed } = runLanes(profile, {
    ignoreSnapshot: opts.ignoreSnapshot === true,
  });

  let packResult = null;
  if (opts.writePack !== false) {
    packResult = buildPack(profile, { lanes, monitorRoot });
  }

  // Stamp for debugging / agents
  const stampDir = path.join(monitorRoot, '.tmp');
  fs.mkdirSync(stampDir, { recursive: true });
  fs.writeFileSync(
    path.join(stampDir, 'last-check.json'),
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        profileId: profile.id,
        profilePath,
        dsRoot,
        lanes,
        details,
        failed,
        summary: packResult?.summary || null,
      },
      null,
      2
    ) + '\n'
  );

  return {
    ok: failed.length === 0,
    profileId: profile.id,
    profilePath,
    dsRoot,
    lanes,
    details,
    failed,
    pack: packResult?.pack || null,
    outs: packResult?.outs || [],
    summary: packResult?.summary || null,
  };
}

module.exports = { runCheck };
