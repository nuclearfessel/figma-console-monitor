#!/usr/bin/env node
/**
 * Install figma_ds_inspection_snapshot into local Figma Console MCP.
 * Idempotent marker patches — safe to re-run after update-mcp.
 *
 *   node scripts/apply-inspection-mcp-tool.mjs
 *   node scripts/apply-inspection-mcp-tool.mjs --mcp "D:/…/figma-console-mcp-2.0.0" --build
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

function stripMarked(blockName, text) {
  const re = new RegExp(
    `\\n?[ \\t]*\\/\\/ <<<FIGMA_CONSOLE_MONITOR_${blockName}>>>[\\s\\S]*?\\/\\/ <<<END_FIGMA_CONSOLE_MONITOR_${blockName}>>>\\n?`,
    'g'
  );
  return text.replace(re, '\n');
}

const toolSource = `/**
 * Monitor companion: deterministic inspection snapshot for Brad / agents.
 * Installed by figma-console-monitor scripts/apply-inspection-mcp-tool.mjs — do not edit by hand.
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";

export type InspectionSnapshotDeps = {
	/** Prefer Bridge websocket getInspectionSnapshot (after apply-monitor-api). */
	getInspectionSnapshot?: () => Promise<Record<string, unknown>> | Record<string, unknown>;
	/** Optional: refresh inventories before snapshot. */
	refreshInventories?: () => Promise<void>;
	/** Fallback HTTP port for Desktop Bridge /inspection-snapshot. */
	bridgePort?: number;
};

async function fetchBridgeSnapshot(port: number): Promise<Record<string, unknown>> {
	const url = \`http://127.0.0.1:\${port}/inspection-snapshot\`;
	const res = await fetch(url);
	if (!res.ok) {
		throw new Error(\`Bridge \${url} returned \${res.status}\`);
	}
	return (await res.json()) as Record<string, unknown>;
}

export function registerMonitorInspectionTools(
	server: McpServer,
	deps: InspectionSnapshotDeps = {},
): void {
	server.registerTool(
		"figma_ds_inspection_snapshot",
		{
			title: "DS inspection snapshot (Monitor / Bridge)",
			description:
				"Deterministic preflight for Brad ds-inspection and Console MCP skills: Desktop Bridge inventories (components/variables/libraries), shared gap ruleIds, and connection evidence. Not a graded /100 station report. Prefer this before claiming whole-library facts. For Monitor Health + live-audit gap ledger, use the desktop Monitor Copy preflight / npm run export-inspection-snapshot (or phone relay GET /inspection-snapshot).",
			inputSchema: {
				refresh: z
					.boolean()
					.optional()
					.describe("When true, ask Bridge to refresh inventories before reading (best effort)."),
				bridgePort: z
					.number()
					.int()
					.optional()
					.describe("Desktop Bridge HTTP port if websocket snapshot helper is unavailable (default 3055)."),
			},
		},
		async ({ refresh, bridgePort }) => {
			try {
				if (refresh && typeof deps.refreshInventories === "function") {
					await deps.refreshInventories();
				}
				let snap: Record<string, unknown> | null = null;
				if (typeof deps.getInspectionSnapshot === "function") {
					snap = await deps.getInspectionSnapshot();
				}
				if (!snap) {
					const port = bridgePort ?? deps.bridgePort ?? 3055;
					snap = await fetchBridgeSnapshot(port);
				}
				const text = JSON.stringify(snap, null, 2);
				const inv = (snap as any)?.inventories;
				const summary = [
					\`schema=\${(snap as any)?.schema || "unknown"}\`,
					\`bridge=\${inv?.bridgeConnected ? "connected" : "down"}\`,
					\`components=\${inv?.components?.rootCount ?? 0} roots\`,
					\`vars=\${inv?.variables?.variableCount ?? "—"}\`,
				].join(" · ");
				return {
					content: [
						{
							type: "text" as const,
							text: \`Inspection snapshot (Bridge inventories). \${summary}\\n\\n\${text}\`,
						},
					],
				};
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [
						{
							type: "text" as const,
							text:
								\`figma_ds_inspection_snapshot failed: \${message}. \` +
								\`Open Figma Desktop Bridge, run monitor npm run apply-monitor-api -- --build, then fully quit/reopen Cursor.\`,
						},
					],
					isError: true,
				};
			}
		},
	);
}
`;

const toolPath = path.join(mcpRoot, 'src', 'core', 'monitor-inspection-tools.ts');
if (!fs.existsSync(path.join(mcpRoot, 'src', 'core'))) {
  console.error(`Missing MCP core at ${mcpRoot}`);
  process.exit(1);
}
fs.writeFileSync(toolPath, toolSource);
console.log(`Wrote ${toolPath}`);

// --- local.ts: import + register (Local mode only) ---
const localPath = path.join(mcpRoot, 'src', 'local.ts');
let local = fs.readFileSync(localPath, 'utf8');
local = stripMarked('IMPORT_INSPECTION', local);
local = stripMarked('REGISTER_INSPECTION', local);

if (!local.includes('registerMonitorInspectionTools')) {
  // insert import after adherence import if possible
  if (local.includes('from "./core/adherence-tools.js"')) {
    local = local.replace(
      /import \{[^}]*registerAdherenceTools[^}]*\} from "\.\/core\/adherence-tools\.js";/,
      (m) =>
        `${m}\n// <<<FIGMA_CONSOLE_MONITOR_IMPORT_INSPECTION>>>\nimport { registerMonitorInspectionTools } from "./core/monitor-inspection-tools.js";\n// <<<END_FIGMA_CONSOLE_MONITOR_IMPORT_INSPECTION>>>`
    );
  } else {
    local =
      `// <<<FIGMA_CONSOLE_MONITOR_IMPORT_INSPECTION>>>\nimport { registerMonitorInspectionTools } from "./core/monitor-inspection-tools.js";\n// <<<END_FIGMA_CONSOLE_MONITOR_IMPORT_INSPECTION>>>\n` +
      local;
  }
}

const registerBlock = `
		// <<<FIGMA_CONSOLE_MONITOR_REGISTER_INSPECTION>>>
		registerMonitorInspectionTools(server as any, {
			getInspectionSnapshot: async () => {
				const ws = this.wsServer as any;
				if (!ws?.getInspectionSnapshot) {
					throw new Error(
						"Bridge missing getInspectionSnapshot — run figma-console-monitor npm run apply-monitor-api -- --build",
					);
				}
				if (typeof ws.refreshAllConnectedInventories === "function") {
					await ws.refreshAllConnectedInventories().catch(() => {});
				}
				return ws.getInspectionSnapshot();
			},
			refreshInventories: async () => {
				const ws = this.wsServer as any;
				if (typeof ws?.refreshAllConnectedInventories === "function") {
					await ws.refreshAllConnectedInventories();
				}
			},
			bridgePort: this.wsServer?.address()?.port,
		});
		// <<<END_FIGMA_CONSOLE_MONITOR_REGISTER_INSPECTION>>>
`;

if (!local.includes('FIGMA_CONSOLE_MONITOR_REGISTER_INSPECTION')) {
  const anchor = 'registerAdherenceTools(server, {';
  const idx = local.indexOf(anchor);
  if (idx < 0) {
    console.error('Could not find registerAdherenceTools anchor in local.ts');
    process.exit(1);
  }
  // Insert after the adherence registration call ends — find matching close after getLocalCatalog block is hard.
  // Place immediately BEFORE registerAdherenceTools instead.
  local = local.slice(0, idx) + registerBlock + '\n\t\t' + local.slice(idx);
}
fs.writeFileSync(localPath, local);
console.log(`Patched ${localPath}`);

// --- toolsets.ts: add to parity ---
const toolsetsPath = path.join(mcpRoot, 'src', 'core', 'toolsets.ts');
let toolsets = fs.readFileSync(toolsetsPath, 'utf8');
toolsets = stripMarked('TOOLSET_INSPECTION', toolsets);
if (!toolsets.includes('figma_ds_inspection_snapshot')) {
  toolsets = toolsets.replace(
    /("figma_audit_design_system_report",)/,
    `$1\n\t\t\t// <<<FIGMA_CONSOLE_MONITOR_TOOLSET_INSPECTION>>>\n\t\t\t"figma_ds_inspection_snapshot",\n\t\t\t// <<<END_FIGMA_CONSOLE_MONITOR_TOOLSET_INSPECTION>>>`
  );
}
fs.writeFileSync(toolsetsPath, toolsets);
console.log(`Patched ${toolsetsPath}`);

// --- tool-annotations.ts ---
const annPath = path.join(mcpRoot, 'src', 'core', 'tool-annotations.ts');
let ann = fs.readFileSync(annPath, 'utf8');
ann = stripMarked('ANN_INSPECTION', ann);
if (!ann.includes('figma_ds_inspection_snapshot')) {
  ann = ann.replace(
    /figma_audit_design_system_report: "read",/,
    `figma_audit_design_system_report: "read",\n\t// <<<FIGMA_CONSOLE_MONITOR_ANN_INSPECTION>>>\n\tfigma_ds_inspection_snapshot: "read",\n\t// <<<END_FIGMA_CONSOLE_MONITOR_ANN_INSPECTION>>>`
  );
}
fs.writeFileSync(annPath, ann);
console.log(`Patched ${annPath}`);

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
  console.log('Next: re-run with --build, or npm run build:local in the MCP folder.');
}
