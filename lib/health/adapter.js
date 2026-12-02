/**
 * Map monitor Bridge inventories + Check! profile → health scorer input.
 */
const { fileKeyForLibrary } = require('../check/load-profile');

function healthConfig(profile) {
  const raw = profile?.health && typeof profile.health === 'object' ? profile.health : {};
  const foundationsLibraryId =
    raw.foundationsLibraryId ||
    (profile?.libraries || []).find((l) => l.role === 'publisher')?.id ||
    'foundations';
  return {
    foundationsLibraryId,
    tokensOnly: raw.tokensOnly === true,
    required: raw.required === true,
    externalKit: raw.externalKit === true,
    muteOwnershipFindings: raw.muteOwnershipFindings === true,
    muteFindingIds: Array.isArray(raw.muteFindingIds) ? raw.muteFindingIds : [],
  };
}

function foundationsFileKey(profile) {
  const cfg = healthConfig(profile);
  return fileKeyForLibrary(profile, cfg.foundationsLibraryId) || profile?.foundationsFileKey || null;
}

function pickVariablesInventory(snapshot, fileKey) {
  if (!snapshot || !fileKey) return null;
  const map = snapshot.libraryInventories || {};
  if (map[fileKey] && ((map[fileKey].variables || []).length || (map[fileKey].collections || []).length)) {
    return map[fileKey];
  }
  const inv = snapshot.variablesInventory || null;
  if (inv?.fileKey && inv.fileKey === fileKey) return inv;
  if (inv && !inv.fileKey && snapshot.activeFile?.fileKey === fileKey) return inv;
  return null;
}

function pickComponentsInventory(snapshot, fileKey) {
  if (!snapshot || !fileKey) return null;
  const map = snapshot.componentInventories || {};
  if (map[fileKey]) return map[fileKey];
  const inv = snapshot.componentsInventory || null;
  if (inv?.fileKey === fileKey) return inv;
  return null;
}

/**
 * @returns {{
 *   fileKey: string|null,
 *   fileName: string|null,
 *   variables: object[],
 *   collections: object[],
 *   components: object[],
 *   componentSets: object[],
 *   variablesAvailable: boolean,
 *   componentsAvailable: boolean,
 *   source: string,
 *   tokensOnly: boolean,
 * }}
 */
function foundationsConnected(snapshot, fileKey) {
  if (!snapshot || !fileKey) return false;
  if (snapshot.activeFile?.fileKey === fileKey) return true;
  return (snapshot.connectedFiles || []).some((f) => f.fileKey === fileKey);
}

function adaptSnapshotForHealth(profile, snapshot) {
  const cfg = healthConfig(profile);
  const fileKey = foundationsFileKey(profile);
  const varInv = pickVariablesInventory(snapshot, fileKey);
  const componentsKey =
    fileKeyForLibrary(profile, 'components') || profile?.componentsFileKey || null;
  const compInv =
    pickComponentsInventory(snapshot, componentsKey) ||
    pickComponentsInventory(snapshot, fileKey) ||
    null;

  const variables = Array.isArray(varInv?.variables) ? varInv.variables : [];
  const collections = Array.isArray(varInv?.collections) ? varInv.collections : [];
  const sets = Array.isArray(compInv?.sets) ? compInv.sets : [];
  const comps = Array.isArray(compInv?.components) ? compInv.components : [];

  const variablesAvailable =
    Boolean(varInv) &&
    !varInv.error &&
    !varInv.unsupported &&
    (variables.length > 0 || collections.length > 0);

  const componentsAvailable = Boolean(compInv) && (sets.length > 0 || comps.length > 0);
  const connected = foundationsConnected(snapshot, fileKey);

  return {
    fileKey,
    fileName:
      snapshot?.connectedFiles?.find?.((f) => f.fileKey === fileKey)?.fileName ||
      (snapshot?.activeFile?.fileKey === fileKey ? snapshot.activeFile.fileName : null) ||
      null,
    variables,
    collections,
    components: comps,
    componentSets: sets,
    variablesAvailable,
    componentsAvailable,
    foundationsConnected: connected,
    bridgeConnected: !!snapshot?.bridgeConnected,
    source: varInv?.source || (variablesAvailable ? 'bridge' : 'none'),
    tokensOnly: cfg.tokensOnly,
    required: cfg.required,
  };
}

module.exports = {
  healthConfig,
  foundationsFileKey,
  pickVariablesInventory,
  pickComponentsInventory,
  adaptSnapshotForHealth,
};
