import fs from 'fs';
import path from 'path';

const ROOT = '/home/antigravity/apex-horizon';
const DIST_DIR = path.join(ROOT, 'dist');
fs.mkdirSync(DIST_DIR, { recursive: true });

// 1. Convert official vendored Three.js r168 ES module into an Android-WebView file:// safe IIFE exposing window.THREE
const threeSrc = fs.readFileSync(path.join(ROOT, 'vendor/three.module.min.js'), 'utf8');
const exportMatch = threeSrc.match(/export\s*\{([^}]+)\}\s*;?\s*$/);
if (!exportMatch) {
  throw new Error('Could not locate trailing export{...} in vendor/three.module.min.js');
}
const exportPairs = exportMatch[1]
  .split(',')
  .map((entry) => entry.trim())
  .filter(Boolean)
  .map((entry) => {
    const parts = entry.split(/\s+as\s+/);
    if (parts.length === 2) return `${parts[1].trim()}:${parts[0].trim()}`;
    return `${parts[0].trim()}:${parts[0].trim()}`;
  });

const threeBody = threeSrc.slice(0, exportMatch.index);
const threeIIFE = `window.THREE=(function(){\n${threeBody}\nreturn {${exportPairs.join(',')}};\n})();`;

// 2. Wrap vendored Three.js Reflector (r168) cleanly using window.THREE
const reflectorRaw = fs.readFileSync(path.join(ROOT, 'vendor/Reflector.js'), 'utf8');
const reflectorBody = reflectorRaw
  .replace(/^import\s*\{[\s\S]*?\}\s*from\s*['"]three['"];?\s*/m, '')
  .replace(/export\s*\{\s*Reflector\s*\}\s*;?\s*$/m, '');
const reflectorBlock = `// === vendor/Reflector.js ===
const Reflector = (function() {
const { Color, Matrix4, Mesh, PerspectiveCamera, Plane, ShaderMaterial, UniformsUtils, Vector3, Vector4, WebGLRenderTarget, HalfFloatType } = THREE;
${reflectorBody}
return Reflector;
})();`;

// 3. Concatenate our modular source files cleanly in dependency order, stripping ES import/export syntax
const moduleOrder = [
  'src/audio.js',
  'src/bridge.js',
  'src/track.js',
  'src/puddles.js',
  'src/environment.js',
  'src/car.js',
  'src/physics.js',
  'src/vfx.js',
  'src/main.js',
];

function stripModuleSyntax(code) {
  return code
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^export\s+(class|function|const|let|var)\s+/gm, '$1 ');
}

const gameBundle = [
  reflectorBlock,
  ...moduleOrder.map((rel) => {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    return `// === ${rel} ===\n${stripModuleSyntax(content)}`;
  }),
].join('\n\n');

const wrappedGame = `(function(){\nconst THREE = window.THREE;\n${gameBundle}\n})();`;

// 4. Inject into template.html cleanly (preventing accidental </script> termination)
const template = fs.readFileSync(path.join(ROOT, 'src/template.html'), 'utf8');
const safeThree = threeIIFE.replace(/<\/script>/gi, '<\\/script>');
const safeGame = wrappedGame.replace(/<\/script>/gi, '<\\/script>');

const finalHtml = template.replace(
  '<!-- __INLINE_BUNDLE__ -->',
  () => `<script>\n${safeThree}\n</script>\n<script>\n${safeGame}\n</script>`
);

const outFile = path.join(DIST_DIR, 'index.html');
const rootOutFile = path.join(ROOT, 'index.html');
fs.writeFileSync(outFile, finalHtml, 'utf8');
fs.writeFileSync(rootOutFile, finalHtml, 'utf8');

const sizeKb = (Buffer.byteLength(finalHtml, 'utf8') / 1024).toFixed(1);
console.log(`Built 100% offline standalone bundle: ${outFile} & ${rootOutFile} (${sizeKb} KB)`);
