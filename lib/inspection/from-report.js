/**
 * Load Brad-style inspection artifacts into a monitor-summary shape.
 * Prefers machine JSON; falls back to light markdown parsing.
 */
const fs = require('fs');
const path = require('path');

const STATION_IDS = [
  { id: '01-coverage', label: 'Coverage gaps', re: /coverage/i },
  { id: '02-best-practices', label: 'Best practices', re: /best\s*practices/i },
  { id: '03-accessibility', label: 'Accessibility', re: /accessibility/i },
  { id: '04-shared-language', label: 'Shared language', re: /shared\s*language/i },
  { id: '05-testing', label: 'Testing / validation', re: /testing|validation/i },
  { id: '06-orchestration', label: 'Orchestration', re: /orchestration/i },
  { id: '07-governance', label: 'Governance / VCS', re: /governance|version\s*control/i },
  { id: '08-feedback', label: 'Feedback / adoption', re: /feedback|adoption/i },
  { id: '09-machine-docs', label: 'Machine-readable docs', re: /machine[- ]readable|docs/i },
  { id: '10-agent-access', label: 'Agent access', re: /agent\s*access/i },
];

function readJsonSafe(file) {
  try {
    if (!file || !fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function listNewest(dir, predicate) {
  if (!dir || !fs.existsSync(dir)) return null;
  let entries;
  try {
    entries = fs.readdirSync(dir).filter(predicate);
  } catch {
    return null;
  }
  if (!entries.length) return null;
  entries.sort((a, b) => {
    const ta = fs.statSync(path.join(dir, a)).mtimeMs;
    const tb = fs.statSync(path.join(dir, b)).mtimeMs;
    return tb - ta;
  });
  return path.join(dir, entries[0]);
}

function parseMarkdownReport(text, reportPath) {
  if (!text || typeof text !== 'string') return null;
  const overallMatch = text.match(/\b(?:overall|score|total)\b[^\d]{0,40}(\d{1,3})\s*\/\s*100/i)
    || text.match(/\b(\d{1,3})\s*\/\s*100\b/);
  const overall = overallMatch ? Number(overallMatch[1]) : null;

  const dateMatch =
    text.match(/\b(20\d{2}-\d{2}-\d{2})\b/) ||
    (reportPath && path.basename(reportPath).match(/(20\d{2}-\d{2}-\d{2})/));
  const date = dateMatch ? dateMatch[1] : null;

  const stations = [];
  const stationBlock =
    /station\s*(\d{1,2})\s*[:.\-–—]?\s*([^\n]{0,120})/gi;
  let m;
  while ((m = stationBlock.exec(text)) !== null) {
    const num = Number(m[1]);
    const meta = STATION_IDS[num - 1];
    if (!meta) continue;
    const rest = m[2] || '';
    const statusHit = rest.match(/\b(red|yellow|green|n\/i|ni|not\s*inspected)\b/i);
    let status = (statusHit?.[1] || '').toLowerCase().replace(/\s+/g, '');
    if (status === 'ni' || status === 'notinspected') status = 'n/i';
    const scoreHit = rest.match(/\bscore\b[^\d]{0,8}(\d{1,2})\b/i) || rest.match(/\|\s*(\d{1,2})\s*\|/);
    const score = scoreHit ? Number(scoreHit[1]) : null;
    stations.push({
      id: meta.id,
      label: meta.label,
      score: Number.isFinite(score) ? score : null,
      status: status || undefined,
    });
  }

  // Light table rows: | 01 | Coverage | 6 | yellow |
  if (!stations.length) {
    for (const meta of STATION_IDS) {
      const row = new RegExp(
        String.raw`\|\s*(?:station\s*)?${meta.id.slice(0, 2)}\b[^|\n]*\|\s*([^|\n]+)\|\s*(\d{1,2}|n\/i|N\/I)?\s*\|\s*(red|yellow|green|n\/i)?`,
        'i'
      );
      const hit = text.match(row);
      if (!hit) continue;
      const scoreRaw = hit[2];
      const score =
        scoreRaw && /^\d+$/.test(scoreRaw) ? Number(scoreRaw) : null;
      stations.push({
        id: meta.id,
        label: meta.label,
        score,
        status: hit[3] ? hit[3].toLowerCase() : undefined,
      });
    }
  }

  if (overall == null && !stations.length && !date) return null;
  return {
    date,
    overall: Number.isFinite(overall) ? overall : null,
    stations,
    reportPath: reportPath || null,
    source: 'report',
  };
}

/**
 * Resolve inspection summary from a design-system root.
 * @param {string} dsRoot
 * @param {{ summaryRel?: string, reportsRel?: string, workOrdersRel?: string }} [paths]
 */
function loadInspectionFromDsRoot(dsRoot, paths = {}) {
  if (!dsRoot || !fs.existsSync(dsRoot)) return { inspection: null, gapPolicy: null };
  const summaryRel = paths.summaryRel || 'ds-inspection/monitor-summary.json';
  const reportsRel = paths.reportsRel || 'ds-inspection/reports';
  const workOrdersRel = paths.workOrdersRel || 'ds-inspection/work-orders';

  const summaryPath = path.join(dsRoot, summaryRel);
  const summary = readJsonSafe(summaryPath);
  if (summary) {
    const nested = summary.inspection && typeof summary.inspection === 'object' ? summary.inspection : null;
    const inspection = nested
      ? {
          ...nested,
          source: nested.source || 'summary',
          reportPath: nested.reportPath || summary.reportPath || null,
          workOrderPath: nested.workOrderPath || summary.workOrderPath || null,
        }
      : {
          date: summary.date,
          overall: summary.overall,
          status: summary.status,
          stations: summary.stations,
          workOrderPath: summary.workOrderPath || null,
          reportPath: summary.reportPath || null,
          source: summary.source || 'summary',
          cadenceDays: summary.cadenceDays,
        };
    return {
      inspection,
      gapPolicy: summary.gapPolicy || null,
      summaryPath,
    };
  }

  const reportPath = listNewest(
    path.join(dsRoot, reportsRel),
    (name) => /\.md$/i.test(name) && !name.startsWith('.')
  );
  const workOrderPath = listNewest(
    path.join(dsRoot, workOrdersRel),
    (name) => /\.md$/i.test(name) && !name.startsWith('.')
  );

  let inspection = null;
  if (reportPath) {
    try {
      const text = fs.readFileSync(reportPath, 'utf8');
      inspection = parseMarkdownReport(text, path.relative(dsRoot, reportPath).replace(/\\/g, '/'));
    } catch {
      inspection = null;
    }
  }
  if (inspection && workOrderPath) {
    inspection.workOrderPath = path.relative(dsRoot, workOrderPath).replace(/\\/g, '/');
  }

  return { inspection, gapPolicy: null, reportPath, workOrderPath };
}

module.exports = {
  STATION_IDS,
  loadInspectionFromDsRoot,
  parseMarkdownReport,
};
