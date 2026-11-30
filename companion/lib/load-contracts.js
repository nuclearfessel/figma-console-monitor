/**
 * Load *.contract.json from the active Check! profile's contracts dir.
 */
const fs = require('fs');
const path = require('path');
const { loadCheckProfile } = require('../../lib/check/load-profile');

function isUnpublishedName(name) {
  const base = String(name || '').split('/').pop() || '';
  return base.startsWith('_') || base.startsWith('.');
}

function loadContractsFromProfile(opts = {}) {
  let loaded;
  try {
    loaded = loadCheckProfile(opts);
  } catch (err) {
    return {
      ok: false,
      error: err.message || String(err),
      profile: null,
      contracts: [],
      contractsDir: null,
    };
  }

  const { profile, dsRoot } = loaded;
  const contractsDir = profile._resolved.contractsDir;
  if (!fs.existsSync(contractsDir)) {
    return {
      ok: false,
      error: `Contracts directory missing: ${contractsDir}`,
      profile: {
        id: profile.id,
        name: profile.name,
        dsRoot,
      },
      contracts: [],
      contractsDir,
    };
  }

  const files = fs
    .readdirSync(contractsDir)
    .filter((f) => f.endsWith('.contract.json') && f !== 'schema.json');

  const contracts = [];
  for (const file of files) {
    const full = path.join(contractsDir, file);
    let json;
    try {
      json = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch (err) {
      continue;
    }
    if (!json?.name || isUnpublishedName(json.name)) continue;
    contracts.push({
      ...json,
      _file: file,
      _path: full,
    });
  }

  contracts.sort((a, b) => String(a.name).localeCompare(String(b.name)));

  return {
    ok: true,
    error: null,
    // Keep full Check! profile (areas, preview hosts, paths) — stack-agnostic pack.
    profile: {
      ...profile,
      dsRoot,
      mode: null,
    },
    contracts,
    contractsDir,
    dsRoot,
  };
}

module.exports = {
  loadContractsFromProfile,
  isUnpublishedName,
};
