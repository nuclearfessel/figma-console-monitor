#!/usr/bin/env node
/**
 * Install Monitor↔agent command bus MCP tools into local Figma Console MCP.
 * Idempotent marker patches — safe to re-run after update-mcp.
 *
 *   node scripts/apply-monitor-command-tools.mjs
 *   node scripts/apply-monitor-command-tools.mjs --mcp "D:/…/figma-console-mcp-2.0.0" --build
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
 * Monitor companion: agent command bus (Monitor CLI ↔ agent chat).
 * Installed by figma-console-monitor scripts/apply-monitor-command-tools.mjs — do not edit by hand.
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";

export type MonitorCommandDeps = {
	listPending?: () => Record<string, unknown>[];
	take?: (id?: string) => Record<string, unknown> | null;
	mirror?: (text: string) => Record<string, unknown>;
	ack?: (id?: string, status?: "done" | "failed") => Record<string, unknown>;
	current?: () => Record<string, unknown> | null;
	bridgePort?: number;
	/** Monitor desktop agent bridge (default 9333) */
	agentBridgePort?: number;
};

async function postJson(port: number, pathname: string, body: Record<string, unknown>) {
	const res = await fetch(\`http://127.0.0.1:\${port}\${pathname}\`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
	const json = await res.json();
	if (!res.ok) throw new Error(JSON.stringify(json));
	return json as Record<string, unknown>;
}

export function registerMonitorCommandTools(
	server: McpServer,
	deps: MonitorCommandDeps = {},
): void {
	server.registerTool(
		"figma_monitor_commands_pending",
		{
			title: "Monitor commands pending",
			description:
				"List Monitor↔agent commands waiting on the Console MCP bus. Prefer this when Console MCP is connected and the user may have typed in the desktop Monitor CLI.",
			inputSchema: {},
		},
		async () => {
			try {
				const commands =
					typeof deps.listPending === "function"
						? deps.listPending()
						: [];
				return {
					content: [
						{
							type: "text" as const,
							text: JSON.stringify({ ok: true, commands }, null, 2),
						},
					],
				};
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [{ type: "text" as const, text: \`figma_monitor_commands_pending failed: \${message}\` }],
					isError: true,
				};
			}
		},
	);

	server.registerTool(
		"figma_monitor_command_take",
		{
			title: "Take Monitor command",
			description:
				"Claim the next (or specified) Monitor-originated command. Treat the returned text as the user's next request, answer in this chat, then call figma_monitor_command_ack.",
			inputSchema: {
				id: z.string().optional().describe("Optional command id from pending list"),
			},
		},
		async ({ id }) => {
			try {
				let command =
					typeof deps.take === "function" ? deps.take(id) : null;
				if (!command && deps.bridgePort) {
					const json = await postJson(deps.bridgePort, "/monitor/commands/take", id ? { id } : {});
					command = (json.command as Record<string, unknown>) || null;
				}
				return {
					content: [
						{
							type: "text" as const,
							text: JSON.stringify({ ok: true, command }, null, 2),
						},
					],
				};
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [{ type: "text" as const, text: \`figma_monitor_command_take failed: \${message}\` }],
					isError: true,
				};
			}
		},
	);

	server.registerTool(
		"figma_monitor_command_mirror",
		{
			title: "Mirror agent prompt to Monitor CLI",
			description:
				"Call at the start of a user turn typed in this agent chat so the desktop Monitor command line shows the same text until you finish and ack.",
			inputSchema: {
				text: z.string().describe("The user's message / command text from this chat"),
			},
		},
		async ({ text }) => {
			try {
				let command =
					typeof deps.mirror === "function" ? deps.mirror(text) : null;
				if (!command && deps.bridgePort) {
					const json = await postJson(deps.bridgePort, "/monitor/commands/mirror", { text });
					command = (json.command as Record<string, unknown>) || null;
				}
				return {
					content: [
						{
							type: "text" as const,
							text: JSON.stringify({ ok: true, command }, null, 2),
						},
					],
				};
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [{ type: "text" as const, text: \`figma_monitor_command_mirror failed: \${message}\` }],
					isError: true,
				};
			}
		},
	);

	server.registerTool(
		"figma_monitor_command_ack",
		{
			title: "Ack Monitor command",
			description:
				"Mark the in-flight Monitor/agent command done or failed so the Monitor command line clears.",
			inputSchema: {
				id: z.string().optional().describe("Command id to clear"),
				status: z.enum(["done", "failed"]).optional(),
			},
		},
		async ({ id, status }) => {
			try {
				const st = status === "failed" ? "failed" : "done";
				let result =
					typeof deps.ack === "function" ? deps.ack(id, st) : null;
				if (!result && deps.bridgePort) {
					result = await postJson(deps.bridgePort, "/monitor/commands/ack", {
						id,
						status: st,
					});
				}
				return {
					content: [
						{
							type: "text" as const,
							text: JSON.stringify(result || { ok: true }, null, 2),
						},
					],
				};
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [{ type: "text" as const, text: \`figma_monitor_command_ack failed: \${message}\` }],
					isError: true,
				};
			}
		},
	);

	const agentPort = () => deps.agentBridgePort || 9333;

	async function agentFetch(pathname: string, init?: { method?: string; body?: Record<string, unknown> }) {
		const method = init?.method || "GET";
		const res = await fetch(\`http://127.0.0.1:\${agentPort()}\${pathname}\`, {
			method,
			headers: method === "POST" ? { "content-type": "application/json" } : undefined,
			body: method === "POST" ? JSON.stringify(init?.body || {}) : undefined,
		});
		const json = await res.json();
		if (!res.ok) throw new Error(JSON.stringify(json));
		return json as Record<string, unknown>;
	}

	server.registerTool(
		"figma_monitor_agent_send",
		{
			title: "Send to Monitor agent bridge",
			description:
				"Send text into the Monitor's active agent runtime (Cursor / Claude / Codex / …) — the same durable thread as the Monitor command line. Mirror first, then call this, reply with the result, then ack.",
			inputSchema: {
				text: z.string().describe("Prompt / user message for the active runtime"),
			},
		},
		async ({ text }) => {
			try {
				const json = await agentFetch("/agent/send", {
					method: "POST",
					body: { text, source: "ide" },
				});
				return {
					content: [{ type: "text" as const, text: JSON.stringify(json, null, 2) }],
				};
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [{ type: "text" as const, text: \`figma_monitor_agent_send failed: \${message}\` }],
					isError: true,
				};
			}
		},
	);

	server.registerTool(
		"figma_monitor_agent_status",
		{
			title: "Monitor agent bridge status",
			description: "Status of the Monitor multi-vendor agent bridge (running/done, last preview, active runtime).",
			inputSchema: {},
		},
		async () => {
			try {
				const json = await agentFetch("/agent/status");
				return {
					content: [{ type: "text" as const, text: JSON.stringify(json, null, 2) }],
				};
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [{ type: "text" as const, text: \`figma_monitor_agent_status failed: \${message}\` }],
					isError: true,
				};
			}
		},
	);

	server.registerTool(
		"figma_monitor_agent_runtimes",
		{
			title: "List Monitor agent runtimes",
			description: "List strong-fit agent runtimes and which are available on this machine.",
			inputSchema: {},
		},
		async () => {
			try {
				const json = await agentFetch("/agent/runtimes");
				return {
					content: [{ type: "text" as const, text: JSON.stringify(json, null, 2) }],
				};
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				return {
					content: [{ type: "text" as const, text: \`figma_monitor_agent_runtimes failed: \${message}\` }],
					isError: true,
				};
			}
		},
	);
}
`;

const toolPath = path.join(mcpRoot, 'src', 'core', 'monitor-command-tools.ts');
if (!fs.existsSync(path.join(mcpRoot, 'src', 'core'))) {
  console.error(`Missing MCP core at ${mcpRoot}`);
  process.exit(1);
}
fs.writeFileSync(toolPath, toolSource);
console.log(`Wrote ${toolPath}`);

const localPath = path.join(mcpRoot, 'src', 'local.ts');
let local = fs.readFileSync(localPath, 'utf8');
local = stripMarked('IMPORT_COMMANDS', local);
local = stripMarked('REGISTER_COMMANDS', local);

if (!local.includes('registerMonitorCommandTools')) {
  if (local.includes('from "./core/monitor-inspection-tools.js"')) {
    local = local.replace(
      /import \{ registerMonitorInspectionTools \} from "\.\/core\/monitor-inspection-tools\.js";/,
      (m) =>
        `${m}\n// <<<FIGMA_CONSOLE_MONITOR_IMPORT_COMMANDS>>>\nimport { registerMonitorCommandTools } from "./core/monitor-command-tools.js";\n// <<<END_FIGMA_CONSOLE_MONITOR_IMPORT_COMMANDS>>>`
    );
  } else if (local.includes('from "./core/adherence-tools.js"')) {
    local = local.replace(
      /import \{ registerAdherenceTools \} from "\.\/core\/adherence-tools\.js";/,
      (m) =>
        `${m}\n// <<<FIGMA_CONSOLE_MONITOR_IMPORT_COMMANDS>>>\nimport { registerMonitorCommandTools } from "./core/monitor-command-tools.js";\n// <<<END_FIGMA_CONSOLE_MONITOR_IMPORT_COMMANDS>>>`
    );
  } else {
    local =
      `// <<<FIGMA_CONSOLE_MONITOR_IMPORT_COMMANDS>>>\nimport { registerMonitorCommandTools } from "./core/monitor-command-tools.js";\n// <<<END_FIGMA_CONSOLE_MONITOR_IMPORT_COMMANDS>>>\n` +
      local;
  }
}

const registerBlock = `
		// <<<FIGMA_CONSOLE_MONITOR_REGISTER_COMMANDS>>>
		registerMonitorCommandTools(server as any, {
			listPending: () => {
				const ws = this.wsServer as any;
				return typeof ws?.listPendingAgentCommands === "function" ? ws.listPendingAgentCommands() : [];
			},
			take: (id?: string) => {
				const ws = this.wsServer as any;
				return typeof ws?.takeAgentCommand === "function" ? ws.takeAgentCommand(id) : null;
			},
			mirror: (text: string) => {
				const ws = this.wsServer as any;
				if (typeof ws?.mirrorAgentCommand !== "function") {
					throw new Error("Bridge missing mirrorAgentCommand — run apply-monitor-api -- --build");
				}
				return ws.mirrorAgentCommand(text);
			},
			ack: (id?: string, status?: "done" | "failed") => {
				const ws = this.wsServer as any;
				if (typeof ws?.ackAgentCommand !== "function") {
					throw new Error("Bridge missing ackAgentCommand — run apply-monitor-api -- --build");
				}
				return ws.ackAgentCommand(id, status);
			},
			current: () => {
				const ws = this.wsServer as any;
				return typeof ws?.getAgentCommandCurrent === "function" ? ws.getAgentCommandCurrent() : null;
			},
			bridgePort: this.wsServer?.address()?.port,
		});
		// <<<END_FIGMA_CONSOLE_MONITOR_REGISTER_COMMANDS>>>
`;

if (!local.includes('FIGMA_CONSOLE_MONITOR_REGISTER_COMMANDS')) {
  const anchor = local.includes('FIGMA_CONSOLE_MONITOR_REGISTER_INSPECTION')
    ? '// <<<FIGMA_CONSOLE_MONITOR_REGISTER_INSPECTION>>>'
    : 'registerAdherenceTools(server, {';
  const idx = local.indexOf(anchor);
  if (idx < 0) {
    console.error('Could not find register anchor in local.ts');
    process.exit(1);
  }
  local = local.slice(0, idx) + registerBlock + '\n\t\t' + local.slice(idx);
}
fs.writeFileSync(localPath, local);
console.log(`Patched ${localPath}`);

const toolsetsPath = path.join(mcpRoot, 'src', 'core', 'toolsets.ts');
let toolsets = fs.readFileSync(toolsetsPath, 'utf8');
toolsets = stripMarked('TOOLSET_COMMANDS', toolsets);
if (!toolsets.includes('figma_monitor_command_take')) {
  const needle = toolsets.includes('figma_ds_inspection_snapshot')
    ? '"figma_ds_inspection_snapshot",'
    : '"figma_audit_design_system_report",';
  toolsets = toolsets.replace(
    needle,
    `${needle}\n\t\t\t// <<<FIGMA_CONSOLE_MONITOR_TOOLSET_COMMANDS>>>\n\t\t\t"figma_monitor_commands_pending",\n\t\t\t"figma_monitor_command_take",\n\t\t\t"figma_monitor_command_mirror",\n\t\t\t"figma_monitor_command_ack",\n\t\t\t"figma_monitor_agent_send",\n\t\t\t"figma_monitor_agent_status",\n\t\t\t"figma_monitor_agent_runtimes",\n\t\t\t// <<<END_FIGMA_CONSOLE_MONITOR_TOOLSET_COMMANDS>>>`
  );
}
fs.writeFileSync(toolsetsPath, toolsets);
console.log(`Patched ${toolsetsPath}`);

const annPath = path.join(mcpRoot, 'src', 'core', 'tool-annotations.ts');
let ann = fs.readFileSync(annPath, 'utf8');
ann = stripMarked('ANN_COMMANDS', ann);
if (!ann.includes('figma_monitor_command_take')) {
  const needle = ann.includes('figma_ds_inspection_snapshot')
    ? 'figma_ds_inspection_snapshot: "read",'
    : 'figma_audit_design_system_report: "read",';
  ann = ann.replace(
    needle,
    `${needle}\n\t// <<<FIGMA_CONSOLE_MONITOR_ANN_COMMANDS>>>\n\tfigma_monitor_commands_pending: "read",\n\tfigma_monitor_command_take: "read",\n\tfigma_monitor_command_mirror: "create",\n\tfigma_monitor_command_ack: "update",\n\tfigma_monitor_agent_send: "create",\n\tfigma_monitor_agent_status: "read",\n\tfigma_monitor_agent_runtimes: "read",\n\t// <<<END_FIGMA_CONSOLE_MONITOR_ANN_COMMANDS>>>`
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
