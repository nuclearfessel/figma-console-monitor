const fs = require('fs');
const path = require('path');

function settingsPath(userDataPath) {
  return path.join(userDataPath, 'a2ui-companion-settings.json');
}

function normalizeThemePref(theme) {
  if (theme === 'sds-dark' || theme === 'sds-light' || theme === 'sds-system') return theme;
  return 'sds-system';
}

function defaultSettings() {
  return {
    provider: process.env.COMPANION_LLM_PROVIDER || 'openai',
    model: process.env.COMPANION_LLM_MODEL || '',
    baseUrl: process.env.COMPANION_LLM_BASE_URL || '',
    apiKey: process.env.COMPANION_LLM_API_KEY || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || '',
    theme: 'sds-system',
  };
}

function readSettings(userDataPath) {
  const defaults = defaultSettings();
  try {
    const p = settingsPath(userDataPath);
    if (!fs.existsSync(p)) return defaults;
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    return {
      provider: j.provider || defaults.provider,
      model: j.model || defaults.model,
      baseUrl: j.baseUrl || defaults.baseUrl,
      apiKey: j.apiKey || defaults.apiKey,
      theme: normalizeThemePref(j.theme || defaults.theme),
    };
  } catch {
    return defaults;
  }
}

function writeSettings(userDataPath, partial) {
  const next = { ...readSettings(userDataPath), ...partial };
  if (partial && Object.prototype.hasOwnProperty.call(partial, 'theme')) {
    next.theme = normalizeThemePref(partial.theme);
  }
  fs.writeFileSync(settingsPath(userDataPath), JSON.stringify(next, null, 2), 'utf8');
  return {
    provider: next.provider,
    model: next.model,
    baseUrl: next.baseUrl,
    theme: normalizeThemePref(next.theme),
    hasApiKey: Boolean(next.apiKey && String(next.apiKey).trim()),
  };
}

function publicSettings(userDataPath) {
  const s = readSettings(userDataPath);
  return {
    provider: s.provider,
    model: s.model,
    baseUrl: s.baseUrl,
    theme: normalizeThemePref(s.theme),
    hasApiKey: Boolean(s.apiKey && String(s.apiKey).trim()),
  };
}

module.exports = { readSettings, writeSettings, publicSettings, settingsPath };
