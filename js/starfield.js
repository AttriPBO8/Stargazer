// Static background star field: drawn once (and on resize), never animated, so it costs
// nothing while scrolling. Deterministic so the sky doesn't reshuffle on every resize.
const canvas = document.getElementById('starfield');
function draw() {
  if (!canvas) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = window.innerWidth, h = window.innerHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const count = Math.round((w * h) / 2600);
  for (let i = 0; i < count; i++) {
    const x = rnd() * w, y = rnd() * h;
    const m = rnd() ** 3; // mostly faint stars, a few bright ones
    const r = 0.35 + m * 1.25;
    const tint = rnd();
    g.fillStyle = tint < 0.12 ? `rgba(255,214,170,${0.25 + m * 0.7})` : tint < 0.24 ? `rgba(170,200,255,${0.25 + m * 0.7})` : `rgba(235,240,255,${0.18 + m * 0.75})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
}
let t;
window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(draw, 200); });
draw();
