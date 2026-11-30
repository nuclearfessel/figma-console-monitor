/**
 * QA: exported code → edit prop → parse → preview updates; unknown component fails closed.
 */
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const { loadContractsFromProfile } = require('../companion/lib/load-contracts.js');
const { compileCatalog } = require('../companion/lib/compile-catalog.js');
const { exportCode } = require('../companion/lib/export-code.js');
const { parseExportedCode } = require('../companion/lib/parse-exported-code.js');
const { composeMessagesFromNodes } = require('../companion/lib/compose-surface.js');
const { buildHostedPreview } = require('../companion/lib/hosts/index.js');
const { resolvePreviewConfig } = require('../companion/lib/hosts/resolve-preview-config.js');

function fail(msg) {
  console.error('FAIL', msg);
  process.exit(2);
}

const loaded = loadContractsFromProfile();
if (!loaded.ok) fail(loaded.error || 'no profile');

const catalog = compileCatalog(loaded);
const previewCfg = resolvePreviewConfig(loaded.profile);
const format = loaded.profile?.preview?.code?.format || 'jsx';
const classPrefix = previewCfg.classPrefix || '';

const hasButton = Boolean(catalog.components.Button);
const hasInput = Boolean(catalog.components.InputField);
if (!hasButton || !hasInput) fail('fixture catalog needs Button and InputField');

const seedMessages = [
  {
    version: 'v1.0',
    createSurface: { surfaceId: 'qa-edit', catalogId: catalog.catalogId },
  },
  {
    version: 'v1.0',
    updateComponents: {
      surfaceId: 'qa-edit',
      components: [
        { id: 'root', component: 'Column', gap: 'md', children: ['heading', 'c0', 'c1'] },
        { id: 'heading', component: 'Text', text: 'QA edit', variant: 'h2' },
        { id: 'c0', component: 'InputField', label: 'Email', placeholder: 'you@example.com' },
        { id: 'c1', component: 'Button', label: 'Subscribe', variant: 'primary' },
      ],
    },
  },
];

const exported = exportCode(catalog, seedMessages, {
  profileName: loaded.profile?.name || 'QA',
  format,
  importFrom: '@/components',
  classPrefix,
});

if (!exported.code || !/Button/.test(exported.code)) {
  fail('export did not include Button');
}

const tweaked = exported.code.replace(/label="Subscribe"/, 'label="Join now"');
if (tweaked === exported.code) fail('could not tweak Button label in export');

const parsed = parseExportedCode({
  code: tweaked,
  format,
  catalog,
  classPrefix,
});
if (!parsed.ok) fail(`parse failed: ${(parsed.errors || []).join('; ')}`);

const buttonNode = parsed.nodes.find((n) => n.component === 'Button');
if (!buttonNode) fail('parsed nodes missing Button');
if (buttonNode.label !== 'Join now') {
  fail(`expected Button label "Join now", got ${JSON.stringify(buttonNode.label)}`);
}

const composed = composeMessagesFromNodes(catalog, parsed.nodes, {
  priorMessages: seedMessages,
});
if (!composed.ok) fail(`compose failed: ${(composed.errors || []).join('; ')}`);

const preview = buildHostedPreview({
  dsRoot: loaded.profile.dsRoot,
  profile: loaded.profile,
  catalog,
  messages: composed.messages,
  theme: 'sds-light',
});
const html = preview.html || '';
if (!html.includes('Join now')) {
  fail('preview HTML missing updated label "Join now"');
}

const invented = tweaked.replace(/<Button\b/, '<FakeThing').replace(/<\/Button>/, '</FakeThing>');
const bad = parseExportedCode({
  code: invented.includes('FakeThing') ? invented : `${tweaked}\n<FakeThing label="nope" />`,
  format,
  catalog,
  classPrefix,
});
if (bad.ok) fail('invented FakeThing should fail closed');
if (!(bad.errors || []).some((e) => /FakeThing|unknown component/i.test(e))) {
  fail(`expected unknown-component error, got: ${(bad.errors || []).join('; ')}`);
}

console.log('OK code-edit roundtrip format=' + format + ' nodes=' + parsed.nodes.length);
