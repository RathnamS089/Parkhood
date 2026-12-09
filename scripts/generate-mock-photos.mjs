// Generates the flat SVG illustrations used as MOCK parking photos.
// Run: node scripts/generate-mock-photos.mjs  (output: public/mock/parking)
import { mkdirSync, writeFileSync } from "node:fs";

const out = new URL("../public/mock/parking/", import.meta.url);
mkdirSync(out, { recursive: true });

const palettes = [
  { sky: "#dcefe6", wall: "#f3e6cf", roof: "#b5523b", ground: "#cfd3cf", car: "#d64545", plant: "#3f8f5f", gate: "#2f3a40" },
  { sky: "#e4ecf5", wall: "#e9edf0", roof: "#41566b", ground: "#c9ccc6", car: "#2f6fb0", plant: "#4c9a63", gate: "#1f2a30" },
  { sky: "#f2ece0", wall: "#f7efe2", roof: "#8a5a3c", ground: "#d6d1c6", car: "#f2f2ee", plant: "#5c8f3f", gate: "#3a3430" },
  { sky: "#e6f1ea", wall: "#dfe8dd", roof: "#2f6b55", ground: "#cdd2cb", car: "#3a3f44", plant: "#2f7d4f", gate: "#24302b" },
];

const label = `<g><rect x="16" y="560" width="230" height="26" rx="13" fill="#000" opacity=".55"/><text x="30" y="578" font-family="system-ui,sans-serif" font-size="14" fill="#fff">Illustration · demo listing</text></g>`;
const svg = (body, p) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600"><rect width="800" height="600" fill="${p.sky}"/>${body}${label}</svg>`;

const car = (x, y, c, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="0" y="40" width="260" height="70" rx="22" fill="${c}"/><path d="M45 42 L80 0 H180 L215 42 Z" fill="${c}"/><path d="M62 40 L88 10 H128 V40 Z M138 40 V10 H172 L198 40 Z" fill="#cfe3ef"/><circle cx="60" cy="112" r="26" fill="#22262a"/><circle cx="200" cy="112" r="26" fill="#22262a"/><circle cx="60" cy="112" r="10" fill="#9aa1a6"/><circle cx="200" cy="112" r="10" fill="#9aa1a6"/><rect x="236" y="60" width="18" height="10" rx="4" fill="#ffd98a"/></g>`;
const scooter = (x, y, c) => `<g transform="translate(${x} ${y})"><circle cx="20" cy="90" r="22" fill="#22262a"/><circle cx="150" cy="90" r="22" fill="#22262a"/><path d="M20 90 Q60 40 110 60 L150 90" stroke="${c}" stroke-width="22" fill="none" stroke-linecap="round"/><rect x="50" y="30" width="60" height="16" rx="8" fill="#2a2f33"/><path d="M140 60 L130 0" stroke="#2a2f33" stroke-width="8" stroke-linecap="round"/></g>`;
const plant = (x, y, p) => `<g transform="translate(${x} ${y})"><rect x="-14" y="40" width="28" height="30" rx="4" fill="#b4673f"/><circle cx="0" cy="22" r="28" fill="${p.plant}"/><circle cx="-18" cy="36" r="18" fill="${p.plant}"/><circle cx="18" cy="36" r="18" fill="${p.plant}"/></g>`;
const house = (p) => `<rect x="420" y="170" width="380" height="260" fill="${p.wall}"/><path d="M400 180 L610 60 L820 180 Z" fill="${p.roof}"/><rect x="480" y="230" width="80" height="80" fill="#9fc3d6"/><rect x="620" y="240" width="90" height="190" fill="#8b5e3c"/><rect x="0" y="430" width="800" height="170" fill="${p.ground}"/>`;

const scenes = {
  driveway: (p) => svg(`${house(p)}<path d="M40 600 L180 430 H420 L520 600 Z" fill="#b9bdb8"/><path d="M200 600 L270 430" stroke="#fff" stroke-width="5" stroke-dasharray="20 18" opacity=".7"/>${car(140, 380, p.car, 1.05)}${plant(80, 360, p)}${plant(740, 370, p)}`, p),
  carport: (p) => svg(`${house(p)}<rect x="60" y="210" width="12" height="230" fill="#5b6166"/><rect x="380" y="210" width="12" height="230" fill="#5b6166"/><path d="M40 210 L420 180 L420 205 L40 232 Z" fill="${p.roof}"/><rect x="60" y="430" width="330" height="20" fill="#a9ada8"/>${car(95, 300, p.car, 1)}<rect x="300" y="330" width="34" height="46" rx="6" fill="#2f3a40"/><path d="M317 376 v30" stroke="#2f3a40" stroke-width="4"/>${plant(740, 370, p)}`, p),
  basement: (p) => svg(`<rect width="800" height="600" fill="#5d6468"/><rect y="0" width="800" height="60" fill="#4b5155"/><rect x="0" y="380" width="800" height="220" fill="#7b8285"/><rect x="250" y="60" width="40" height="320" fill="#8d9497"/><path d="M250 120 h40 M250 160 h40" stroke="#f2c94c" stroke-width="10"/><path d="M320 600 L360 380 M720 600 L690 380" stroke="#f4f4f0" stroke-width="8"/><text x="500" y="560" font-family="system-ui,sans-serif" font-size="64" font-weight="700" fill="#f4f4f0" opacity=".85">B-7</text>${car(390, 260, p.car, 1.05)}<rect x="60" y="70" width="120" height="14" rx="7" fill="#fff6c7" opacity=".9"/><rect x="560" y="70" width="120" height="14" rx="7" fill="#fff6c7" opacity=".9"/>`, p),
  bike: (p) => svg(`${house(p)}<rect x="0" y="330" width="420" height="100" fill="${p.wall}" stroke="#c9bfae" stroke-width="4"/><path d="M0 330 h420" stroke="#b9ad98" stroke-width="10"/><rect x="120" y="430" width="220" height="170" fill="#b9bdb8"/>${scooter(150, 380, p.car)}${plant(60, 360, p)}`, p),
  entrance: (p) => svg(`<rect x="0" y="430" width="800" height="170" fill="${p.ground}"/><rect x="80" y="120" width="70" height="320" fill="${p.wall}" stroke="#c8bfae" stroke-width="4"/><rect x="650" y="120" width="70" height="320" fill="${p.wall}" stroke="#c8bfae" stroke-width="4"/>${Array.from({ length: 16 }, (_, i) => `<rect x="${160 + i * 30}" y="170" width="10" height="260" fill="${p.gate}"/>`).join("")}<rect x="150" y="170" width="500" height="12" fill="${p.gate}"/><rect x="150" y="300" width="500" height="10" fill="${p.gate}"/><rect x="660" y="190" width="50" height="34" rx="4" fill="#fff"/><text x="670" y="214" font-family="system-ui,sans-serif" font-size="18" font-weight="700" fill="#333">14</text><circle cx="115" cy="100" r="18" fill="#ffe38a"/>${plant(40, 380, p)}${plant(760, 380, p)}`, p),
  street: (p) => svg(`<rect x="0" y="380" width="800" height="220" fill="#8f9594"/><path d="M0 490 H800" stroke="#f4f4f0" stroke-width="6" stroke-dasharray="40 30"/><rect x="0" y="360" width="800" height="24" fill="#c9ccc6"/>${[0, 1, 2, 3].map((i) => `<rect x="${20 + i * 200}" y="${140 + (i % 2) * 40}" width="170" height="${220 - (i % 2) * 40}" fill="${i % 2 ? p.wall : "#e8e2d6"}"/><path d="M${10 + i * 200} ${145 + (i % 2) * 40} L${105 + i * 200} ${90 + (i % 2) * 40} L${200 + i * 200} ${145 + (i % 2) * 40}Z" fill="${p.roof}"/>`).join("")}${plant(180, 300, p)}${plant(590, 300, p)}<path d="M400 360 v-260" stroke="#555" stroke-width="8"/><rect x="380" y="90" width="60" height="16" rx="6" fill="#555"/>`, p),
};

for (const [name, fn] of Object.entries(scenes)) {
  palettes.forEach((p, i) => writeFileSync(new URL(`${name}-${i}.svg`, out), fn(p)));
}
console.log("wrote", Object.keys(scenes).length * palettes.length, "illustrations");
