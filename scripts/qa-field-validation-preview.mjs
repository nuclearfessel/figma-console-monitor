import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const { loadContractsFromProfile } = require('../companion/lib/load-contracts.js');
const { compileCatalog } = require('../companion/lib/compile-catalog.js');
const { parseExportedCode } = require('../companion/lib/parse-exported-code.js');
const { composeMessagesFromNodes } = require('../companion/lib/compose-surface.js');
const { buildHostedPreview } = require('../companion/lib/hosts/index.js');

const loaded = loadContractsFromProfile();
if (!loaded.ok) {
  console.error(loaded.error);
  process.exit(1);
}
const catalog = compileCatalog(loaded);
const code = `import { InputField } from '@/components';

export function GeneratedExperience() {
  return (
    <InputField
      label="Email"
      showError
      error="Enter a valid email"
      showDescription
      description="We never share this."
    />
  );
}
`;
const parsed = parseExportedCode({ code, format: 'jsx', catalog });
if (!parsed.ok) {
  console.error('parse', parsed.errors);
  process.exit(2);
}
const composed = composeMessagesFromNodes(catalog, parsed.nodes);
const preview = buildHostedPreview({
  dsRoot: loaded.profile.dsRoot,
  profile: loaded.profile,
  catalog,
  messages: composed.messages,
  theme: 'sds-light',
});
const html = preview.html || '';
const checks = [
  ['node.showError', parsed.nodes[0]?.showError === true],
  ['field--error', html.includes('sds-field--error')],
  ['error text', html.includes('Enter a valid email')],
  ['description', html.includes('We never share this.')],
];
for (const [name, ok] of checks) {
  console.log(ok ? 'OK' : 'FAIL', name);
  if (!ok) process.exit(2);
}
console.log('OK field validation preview');
