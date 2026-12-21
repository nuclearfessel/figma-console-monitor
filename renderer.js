(() => {
  const bridgeDot = document.getElementById('bridge-dot');
  const titleDot = document.getElementById('title-dot');
  const bridgeLabel = document.getElementById('bridge-label');
  const portLabel = document.getElementById('port-label');
  const versionLabel = document.getElementById('version-label');
  const activeFileEl = document.getElementById('active-file');
  const selectionEl = document.getElementById('selection');
  const changesEl = document.getElementById('changes');
  const consoleEl = document.getElementById('console');
  const toast = document.getElementById('toast');
  const qrEl = document.getElementById('qr');
  const relayEnabledEl = document.getElementById('relay-enabled');
  const relayStatusEl = document.getElementById('relay-status');
  const relayEndpointEl = document.getElementById('relay-endpoint');
  const relayTokenEl = document.getElementById('relay-token');
  const relayApiEl = document.getElementById('relay-api');
  const systemStatusEl = document.getElementById('system-status');

  let endpoint = null;
  let es = null;
  let pollTimer = null;
  let lastRelayInfo = null;
  let lastSnapshot = null;
  let changesClearedAt = 0;
  let consoleClearedAt = 0;
  /** Open/closed only changes on user toggle — never from selection/page re-renders. */
  const accordionOpenById = new Map();
  /** Plain-text payloads for section header copy buttons (keyed at render time). */
  const sectionCopyPayloads = new Map();

  function toMillis(ts) {
    if (!ts) return 0;
    if (ts > 10_000_000_000_000) return Math.floor(ts / 1_000_000);
    if (ts > 10_000_000_000) return ts;
    return ts * 1000;
  }

  function baseUrl() {
    if (!endpoint) return null;
    return `http://${endpoint.host}:${endpoint.port}`;
  }

  function fmtTime(ts) {
    if (!ts) return '';
    return new Date(ts).toLocaleTimeString();
  }

  function showToast(msg, ms = 900) {
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), ms);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      showToast('Copied');
    } catch {
      showToast('Copy failed');
    }
  }

  function hasLiveConnectedFiles(snapshot) {
    if (!snapshot) return false;
    if (Array.isArray(snapshot.connectedFiles)) {
      return snapshot.connectedFiles.some((f) => f && f.fileKey);
    }
    return !!(snapshot.bridgeConnected && snapshot.activeFile?.fileKey);
  }

  function isBridgeLive(snapshot) {
    return !!(snapshot && snapshot.bridgeConnected && hasLiveConnectedFiles(snapshot));
  }

  function bridgeOfflineHeroHtml() {
    return (
      '<div class="empty empty-hero">Nothing connected via Desktop Bridge.' +
      '<span class="meta">Open a Figma file, run Desktop Bridge, then press refresh. There is nothing to monitor until Bridge is sharing.</span>' +
      '</div>'
    );
  }

  function noDesignSystemLibraryHeroHtml() {
    return (
      '<div class="empty empty-hero">No design system library open.' +
      '<span class="meta">Desktop Bridge is connected, but this Figma file is not a contracted Components, Foundations, or design-system library. Open one of those to fill the Monitor.</span>' +
      '</div>'
    );
  }

  function setConnectionUI(snapshot, ep) {
    if (!ep) {
      bridgeDot.className = 'dot red';
      titleDot.className = 'dot red';
      bridgeLabel.textContent = 'Not connected';
      portLabel.textContent = 'PC link —';
      versionLabel.textContent = 'Helper —';
      window.monitorApi.setBridgeState(false);
      return;
    }
    portLabel.textContent = 'PC link ready';
    if (!snapshot) {
      bridgeDot.className = 'dot yellow';
      titleDot.className = 'dot yellow';
      bridgeLabel.textContent = 'PC helper needs a refresh';
      versionLabel.textContent = 'Helper —';
      window.monitorApi.setBridgeState(false);
      return;
    }
    versionLabel.textContent = 'Helper ' + (snapshot.version || '—');
    if (snapshot.bridgeConnected) {
      bridgeDot.className = 'dot green';
      titleDot.className = 'dot green';
      bridgeLabel.textContent = 'Connected to Figma';
      window.monitorApi.setBridgeState(true);
    } else {
      bridgeDot.className = 'dot yellow';
      titleDot.className = 'dot yellow';
      bridgeLabel.textContent = 'Waiting on Figma';
      window.monitorApi.setBridgeState(false);
    }
  }

  function renderActiveFile(snapshot) {
    if (!isBridgeLive(snapshot)) {
      activeFileEl.innerHTML = bridgeOfflineHeroHtml();
      return;
    }
    const f = snapshot && snapshot.activeFile;
    if (!f) {
      activeFileEl.innerHTML = bridgeOfflineHeroHtml();
      return;
    }
    const extras = (snapshot.connectedFiles || [])
      .filter((x) => !x.isActive)
      .map((x) => escapeHtml(x.fileName))
      .join(', ');
    const pinned = snapshot.targetLocked
      ? '<div class="meta">An agent pinned this file for its tools. Click the Figma window you want — the Monitor follows you and clears the pin.</div>'
      : '';
    activeFileEl.innerHTML =
      '<div class="file-name">' + escapeHtml(f.fileName) + '</div>' +
      '<div class="meta">Page: ' + escapeHtml(f.currentPage || '—') + '</div>' +
      pinned +
      (extras ? '<div class="meta">Also open with Bridge: ' + extras + '</div>' : '');
  }

  function renderSelection(snapshot) {
    const sel = snapshot && snapshot.selection;
    if (!sel || !sel.nodes || !sel.nodes.length) {
      selectionEl.innerHTML = '<div class="empty">Nothing selected in Figma.<br/><span class="meta">Click a layer in your open file to see it here.</span></div>';
      return;
    }
    selectionEl.innerHTML = sel.nodes.map((n) => {
      const dims = (n.width != null && n.height != null)
        ? ` · ${Math.round(n.width)}×${Math.round(n.height)}`
        : '';
      return `<div class="node" data-id="${escapeAttr(n.id)}">
        <div>
          <div>${escapeHtml(n.name)}</div>
          <div class="meta">${escapeHtml(n.type)}${dims}</div>
        </div>
        <div class="id">${escapeHtml(n.id)}</div>
      </div>`;
    }).join('');
    selectionEl.querySelectorAll('.node').forEach((el) => {
      el.addEventListener('click', () => copyText(el.getAttribute('data-id')));
    });
  }

  const clearChangesBtn = document.getElementById('btn-clear-changes');
  const clearConsoleBtn = document.getElementById('btn-clear-console');

  function setClearVisible(btn, visible) {
    if (!btn) return;
    // Keep layout space so section headers don't collapse when Clear hides.
    btn.classList.toggle('is-invisible', !visible);
    btn.setAttribute('aria-hidden', visible ? 'false' : 'true');
    btn.tabIndex = visible ? 0 : -1;
  }

  function renderChanges(snapshot) {
    const items = ((snapshot && snapshot.documentChanges) || []).filter((c) => {
      if (!changesClearedAt) return true;
      const ms = toMillis(c.timestamp);
      return !ms || ms > changesClearedAt;
    });
    if (!items.length) {
      changesEl.innerHTML = '<div class="empty">No edits recorded yet.<br/><span class="meta">Change something in Figma to see it here.</span></div>';
      setClearVisible(clearChangesBtn, false);
      return;
    }
    setClearVisible(clearChangesBtn, true);
    const recent = items.slice().reverse().slice(0, 40);
    changesEl.innerHTML = recent.map((c) => {
      const parts = [];
      if (c.hasNodeChanges) parts.push('layers');
      if (c.hasStyleChanges) parts.push('look & style');
      const what = parts.length ? parts.join(' and ') : 'the design';
      const count = c.changeCount || 0;
      const ids = (c.changedNodeIds || []).slice(0, 4);
      const where = ids.length
        ? ' Where: ' + escapeHtml(ids.join(', '))
        : '';
      return `<div class="change"><span class="ts">${fmtTime(c.timestamp)}</span>Changed ${what} in Figma (${count}).${where}</div>`;
    }).join('');
  }

  function renderConsole(snapshot) {
    const items = ((snapshot && snapshot.consoleLogs) || []).filter((l) => {
      if (!consoleClearedAt) return true;
      const ms = toMillis(l.timestamp);
      return !ms || ms > consoleClearedAt;
    });
    if (!items.length) {
      consoleEl.innerHTML = '<div class="empty">No messages from Figma yet.</div>';
      setClearVisible(clearConsoleBtn, false);
      return;
    }
    setClearVisible(clearConsoleBtn, true);
    const recent = items.slice().reverse().slice(0, 50);
    consoleEl.innerHTML = recent.map((l) => {
      const level = (l.level || 'log').toLowerCase();
      return `<div class="log ${escapeAttr(level)}"><span class="ts">${fmtTime(l.timestamp)}</span>[${escapeHtml(level)}] ${escapeHtml(l.message || '')}</div>`;
    }).join('');
  }

  function clearChanges() {
    changesClearedAt = Date.now();
    renderChanges(lastSnapshot);
    showToast('Edits cleared');
  }

  function clearConsole() {
    consoleClearedAt = Date.now();
    renderConsole(lastSnapshot);
    showToast('Messages cleared');
  }

  setClearVisible(clearChangesBtn, false);
  setClearVisible(clearConsoleBtn, false);
  clearChangesBtn?.addEventListener('click', clearChanges);
  clearConsoleBtn?.addEventListener('click', clearConsole);

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[ch]);
  }
  function escapeAttr(s) {
    return escapeHtml(s).replace(/`/g, '');
  }

  function liveDriftLabel(d) {
    const area = d.area || '';
    const name = d.name || '—';
    // Untracked always includes page (— if inventory lacked it) so you can find the node in Figma.
    if (d.ruleId === 'untracked-component') {
      const page = d.page != null && String(d.page).trim() !== '' ? d.page : '—';
      return area ? `${area} / ${page} / ${name}` : `${page} / ${name}`;
    }
    if (d.page != null && String(d.page).trim() !== '') {
      return area ? `${area} / ${d.page} / ${name}` : `${d.page} / ${name}`;
    }
    return area ? `${area} / ${name}` : name;
  }

  function remChip(d) {
    const rem = d?.remediation;
    if (!rem?.actionLabel) return '';
    const tone = rem.layerA ? 'agree' : rem.path === 'figma' ? 'warn' : rem.layerB ? 'warn' : 'neutral';
    return `<span class="chip ${tone} rem-chip" title="${escapeAttr(rem.summary || '')}">${escapeHtml(rem.actionLabel)}</span>`;
  }

  function formatDriftCopy(items) {
    return (items || [])
      .map((d) => {
        const bits = [liveDriftLabel(d)];
        if (d.ruleId) bits.push(d.ruleId);
        if (Array.isArray(d.legs) && d.legs.length) bits.push(d.legs.join(' · '));
        if (d.summary) bits.push(d.summary);
        if (d.repairHint) bits.push(d.repairHint);
        if (d.remediation?.actionLabel) bits.push(d.remediation.actionLabel);
        return bits.filter(Boolean).join(' — ');
      })
      .filter(Boolean)
      .join('\n');
  }

  function formatFindingsCopy(findings) {
    return (findings || [])
      .map((f) => {
        const bits = [];
        if (f.severity) bits.push(String(f.severity).toUpperCase());
        if (f.label) bits.push(f.label);
        const detail = [f.cat, f.details].filter(Boolean).join(' · ');
        if (detail) bits.push(detail);
        return bits.join(' — ');
      })
      .filter(Boolean)
      .join('\n');
  }

  function formatCheckDriftCopy(items) {
    return (items || [])
      .map((d) => {
        const checks = (d.checks || []).map((c) => c.label).filter(Boolean).join(', ');
        return `${d.area || '—'} / ${d.name || '—'} — ${checks || 'Drift'}`;
      })
      .filter(Boolean)
      .join('\n');
  }

  // Material Symbols Outlined: content_copy (Google Fonts)
  const COPY_ICON_SVG =
    `<svg viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true">` +
      `<path d="M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Zm160-240v-480 480Z"/>` +
    `</svg>`;

  function sectionCopyButton(key) {
    if (!key || !sectionCopyPayloads.has(key)) return '';
    return (
      `<button type="button" class="btn-copy-section" data-copy-key="${escapeAttr(key)}" ` +
        `title="Copy" aria-label="Copy section">` +
        COPY_ICON_SVG +
      `</button>`
    );
  }

  function sectionTitleRow(titleText, copyKey) {
    return (
      `<div class="section-title-row">` +
        `<div class="section-title">${escapeHtml(titleText)}</div>` +
        sectionCopyButton(copyKey) +
      `</div>`
    );
  }

  function setSectionCopy(key, text) {
    const trimmed = String(text || '').trim();
    if (!key || !trimmed) {
      sectionCopyPayloads.delete(key);
      return false;
    }
    sectionCopyPayloads.set(key, trimmed);
    return true;
  }

  /** System Status collapsible — SDS-style accordion (inset stroke + rotating chevron). */
  function statusAccordion(id, titleHtml, bodyHtml, opts = {}) {
    if (!bodyHtml || !id) return '';
    // Restore prior user choice only — never auto-open/collapse on re-render.
    const open = accordionOpenById.get(id) === true;
    const copyBtn = opts.copyKey ? sectionCopyButton(opts.copyKey) : '';
    const chevron =
      `<span class="status-accordion-chevron" aria-hidden="true">` +
        `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
          `<path d="M4 6l4 4 4-4"/>` +
        `</svg>` +
      `</span>`;
    return (
      `<details class="status-accordion" data-accordion-id="${escapeAttr(id)}"${open ? ' open' : ''}>` +
        `<summary class="status-accordion-trigger">` +
          `<span class="status-accordion-label">${titleHtml}</span>` +
          copyBtn +
          chevron +
        `</summary>` +
        `<div class="status-accordion-panel">${bodyHtml}</div>` +
      `</details>`
    );
  }

  function bindStatusAccordions(root = systemStatusEl) {
    if (!root) return;
    root.querySelectorAll('details.status-accordion[data-accordion-id]').forEach((el) => {
      if (el.dataset.accordionBound === '1') return;
      el.dataset.accordionBound = '1';
      el.addEventListener('toggle', (ev) => {
        // Open and close both stick — only user gestures, never re-render side effects.
        if (!ev.isTrusted) return;
        const id = el.getAttribute('data-accordion-id');
        if (!id) return;
        accordionOpenById.set(id, el.open);
      });
    });
  }

  function bindSectionCopyButtons(root = systemStatusEl) {
    if (!root) return;
    root.querySelectorAll('button.btn-copy-section[data-copy-key]').forEach((btn) => {
      if (btn.dataset.copyBound === '1') return;
      btn.dataset.copyBound = '1';
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const key = btn.getAttribute('data-copy-key');
        const text = key ? sectionCopyPayloads.get(key) : '';
        if (!text) {
          showToast('Nothing to copy');
          return;
        }
        copyText(text);
      });
    });
  }

  function partitionHealthFindings(health) {
    if (health?.display) return health.display;
    const priority = [];
    const other = [];
    const notes = [];
    for (const c of health?.categories || []) {
      const cat = c.shortLabel || c.label || c.id || '';
      for (const f of c.findings || []) {
        if (!f || f.unavailable) continue;
        const row = { cat, ...f };
        if (f.severity === 'info' && (f.score == null || Number(f.score) >= 100)) {
          notes.push(row);
          continue;
        }
        if (f.severity === 'pass') continue;
        if (f.severity === 'fail' || f.severity === 'warning') priority.push(row);
        else other.push(row);
      }
    }
    return { priority, other, notes };
  }

  function renderInspectionStrip(inspection, gapPolicy, hints) {
    if (!inspection && !gapPolicy) return '';
    const placeholder = !inspection || inspection.placeholder === true;
    if (placeholder) {
      const gap =
        gapPolicy?.uncovered != null
          ? `<div class="meta">Pack gap policy → ${escapeHtml(String(gapPolicy.uncovered))}</div>`
          : '';
      return (
        `<div class="inspection-strip" id="last-inspection">` +
          `<span class="inspection-label">Last inspection</span>` +
          `<div class="inspection-line">No deep inspection on pack yet</div>` +
          `<div class="meta">Episodic ds-inspection — not live System Health. Fixture/placeholder only until you run a deep pass and sync into the pack.</div>` +
          gap +
        `</div>`
      );
    }
    const headline = [];
    if (inspection.overall != null) headline.push(`${inspection.overall}/100`);
    if (inspection.status) {
      headline.push(inspection.status === 'needs-work' ? 'Needs work' : inspection.status);
    }
    if (inspection.due) {
      headline.push(
        inspection.daysOverdue > 0 ? `${inspection.daysOverdue}d overdue` : 'Due'
      );
    }
    const meta = [];
    if (inspection.date) meta.push(inspection.date);
    if (!inspection.due && inspection.cadenceDays && inspection.ageDays != null) {
      meta.push(`${inspection.ageDays}/${inspection.cadenceDays}d cadence`);
    }
    if (inspection.source) meta.push(String(inspection.source));
    if (gapPolicy?.uncovered) meta.push(`gaps → ${gapPolicy.uncovered}`);
    const stations = Array.isArray(hints) && hints.length
      ? hints
      : (inspection.stations || [])
          .filter((s) => s.status === 'red' || s.status === 'yellow')
          .map((s) => ({
            label: s.label || s.id,
            status: s.status,
            score: s.score,
            actionLabel: s.actionLabel,
          }));
    const stationRows = stations
      .map((h) => {
        const bits = [h.status, h.score != null ? String(h.score) : null, h.actionLabel]
          .filter(Boolean)
          .join(' · ');
        return (
          `<li>` +
            `<div class="drift-row-head"><strong>${escapeHtml(h.label || h.id)}</strong></div>` +
            (bits ? `<div class="finding-detail">${escapeHtml(bits)}</div>` : '') +
          `</li>`
        );
      })
      .join('');
    return (
      `<div class="inspection-strip${inspection.due ? ' due' : ''}" id="last-inspection">` +
        `<span class="inspection-label">Last inspection</span>` +
        `<div class="inspection-line">${escapeHtml(headline.join(' · ') || 'Deep inspection on pack')}</div>` +
        `<div class="meta">Episodic deep pass — not live System Health${meta.length ? ` · ${escapeHtml(meta.join(' · '))}` : ''}</div>` +
        (stationRows
          ? statusAccordion(
              'inspection-stations',
              `${stations.length} station gap${stations.length === 1 ? '' : 's'}`,
              `<ul class="inspection-stations-list">${stationRows}</ul>`
            )
          : '') +
      `</div>`
    );
  }

  function renderHealthBlock(health, inspection, gapPolicy, hints) {
    const strip = renderInspectionStrip(inspection, gapPolicy, hints);
    const actions =
      `<div class="row">` +
        `<button type="button" class="btn tone-action" id="btn-refresh-health">Refresh health</button>` +
        `<button type="button" class="btn tone-action" id="btn-copy-preflight">Copy preflight</button>` +
      `</div>`;
    if (!health) {
      return (
        `<div class="health-block" id="system-health">` +
          `<div class="health-head">` +
            `<div class="section-title" style="margin:0">System Health</div>` +
            `<div class="health-status unavailable">unavailable</div>` +
          `</div>` +
          strip +
          actions +
        `</div>`
      );
    }
    const statusClass = escapeAttr(health.status || 'unavailable');
    const overall =
      health.overall == null
        ? '—'
        : `${escapeHtml(health.overall)}<span class="unit">/100</span>`;
    const gauges = (health.categories || [])
      .map((c) => {
        const score = c.unavailable ? 'n/a' : escapeHtml(c.score);
        return (
          `<li class="${c.unavailable ? 'unavailable' : ''}">` +
            `<span class="g-label">${escapeHtml(c.shortLabel || c.label || c.id)}</span>` +
            `<span class="g-score">${score}</span>` +
          `</li>`
        );
      })
      .join('');
    const { priority, other, notes } = partitionHealthFindings(health);
    const copyFindings = [...priority, ...other];
    const healthCopyKey = 'health-findings';
    const hasHealthCopy = setSectionCopy(healthCopyKey, formatFindingsCopy(copyFindings));
    const renderFinding = (f) =>
      `<li>` +
        `<span class="sev ${escapeAttr(f.severity || '')}">${escapeHtml(f.severity || '')}</span>` +
        `<div>` +
          `<div class="finding-label">${escapeHtml(f.label)}</div>` +
          `<div class="finding-detail">${escapeHtml(f.cat)}${f.details ? ` · ${escapeHtml(f.details)}` : ''}</div>` +
        `</div>` +
      `</li>`;
    const priorityHtml = priority.map(renderFinding).join('');
    const otherHtml = other.map(renderFinding).join('');
    const notesHtml = notes
      .map(
        (f) =>
          `<li>` +
            `<div class="note-title">${escapeHtml(f.label)}</div>` +
            (f.details ? `<p class="note-body">${escapeHtml(f.details)}</p>` : '') +
          `</li>`
      )
      .join('');
    const otherSummary =
      priority.length === 0 && other.length
        ? `${other.length} note${other.length === 1 ? '' : 's'}`
        : `${other.length} more finding${other.length === 1 ? '' : 's'}`;
    const waitReason =
      !health.available && Array.isArray(health.summary) && health.summary[0]
        ? health.summary[0]
        : !health.available
          ? 'Waiting on Foundations Bridge inventory.'
          : '';
    const source =
      health.fileName || health.fileKey
        ? `<div class="meta">${escapeHtml(health.fileName || health.fileKey)}${
            health.meta?.variableCount != null ? ` · ${health.meta.variableCount} vars` : ''
          }</div>`
        : '';
    return (
      `<div class="health-block" id="system-health">` +
        `<div class="health-head">` +
          `<div>` +
            `<div class="section-title" style="margin:0">System Health</div>` +
            `<div class="health-overall">${overall}</div>` +
          `</div>` +
          `<div class="health-head-actions">` +
            (hasHealthCopy ? sectionCopyButton(healthCopyKey) : '') +
            `<div class="health-status ${statusClass}">${escapeHtml(
              health.status === 'needs-work' ? 'Needs work' : health.status || 'unavailable'
            )}</div>` +
          `</div>` +
        `</div>` +
        source +
        (waitReason ? `<div class="meta">${escapeHtml(waitReason)}</div>` : '') +
        (gauges ? `<ul class="health-gauges">${gauges}</ul>` : '') +
        (priorityHtml ? `<ul class="health-findings">${priorityHtml}</ul>` : '') +
        (otherHtml
          ? statusAccordion(
              'health-other',
              escapeHtml(otherSummary),
              `<ul class="health-findings">${otherHtml}</ul>`
            )
          : '') +
        statusAccordion(
          'about-score',
          'About this score',
          `<p class="health-hint">Continuous Bridge score for the publisher / Foundations (tokens) library — not Last inspection, and not the focused file. Observe only; burn fail/warning with Check! / Console MCP in the DS.</p>` +
            (notesHtml
              ? `<div class="health-notes"><div class="health-notes-label">Profile notes</div><ul>${notesHtml}</ul></div>`
              : '')
        ) +
        strip +
        actions +
      `</div>`
    );
  }

  async function bindHealthActions() {
    document.getElementById('btn-refresh-health')?.addEventListener('click', async () => {
      const merged = await window.monitorApi.getSystemStatus(lastSnapshot || null);
      renderSystemStatus(merged);
      showToast(
        merged?.health?.available
          ? `Health ${merged.health.overall}/100`
          : 'Health unavailable — open Foundations + Bridge',
        2200
      );
    });
    document.getElementById('btn-copy-preflight')?.addEventListener('click', async () => {
      try {
        const snap = await window.monitorApi.getInspectionSnapshot(lastSnapshot || null);
        const text = JSON.stringify(snap, null, 2);
        await navigator.clipboard.writeText(text);
        showToast(
          `Preflight copied · ${snap.liveAudit?.count ?? 0} gaps · health ${snap.health?.overall ?? '—'}`,
          2400
        );
      } catch (err) {
        showToast(String(err && err.message ? err.message : err).slice(0, 120), 2800);
      }
    });
  }

  function renderDriftRow(d, opts = {}) {
    const { checkbox = '', badge = '' } = opts;
    const rem = remChip(d);
    const detailBits = [];
    if (d.ruleId) detailBits.push(d.ruleId);
    if (Array.isArray(d.legs) && d.legs.length) detailBits.push(d.legs.join(' · '));
    if (d.summary) detailBits.push(d.summary);
    if (d.repairHint) detailBits.push(d.repairHint);
    const body =
      `<div class="drift-row-head">` +
        `<strong>${escapeHtml(liveDriftLabel(d))}</strong>` +
        rem +
        badge +
      `</div>` +
      (detailBits.length
        ? statusAccordion(
            `details:${d.ruleId || ''}:${d.fileKey || ''}:${d.nodeId || d.name || ''}`,
            'Details',
            `<div class="finding-detail">${escapeHtml(detailBits.join(' · '))}</div>`
          )
        : '');
    if (checkbox) {
      return `<li class="drift-row">${checkbox}<label for="${escapeAttr(opts.forId || '')}">${body}</label></li>`;
    }
    return `<li class="drift-row manual-drift"><div>${body}</div></li>`;
  }

  function renderSystemStatusOffline() {
    if (!systemStatusEl) return;
    sectionCopyPayloads.clear();
    systemStatusEl.innerHTML = bridgeOfflineHeroHtml();
  }

  function renderSystemStatusBlank(status) {
    if (!systemStatusEl) return;
    sectionCopyPayloads.clear();
    if (!isBridgeLive(lastSnapshot)) {
      systemStatusEl.innerHTML = bridgeOfflineHeroHtml();
      return;
    }
    systemStatusEl.innerHTML = noDesignSystemLibraryHeroHtml();
  }

  function renderSystemStatus(status) {
    if (!systemStatusEl) return;
    sectionCopyPayloads.clear();
    const healthHtml = (s) =>
      renderHealthBlock(s?.health, s?.inspection, s?.gapPolicy, s?.inspectionHints);
    if (status?.blank) {
      renderSystemStatusBlank(status);
      return;
    }
    if (!status || !status.ok) {
      systemStatusEl.innerHTML =
        '<div class="status-stack">' +
          '<div class="empty">Design-system root not resolved. Set <span class="mono">DS_ROOT</span> or keep the DS repo reachable so the monitor can read contracts live.</div>' +
          (status?.health || status?.inspection ? healthHtml(status) : '') +
          '<div class="row"><button class="btn tone-action" id="btn-resync-status">Refresh live catalog</button></div>' +
        '</div>';
      document.getElementById('btn-resync-status')?.addEventListener('click', async () => {
        const next = await window.monitorApi.resyncSystemStatus();
        renderSystemStatus(next);
      });
      bindHealthActions();
      bindStatusAccordions();
      bindSectionCopyButtons();
      return;
    }
    const s = status.summary || {};
    const impl = status.implication || {};
    const checked = status.checkedAt ? new Date(status.checkedAt).toLocaleString() : '—';
    const laneEntries = Object.entries(status.lanes || {}).map(([k, v]) => {
      const val = String(v || '').toLowerCase();
      const tone = val === 'pass' ? 'agree' : val === 'fail' ? 'drift' : 'warn';
      return {
        k,
        v,
        tone,
        chip: `<span class="chip ${tone}">${escapeHtml(k)}: ${escapeHtml(v)}</span>`,
        ok: val === 'pass',
      };
    });
    const laneAttention = laneEntries.filter((l) => !l.ok).map((l) => l.chip).join('');
    const laneOk = laneEntries.filter((l) => l.ok).map((l) => l.chip).join('');
    const lanes =
      (laneAttention ? `<div class="chips">${laneAttention}</div>` : '') +
      (laneOk
        ? statusAccordion(
            'lanes-passing',
            `${laneEntries.filter((l) => l.ok).length} lanes passing`,
            `<div class="chips">${laneOk}</div>`
          )
        : '');
    const areaCards = Array.isArray(status.areas) && status.areas.length
      ? status.areas
      : Object.entries(s.byArea || {})
          .filter(([, stats]) => (stats?.total || 0) > 0)
          .map(([name, stats]) => ({
            name,
            agreeCount: stats.agreeCount || 0,
            total: stats.total || 0,
          }));
    const areas = areaCards
      .map(
        (card) =>
          `<li><span class="name">${escapeHtml(card.name)}</span><span class="count">${card.agreeCount}/${card.total}</span></li>`
      )
      .join('');
    const checkDriftItems = (s.drifts || status.drifts || []).slice(0, 8);
    const checkDriftCopyKey = 'check-drifts';
    setSectionCopy(checkDriftCopyKey, formatCheckDriftCopy(checkDriftItems));
    const drifts = checkDriftItems
      .map((d) => {
        const checks = (d.checks || []).map((c) => c.label).join(', ');
        return `<li><strong>${escapeHtml(d.area)} / ${escapeHtml(d.name)}</strong> — ${escapeHtml(checks || 'Drift')}</li>`;
      })
      .join('');
    const allLive = status.liveDrifts || [];
    // Keep full lists for Select all / Clear / Fix — do not silently drop rows.
    const untrackedItems = allLive.filter((d) => d.ruleId === 'untracked-component');
    const otherLive = allLive.filter((d) => d.ruleId !== 'untracked-component');
    const fixableLive = otherLive.filter((d) => d.fixable !== false);
    const manualLive = otherLive.filter((d) => d.fixable === false);
    const liveItems = [...otherLive, ...untrackedItems];
    systemStatusEl._untrackedDrifts = untrackedItems;
    systemStatusEl._liveDrifts = fixableLive;
    const fixableLiveHtml = fixableLive
      .map((d, i) =>
        renderDriftRow(d, {
          forId: `live-${i}`,
          checkbox:
            `<input type="checkbox" class="drift-check live-check" ` +
              `data-rule-id="${escapeAttr(d.ruleId || '')}" ` +
              `data-file-key="${escapeAttr(d.fileKey || '')}" ` +
              `data-node-id="${escapeAttr(d.nodeId || '')}" ` +
              `data-name="${escapeAttr(d.name || '')}" ` +
              `data-area="${escapeAttr(d.area || '')}" id="live-${i}">`,
        })
      )
      .join('');
    const manualLiveHtml = manualLive
      .map((d) =>
        renderDriftRow(d, {
          badge: d.figmaOnly
            ? '<span class="chip warn">Figma</span>'
            : '<span class="chip warn">Manual</span>',
        })
      )
      .join('');
    const untrackedHtml = untrackedItems
      .map((d, i) => {
        const key = escapeAttr(`${d.fileKey || ''}::${d.nodeId || d.name || i}`);
        return renderDriftRow(d, {
          forId: `untracked-${i}`,
          checkbox:
            `<input type="checkbox" class="drift-check untracked-check" data-untracked-key="${key}" ` +
              `data-file-key="${escapeAttr(d.fileKey || '')}" ` +
              `data-node-id="${escapeAttr(d.nodeId || '')}" ` +
              `data-name="${escapeAttr(d.name || '')}" id="untracked-${i}">`,
        });
      })
      .join('');
    const untrackedCopyKey = 'drifts-untracked';
    const fixableCopyKey = 'drifts-fixable';
    const manualCopyKey = 'drifts-manual';
    setSectionCopy(untrackedCopyKey, formatDriftCopy(untrackedItems));
    setSectionCopy(fixableCopyKey, formatDriftCopy(fixableLive));
    setSectionCopy(manualCopyKey, formatDriftCopy(manualLive));
    const untrackedBlock = untrackedHtml
      ? `<div class="status-section" data-section="untracked">` +
          sectionTitleRow(`Untracked · ${untrackedItems.length}`, untrackedCopyKey) +
          `<div class="row untracked-actions">` +
            `<label class="toggle"><input type="checkbox" id="untracked-select-all"> Select all</label>` +
            `<button type="button" class="btn" id="btn-clear-untracked">Clear selected</button>` +
          `</div>` +
          `<ul class="drift-list untracked-list">${untrackedHtml}</ul>` +
        `</div>`
      : '';
    const fixableBlock = fixableLiveHtml
      ? `<div class="status-section" data-section="live">` +
          sectionTitleRow(`Fixable · ${fixableLive.length}`, fixableCopyKey) +
          `<div class="row untracked-actions">` +
            `<label class="toggle"><input type="checkbox" id="live-select-all"> Select all</label>` +
            `<button type="button" class="btn primary" id="btn-fix-live">Fix selected</button>` +
          `</div>` +
          `<ul class="drift-list untracked-list">${fixableLiveHtml}</ul>` +
        `</div>`
      : '';
    const manualBlock = manualLiveHtml
      ? `<div class="status-section" data-section="manual">` +
          sectionTitleRow(`Needs Figma or sync · ${manualLive.length}`, manualCopyKey) +
          `<ul class="drift-list untracked-list">${manualLiveHtml}</ul>` +
        `</div>`
      : '';
    const attentionBlock = liveItems.length
      ? fixableBlock + manualBlock + untrackedBlock
      : `<div class="status-section"><div class="section-title">Attention</div><div class="meta">No live drift across design, code, Storybook, or docs.</div></div>`;
    let impactDetail =
      (impl.meaning ? `<div class="meaning">${escapeHtml(impl.meaning)}</div>` : '') +
      (impl.next
        ? `<div class="next"><span class="next-label">What to do</span>${escapeHtml(impl.next)}</div>`
        : '');
    if (!impactDetail && !impl.where && impl.summary) {
      impactDetail = `<div class="meaning">${escapeHtml(impl.summary)}</div>`;
    }
    const dsName = status.designSystem?.activeName || status.checkProfile || '';
    const catalogMeta = [
      dsName,
      `last Check ${checked}`,
      status.liveAudit?.count != null ? `live ${status.liveAudit.count}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    const catalogBlock =
      `<div class="status-section" data-section="catalog">` +
        `<div class="section-title">Catalog</div>` +
        `<div class="catalog-summary">` +
          `<div><strong>${s.agreeCount || 0} of ${s.total || 0}</strong> surfaces agree` +
            `${s.driftCount ? ` · ${s.driftCount} with drift` : ''}` +
            `${s.notCheckedCount ? ` · some not checked` : ''}` +
          `</div>` +
          (catalogMeta ? `<div class="meta-line">${escapeHtml(catalogMeta)}</div>` : '') +
        `</div>` +
        lanes +
        (areas
          ? statusAccordion(
              'areas',
              `Areas · ${areaCards.length}`,
              `<ul class="area-grid">${areas}</ul>`
            )
          : '') +
        (drifts
          ? statusAccordion(
              'check-drifts',
              `Check! lane drift (${checkDriftItems.length})`,
              `<ul class="drift-list">${drifts}</ul>`,
              { copyKey: checkDriftCopyKey }
            )
          : '') +
        `<div class="row"><button class="btn tone-action" id="btn-resync-status">Refresh live catalog</button></div>` +
      `</div>`;
    systemStatusEl.innerHTML =
      `<div class="status-stack">` +
        `<div class="impact ${escapeAttr(impl.level || '')}">` +
          `<div class="title">${escapeHtml(impl.title || 'System Status')}</div>` +
          (impl.where ? `<div class="where">${escapeHtml(impl.where)}</div>` : '') +
          (impactDetail
            ? statusAccordion('context', 'Context', impactDetail)
            : '') +
        `</div>` +
        healthHtml(status) +
        attentionBlock +
        catalogBlock +
      `</div>`;
    document.getElementById('btn-resync-status')?.addEventListener('click', async () => {
      const next = await window.monitorApi.resyncSystemStatus();
      if (lastSnapshot) {
        const merged = await window.monitorApi.getSystemStatus(lastSnapshot);
        renderSystemStatus(merged);
      } else {
        renderSystemStatus(next);
      }
    });
    bindHealthActions();
    bindStatusAccordions();
    bindSectionCopyButtons();
    function wireSelectAll(masterEl, itemSelector) {
      if (!masterEl) return;
      const syncMaster = () => {
        const items = [...systemStatusEl.querySelectorAll(itemSelector)];
        const checked = items.filter((el) => el.checked).length;
        masterEl.indeterminate = checked > 0 && checked < items.length;
        masterEl.checked = items.length > 0 && checked === items.length;
      };
      masterEl.addEventListener('change', () => {
        masterEl.indeterminate = false;
        const on = masterEl.checked;
        systemStatusEl.querySelectorAll(itemSelector).forEach((el) => {
          el.checked = on;
        });
      });
      systemStatusEl.querySelectorAll(itemSelector).forEach((el) => {
        el.addEventListener('change', syncMaster);
      });
    }
    wireSelectAll(document.getElementById('untracked-select-all'), 'input.untracked-check');
    wireSelectAll(document.getElementById('live-select-all'), 'input.live-check');

    document.getElementById('btn-clear-untracked')?.addEventListener('click', async () => {
      const master = document.getElementById('untracked-select-all');
      const fromDom = [...systemStatusEl.querySelectorAll('input.untracked-check:checked')].map((el) => ({
        fileKey: el.getAttribute('data-file-key') || null,
        nodeId: el.getAttribute('data-node-id') || null,
        name: el.getAttribute('data-name') || null,
      }));
      // If Select all is fully on, clear the full untracked list (not just a prior slice).
      const selected =
        master?.checked && !master.indeterminate && Array.isArray(systemStatusEl._untrackedDrifts)
          ? systemStatusEl._untrackedDrifts.map((d) => ({
              fileKey: d.fileKey || null,
              nodeId: d.nodeId || null,
              name: d.name || null,
            }))
          : fromDom;
      if (!selected.length) {
        showToast('Select untracked items to clear');
        return;
      }
      const result = await window.monitorApi.dismissUntracked(selected);
      await refreshSystemStatus(lastSnapshot);
      showToast(`Cleared ${selected.length} untracked`, 2200);
      if (!result?.ok && result?.count == null) {
        showToast('Clear failed — see main process', 2200);
      }
    });

    document.getElementById('btn-fix-live')?.addEventListener('click', async () => {
      const master = document.getElementById('live-select-all');
      const fromDom = [...systemStatusEl.querySelectorAll('input.live-check:checked')].map((el) => ({
        ruleId: el.getAttribute('data-rule-id') || null,
        fileKey: el.getAttribute('data-file-key') || null,
        nodeId: el.getAttribute('data-node-id') || null,
        name: el.getAttribute('data-name') || null,
        area: el.getAttribute('data-area') || null,
      }));
      const selected =
        master?.checked && !master.indeterminate && Array.isArray(systemStatusEl._liveDrifts)
          ? systemStatusEl._liveDrifts.map((d) => ({
              ruleId: d.ruleId || null,
              fileKey: d.fileKey || null,
              nodeId: d.nodeId || null,
              name: d.name || null,
              area: d.area || null,
            }))
          : fromDom;
      if (!selected.length) {
        showToast('Select live drifts to fix');
        return;
      }
      showToast(`Fixing ${selected.length}…`, 1200);
      const result = await window.monitorApi.fixLiveDrifts({
        drifts: selected,
        snapshot: lastSnapshot || null,
      });
      if (result?.status) renderSystemStatus(result.status);
      else await refreshSystemStatus(lastSnapshot);
      const n = result?.repaired?.length || 0;
      const m = result?.failed?.length || 0;
      if (!result) {
        showToast('Fix failed — no response from app', 3200);
        return;
      }
      if (m) {
        const why = (result.failed || [])
          .slice(0, 2)
          .map((f) => `${f.name || '—'}: ${f.reason || 'failed'}`)
          .join(' · ');
        showToast(`Repaired ${n} · could not repair ${m}${why ? ` — ${why}` : ''}`, 4200);
      } else {
        showToast(`Repaired ${n}`, 2200);
      }
    });
  }

  async function refreshSystemStatus(snapshot) {
    if (!isBridgeLive(snapshot)) {
      renderSystemStatusOffline();
      return;
    }
    try {
      const status = await window.monitorApi.getSystemStatus(snapshot || null);
      renderSystemStatus(status);
    } catch {
      renderSystemStatus(null);
    }
  }

  function applySnapshot(snapshot) {
    lastSnapshot = snapshot;
    setConnectionUI(snapshot, endpoint);
    renderActiveFile(snapshot);
    renderSelection(snapshot);
    renderChanges(snapshot);
    renderConsole(snapshot);
    refreshDesignSystemSettings();
    syncDesignSystemBridgeGate(snapshot);
    refreshSystemStatus(snapshot);
  }

  let statusBarSelectMeasureEl = null;
  let statusBarComboDocBound = false;

  function closeAllStatusBarCombos(exceptWrap = null) {
    document.querySelectorAll('#statusbar .sb-combo.is-open').forEach((wrap) => {
      if (exceptWrap && wrap === exceptWrap) return;
      wrap.classList.remove('is-open');
      const menu = wrap.querySelector('.sb-combo-menu');
      const trigger = wrap.querySelector('.sb-combo-trigger');
      if (menu) menu.hidden = true;
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
    });
  }

  function ensureStatusBarCombo(selectEl) {
    if (!selectEl) return null;
    let wrap = selectEl.closest('.sb-combo');
    if (wrap?.querySelector('.sb-combo-trigger')) return wrap;

    wrap = document.createElement('div');
    wrap.className = 'sb-combo';
    selectEl.parentNode.insertBefore(wrap, selectEl);
    wrap.appendChild(selectEl);

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'sb-combo-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    const aria = selectEl.getAttribute('aria-label');
    if (aria) trigger.setAttribute('aria-label', aria);
    if (selectEl.title) trigger.title = selectEl.title;

    const menu = document.createElement('ul');
    menu.className = 'sb-combo-menu';
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;

    wrap.appendChild(trigger);
    wrap.appendChild(menu);

    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      if (trigger.disabled) return;
      const opening = menu.hidden;
      closeAllStatusBarCombos(opening ? wrap : null);
      if (!opening) return;
      wrap.classList.add('is-open');
      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      menu.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
    });

    menu.addEventListener('click', (e) => {
      const btn = e.target.closest('.sb-combo-option');
      if (!btn || btn.disabled) return;
      const value = btn.dataset.value;
      if (selectEl.value !== value) {
        selectEl.value = value;
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      closeAllStatusBarCombos();
      trigger.focus();
    });

    if (!statusBarComboDocBound) {
      statusBarComboDocBound = true;
      document.addEventListener('pointerdown', (e) => {
        if (e.target.closest?.('#statusbar .sb-combo')) return;
        closeAllStatusBarCombos();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAllStatusBarCombos();
      });
    }

    return wrap;
  }

  /** Sync custom combo UI + pin width; open menu uses equal L/R inset. */
  function pinStatusBarSelectWidth(selectEl) {
    if (!selectEl) return;
    const wrap = ensureStatusBarCombo(selectEl);
    if (!wrap) return;
    const trigger = wrap.querySelector('.sb-combo-trigger');
    const menu = wrap.querySelector('.sb-combo-menu');
    if (!trigger || !menu) return;

    trigger.disabled = !!selectEl.disabled;
    const selected = selectEl.selectedOptions?.[0];
    trigger.textContent = selected?.textContent || '—';

    menu.innerHTML = '';
    for (const opt of selectEl.options) {
      const li = document.createElement('li');
      li.setAttribute('role', 'presentation');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sb-combo-option';
      btn.dataset.value = opt.value;
      btn.textContent = opt.textContent;
      btn.disabled = !!opt.disabled;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', opt.selected ? 'true' : 'false');
      if (opt.title) btn.title = opt.title;
      li.appendChild(btn);
      menu.appendChild(li);
    }

    if (!statusBarSelectMeasureEl) {
      statusBarSelectMeasureEl = document.createElement('span');
      // Must stay displayable — `hidden`/`display:none` makes offsetWidth 0.
      statusBarSelectMeasureEl.setAttribute('aria-hidden', 'true');
      statusBarSelectMeasureEl.style.position = 'absolute';
      statusBarSelectMeasureEl.style.left = '-9999px';
      statusBarSelectMeasureEl.style.top = '0';
      statusBarSelectMeasureEl.style.visibility = 'hidden';
      statusBarSelectMeasureEl.style.pointerEvents = 'none';
      statusBarSelectMeasureEl.style.whiteSpace = 'nowrap';
      document.body.appendChild(statusBarSelectMeasureEl);
    }
    const statusbar = document.getElementById('statusbar');
    const sbCs = statusbar ? getComputedStyle(statusbar) : null;
    const cs = window.getComputedStyle(trigger);
    statusBarSelectMeasureEl.style.font = cs.font;
    let textW = 0;
    for (const opt of selectEl.options) {
      statusBarSelectMeasureEl.textContent = opt.textContent || '';
      textW = Math.max(textW, statusBarSelectMeasureEl.offsetWidth);
    }
    const inset = parseFloat(sbCs?.getPropertyValue('--sb-select-inset')) || 10;
    const caret = parseFloat(sbCs?.getPropertyValue('--sb-caret-size')) || 12;
    const pad = inset + inset + caret + 4;
    const minW = parseFloat(cs.minWidth) || 0;
    const widthPx = `${Math.max(minW, Math.ceil(textW + pad))}px`;
    trigger.style.width = widthPx;
    menu.style.minWidth = widthPx;
  }

  function stopStreams() {
    if (es) { try { es.close(); } catch {} es = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  async function startForEndpoint(next) {
    stopStreams();
    endpoint = next;
    if (!endpoint || !endpoint.port) {
      applySnapshot(null);
      setConnectionUI(null, null);
      return;
    }
    const root = baseUrl();
    try {
      es = new EventSource(`${root}/monitor/stream`);
      es.onmessage = (ev) => {
        try { applySnapshot(JSON.parse(ev.data)); } catch {}
      };
      es.onerror = () => {
        if (es) { try { es.close(); } catch {} es = null; }
        startPolling();
      };
      return;
    } catch {
      startPolling();
    }
  }

  function startPolling() {
    if (pollTimer) return;
    const tick = async () => {
      if (!endpoint) return;
      try {
        const res = await fetch(`${baseUrl()}/monitor`);
        if (!res.ok) throw new Error('bad status');
        applySnapshot(await res.json());
      } catch {
        applySnapshot(null);
        setConnectionUI(null, endpoint);
      }
    };
    tick();
    pollTimer = setInterval(tick, 1000);
  }

  function renderRelay(info) {
    lastRelayInfo = info;
    relayEnabledEl.checked = !!info.enabled || (!!info.listening && info.enabled !== false);
    // Prefer explicit enabled flag from backend
    if (typeof info.enabled === 'boolean') relayEnabledEl.checked = info.enabled || info.listening;
    // Actually use listening+settings: checkbox reflects desired enabled from info.enabled
    if ('enabled' in info) {
      // info.enabled is listening && relayEnabled - for checkbox use listening OR we need desired state
    }
    if (info.enabled === false) {
      relayStatusEl.textContent = 'Phone sharing is off. Turn it on so your phone can follow along.';
    } else if (info.listening) {
      relayStatusEl.textContent = 'Ready for your phone on this Wi‑Fi.';
    } else if (info.listenError === 'EADDRINUSE') {
      relayStatusEl.textContent =
        'Port ' + (info.port || 9323) + ' is already in use — another monitor window is likely open. Close the extra one and use that QR, or quit all monitors and reopen one.';
    } else {
      relayStatusEl.textContent = 'Phone sharing could not start. Try turning it off and on again.';
    }
    if (!info.qrDataUrl) {
      qrEl.removeAttribute('src');
      qrEl.alt = 'QR unavailable — turn on phone sharing and connect to Wi‑Fi';
    }
    relayEndpointEl.textContent = info.lanIp
      ? `Phone should use: ${info.lanIp}  ·  port ${info.port}`
      : 'No Wi‑Fi address found on this PC. Connect to Wi‑Fi, then refresh.';
    relayTokenEl.textContent = 'Access code: ' + (info.token || '—');
    relayApiEl.textContent = 'Phone app fit: version ' + (info.monitorApiVersion ?? '—') + ' (keep PC and phone updated together)';
    if (info.qrDataUrl) qrEl.src = info.qrDataUrl;
  }

  document.getElementById('btn-hide').addEventListener('click', () => window.monitorApi.minimize());
  document.getElementById('btn-quit').addEventListener('click', () => window.monitorApi.quit());
  document.getElementById('btn-refresh').addEventListener('click', async () => {
    const ep = await window.monitorApi.discover();
    startForEndpoint(ep);
  });
  document.getElementById('btn-copy-token').addEventListener('click', () => {
    if (lastRelayInfo?.token) copyText(lastRelayInfo.token);
    else showToast('No access code');
  });
  document.getElementById('btn-copy-pair').addEventListener('click', () => {
    if (lastRelayInfo?.pairUrl) copyText(lastRelayInfo.pairUrl);
    else showToast('No pair URL');
  });
  document.getElementById('btn-rotate-token').addEventListener('click', async () => {
    const info = await window.monitorApi.rotateToken();
    renderRelay({ ...info, qrDataUrl: (await window.monitorApi.getRelayInfo()).qrDataUrl });
  });
  relayEnabledEl.addEventListener('change', async () => {
    const info = await window.monitorApi.setRelayEnabled(relayEnabledEl.checked);
    const full = await window.monitorApi.getRelayInfo();
    renderRelay(full);
  });

  window.monitorApi.onEndpoint((ep) => startForEndpoint(ep));
  window.monitorApi.onRelayInfo((info) => renderRelay(info));

  function updateLayoutMode() {
    // Wide/maximized → horizontal dashboard. Narrow → single page scroll.
    const wide = window.innerWidth >= 960;
    document.body.classList.toggle('layout-wide', wide);
    if (document.body.classList.contains('settings-open')) syncSettingsEndGap();
  }
  window.addEventListener('resize', updateLayoutMode);
  updateLayoutMode();

  // Legacy storage key — not a product-scope claim.
  const THEME_KEY = 'simple-ds.monitor.theme';
  const themeSegmented = document.getElementById('theme-segmented');
  const themeThumb = document.getElementById('theme-segmented-thumb');
  const themeLightBtn = document.getElementById('btn-theme-light');
  const themeSystemBtn = document.getElementById('btn-theme-system');
  const themeDarkBtn = document.getElementById('btn-theme-dark');
  const settingsScrim = document.getElementById('settings-scrim');
  const settingsDrawer = document.getElementById('settings-drawer');
  const systemDarkMq = window.matchMedia('(prefers-color-scheme: dark)');
  let themeThumbReady = false;

  function normalizeThemePref(theme) {
    if (theme === 'sds-dark' || theme === 'sds-light' || theme === 'sds-system') return theme;
    return 'sds-system';
  }

  function resolveTheme(pref) {
    const p = normalizeThemePref(pref);
    if (p === 'sds-dark') return 'sds-dark';
    if (p === 'sds-light') return 'sds-light';
    return systemDarkMq.matches ? 'sds-dark' : 'sds-light';
  }

  function readThemePref() {
    try {
      const t = localStorage.getItem(THEME_KEY);
      if (t === 'sds-dark' || t === 'sds-light' || t === 'sds-system') return t;
    } catch {}
    return normalizeThemePref(document.documentElement.getAttribute('data-theme-pref'));
  }

  function syncThemeThumb(animate) {
    if (!themeSegmented || !themeThumb) return;
    const active = themeSegmented.querySelector('button.is-active');
    if (!active) return;
    const trackPad = 2;
    const left = active.offsetLeft - trackPad;
    const width = active.offsetWidth;
    if (!animate || !themeThumbReady) {
      themeSegmented.classList.add('no-thumb-anim');
    } else {
      themeSegmented.classList.remove('no-thumb-anim');
    }
    themeThumb.style.width = `${width}px`;
    themeThumb.style.transform = `translateX(${left}px)`;
    if (!themeThumbReady) {
      requestAnimationFrame(() => {
        themeSegmented.classList.remove('no-thumb-anim');
        themeThumbReady = true;
      });
    }
  }

  function applyThemePref(theme, opts = {}) {
    const pref = normalizeThemePref(theme);
    const resolved = resolveTheme(pref);
    document.documentElement.setAttribute('data-theme-pref', pref);
    document.documentElement.setAttribute('data-theme', resolved);
    try { localStorage.setItem(THEME_KEY, pref); } catch {}
    const buttons = [
      [themeLightBtn, 'sds-light'],
      [themeDarkBtn, 'sds-dark'],
      [themeSystemBtn, 'sds-system'],
    ];
    for (const [btn, value] of buttons) {
      const on = pref === value;
      btn?.classList.toggle('is-active', on);
      btn?.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    requestAnimationFrame(() => syncThemeThumb(opts.animate !== false));
    window.monitorApi.setTheme(pref).catch(() => {});
  }

  async function refreshAboutSettings() {
    const nameEl = document.getElementById('about-name');
    const versionEl = document.getElementById('about-version');
    const blurbEl = document.getElementById('about-blurb');
    try {
      const about = await window.monitorApi.getAbout?.();
      if (!about) return;
      if (nameEl && about.name) nameEl.textContent = about.name;
      if (versionEl) versionEl.textContent = `Version ${about.version || '—'}`;
      if (blurbEl && about.description) blurbEl.textContent = about.description;
    } catch {
      // ignore
    }
  }

  const alwaysOnTopEl = document.getElementById('always-on-top');
  const windowBehaviorBlock = document.getElementById('window-behavior-block');

  async function refreshAlwaysOnTopSetting() {
    if (!alwaysOnTopEl || typeof window.monitorApi.getAlwaysOnTop !== 'function') {
      if (windowBehaviorBlock) windowBehaviorBlock.hidden = true;
      return;
    }
    try {
      const enabled = await window.monitorApi.getAlwaysOnTop();
      syncAlwaysOnTopSwitchUi(enabled);
      if (windowBehaviorBlock) windowBehaviorBlock.hidden = false;
    } catch {
      if (windowBehaviorBlock) windowBehaviorBlock.hidden = true;
    }
  }

  function syncAlwaysOnTopSwitchUi(enabled) {
    if (!alwaysOnTopEl) return;
    alwaysOnTopEl.checked = !!enabled;
    alwaysOnTopEl.setAttribute('aria-checked', enabled ? 'true' : 'false');
  }

  alwaysOnTopEl?.addEventListener('change', async () => {
    const previous = !alwaysOnTopEl.checked;
    try {
      const enabled = await window.monitorApi.setAlwaysOnTop(alwaysOnTopEl.checked);
      syncAlwaysOnTopSwitchUi(enabled);
    } catch (err) {
      syncAlwaysOnTopSwitchUi(previous);
      showToast(String(err?.message || err));
    }
  });

  function syncSettingsEndGap() {
    const body = settingsDrawer?.querySelector('.drawer-body');
    if (!body) return;
    const bar = document.getElementById('statusbar');
    const barH = bar ? Math.ceil(bar.getBoundingClientRect().height) : 0;
    // 24px clear space between About bottom and the status bar’s top edge
    body.style.setProperty('--settings-end-gap', `${barH + 24}px`);
  }

  function openSettings() {
    document.body.classList.add('settings-open');
    if (settingsScrim) settingsScrim.hidden = false;
    settingsDrawer?.setAttribute('aria-hidden', 'false');
    syncSettingsEndGap();
    requestAnimationFrame(() => {
      syncSettingsEndGap();
      syncThemeThumb(false);
    });
  }

  function closeSettings() {
    document.body.classList.remove('settings-open');
    settingsDrawer?.setAttribute('aria-hidden', 'true');
    if (settingsScrim) {
      const hide = () => { settingsScrim.hidden = true; };
      settingsScrim.addEventListener('transitionend', hide, { once: true });
      setTimeout(hide, 250);
    }
  }

  const dsAutoEl = document.getElementById('ds-auto');
  const dsSelectEl = document.getElementById('ds-profile-select');
  const dsMetaEl = document.getElementById('ds-profile-meta');
  const dsMetaLayoutMq = window.matchMedia('(min-width: 560px)');
  let lastDesignSystemInfo = null;

  function formatDsProfileMeta(info, wideLayout) {
    if (!info?.activeProfileId) {
      return 'No design system library open';
    }
    const name = info.activeName || info.activeProfileId || '—';
    const auto = info.mode !== 'locked';
    if (wideLayout) {
      return auto ? `Following ${name}` : `Locked · ${name}`;
    }
    return auto ? `Following ${name}` : `Locked ${name}`;
  }

  function syncDsProfileMetaLine() {
    if (!dsMetaEl) return;
    if (!isBridgeLive(lastSnapshot)) {
      dsMetaEl.textContent = 'Nothing connected';
      dsMetaEl.title = 'Run Desktop Bridge in Figma before choosing a system.';
      return;
    }
    if (!lastDesignSystemInfo) return;
    const wide = dsMetaLayoutMq.matches;
    dsMetaEl.textContent = formatDsProfileMeta(lastDesignSystemInfo, wide);
    if (!lastDesignSystemInfo.activeProfileId) {
      dsMetaEl.title =
        'Open a contracted Components, Foundations, or design-system library with Desktop Bridge.';
      return;
    }
    dsMetaEl.title = lastDesignSystemInfo.mode !== 'locked'
      ? 'Auto follows the open library. Pick a system to lock.'
      : 'Locked until you turn Auto back on.';
  }

  function syncDesignSystemBridgeGate(snapshot) {
    const live = isBridgeLive(snapshot);
    const profiles = lastDesignSystemInfo?.profiles || [];
    if (dsAutoEl) dsAutoEl.disabled = !live;
    if (dsSelectEl) {
      dsSelectEl.disabled = !live || profiles.length === 0;
      const wrap = ensureStatusBarCombo(dsSelectEl);
      const trigger = wrap?.querySelector('.sb-combo-trigger');
      if (trigger) {
        trigger.disabled = dsSelectEl.disabled;
        if (!live) closeAllStatusBarCombos();
      }
      pinStatusBarSelectWidth(dsSelectEl);
    }
    syncDsProfileMetaLine();
  }

  dsMetaLayoutMq.addEventListener('change', syncDsProfileMetaLine);

  function renderDesignSystemSettings(info) {
    if (!info || !dsSelectEl) return;
    lastDesignSystemInfo = info;
    const profiles = info.profiles || [];
    if (!profiles.length) {
      dsSelectEl.innerHTML =
        '<option value="" selected disabled>No library open</option>';
    } else {
      dsSelectEl.innerHTML = profiles
        .map((p) => {
          const label = p.observed ? `${p.name} (from Figma)` : p.name;
          return `<option value="${escapeAttr(p.id)}"${p.id === info.activeProfileId ? ' selected' : ''}>${escapeHtml(label)}</option>`;
        })
        .join('');
    }
    const auto = info.mode !== 'locked';
    if (dsAutoEl) dsAutoEl.checked = auto;
    syncDesignSystemBridgeGate(lastSnapshot);
  }

  async function refreshDesignSystemSettings() {
    try {
      const info = await window.monitorApi.getDesignSystem(lastSnapshot);
      renderDesignSystemSettings(info);
    } catch {
      // ignore
    }
  }

  dsAutoEl?.addEventListener('change', async () => {
    const previous = !dsAutoEl.checked;
    try {
      if (dsAutoEl.checked) {
        const info = await window.monitorApi.setDesignSystem({ mode: 'auto' });
        renderDesignSystemSettings(info);
      } else {
        const profileId = dsSelectEl?.value;
        if (!profileId) {
          if (dsAutoEl) dsAutoEl.checked = true;
          showToast('Open a design-system library before locking');
          return;
        }
        const info = await window.monitorApi.setDesignSystem({
          mode: 'locked',
          profileId,
        });
        renderDesignSystemSettings(info);
      }
      await refreshSystemStatus(lastSnapshot);
    } catch (err) {
      // Revert the checkbox so UI matches the failed write (common on older asar builds).
      if (dsAutoEl) dsAutoEl.checked = previous;
      showToast(String(err.message || err));
    }
  });

  dsSelectEl?.addEventListener('change', async () => {
    try {
      const profileId = dsSelectEl.value;
      if (!profileId) return;
      const info = await window.monitorApi.setDesignSystem({
        mode: 'locked',
        profileId,
      });
      renderDesignSystemSettings(info);
      await refreshSystemStatus(lastSnapshot);
      showToast(`Active system · ${info.activeName || info.activeProfileId}`, 1800);
    } catch (err) {
      showToast(String(err.message || err));
      await refreshDesignSystemSettings();
    }
  });

  window.monitorApi.onDesignSystemChanged?.(async (info) => {
    renderDesignSystemSettings(info);
    await refreshSystemStatus(lastSnapshot);
  });

  document.getElementById('btn-settings')?.addEventListener('click', () => {
    openSettings();
    refreshAboutSettings();
    refreshAlwaysOnTopSetting();
  });
  refreshAlwaysOnTopSetting();
  document.getElementById('btn-settings-close')?.addEventListener('click', closeSettings);
  settingsScrim?.addEventListener('click', closeSettings);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('settings-open')) closeSettings();
  });

  themeLightBtn?.addEventListener('click', () => applyThemePref('sds-light'));
  themeSystemBtn?.addEventListener('click', () => applyThemePref('sds-system'));
  themeDarkBtn?.addEventListener('click', () => applyThemePref('sds-dark'));

  const onSystemThemeChange = () => {
    if (readThemePref() === 'sds-system') applyThemePref('sds-system');
  };
  if (typeof systemDarkMq.addEventListener === 'function') {
    systemDarkMq.addEventListener('change', onSystemThemeChange);
  } else if (typeof systemDarkMq.addListener === 'function') {
    systemDarkMq.addListener(onSystemThemeChange);
  }

  (async () => {
    let theme = readThemePref();
    try {
      const fromMain = await window.monitorApi.getTheme();
      if (fromMain === 'sds-dark' || fromMain === 'sds-light' || fromMain === 'sds-system') {
        theme = fromMain;
      }
    } catch {}
    applyThemePref(theme, { animate: false });
    window.addEventListener('resize', () => syncThemeThumb(false));

    const ep = await window.monitorApi.getEndpoint();
    startForEndpoint(ep);
    renderRelay(await window.monitorApi.getRelayInfo());
    await refreshDesignSystemSettings();
    refreshSystemStatus(null);
  })();
})();

