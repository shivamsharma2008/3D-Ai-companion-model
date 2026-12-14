import fs from 'node:fs';
import ts from 'typescript';
const source=fs.readFileSync('src/lib/navigation.ts','utf8');
const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
fs.writeFileSync('browser-extension/navigation.js','// Generated from src/lib/navigation.ts; run node scripts/build-browser-extension.mjs after navigation policy changes.\n'+output);
console.log('Generated the shared extension navigation policy.');
