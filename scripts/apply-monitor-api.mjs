/**
 * Idempotently patch local figma-console-mcp websocket-server.ts with /monitor APIs.
 *
 * Usage:
 *   node scripts/apply-monitor-api.mjs
 *   node scripts/apply-monitor-api.mjs --mcp "D:/ClaudeLocalExperiments/figma-console-mcp-2.0.0"
 *   node scripts/apply-monitor-api.mjs --mcp "..." --build
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MCP = 'D:\\ClaudeLocalExperiments\\figma-console-mcp-2.0.0';

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : null;
}

const mcpRoot = argValue('--mcp') || process.env.FIGMA_CONSOLE_MCP_ROOT || DEFAULT_MCP;
const shouldBuild = process.argv.includes('--build');
const target = path.join(mcpRoot, 'src', 'core', 'websocket-server.ts');

if (!fs.existsSync(target)) {
  console.error(`Missing: ${target}`);
  process.exit(1);
}

let src = fs.readFileSync(target, 'utf8');

function stripMarked(blockName, text) {
  const re = new RegExp(
    `\\n?[ \\t]*\\/\\/ <<<FIGMA_CONSOLE_MONITOR_${blockName}>>>[\\s\\S]*?\\/\\/ <<<END_FIGMA_CONSOLE_MONITOR_${blockName}>>>\\n?`,
    'g'
  );
  return text.replace(re, '\n');
}

// Remove prior patch pieces so re-apply is safe after MCP upgrades.
src = stripMarked('FIELDS', src);
src = stripMarked('METHODS', src);
src = stripMarked('ROUTES', src);
src = src.replace(/\n[ \t]*this\.scheduleMonitorNotify\(\); \/\/ FIGMA_CONSOLE_MONITOR_NOTIFY/g, '');
src = src.replace(
  /\n[ \t]*\/\/ FIGMA_CONSOLE_MONITOR_ACTIVE_ON_DOC\n[ \t]*if \(!this\._targetLocked && !this\._heldPin\) this\._activeFileKey = found\.fileKey;/g,
  ''
);
src = src.replace(
  /\n      \/\/ FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY\n[\s\S]*?this\.emit\('fileActivity', \{ fileKey: found\?\.fileKey \?\? null, \.\.\.message\.data \}\);\n      \}\n/g,
  '\n'
);

const fieldsBlock = `
  // <<<FIGMA_CONSOLE_MONITOR_FIELDS>>>
  /** Desktop monitor SSE subscribers (GET /monitor/stream) */
  private _monitorSseClients: Set<ServerResponse> = new Set();
  private _monitorNotifyTimer: ReturnType<typeof setTimeout> | null = null;
  /** Cached design inventories for live drift (any DS file — not SDS-hardcoded). */
  private _componentsInventory: Record<string, unknown> | null = null;
  /** Per-fileKey component/set crawls — never overwrite Foundations with Components or vice versa. */
  private _componentInventories: Record<string, Record<string, unknown>> = {};
  private _componentsInventoryAt = 0;
  private _componentsInventoryBusy = false;
  private _variablesInventory: Record<string, unknown> | null = null;
  private _variablesInventoryAt = 0;
  private _variablesInventoryBusy = false;
  /** Per-fileKey caches for library↔library sync. */
  private _libraryInventories: Record<string, Record<string, unknown>> = {};
  private _librarySubscriptions: Record<string, Record<string, unknown>> = {};
  private _libraryUsage: Record<string, Record<string, unknown>> = {};
  private _librarySyncBusy = false;
  private _librarySyncAt = 0;
  /** Monitor↔agent command bus (send from Monitor / mirror from agent). */
  private _agentCommandQueue: Array<Record<string, unknown>> = [];
  private _agentCommandCurrent: Record<string, unknown> | null = null;
  // <<<END_FIGMA_CONSOLE_MONITOR_FIELDS>>>
`;

const methodsBlock = `
  // <<<FIGMA_CONSOLE_MONITOR_METHODS>>>
  /**
   * Snapshot for the Windows desktop monitor companion app.
   * Reads the same in-memory buffers used by selection / design-change / console tools.
   */
  getMonitorSnapshot(): Record<string, unknown> {
    const now = Date.now();
    const addr = this.address();
    const port = addr?.port ?? this.options.port;
    const connectedFiles = this.getConnectedFiles().map((f) => ({
      fileName: f.fileName,
      fileKey: f.fileKey,
      currentPage: f.currentPage ?? null,
      editorType: f.editorType ?? null,
      connectedAt: f.connectedAt,
      pluginVersion: f.pluginVersion ?? null,
      isActive: f.isActive,
    }));
    const bridgeConnected = this.isClientConnected();
    const active = this.getConnectedFileInfo();
    const selection = this.getCurrentSelection();
    const documentChanges = this.getDocumentChanges({ count: 40 });
    const consoleLogs = this.getConsoleLogs({ count: 50 });
    const connectedClients = Array.from(this.clients.values()).filter(
      (c) => c.ws.readyState === WebSocket.OPEN && now - c.lastPongAt < 90000
    ).length;

    return {
      status: 'ok',
      monitorApiVersion: 5,
      version: SERVER_VERSION,
      bundledPluginVersion: this.options.bundledPluginVersion ?? BUNDLED_PLUGIN_VERSION,
      port,
      uptime: Math.floor((now - this._startedAt) / 1000),
      bridgeConnected,
      clients: this.clients.size,
      connectedClients,
      activeFile: active
        ? {
            fileName: active.fileName,
            fileKey: active.fileKey,
            currentPage: active.currentPage ?? null,
            editorType: active.editorType ?? null,
            pluginVersion: active.pluginVersion ?? null,
            connectedAt: active.connectedAt,
          }
        : null,
      targetLocked: this._targetLocked === true,
      connectedFiles,
      selection: selection
        ? {
            count: selection.count,
            page: selection.page,
            timestamp: selection.timestamp,
            nodes: selection.nodes,
          }
        : null,
      documentChanges,
      consoleLogs,
      componentsInventory: (() => {
        const activeKey = active?.fileKey || null;
        if (activeKey && this._componentInventories[activeKey]) {
          return this._componentInventories[activeKey];
        }
        return this._componentsInventory;
      })(),
      componentInventories: this._componentInventories,
      variablesInventory: this._variablesInventory,
      libraryInventories: this._libraryInventories,
      librarySubscriptions: this._librarySubscriptions,
      libraryUsage: this._libraryUsage,
      librarySubscription: active?.fileKey
        ? this._librarySubscriptions[active.fileKey] ?? null
        : null,
      libraryUsageActive: active?.fileKey
        ? this._libraryUsage[active.fileKey] ?? null
        : null,
      agentCommand: this.getAgentCommandCurrent(),
      agentCommandPending: this._agentCommandQueue.length,
      timestamp: now,
    };
  }

  private _newAgentCommandId(): string {
    return \`cmd_\${Date.now().toString(36)}_\${Math.random().toString(36).slice(2, 8)}\`;
  }

  getAgentCommandCurrent(): Record<string, unknown> | null {
    return this._agentCommandCurrent ? { ...this._agentCommandCurrent } : null;
  }

  enqueueAgentCommand(text: string, source: 'monitor' | 'agent' = 'monitor'): Record<string, unknown> {
    const trimmed = String(text || '').trim();
    if (!trimmed) throw new Error('text required');
    const cmd = {
      id: this._newAgentCommandId(),
      text: trimmed,
      source,
      status: 'queued',
      createdAt: new Date().toISOString(),
    };
    this._agentCommandQueue.push(cmd);
    this._agentCommandCurrent = { ...cmd, status: 'queued' };
    this.scheduleMonitorNotify();
    return { ...this._agentCommandCurrent };
  }

  mirrorAgentCommand(text: string): Record<string, unknown> {
    const trimmed = String(text || '').trim();
    if (!trimmed) throw new Error('text required');
    const cmd = {
      id: this._newAgentCommandId(),
      text: trimmed,
      source: 'agent',
      status: 'in_flight',
      createdAt: new Date().toISOString(),
    };
    this._agentCommandCurrent = cmd;
    this.scheduleMonitorNotify();
    return { ...cmd };
  }

  takeAgentCommand(id?: string): Record<string, unknown> | null {
    let cmd: Record<string, unknown> | null = null;
    if (id) {
      const idx = this._agentCommandQueue.findIndex((c) => c.id === id);
      if (idx >= 0) cmd = this._agentCommandQueue.splice(idx, 1)[0] || null;
      else if (this._agentCommandCurrent?.id === id) cmd = { ...this._agentCommandCurrent };
    } else if (this._agentCommandQueue.length) {
      cmd = this._agentCommandQueue.shift() || null;
    } else if (this._agentCommandCurrent && this._agentCommandCurrent.status === 'queued') {
      cmd = { ...this._agentCommandCurrent };
    }
    if (!cmd) return null;
    cmd = { ...cmd, status: 'in_flight', takenAt: new Date().toISOString() };
    this._agentCommandCurrent = cmd;
    this.scheduleMonitorNotify();
    return { ...cmd };
  }

  listPendingAgentCommands(): Record<string, unknown>[] {
    const out = [...this._agentCommandQueue];
    if (
      this._agentCommandCurrent &&
      (this._agentCommandCurrent.status === 'queued' || this._agentCommandCurrent.status === 'in_flight') &&
      !out.some((c) => c.id === this._agentCommandCurrent?.id)
    ) {
      out.unshift({ ...this._agentCommandCurrent });
    }
    return out.map((c) => ({ ...c }));
  }

  ackAgentCommand(id?: string, status: 'done' | 'failed' = 'done'): Record<string, unknown> {
    const cur = this._agentCommandCurrent;
    if (id) {
      this._agentCommandQueue = this._agentCommandQueue.filter((c) => c.id !== id);
    }
    if (!cur) {
      this.scheduleMonitorNotify();
      return { ok: true, status, clearedId: id || null };
    }
    if (!id || cur.id === id) {
      const clearedId = cur.id;
      this._agentCommandCurrent = null;
      if (this._agentCommandQueue.length) {
        const next = this._agentCommandQueue[0];
        this._agentCommandCurrent = { ...next, status: 'queued' };
      }
      this.scheduleMonitorNotify();
      return { ok: true, status, clearedId };
    }
    this.scheduleMonitorNotify();
    return { ok: true, status, clearedId: id };
  }

  /**
   * Deterministic inspection preflight for Brad / Console MCP skills.
   * Inventories + connection evidence only — not a graded station report.
   * Schema aligns with figma-console-monitor inspection-snapshot/v1.
   */
  getInspectionSnapshot(): Record<string, unknown> {
    const mon = this.getMonitorSnapshot() as Record<string, any>;
    const inventories = mon.componentInventories || {};
    const componentKeys = Object.keys(inventories);
    let rootCount = 0;
    for (const key of componentKeys) {
      const inv = inventories[key] || {};
      rootCount += (inv.sets || inv.componentSets || []).length + (inv.components || []).length;
    }
    const varInv = mon.variablesInventory || null;
    return {
      schema: 'figma-console-monitor/inspection-snapshot/v1',
      purpose:
        'Deterministic Bridge inventory dump for Brad ds-inspection / Console MCP. Not a graded station report.',
      generatedAt: new Date().toISOString(),
      source: 'figma-console-mcp/bridge',
      ruleIds: {
        UNTRACKED_COMPONENT: 'untracked-component',
        UNTRACKED_VARIABLE: 'untracked-variable',
        VARIANT_NOT_IN_CONTRACT: 'variant-not-in-contract',
        TOKEN_MISSING_IN_FIGMA: 'token-missing-in-figma',
        COLLECTION_GAP: 'collection-gap',
        TOKENS_NOT_FOUND: 'tokens-not-found',
        FOUNDATIONS_STORYBOOK_GAP: 'foundations-storybook-gap',
        DOCS_PAGE_GAP: 'docs-page-gap',
        PATTERN_STORYBOOK_GAP: 'pattern-storybook-gap',
        MACHINE_READABLE_DOCS: 'machine-readable-docs',
        AGENT_ACCESS_GAP: 'agent-access-gap',
      },
      designSystem: {
        source: null,
        checkProfile: null,
        contractCount: null,
        ok: null,
        note: 'DS contracts/live drifts live on the desktop Monitor snapshot (GET /inspection-snapshot on the phone relay, or npm run export-inspection-snapshot).',
      },
      inspection: null,
      gapPolicy: null,
      health: null,
      liveAudit: {
        count: 0,
        fixableCount: 0,
        byRule: {},
        gapLedger: [],
        note: 'Gap ledger is produced by Monitor live-audit against the status pack; Bridge dump supplies inventories only.',
      },
      lanes: {},
      inventories: {
        bridgeConnected: !!mon.bridgeConnected,
        monitorApiVersion:
          typeof mon.monitorApiVersion === 'number' ? mon.monitorApiVersion : null,
        activeFile: mon.activeFile || null,
        components: {
          inventoryKeys: componentKeys,
          rootCount,
        },
        variables: varInv
          ? {
              fileKey: varInv.fileKey || null,
              variableCount: (varInv.variables || []).length,
              collectionCount: (varInv.collections || []).length,
              source: varInv.source || null,
            }
          : null,
        libraryInventories: mon.libraryInventories || {},
        componentInventories: inventories,
        variablesInventory: varInv,
      },
      implication: null,
    };
  }

  /** Debounced inventories for every Bridge-connected file (not only the active tab). */
  private scheduleDesignInventoryRefresh(): void {
    const connected = this.getConnectedFiles();
    if (!connected.length) {
      this._componentsInventory = null;
      this._componentInventories = {};
      this._variablesInventory = null;
      return;
    }
    if (this._librarySyncBusy) return;
    if (Date.now() - this._librarySyncAt < 4000) return;
    this._librarySyncBusy = true;
    void this.refreshAllConnectedInventories()
      .catch(() => {})
      .finally(() => {
        this._librarySyncBusy = false;
        this._librarySyncAt = Date.now();
      });
  }

  private async refreshAllConnectedInventories(): Promise<void> {
    const connected = this.getConnectedFiles();
    const active = this.getConnectedFileInfo();
    for (const f of connected) {
      if (!f.fileKey) continue;
      await this.refreshVariablesInventory(f.fileKey).catch(() => {});
      await this.refreshLibrarySyncInventory(f.fileKey).catch(() => {});
      // Component sets per connected file (Components + Foundations both may have them).
      await this.refreshComponentsInventory(f.fileKey).catch(() => {});
    }
    if (active?.fileKey && this._componentInventories[active.fileKey]) {
      this._componentsInventory = this._componentInventories[active.fileKey];
    }
  }

  private async refreshComponentsInventory(fileKey: string): Promise<void> {
    try {
      const code = \`
        const sets = []; const comps = [];
        const walk = (n, pageName) => {
          if (n.type === 'COMPONENT_SET') {
            const propDefs = {};
            try {
              for (const k of Object.keys(n.variantGroupProperties || {})) {
                propDefs[k] = { type: 'VARIANT', variantOptions: n.variantGroupProperties[k].values };
              }
            } catch (e) {}
            try {
              for (const k of Object.keys(n.componentPropertyDefinitions || {})) {
                if (!propDefs[k]) propDefs[k] = { type: n.componentPropertyDefinitions[k].type };
              }
            } catch (e) {}
            sets.push({
              id: n.id, key: n.key, name: n.name, page: pageName || null, propDefs,
              variants: n.children.filter((c) => c.type === 'COMPONENT').map((c) => ({
                id: c.id, key: c.key, name: c.name
              }))
            });
            return;
          }
          if (n.type === 'COMPONENT') {
            if (n.parent && n.parent.type === 'COMPONENT_SET') return;
            const propDefs = {};
            try {
              for (const k of Object.keys(n.componentPropertyDefinitions || {})) {
                propDefs[k] = { type: n.componentPropertyDefinitions[k].type };
              }
            } catch (e) {}
            comps.push({ id: n.id, key: n.key, name: n.name, page: pageName || null, propDefs });
            return;
          }
          if ('children' in n) { for (const c of n.children) walk(c, pageName); }
        };
        const pages = figma.root.children || [];
        for (const page of pages) {
          const pageName = page.name || null;
          try { for (const c of page.children || []) walk(c, pageName); } catch (e) {}
        }
        return {
          fileKey: figma.fileKey || null,
          page: figma.currentPage ? figma.currentPage.name : null,
          source: 'bridge-full',
          coverage: 'all-pages',
          pageCount: pages.length,
          sets, components: comps
        };
      \`;
      const crawl = await this.sendCommand('EXECUTE_CODE', { code, timeout: 45000 }, 50000, fileKey);
      const payload = crawl?.result ?? crawl;
      if (payload && (payload.sets || payload.components)) {
        const fk =
          (typeof payload.fileKey === 'string' && payload.fileKey) ||
          fileKey ||
          this.getConnectedFileInfo()?.fileKey ||
          null;
        if (fk) {
          (payload as Record<string, unknown>).fileKey = fk;
          this._componentInventories[fk] = payload as Record<string, unknown>;
        }
        const active = this.getConnectedFileInfo();
        if (active?.fileKey && fk === active.fileKey) {
          this._componentsInventory = payload as Record<string, unknown>;
        } else if (!this._componentsInventory && fk) {
          this._componentsInventory = payload as Record<string, unknown>;
        }
        this._componentsInventoryAt = Date.now();
        this.broadcastMonitorSnapshot();
      }
    } catch {
      // Keep last inventory; live audit still runs contract/Storybook/docs legs.
    }
  }

  private async refreshVariablesInventory(fileKey: string): Promise<void> {
    try {
      // Skip getPublishStatusAsync here — 60+ await round-trips routinely time out on
      // Foundations-sized libraries and leave libraryInventories empty while components
      // still crawl fine. Live audit can soft-skip unpublished limp without per-var status.
      const code = \`
        const collections = [];
        const variables = [];
        try {
          if (!figma.variables) {
            return { fileKey: figma.fileKey || null, source: 'bridge-full', coverage: 'all-local', collections, variables, unsupported: true };
          }
          const cols = await figma.variables.getLocalVariableCollectionsAsync();
          for (const c of cols) {
            collections.push({
              id: c.id,
              name: c.name,
              modes: (c.modes || []).map((m) => ({ modeId: m.modeId, name: m.name })),
              variableIds: c.variableIds || []
            });
          }
          const vars = await figma.variables.getLocalVariablesAsync();
          for (const v of vars) {
            variables.push({
              id: v.id,
              name: v.name,
              key: v.key,
              resolvedType: v.resolvedType,
              variableCollectionId: v.variableCollectionId,
              scopes: v.scopes || [],
              publishStatus: null
            });
          }
        } catch (e) {
          return {
            fileKey: figma.fileKey || null,
            source: 'bridge-full',
            coverage: 'all-local',
            collections, variables,
            unpublishedCount: 0,
            error: String(e && e.message ? e.message : e)
          };
        }
        return {
          fileKey: figma.fileKey || null,
          source: 'bridge-full',
          coverage: 'all-local',
          collections, variables,
          unpublishedCount: 0
        };
      \`;
      const crawl = await this.sendCommand('EXECUTE_CODE', { code, timeout: 45000 }, 50000, fileKey);
      let payload = crawl?.result ?? crawl;
      // Some bridge responses double-wrap { result: { variables, collections } }.
      if (payload && !Array.isArray(payload.variables) && payload.result && typeof payload.result === 'object') {
        payload = payload.result;
      }
      if (payload && (Array.isArray(payload.variables) || Array.isArray(payload.collections))) {
        const fk =
          (typeof payload.fileKey === 'string' && payload.fileKey) ||
          fileKey ||
          this.getConnectedFileInfo()?.fileKey;
        const active = this.getConnectedFileInfo();
        if (active?.fileKey && fk === active.fileKey) {
          this._variablesInventory = payload as Record<string, unknown>;
        }
        this._variablesInventoryAt = Date.now();
        if (fk) this._libraryInventories[fk] = payload as Record<string, unknown>;
        this.broadcastMonitorSnapshot();
      }
    } catch {
      // Keep last inventory.
    }
  }

  private async refreshLibrarySyncInventory(fileKey: string): Promise<void> {
    try {
      const code = \`
        const fileKey = figma.fileKey || null;
        const collections = [];
        let teamLibraryError = null;
        try {
          if (figma.teamLibrary && typeof figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync === 'function') {
            const cols = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync();
            for (const c of cols.slice(0, 40)) {
              const entry = {
                key: c.key,
                name: c.name,
                libraryName: c.libraryName || null,
                variables: []
              };
              try {
                const vars = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key);
                entry.variables = (vars || []).slice(0, 500).map((v) => ({
                  key: v.key,
                  name: v.name,
                  resolvedType: v.resolvedType
                }));
              } catch (e) {
                entry.error = String(e && e.message ? e.message : e);
              }
              collections.push(entry);
            }
          } else {
            teamLibraryError = 'teamLibrary API unavailable';
          }
        } catch (e) {
          teamLibraryError = String(e && e.message ? e.message : e);
        }

        const variableIds = [];
        const variableKeys = [];
        const seen = {};
        const walk = (n, depth) => {
          if (!n || depth > 6 || variableIds.length >= 400) return;
          try {
            const bv = n.boundVariables;
            if (bv) {
              for (const k of Object.keys(bv)) {
                const ref = bv[k];
                const list = Array.isArray(ref) ? ref : [ref];
                for (const r of list) {
                  if (!r) continue;
                  const id = r.id || null;
                  if (id && !seen[id]) {
                    seen[id] = true;
                    variableIds.push(id);
                  }
                }
              }
            }
          } catch (e) {}
          if ('children' in n) {
            for (const c of (n.children || []).slice(0, 80)) walk(c, depth + 1);
          }
        };
        try {
          for (const c of (figma.currentPage.children || []).slice(0, 60)) walk(c, 0);
        } catch (e) {}

        return {
          fileKey,
          subscription: {
            fileKey,
            source: 'bridge-teamLibrary',
            collections,
            teamLibraryError,
            caveat: 'teamLibrary catalogs can be stale until the file is reloaded after an upstream publish'
          },
          usage: {
            fileKey,
            source: 'bridge-sample',
            variableIds,
            variableKeys,
            sampled: true
          }
        };
      \`;
      const crawl = await this.sendCommand('EXECUTE_CODE', { code, timeout: 55000 }, 60000, fileKey);
      const payload = crawl?.result ?? crawl;
      const fk =
        (typeof payload?.fileKey === 'string' && payload.fileKey) ||
        fileKey ||
        this.getConnectedFileInfo()?.fileKey ||
        null;
      if (fk && payload) {
        if (payload.subscription) {
          this._librarySubscriptions[fk] = payload.subscription as Record<string, unknown>;
        }
        if (payload.usage) {
          this._libraryUsage[fk] = payload.usage as Record<string, unknown>;
        }
        this._librarySyncAt = Date.now();
        this.broadcastMonitorSnapshot();
      }
    } catch {
      // Keep last library-sync caches.
    }
  }

  /** Coalesce rapid plugin events into one SSE push. */
  private scheduleMonitorNotify(): void {
    this.scheduleDesignInventoryRefresh();
    if (this._monitorSseClients.size === 0) return;
    if (this._monitorNotifyTimer) return;
    this._monitorNotifyTimer = setTimeout(() => {
      this._monitorNotifyTimer = null;
      this.broadcastMonitorSnapshot();
    }, 75);
  }

  private broadcastMonitorSnapshot(): void {
    if (this._monitorSseClients.size === 0) return;
    const payload = \`data: \${JSON.stringify(this.getMonitorSnapshot())}\\n\\n\`;
    for (const res of [...this._monitorSseClients]) {
      if (res.writableEnded) {
        this._monitorSseClients.delete(res);
        continue;
      }
      try {
        res.write(payload);
      } catch {
        this._monitorSseClients.delete(res);
      }
    }
  }
  // <<<END_FIGMA_CONSOLE_MONITOR_METHODS>>>
`;

const routesBlock = `
    // <<<FIGMA_CONSOLE_MONITOR_ROUTES>>>
    // Desktop monitor companion: full snapshot
    if (pathname === '/monitor') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(this.getMonitorSnapshot()));
      return;
    }

    // Brad / Console MCP inspection preflight (Bridge inventories)
    if (pathname === '/inspection-snapshot') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(this.getInspectionSnapshot()));
      return;
    }

    // Desktop monitor companion: Server-Sent Events stream
    if (pathname === '/monitor/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      if (typeof (res as any).flushHeaders === 'function') {
        (res as any).flushHeaders();
      }
      res.write(\`data: \${JSON.stringify(this.getMonitorSnapshot())}\\n\\n\`);
      this._monitorSseClients.add(res);
      const heartbeat = setInterval(() => {
        if (res.writableEnded) {
          clearInterval(heartbeat);
          return;
        }
        try {
          res.write(': ping\\n\\n');
        } catch {
          clearInterval(heartbeat);
          this._monitorSseClients.delete(res);
        }
      }, 15000);
      req.on('close', () => {
        clearInterval(heartbeat);
        this._monitorSseClients.delete(res);
      });
      return;
    }

    // Desktop monitor: follow OS-focused Figma window (no selection required)
    if (pathname === '/monitor/active' && req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        try {
          const data = raw ? JSON.parse(raw) : {};
          const fileKey = typeof data.fileKey === 'string' ? data.fileKey : '';
          if (!fileKey) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'fileKey required' }));
            return;
          }
          if (this._targetLocked || this._heldPin) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              ok: false,
              skipped: true,
              reason: 'target-locked',
              activeFileKey: this._activeFileKey,
            }));
            return;
          }
          const client = this.clients.get(fileKey);
          if (!client || client.ws.readyState !== WebSocket.OPEN) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'file not connected' }));
            return;
          }
          if (this._activeFileKey !== fileKey) {
            this._activeFileKey = fileKey;
            this.scheduleMonitorNotify();
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            ok: true,
            activeFileKey: this._activeFileKey,
            reason: data.reason || null,
          }));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: String(error) }));
        }
      });
      return;
    }

    // Monitor↔agent command bus
    if (pathname === '/monitor/commands/current' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        command: this.getAgentCommandCurrent(),
        pending: this._agentCommandQueue.length,
      }));
      return;
    }

    if (pathname === '/monitor/commands/pending' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        commands: this.listPendingAgentCommands(),
      }));
      return;
    }

    if (pathname === '/monitor/commands' && req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        try {
          const data = raw ? JSON.parse(raw) : {};
          const text = typeof data.text === 'string' ? data.text : '';
          const source = data.source === 'agent' ? 'agent' : 'monitor';
          const command = this.enqueueAgentCommand(text, source);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, command }));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: String(error) }));
        }
      });
      return;
    }

    if (pathname === '/monitor/commands/mirror' && req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        try {
          const data = raw ? JSON.parse(raw) : {};
          const text = typeof data.text === 'string' ? data.text : '';
          const command = this.mirrorAgentCommand(text);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, command }));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: String(error) }));
        }
      });
      return;
    }

    if (pathname === '/monitor/commands/take' && req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        try {
          const data = raw ? JSON.parse(raw) : {};
          const id = typeof data.id === 'string' ? data.id : undefined;
          const command = this.takeAgentCommand(id);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, command }));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: String(error) }));
        }
      });
      return;
    }

    if (pathname === '/monitor/commands/ack' && req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        try {
          const data = raw ? JSON.parse(raw) : {};
          const id = typeof data.id === 'string' ? data.id : undefined;
          const status = data.status === 'failed' ? 'failed' : 'done';
          const result = this.ackAgentCommand(id, status);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result));
        } catch (error) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: String(error) }));
        }
      });
      return;
    }
    // <<<END_FIGMA_CONSOLE_MONITOR_ROUTES>>>
`;

// 1) Fields after heartbeat interval field
const heartbeatRe = /private _heartbeatInterval: ReturnType<typeof setInterval> \| null = null;/;
if (!heartbeatRe.test(src)) {
  console.error('Anchor not found: _heartbeatInterval field');
  process.exit(1);
}
src = src.replace(heartbeatRe, (m) => `${m}\n${fieldsBlock}`);

// 2) Methods immediately before handleHttpRequest
const handleRe = /(\n  \/\*\*\n   \* Handle HTTP requests on the same port as WebSocket\.)/;
if (!handleRe.test(src)) {
  console.error('Anchor not found: handleHttpRequest docblock');
  process.exit(1);
}
src = src.replace(handleRe, `\n${methodsBlock}$1`);

// 3) Normalize URL parsing to pathname (upstream uses `const url = req.url`)
if (src.includes('const url = req.url || \'/\';')) {
  src = src.replace(
    'const url = req.url || \'/\';',
    "const rawUrl = req.url || '/';\n    const pathname = rawUrl.split('?')[0] || '/';"
  );
  src = src.replace(
    "if (url === '/health' || url === '/')",
    "if (pathname === '/health' || pathname === '/')"
  );
} else if (!src.includes('const pathname = rawUrl.split')) {
  // Already partially patched variants — ensure pathname exists before routes
  if (!/const pathname = /.test(src)) {
    console.error('Could not establish pathname parsing in handleHttpRequest');
    process.exit(1);
  }
}

// 4) Insert routes before 404
const notFoundRe = /\n    \/\/ 404 for anything else\n    res\.writeHead\(404/;
if (!notFoundRe.test(src)) {
  console.error('Anchor not found: 404 handler');
  process.exit(1);
}
src = src.replace(notFoundRe, `\n${routesBlock}\n    // 404 for anything else\n    res.writeHead(404`);

// 5) Notify hooks on live events
function insertNotifyAfter(matchRe, label) {
  if (!matchRe.test(src)) {
    console.warn(`Warn: notify anchor missing (${label}) — skipped`);
    return;
  }
  src = src.replace(matchRe, (m) => `${m}\n        this.scheduleMonitorNotify(); // FIGMA_CONSOLE_MONITOR_NOTIFY`);
}

// Switching Figma windows with Bridge already open does not fire selection/page
// events — only edits or selection did. Promote document edits + FILE_ACTIVITY
// (viewport / focus from Desktop Bridge) to active-file, same as selection/page.
src = src.replace(
  /found\.client\.lastActivity = Date\.now\(\);\n        \}\n        this\.emit\('documentChange', \{ fileKey: found\?\.fileKey \?\? null, \.\.\.message\.data \}\);/,
  `found.client.lastActivity = Date.now();\n` +
    `          // FIGMA_CONSOLE_MONITOR_ACTIVE_ON_DOC\n` +
    `          if (!this._targetLocked && !this._heldPin) this._activeFileKey = found.fileKey;\n` +
    `        }\n` +
    `        this.emit('documentChange', { fileKey: found?.fileKey ?? null, ...message.data });`
);

if (!src.includes('message.type === \'FILE_ACTIVITY\'')) {
  const fileActivityBlock = `
      // FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY
      // Desktop Bridge reports viewport / window activity so the monitor follows
      // the file the designer is looking at without requiring a selection.
      if (message.type === 'FILE_ACTIVITY' && message.data) {
        const found = this.findClientByWs(ws);
        if (found) {
          found.client.lastActivity = Date.now();
          if (!this._targetLocked && !this._heldPin) this._activeFileKey = found.fileKey;
        }
        this.emit('fileActivity', { fileKey: found?.fileKey ?? null, ...message.data });
      }
`;
  src = src.replace(
    /(\n      \/\/ Capture console logs for the specific file\n      if \(message\.type === 'CONSOLE_CAPTURE')/,
    `${fileActivityBlock}$1`
  );
}

insertNotifyAfter(
  /this\.emit\('documentChange', \{ fileKey: found\?\.fileKey \?\? null, \.\.\.message\.data \}\);/,
  'documentChange'
);
insertNotifyAfter(
  /this\.emit\('selectionChange', \{ fileKey: found\?\.fileKey \?\? null, \.\.\.message\.data \}\);/,
  'selectionChange'
);
insertNotifyAfter(
  /this\.emit\('pageChange', \{ fileKey: found\?\.fileKey \?\? null, \.\.\.message\.data \}\);/,
  'pageChange'
);
insertNotifyAfter(
  /this\.emit\('fileActivity', \{ fileKey: found\?\.fileKey \?\? null, \.\.\.message\.data \}\);/,
  'fileActivity'
);
insertNotifyAfter(
  /this\.emit\('consoleLog', entry\);/,
  'consoleLog'
);

// fileConnected
if (/this\.emit\('fileConnected', \{ fileKey, fileName: data\.fileName \}\);/.test(src)) {
  src = src.replace(
    /this\.emit\('fileConnected', \{ fileKey, fileName: data\.fileName \}\);/,
    (m) => `${m}\n    this.scheduleMonitorNotify(); // FIGMA_CONSOLE_MONITOR_NOTIFY`
  );
} else {
  console.warn('Warn: fileConnected anchor missing — skipped');
}

// grace-period fileDisconnected + immediate disconnected
if (/this\.emit\('fileDisconnected', \{ fileKey, fileName: client\.fileInfo\.fileName \}\);\n      \}/.test(src)) {
  src = src.replace(
    /this\.emit\('fileDisconnected', \{ fileKey, fileName: client\.fileInfo\.fileName \}\);(\n      \})/,
    (m, g1) => `this.emit('fileDisconnected', { fileKey, fileName: client.fileInfo.fileName });\n        this.scheduleMonitorNotify(); // FIGMA_CONSOLE_MONITOR_NOTIFY${g1}`
  );
}
if (/this\.emit\('disconnected'\);\n  \}\n\n  \/\*\*\n   \* Send a command to a plugin UI/.test(src)) {
  src = src.replace(
    /this\.emit\('disconnected'\);(\n  \}\n\n  \/\*\*\n   \* Send a command to a plugin UI)/,
    (m, g1) => `this.emit('disconnected');\n    this.scheduleMonitorNotify(); // FIGMA_CONSOLE_MONITOR_NOTIFY${g1}`
  );
}

fs.writeFileSync(target, src);
console.log(`Patched: ${target}`);

// --- Desktop Bridge: report file activity (viewport + focus) so /monitor follows file switches ---
const bridgeCode = path.join(mcpRoot, 'figma-desktop-bridge', 'code.js');
const bridgeUi = path.join(mcpRoot, 'figma-desktop-bridge', 'ui.html');

if (fs.existsSync(bridgeCode)) {
  let code = fs.readFileSync(bridgeCode, 'utf8');
  code = code.replace(
    /\n\/\/ <<<FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY>>>[\s\S]*?\/\/ <<<END_FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY>>>\n/g,
    '\n'
  );
  if (!code.includes('FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY')) {
    const activitySnippet = `
// <<<FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY>>>
// Tell the MCP which open Bridge file the designer is in — selection/page alone
// miss plain window/tab switches when multiple files already have Bridge running.
function __fcmReportFileActivity(reason) {
  try {
    figma.ui.postMessage({
      type: 'FILE_ACTIVITY',
      data: {
        fileKey: figma.fileKey || null,
        fileName: figma.root && figma.root.name ? figma.root.name : null,
        page: figma.currentPage ? figma.currentPage.name : null,
        reason: reason || 'activity',
        timestamp: Date.now()
      }
    });
  } catch (e) {}
}
var __fcmLastViewportKey = null;
setInterval(function() {
  try {
    var c = figma.viewport.center;
    var z = figma.viewport.zoom;
    var key = (c && c.x) + ',' + (c && c.y) + ',' + z;
    if (__fcmLastViewportKey !== null && __fcmLastViewportKey !== key) {
      __fcmReportFileActivity('viewport');
    }
    __fcmLastViewportKey = key;
  } catch (e) {}
}, 400);
// <<<END_FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY>>>
`;
    // Insert after selectionchange listener registration.
    if (code.includes("figma.on('selectionchange'")) {
      code = code.replace(
        /figma\.on\('selectionchange', function\(\) \{\n  figma\.ui\.postMessage\(\{\n    type: 'SELECTION_CHANGE',\n    data: getSelectionSnapshot\(\)\n  \}\);\n\}\);/,
        (m) =>
          `figma.on('selectionchange', function() {\n` +
          `  figma.ui.postMessage({\n` +
          `    type: 'SELECTION_CHANGE',\n` +
          `    data: getSelectionSnapshot()\n` +
          `  });\n` +
          `  if (typeof __fcmReportFileActivity === 'function') __fcmReportFileActivity('selection');\n` +
          `});\n${activitySnippet}`
      );
    } else {
      code += `\n${activitySnippet}\n`;
    }
    // Hook the existing onmessage handler (figma.ui.on('message') is not what Bridge uses).
    if (!code.includes("msg.type === 'FCM_REPORT_FOCUS'")) {
      code = code.replace(
        /figma\.ui\.onmessage = async \(msg\) => \{\n/,
        `figma.ui.onmessage = async (msg) => {\n` +
          `  if (msg && msg.type === 'FCM_REPORT_FOCUS') {\n` +
          `    if (typeof __fcmReportFileActivity === 'function') __fcmReportFileActivity(msg.reason || 'focus');\n` +
          `    return;\n` +
          `  }\n`
      );
    }
    fs.writeFileSync(bridgeCode, code);
    console.log(`Patched: ${bridgeCode}`);
  }
} else {
  console.warn(`Warn: Desktop Bridge code.js missing at ${bridgeCode}`);
}

if (fs.existsSync(bridgeUi)) {
  let ui = fs.readFileSync(bridgeUi, 'utf8');
  ui = ui.replace(
    /\n\s*\/\/ <<<FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY_UI>>>[\s\S]*?\/\/ <<<END_FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY_UI>>>\n/g,
    '\n'
  );
  // Prior applies could leave duplicate switch cases — collapse to none first.
  ui = ui.replace(
    /\n\s*case 'FILE_ACTIVITY':\n\s*if \(window\.__wsForwardFileActivity\) window\.__wsForwardFileActivity\(msg\.data\);\n\s*break;/g,
    ''
  );
  if (!ui.includes('__wsForwardFileActivity')) {
    ui = ui.replace(
      /window\.__wsForwardPageChange = function\(data\) \{\n        if \(wsConnected\) \{\n          broadcastToAll\(\{ type: 'PAGE_CHANGE', data: data \}\);\n        \}\n      \};/,
      (m) =>
        `${m}\n\n      // <<<FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY_UI>>>\n` +
        `      window.__wsForwardFileActivity = function(data) {\n` +
        `        if (wsConnected) {\n` +
        `          broadcastToAll({ type: 'FILE_ACTIVITY', data: data });\n` +
        `        }\n` +
        `      };\n` +
        `      // <<<END_FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY_UI>>>`
    );
  }
  if (!ui.includes("case 'FILE_ACTIVITY':")) {
    ui = ui.replace(
      /\/\/ Page change events \(for page tracking via WebSocket\)\n        case 'PAGE_CHANGE':\n          if \(window\.__wsForwardPageChange\) window\.__wsForwardPageChange\(msg\.data\);\n          break;/,
      (m) =>
        `${m}\n\n        case 'FILE_ACTIVITY':\n` +
        `          if (window.__wsForwardFileActivity) window.__wsForwardFileActivity(msg.data);\n` +
        `          break;`
    );
  }
  // Plugin-iframe focus is a weak secondary signal; OS foreground (monitor) is primary.
  if (!ui.includes('FCM_REPORT_FOCUS')) {
    ui = ui.replace(
      /<\/script>\s*<\/body>/,
      `  // <<<FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY_UI>>>\n` +
        `  (function() {\n` +
        `    var last = false;\n` +
        `    function tick() {\n` +
        `      var on = false;\n` +
        `      try { on = !document.hidden && document.hasFocus(); } catch (e) { on = !document.hidden; }\n` +
        `      if (on && !last) {\n` +
        `        try {\n` +
        `          parent.postMessage({ pluginMessage: { type: 'FCM_REPORT_FOCUS', reason: 'ui-focus' } }, '*');\n` +
        `        } catch (e) {}\n` +
        `      }\n` +
        `      last = on;\n` +
        `    }\n` +
        `    document.addEventListener('visibilitychange', tick);\n` +
        `    window.addEventListener('focus', tick);\n` +
        `    setInterval(tick, 800);\n` +
        `  })();\n` +
        `  // <<<END_FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY_UI>>>\n` +
        `  </script>\n</body>`
    );
  }
  fs.writeFileSync(bridgeUi, ui);
  console.log(`Patched: ${bridgeUi}`);
} else {
  console.warn(`Warn: Desktop Bridge ui.html missing at ${bridgeUi}`);
}

if (shouldBuild) {
  console.log('Building local MCP...');
  const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:local'], {
    cwd: mcpRoot,
    stdio: 'inherit',
    shell: true,
  });
  if (result.status !== 0) process.exit(result.status || 1);
  console.log('Build complete. Fully quit and reopen Cursor to load the MCP process.');
} else {
  console.log('Next: npm run build:local in the MCP folder (or re-run with --build).');
}

