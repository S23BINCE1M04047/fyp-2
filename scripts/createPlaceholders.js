const fs = require('fs');
const path = require('path');

const targets = [
  path.join(__dirname, '../public/assets/images'),
  path.join(__dirname, '../website/assets/images')
];

function createSvg(title, subtitle, width = 800, height = 600, isPortrait = false) {
  const accentColor = isPortrait ? '#38bdf8' : '#20c5e8';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#04070d"/>
      <stop offset="50%" stop-color="#0c1626"/>
      <stop offset="100%" stop-color="#080f1d"/>
    </linearGradient>
    <linearGradient id="grid" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${accentColor}" stop-opacity="0.15"/>
      <stop offset="100%" stop-color="${accentColor}" stop-opacity="0.02"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bg)"/>
  
  <!-- Aerospace Grid Overlay -->
  <g stroke="rgba(32, 197, 232, 0.08)" stroke-width="1">
    <line x1="0" y1="${height * 0.25}" x2="${width}" y2="${height * 0.25}"/>
    <line x1="0" y1="${height * 0.5}" x2="${width}" y2="${height * 0.5}"/>
    <line x1="0" y1="${height * 0.75}" x2="${width}" y2="${height * 0.75}"/>
    <line x1="${width * 0.25}" y1="0" x2="${width * 0.25}" y2="${height}"/>
    <line x1="${width * 0.5}" y1="0" x2="${width * 0.5}" y2="${height}"/>
    <line x1="${width * 0.75}" y1="0" x2="${width * 0.75}" y2="${height}"/>
  </g>

  <!-- Reticle & Tech Elements -->
  <circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) * 0.28}" fill="none" stroke="${accentColor}" stroke-opacity="0.2" stroke-dasharray="4,4"/>
  <circle cx="${width / 2}" cy="${height / 2}" r="6" fill="${accentColor}"/>
  <line x1="${width / 2 - 20}" y1="${height / 2}" x2="${width / 2 + 20}" y2="${height / 2}" stroke="${accentColor}" stroke-width="1.5"/>
  <line x1="${width / 2}" y1="${height / 2 - 20}" x2="${width / 2}" y2="${height / 2 + 20}" stroke="${accentColor}" stroke-width="1.5"/>

  <!-- Typography -->
  <text x="${width / 2}" y="${height / 2 + 80}" text-anchor="middle" font-family="'Inter', -apple-system, sans-serif" font-size="20" font-weight="700" fill="#f0f4f8" letter-spacing="2">${title}</text>
  <text x="${width / 2}" y="${height / 2 + 110}" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="12" font-weight="500" fill="${accentColor}" letter-spacing="1.5">${subtitle}</text>
  <text x="${width / 2}" y="${height - 24}" text-anchor="middle" font-family="'JetBrains Mono', monospace" font-size="10" fill="#475569" letter-spacing="2">AEGIS-7 AUTONOMOUS AEROSPACE PLATFORM</text>
</svg>`;
}

const items = [
  { dir: 'hero', name: 'aegis-hero.svg', title: 'AEGIS-7 AUTONOMOUS UAV', subtitle: 'AEROSPACE SURVEILLANCE & RESILIENCE PLATFORM', w: 1920, h: 1080 },
  { dir: 'team', name: 'ali-aman.svg', title: 'ALI AMAN NIZAMI', subtitle: 'PROJECT DEVELOPER / RESEARCHER', w: 600, h: 600, portrait: true },
  { dir: 'team', name: 'rauf-azam.svg', title: 'RAUF AZAM', subtitle: 'PROJECT DEVELOPER / RESEARCHER', w: 600, h: 600, portrait: true },
  { dir: 'team', name: 'saood-shuraim.svg', title: 'SAOOD SHURAIM', subtitle: 'PROJECT DEVELOPER / RESEARCHER', w: 600, h: 600, portrait: true },
  { dir: 'supervisor', name: 'dr-iftikhar-rasheed.svg', title: 'DR. IFTIKHAR RASHEED', subtitle: 'PROJECT SUPERVISOR • TOP 2% SCIENTIST', w: 600, h: 600, portrait: true },
  { dir: 'product', name: 'mission-control.svg', title: 'MISSION CONTROL DASHBOARD', subtitle: 'AUTONOMOUS PATROL & TACTICAL MAP', w: 1280, h: 800 },
  { dir: 'product', name: '3d-simulator.svg', title: '3D FLIGHT SIMULATOR', subtitle: 'SYNCHRONIZED THREE.JS DIGITAL TWIN', w: 1280, h: 800 },
  { dir: 'product', name: 'ai-surveillance.svg', title: 'AI SURVEILLANCE & BIOMETRICS', subtitle: 'LOCAL-FIRST TENSORFLOW.JS COMPUTER VISION', w: 1280, h: 800 },
  { dir: 'product', name: 'rf-resilience.svg', title: 'RF RESILIENCE ENGINE', subtitle: 'MULTI-BAND FREQUENCY JAMMING RECOVERY', w: 1280, h: 800 },
  { dir: 'product', name: 'research-analytics.svg', title: 'RESEARCH ANALYTICS & TRIALS', subtitle: 'BENCHMARK SCENARIOS & EXPORTABLE DATASETS', w: 1280, h: 800 }
];

targets.forEach(baseDir => {
  items.forEach(item => {
    const dir = path.join(baseDir, item.dir);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const content = createSvg(item.title, item.subtitle, item.w, item.h, item.portrait);
    fs.writeFileSync(path.join(dir, item.name), content, 'utf8');
  });
});

console.log('Aerospace placeholders created successfully.');
