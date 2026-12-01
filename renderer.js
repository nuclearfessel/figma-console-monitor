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
    const f = snapshot && snapshot.activeFile;
    if (!f) {
      activeFileEl.innerHTML = '<div class="empty">No Figma file is sharing yet.<br/><span class="meta">Open a file in Figma and run Desktop Bridge, then press refresh.</span></div>';
      return;
    }
    const extras = (snapshot.connectedFiles || [])
      .filter((x) => !x.isActive)
      .map((x) => escapeHtml(x.fileName))
      .join(', ');
    const waiting = snapshot.bridgeConnected
      ? ''
      : '<div class="meta">Change: Figma stopped sharing. Where: this PC. Do this: in Figma, run Plugins → Development → Figma Desktop Bridge.</div>';
    activeFileEl.innerHTML =
      '<div class="file-name">' + escapeHtml(f.fileName) + '</div>' +
      '<div class="meta">Page: ' + escapeHtml(f.currentPage || '—') + '</div>' +
      waiting +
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
    btn.hidden = !visible;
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

  function renderInspectionStrip(inspection, gapPolicy) {
    if (!inspection && !gapPolicy) return '';
    const bits = [];
    if (inspection?.date) bits.push(inspection.date);
    if (inspection?.overall != null) bits.push(`${inspection.overall}/100`);
    if (inspection?.status) {
      bits.push(inspection.status === 'needs-work' ? 'needs work' : inspection.status);
    }
    if (inspection?.due) {
      const overdue =
        inspection.daysOverdue != null && inspection.daysOverdue > 0
          ? `${inspection.daysOverdue}d overdue`
          : 'inspection due';
      bits.push(overdue);
    } else if (inspection?.cadenceDays && inspection?.ageDays != null) {
      bits.push(`${inspection.ageDays}d / ${inspection.cadenceDays}d cadence`);
    }
    if (gapPolicy?.uncovered) bits.push(`gaps → ${gapPolicy.uncovered}`);
    const stationBits = (inspection?.stations || [])
      .filter((s) => s.status === 'red' || s.status === 'yellow')
      .slice(0, 4)
      .map((s) => s.label || s.id)
      .join(', ');
    return (
      `<div class="inspection-strip${inspection?.due ? ' due' : ''}" id="last-inspection">` +
        `<div class="inspection-label">Last inspection</div>` +
        `<div class="inspection-line">${escapeHtml(bits.join(' · ') || 'No deep inspection on pack yet')}</div>` +
        (stationBits
          ? `<div class="inspection-stations">Watch: ${escapeHtml(stationBits)}</div>`
          : '') +
        `<div class="health-hint">Continuous: Monitor Health. Burn: Check!. Deep pass: Brad ds-inspection (~quarterly) — then <span class="mono">npm run sync-inspection</span>.</div>` +
      `</div>`
    );
  }

  function renderHealthBlock(health, inspection, gapPolicy) {
    if (!health) {
      return (
        `<div class="health-block">` +
          `<div class="section-title">System Health</div>` +
          `<div class="health-hint">No health report yet.</div>` +
          renderInspectionStrip(inspection, gapPolicy) +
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
    const findings = [];
    for (const c of health.categories || []) {
      for (const f of c.findings || []) {
        if (f.unavailable) continue;
        if (f.severity === 'pass' && !f.details) continue;
        findings.push({ cat: c.shortLabel || c.label, ...f });
      }
    }
    const findingHtml = findings
      .slice(0, 8)
      .map(
        (f) =>
          `<li>` +
            `<span class="sev ${escapeAttr(f.severity || '')}">${escapeHtml(f.severity || '')}</span>` +
            `<div><strong>${escapeHtml(f.cat)} · ${escapeHtml(f.label)}</strong>` +
            (f.details ? `<div>${escapeHtml(f.details)}</div>` : '') +
            `</div>` +
          `</li>`
      )
      .join('');
    const metaBits = [];
    if (health.fileName || health.fileKey) metaBits.push(health.fileName || health.fileKey);
    if (health.available && health.meta?.variableCount != null) {
      metaBits.push(`${health.meta.variableCount} vars`);
    }
    if (health.meta?.tokensOnly) metaBits.push('tokens-only');
    const waitReason =
      !health.available && Array.isArray(health.summary) && health.summary[0]
        ? health.summary[0]
        : !health.available
          ? 'Waiting on Foundations Bridge inventory.'
          : '';
    return (
      `<div class="health-block" id="system-health">` +
        `<div class="health-head">` +
          `<div>` +
            `<div class="section-title" style="margin:0">System Health</div>` +
            `<div class="health-overall">${overall}</div>` +
          `</div>` +
          `<div class="health-status ${statusClass}">${escapeHtml(
            health.status === 'needs-work' ? 'Needs work' : health.status || 'unavailable'
          )}</div>` +
        `</div>` +
        `<div class="health-hint">Always scores the publisher / Foundations library (tokens), not whichever file is focused. Observe only — run Check! in the DS repo to burn findings.</div>` +
        (metaBits.length ? `<div class="meta">${escapeHtml(metaBits.join(' · '))}</div>` : '') +
        (waitReason ? `<div class="meaning" style="margin:6px 0">${escapeHtml(waitReason)}</div>` : '') +
        (gauges ? `<ul class="health-gauges">${gauges}</ul>` : '') +
        (findingHtml ? `<ul class="health-findings">${findingHtml}</ul>` : '') +
        renderInspectionStrip(inspection, gapPolicy) +
        `<div class="row" style="margin-top:10px">` +
          `<button type="button" class="btn" id="btn-refresh-health">Refresh health</button>` +
          `<button type="button" class="btn" id="btn-copy-preflight">Copy preflight</button>` +
        `</div>` +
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

  function renderSystemStatus(status) {
    if (!systemStatusEl) return;
    if (!status || !status.ok) {
      systemStatusEl.innerHTML =
        '<div class="empty">Design-system root not resolved. Set <span class="mono">DS_ROOT</span> or keep the DS repo reachable so the monitor can read contracts live.</div>' +
        (status?.health || status?.inspection
          ? renderHealthBlock(status.health, status.inspection, status.gapPolicy)
          : '') +
        '<div class="row"><button class="btn" id="btn-resync-status">Refresh live catalog</button></div>';
      document.getElementById('btn-resync-status')?.addEventListener('click', async () => {
        const next = await window.monitorApi.resyncSystemStatus();
        renderSystemStatus(next);
      });
      bindHealthActions();
      return;
    }
    const s = status.summary || {};
    const impl = status.implication || {};
    const checked = status.checkedAt ? new Date(status.checkedAt).toLocaleString() : '—';
    const lanes = Object.entries(status.lanes || {})
      .map(([k, v]) => {
        const val = String(v || '').toLowerCase();
        const tone = val === 'pass' ? 'agree' : val === 'fail' ? 'drift' : 'warn';
        return `<span class="chip ${tone}">${escapeHtml(k)}: ${escapeHtml(v)}</span>`;
      })
      .join('');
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
    const drifts = (s.drifts || status.drifts || [])
      .slice(0, 8)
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
      .map((d, i) => {
        const legs = (d.legs || [])
          .map((leg) => `<span class="chip drift">${escapeHtml(leg)}</span>`)
          .join('');
        return (
          `<li class="drift-row">` +
            `<input type="checkbox" class="drift-check live-check" ` +
              `data-rule-id="${escapeAttr(d.ruleId || '')}" ` +
              `data-file-key="${escapeAttr(d.fileKey || '')}" ` +
              `data-node-id="${escapeAttr(d.nodeId || '')}" ` +
              `data-name="${escapeAttr(d.name || '')}" ` +
              `data-area="${escapeAttr(d.area || '')}" id="live-${i}">` +
            `<label for="live-${i}">` +
              `<strong>${escapeHtml(liveDriftLabel(d))}</strong> ` +
              `<span class="meta">${escapeHtml(d.ruleId || '')}</span>` +
              `<div class="chips" style="margin:4px 0">${legs}</div>` +
              `<div>${escapeHtml(d.summary || '')}</div>` +
            `</label>` +
          `</li>`
        );
      })
      .join('');
    const manualLiveHtml = manualLive
      .map((d) => {
        const legs = (d.legs || [])
          .map((leg) => `<span class="chip drift">${escapeHtml(leg)}</span>`)
          .join('');
        const badge = d.figmaOnly
          ? '<span class="chip warn">Figma</span>'
          : '<span class="chip warn">Manual</span>';
        return (
          `<li class="drift-row manual-drift">` +
            `<div>` +
              `<strong>${escapeHtml(liveDriftLabel(d))}</strong> ` +
              `<span class="meta">${escapeHtml(d.ruleId || '')}</span> ${badge}` +
              `<div class="chips" style="margin:4px 0">${legs}</div>` +
              `<div>${escapeHtml(d.summary || '')}</div>` +
              `<div class="meta">${escapeHtml(d.repairHint || 'Not auto-repairable from this PC')}</div>` +
            `</div>` +
          `</li>`
        );
      })
      .join('');
    const untrackedHtml = untrackedItems
      .map((d, i) => {
        const legs = (d.legs || [])
          .map((leg) => `<span class="chip drift">${escapeHtml(leg)}</span>`)
          .join('');
        const key = escapeAttr(`${d.fileKey || ''}::${d.nodeId || d.name || i}`);
        return (
          `<li class="drift-row">` +
            `<input type="checkbox" class="drift-check untracked-check" data-untracked-key="${key}" ` +
              `data-file-key="${escapeAttr(d.fileKey || '')}" ` +
              `data-node-id="${escapeAttr(d.nodeId || '')}" ` +
              `data-name="${escapeAttr(d.name || '')}" id="untracked-${i}">` +
            `<label for="untracked-${i}">` +
              `<strong>${escapeHtml(liveDriftLabel(d))}</strong> ` +
              `<span class="meta">${escapeHtml(d.ruleId || '')}</span>` +
              `<div class="chips" style="margin:4px 0">${legs}</div>` +
              `<div>${escapeHtml(d.summary || '')}</div>` +
            `</label>` +
          `</li>`
        );
      })
      .join('');
    const untrackedBlock = untrackedHtml
      ? `<div class="status-section" data-section="untracked">` +
          `<div class="section-title">Untracked components${untrackedItems.length ? ` (${untrackedItems.length})` : ''}</div>` +
          `<div class="section-hint">In the Components file, but not in a contract. Clear hides them on this machine.</div>` +
          `<div class="row untracked-actions">` +
            `<label class="toggle"><input type="checkbox" id="untracked-select-all"> Select all</label>` +
            `<button type="button" class="btn" id="btn-clear-untracked">Clear selected</button>` +
          `</div>` +
          `<ul class="drift-list untracked-list">${untrackedHtml}</ul>` +
        `</div>`
      : '';
    const fixableBlock = fixableLiveHtml
      ? `<div class="status-section" data-section="live">` +
          `<div class="section-title">Fixable live drift${fixableLive.length ? ` (${fixableLive.length})` : ''}</div>` +
          `<div class="section-hint">Contracts / stubs in the DS repo — Fix repairs those on this PC.</div>` +
          `<div class="row untracked-actions">` +
            `<label class="toggle"><input type="checkbox" id="live-select-all"> Select all</label>` +
            `<button type="button" class="btn primary" id="btn-fix-live">Fix selected</button>` +
          `</div>` +
          `<ul class="drift-list untracked-list">${fixableLiveHtml}</ul>` +
        `</div>`
      : '';
    const manualBlock = manualLiveHtml
      ? `<div class="status-section" data-section="manual">` +
          `<div class="section-title">Needs Figma or token sync${manualLive.length ? ` (${manualLive.length})` : ''}</div>` +
          `<div class="section-hint">Library publish/subscribe, Foundations variables, or token export — Fix cannot repair these. Resolve in Figma or the DS repo Check! gate.</div>` +
          `<ul class="drift-list untracked-list">${manualLiveHtml}</ul>` +
        `</div>`
      : '';
    const otherBlock = fixableBlock + manualBlock;
    const liveBits = [];
    if (status.liveAudit) {
      liveBits.push(`live ${status.liveAudit.count || 0}`);
      if (status.liveAudit.onComponentsFile) liveBits.push('components file');
      if (status.liveAudit.onFoundationsFile) liveBits.push('foundations file');
    }
    const liveMeta = liveBits.length ? ` · ${liveBits.join(' · ')}` : '';
    const liveLabel = liveItems.length
      ? 'Live drift (libraries · design · code · Storybook · docs)'
      : 'No live drift right now.';
    const impactWhere = impl.where
      ? `<div class="where">${escapeHtml(impl.where)}</div>`
      : '';
    const impactMeaning = impl.meaning
      ? `<div class="meaning">${escapeHtml(impl.meaning)}</div>`
      : (!impl.where && !impl.next && impl.summary
        ? `<div class="meaning">${escapeHtml(impl.summary)}</div>`
        : '');
    const impactNext = impl.next
      ? `<div class="next"><span class="next-label">What to do</span>${escapeHtml(impl.next)}</div>`
      : '';
    const dsName = status.designSystem?.activeName || status.checkProfile || '';
    const dsMeta = dsName ? ` · ${escapeHtml(dsName)}` : '';
    systemStatusEl.innerHTML =
      `<div class="impact ${escapeAttr(impl.level || '')}">` +
        `<div class="title">${escapeHtml(impl.title || 'System Status')}</div>` +
        impactWhere +
        impactMeaning +
        impactNext +
      `</div>` +
      `<div><strong>${s.agreeCount || 0} of ${s.total || 0}</strong> surfaces agree` +
        `${s.driftCount ? ` · ${s.driftCount} with drift` : ''}` +
        `${s.notCheckedCount ? ` · some checks not checked` : ''}` +
        ` · last Check ${escapeHtml(checked)}${escapeHtml(liveMeta)}${dsMeta}</div>` +
      `<div class="chips">${lanes}</div>` +
      `<ul class="area-grid">${areas}</ul>` +
      renderHealthBlock(status.health, status.inspection, status.gapPolicy) +
      (liveItems.length
        ? (otherBlock || `<div class="meta">${liveLabel}</div>`) + untrackedBlock
        : `<div class="meta">${liveLabel}</div>`) +
      `<div class="status-section">` +
        (drifts
          ? `<div class="section-title">Check! lane drift</div>` +
            `<div class="section-hint">From the DS Check! snapshot on disk — contracted surfaces themselves come from live contracts.</div>` +
            `<ul class="drift-list">${drifts}</ul>`
          : `<div class="section-title">Check! lanes</div>` +
            `<div class="section-hint">No Drift tags in the DS Check! snapshot.</div>`) +
      `</div>` +
      `<div class="row"><button class="btn" id="btn-resync-status">Refresh live catalog</button></div>`;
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
    refreshSystemStatus(snapshot);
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

  function openSettings() {
    document.body.classList.add('settings-open');
    if (settingsScrim) settingsScrim.hidden = false;
    settingsDrawer?.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => syncThemeThumb(false));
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

  function renderDesignSystemSettings(info) {
    if (!info || !dsSelectEl) return;
    const profiles = info.profiles || [];
    dsSelectEl.innerHTML = profiles
      .map(
        (p) =>
          `<option value="${escapeAttr(p.id)}"${p.id === info.activeProfileId ? ' selected' : ''}>${escapeHtml(p.name)}</option>`
      )
      .join('');
    const auto = info.mode !== 'locked';
    if (dsAutoEl) dsAutoEl.checked = auto;
    dsSelectEl.disabled = auto;
    if (dsMetaEl) {
      dsMetaEl.textContent = auto
        ? `Following Figma · ${info.activeName || info.activeProfileId || '—'}`
        : `Locked · ${info.activeName || info.activeProfileId || '—'}`;
    }
  }

  async function refreshDesignSystemSettings() {
    try {
      const info = await window.monitorApi.getDesignSystem();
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
        const info = await window.monitorApi.setDesignSystem({
          mode: 'locked',
          profileId: profileId || undefined,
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
    if (dsAutoEl?.checked) return;
    try {
      const info = await window.monitorApi.setDesignSystem({
        mode: 'locked',
        profileId: dsSelectEl.value,
      });
      renderDesignSystemSettings(info);
      await refreshSystemStatus(lastSnapshot);
    } catch (err) {
      showToast(String(err.message || err));
    }
  });

  window.monitorApi.onDesignSystemChanged?.(async (info) => {
    renderDesignSystemSettings(info);
    await refreshSystemStatus(lastSnapshot);
  });

  document.getElementById('btn-settings')?.addEventListener('click', () => {
    openSettings();
    refreshDesignSystemSettings();
    refreshAboutSettings();
  });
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

