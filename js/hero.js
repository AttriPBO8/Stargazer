// The hero: a one-line verdict for tonight plus the "Tonight horizon", a dusk-to-dawn
// band painted in the real twilight colours, with cloud cover, the Moon's path, the
// best viewing window, a "now" marker and pins for the user's starred events.
import { esc, fmtTime, fmtHour, fmtDate, fmtWeekday, fmtDuration, compass, HOUR, DAY } from './util.js';
import { A, observer, sunAlt, moonAlt, moonInfo, phaseEmoji, moonFreeDark } from './astro.js';
import { tonightRows, tonightSummary, nightOutlook, hourlyRows, wmo } from './cards/weather.js';
import { auroraAssessment } from './cards/aurora.js';
import { planetsTonight } from './cards/planets.js';
import { showerList } from './cards/meteors.js';
import { eclipseData } from './cards/eclipses.js';
import { allPasses } from './cards/satellites.js';
import { milkyWayCore } from './cards/darkness.js';
import { launchList } from './cards/launches.js';

let animated = false; // the dusk-to-dawn sweep plays once per page load

/** Visible window for the band: sunset−40 min … sunrise+40 min, or the next 12 h near the poles. */
function windowOf(ctx) {
  const n = ctx.night;
  if (!n.sunset || !n.sunrise || n.winEnd - n.winStart > 20 * HOUR) return [new Date(+ctx.now - HOUR), new Date(+ctx.now + 11 * HOUR)];
  return [new Date(+n.winStart - 40 * 60e3), new Date(+n.winEnd + 40 * 60e3)];
}

// Sky colour by solar altitude (piecewise-linear in RGB): day → sunset glow → blue hour → night.
const SKY = [[10, [92, 124, 196]], [0, [222, 136, 98]], [-4, [118, 84, 140]], [-8, [52, 62, 128]], [-12, [24, 32, 82]], [-18, [9, 13, 38]], [-90, [5, 7, 22]]];
function skyRGB(alt) {
  if (alt >= SKY[0][0]) return SKY[0][1];
  for (let i = 0; i < SKY.length - 1; i++) {
    const [a1, c1] = SKY[i], [a2, c2] = SKY[i + 1];
    if (alt <= a1 && alt >= a2) {
      const f = (a1 - alt) / (a1 - a2);
      return c1.map((v, k) => Math.round(v + (c2[k] - v) * f));
    }
  }
  return SKY[SKY.length - 1][1];
}

/** Longest run of hours that are dark, mostly clear and free of a bright Moon. */
function primeTime(ctx, rows) {
  const n = ctx.night;
  if (!n.dark || !rows.length) return null;
  const obs = observer(ctx.loc);
  let best = null, cur = null;
  for (const r of rows) {
    const t = +r.t;
    const inDark = t >= +n.dark[0] - 30 * 60e3 && t <= +n.dark[1];
    const moonOk = moonAlt(r.t, obs) < 0 || A().Illumination(A().Body.Moon, r.t).phase_fraction < 0.3;
    const ok = inDark && moonOk && (r.cloud ?? 100) <= 40 && (r.pop ?? 0) < 40 && t + HOUR > +ctx.now;
    if (ok) {
      cur = cur ? { ...cur, to: t + HOUR } : { from: t, to: t + HOUR };
      if (!best || cur.to - cur.from > best.to - best.from) best = cur;
    } else cur = null;
  }
  if (!best) return null;
  const from = new Date(Math.max(best.from, +n.dark[0], +ctx.now));
  const to = new Date(Math.min(best.to, +n.dark[1]));
  return to - from >= 45 * 60e3 ? { from, to } : null;
}

/** Event pins for the starred sections (or a sensible default set). */
function collectPins(ctx, ids, from, to) {
  const inWin = (t) => t && +t >= +from && +t <= +to;
  const pins = [];
  const want = (id) => ids.includes(id);
  const n = ctx.night;
  if (want('satellites')) {
    const sats = allPasses(ctx) || [];
    for (const s of sats) for (const p of s.passes.filter((p) => inWin(p.start.t)).slice(0, s.id === 25544 ? 3 : 1)) {
      pins.push({ t: p.start.t, icon: '🛰️', title: `${s.name} pass`, detail: `${fmtTime(p.start.t)} · ${compass(p.start.az)} → ${compass(p.end.az)} · max ${Math.round(p.max.el)}° · mag ${p.mag.toFixed(1)}`, level: p.max.el >= 40 ? 'good' : 'ok', card: 'satellites' });
    }
  }
  if (want('planets') || want('sky')) {
    for (const p of planetsTonight(ctx.loc, n, ctx.now).filter((p) => p.best && p.nakedEye && p.best.alt > 12 && inWin(p.best.t))) {
      pins.push({ t: p.best.t, icon: p.icon, glyph: true, title: `${p.name} highest`, detail: `${fmtTime(p.best.t)} · ${Math.round(p.best.alt)}° in the ${compass(p.best.az)} · mag ${p.mag.toFixed(1)}`, level: 'info', card: 'planets' });
    }
  }
  if (want('meteors')) {
    for (const s of showerList(ctx.loc, ctx.now).filter((s) => s.visible && s.active && inWin(s.best.t))) {
      pins.push({ t: s.best.t, icon: '☄️', title: `${s.name}`, detail: `Best ${fmtTime(s.best.t)} · ~${Math.max(1, Math.round(s.best.rate))}/hr here${+s.peak - +ctx.now < 2 * DAY && +s.peak > +ctx.now - DAY ? ' · peak night' : ''}`, level: s.best.rate >= 15 ? 'good' : 'ok', card: 'meteors' });
    }
  }
  if (want('darkness')) {
    const mw = milkyWayCore(ctx.loc, n);
    if (mw?.first && inWin(mw.best.t)) pins.push({ t: mw.best.t, icon: '🌌', title: 'Milky Way core', detail: `Up ${fmtTime(mw.first)}–${fmtTime(mw.last)} · highest ${Math.round(mw.best.alt)}° ${compass(mw.best.az)}`, level: 'good', card: 'darkness' });
  }
  if (want('aurora') && (ctx.data.kp?.value || ctx.data.ovation?.value) && n.dark) {
    const a = auroraAssessment(ctx);
    if (a.score >= 1) {
      const mid = new Date((+n.dark[0] + +n.dark[1]) / 2);
      pins.push({ t: mid, icon: '🟢', title: `Aurora: ${a.label}`, detail: `Kp ${a.maxTonight?.toFixed(1) ?? '—'} (need ≈ ${a.need}) · watch the ${ctx.loc.lat >= 0 ? 'northern' : 'southern'} sky around midnight`, level: a.level, card: 'aurora' });
    }
  }
  if (want('moon')) {
    const m = moonInfo(ctx.loc, ctx.now);
    const e = phaseEmoji(m.phaseAngle);
    if (inWin(m.rise)) pins.push({ t: m.rise, icon: e, title: 'Moonrise', detail: `${fmtTime(m.rise)} · ${Math.round(m.fraction * 100)}% lit`, level: 'info', card: 'moon' });
    if (inWin(m.set)) pins.push({ t: m.set, icon: e, title: 'Moonset', detail: `${fmtTime(m.set)} · ${Math.round(m.fraction * 100)}% lit`, level: 'info', card: 'moon' });
  }
  if (want('launches')) {
    for (const l of launchList(ctx).filter((l) => (l.visible || l.jellyfish) && inWin(l.net))) pins.push({ t: l.net, icon: '🚀', title: 'Launch may be visible', detail: `${l.name} · ${fmtTime(l.net)}`, level: 'good', card: 'launches' });
  }
  if (want('eclipses')) {
    for (const e of eclipseData(ctx.loc, ctx.now).lunar.filter((e) => e.visible && inWin(e.peak))) pins.push({ t: e.peak, icon: '🌘', title: `${e.kind} lunar eclipse`, detail: `Peak ${fmtTime(e.peak)}`, level: 'good', card: 'eclipses' });
  }
  return pins.sort((a, b) => a.t - b.t);
}

/** Headline sentence and its tone. Honest: it only claims what the forecast supports. */
function verdict(ctx, s, prime) {
  const n = ctx.night;
  const w = ctx.data.weather;
  if (!w || w.status === 'loading') return { html: 'Reading tonight’s sky…', level: 'info' };
  if (!n.dark) return { html: `<em>Twilight</em> all night. Bright stars and planets only.`, level: 'warn' };
  if (!s || s.avg == null) return { html: `Dark from ${fmtTime(n.dark[0])} to ${fmtTime(n.dark[1])}.`, level: 'info' };
  const allNight = prime && prime.to - prime.from > 0.8 * (+n.dark[1] - Math.max(+n.dark[0], +ctx.now));
  if (prime && allNight) return { html: `<em>Clear</em> and dark all night.`, level: 'good' };
  if (prime) return { html: `<em>Clear</em> and dark from ${fmtTime(prime.from)} to ${fmtTime(prime.to)}.`, level: 'good' };
  const wet = s.rows.some((r) => (r.pop ?? 0) >= 50 && +r.t >= +ctx.now - HOUR);
  if (wet) return { html: `<em>Showers</em> likely${s.best ? `. Best chance of a gap around ${fmtTime(s.best.t)}` : ''}.`, level: 'warn' };
  if (s.avg >= 60) return { html: `<em>Clear</em> skies, but a bright Moon.`, level: 'ok' };
  if (s.avg >= 40) return { html: `<em>Patchy</em> clouds${s.best ? `. Best gap around ${fmtTime(s.best.t)}` : ''}.`, level: 'ok' };
  const nights = nightOutlook(ctx);
  const better = nights.slice(1).filter((x) => x.score >= 55).sort((a, b) => b.score - a.score)[0];
  return { html: `<em>Cloudy</em> tonight.${better ? ` ${fmtWeekday(better.date)} looks better.` : ''}`, level: 'bad' };
}

/** Current temperature (fresh "current" reading, else the nearest forecast hour), feels-like and tonight's low. */
function tempBlock(ctx, rows) {
  const w = ctx.data.weather;
  if (!w || w.status === 'loading') return '<div class="hero-temp is-loading" aria-hidden="true"><span class="t-num">--°</span></div>';
  if (w.status !== 'ok') return '';
  const imp = ctx.units === 'imperial';
  const deg = (c) => (c == null ? null : String(Math.round(imp ? c * 1.8 + 32 : c) + 0).replace('-', '−')); // true minus sign
  const cur = w.value.current || {};
  let t = null, feels = null, code = null, wind = null;
  if (cur.time && Math.abs(+ctx.now - cur.time * 1000) < 2 * HOUR && cur.temperature_2m != null) {
    ({ temperature_2m: t, apparent_temperature: feels, weather_code: code, wind_speed_10m: wind } = cur);
  } else {
    const near = hourlyRows(w.value).reduce((b, r) => (!b || Math.abs(r.t - ctx.now) < Math.abs(b.t - ctx.now) ? r : b), null);
    if (near && Math.abs(near.t - ctx.now) < 2 * HOUR) ({ temp: t, feels, code, wind } = near);
  }
  if (t == null) return '';
  const temps = rows.map((r) => r.temp).filter((x) => x != null);
  const low = temps.length ? Math.min(...temps) : null;
  const [desc, icon] = code != null ? wmo(code) : ['', ''];
  const u = imp ? 'F' : 'C';
  const fl = deg(feels);
  return `<div class="hero-temp" aria-label="Temperature now ${deg(t)} degrees ${u}${fl != null ? `, feels like ${fl}` : ''}${low != null ? `, tonight's low ${deg(low)}` : ''}">
    <span class="t-num">${deg(t)}<sup>°${u}</sup></span>
    <div class="t-meta">
      ${desc ? `<span class="t-cond">${icon} ${esc(desc)}</span>` : ''}
      <span>${fl != null ? `Feels like <b>${fl}°</b>` : ''}${low != null ? `${fl != null ? ' · ' : ''}Tonight's low <b>${deg(low)}°</b>` : ''}</span>
      ${wind != null ? `<span>Wind <b>${Math.round(imp ? wind / 1.609 : wind)} ${imp ? 'mph' : 'km/h'}</b></span>` : ''}
    </div>
  </div>`;
}

export function livePill(ctx) {
  const n = ctx.night, now = +ctx.now;
  if (!n) return null;
  if (!n.dark) return { text: n.polarKind === 'midnight-sun' ? 'Midnight sun' : 'Twilight night', level: 'warn' };
  if (n.sunset && now < +n.sunset) return { text: `Sunset in ${fmtDuration(n.sunset - now)}`, level: 'info' };
  if (now < +n.dark[0]) return { text: `Dark in ${fmtDuration(n.dark[0] - now)}`, level: 'ok' };
  if (now <= +n.dark[1]) return { text: `Dark now · ${fmtDuration(n.dark[1] - now)} left`, level: 'good', live: true };
  return { text: 'Dawn twilight', level: 'info' };
}

export function renderHero(head, band, ctx, ids) {
  const n = ctx.night;
  const [from, to] = windowOf(ctx);
  const span = to - from;
  const x = (t) => Math.max(0, Math.min(100, ((+t - +from) / span) * 100));
  const obs = observer(ctx.loc);
  const wxOk = ctx.data.weather?.status === 'ok';
  const rows = wxOk ? tonightRows(ctx) : [];
  const s = wxOk ? tonightSummary(ctx) : null;
  const prime = wxOk ? primeTime(ctx, rows) : null;
  const v = verdict(ctx, s, prime);
  const m = moonInfo(ctx.loc, ctx.now);
  const mf = moonFreeDark(ctx.loc, n);

  // ---- headline
  const facts = [
    n.sunset && ['Sunset', fmtTime(n.sunset)],
    n.dark ? ['Dark', `${fmtTime(n.dark[0])}–${fmtTime(n.dark[1])}`] : ['Dark', 'none'],
    ['Moon', `${phaseEmoji(m.phaseAngle)} ${Math.round(m.fraction * 100)}%`],
    n.dark && ['Moon-free', fmtDuration(mf.ms)],
    s?.avg != null && ['Sky score', `${s.avg}/100`],
  ].filter(Boolean);
  head.innerHTML = `
    ${tempBlock(ctx, rows)}
    <p class="hero-kicker"><span>Tonight</span> · ${esc(fmtDate(n.winStart))}</p>
    <h1 id="verdict" class="verdict v-${v.level}">${v.html}</h1>
    <ul class="facts">${facts.map(([k, val]) => `<li><span>${k}</span><b>${esc(val)}</b></li>`).join('')}</ul>`;

  // ---- sky gradient + stars mask (stars only where the Sun is below −10°)
  const stops = [], starStops = [];
  for (let i = 0; i <= 60; i++) {
    const t = new Date(+from + (span * i) / 60);
    const alt = sunAlt(t, obs);
    stops.push(`rgb(${skyRGB(alt).join(',')}) ${(i / 60 * 100).toFixed(1)}%`);
    starStops.push(`rgba(0,0,0,${Math.max(0, Math.min(1, (-alt - 9) / 8)).toFixed(2)}) ${(i / 60 * 100).toFixed(1)}%`);
  }
  // ---- cloud haze from the hourly forecast
  const cloudStops = rows.filter((r) => +r.t >= +from - HOUR && +r.t <= +to).map((r) => `rgba(196,206,228,${(((r.cloud ?? 0) / 100) * 0.62).toFixed(2)}) ${x(+r.t + HOUR / 2).toFixed(1)}%`);
  // ---- Moon altitude curve (SVG, 0–90° mapped to band height)
  const pts = [];
  for (let i = 0; i <= 96; i++) {
    const t = new Date(+from + (span * i) / 96);
    pts.push([(i / 96) * 1000, Math.max(0, moonAlt(t, obs))]);
  }
  const H = 100, y = (alt) => H - 6 - (alt / 90) * (H - 14);
  const moonUp = pts.some((p) => p[1] > 0);
  const path = pts.map(([px, a], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${y(a).toFixed(1)}`).join('');
  const peak = pts.reduce((b, p) => (p[1] > b[1] ? p : b), pts[0]);
  // ---- pins, laid out in up to three lanes so they don't collide
  const pins = collectPins(ctx, ids, from, to);
  const lanes = [-99, -99, -99];
  for (const p of pins) {
    p.x = x(p.t);
    let lane = lanes.findIndex((last) => p.x - last >= 7);
    if (lane < 0) lane = lanes.indexOf(Math.min(...lanes));
    p.lane = lane;
    lanes[lane] = p.x;
  }
  const laneCount = pins.length ? Math.max(...pins.map((p) => p.lane)) + 1 : 0;
  // ---- hour ticks
  const ticks = [];
  for (let t = Math.ceil(+from / HOUR) * HOUR; t <= +to; t += HOUR) ticks.push(t);
  const nowIn = +ctx.now >= +from && +ctx.now <= +to;
  const first = !animated;
  animated = true;

  band.innerHTML = `
    <div class="hz-pins" style="--lanes:${laneCount}" ${pins.length ? '' : 'hidden'}>
      ${pins.map((p, i) => `<button type="button" class="hz-pin lvl-${p.level} ${p.x < 18 ? 'edge-l' : p.x > 82 ? 'edge-r' : ''}" style="left:${p.x.toFixed(2)}%;--lane:${p.lane}" aria-describedby="hz-tip-${i}">
        <span class="hz-dot${p.glyph ? ' glyph' : ''}" aria-hidden="true">${p.icon}</span><span class="hz-stem" aria-hidden="true"></span>
        <span class="hz-tip" role="tooltip" id="hz-tip-${i}"><b>${esc(p.title)}</b>${esc(p.detail)}</span></button>`).join('')}
    </div>
    <div class="hz-band${first ? ' sweep' : ''}" style="background:linear-gradient(90deg,${stops.join(',')})" role="img" aria-label="${esc(bandLabel(ctx, prime, m, rows))}">
      <div class="hz-stars" style="-webkit-mask-image:linear-gradient(90deg,${starStops.join(',')});mask-image:linear-gradient(90deg,${starStops.join(',')})"></div>
      ${cloudStops.length > 1 ? `<div class="hz-cloud" style="background:linear-gradient(90deg,${cloudStops.join(',')})"></div>` : ''}
      ${moonUp ? `<svg class="hz-moon" viewBox="0 0 1000 ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="${path}L1000,${H}L0,${H}Z" class="area"/><path d="${path}" class="line" vector-effect="non-scaling-stroke"/></svg>
        <span class="hz-moonlabel" style="left:${(peak[0] / 10).toFixed(1)}%;top:${Math.max(4, y(peak[1]) - 22)}%">${phaseEmoji(m.phaseAngle)} <small>${Math.round(m.fraction * 100)}%</small></span>` : ''}
      ${n.dark ? `<span class="hz-dark" style="left:${x(n.dark[0])}%;width:${x(n.dark[1]) - x(n.dark[0])}%"></span>` : ''}
      ${nowIn ? `<span class="hz-now${x(ctx.now) > 88 ? ' flip' : ''}" style="left:${x(ctx.now)}%"><i>Now</i></span>` : ''}
      ${pins.map((p) => `<span class="hz-mark" style="left:${p.x.toFixed(2)}%" aria-hidden="true"></span>`).join('')}
    </div>
    ${prime ? `<div class="hz-prime" style="left:${x(prime.from)}%;width:${x(prime.to) - x(prime.from)}%"><span>Best ${fmtTime(prime.from)}–${fmtTime(prime.to)}</span></div>` : '<div class="hz-prime-spacer"></div>'}
    <div class="hz-axis" aria-hidden="true">
      ${ticks.map((t, i) => `<span class="${i % 2 ? 'odd' : ''}" style="left:${x(t)}%">${esc(fmtHour(t))}</span>`).join('')}
    </div>
    <div class="hz-legend">
      ${n.sunset ? `<span>🌇 Sunset ${fmtTime(n.sunset)}</span>` : ''}
      <span><i class="lg-moon"></i>Moon path</span>
      ${cloudStops.length > 1 ? '<span><i class="lg-cloud"></i>Cloud cover</span>' : ''}
      ${prime ? '<span><i class="lg-prime"></i>Clear, dark, no Moon glare</span>' : ''}
      ${n.sunrise ? `<span>🌅 Sunrise ${fmtTime(n.sunrise)}</span>` : ''}
    </div>`;

  // Tap support for pins (iOS doesn't focus buttons on tap).
  band.querySelectorAll('.hz-pin').forEach((b) => b.addEventListener('click', () => {
    const open = b.classList.contains('open');
    band.querySelectorAll('.hz-pin.open').forEach((o) => o.classList.remove('open'));
    if (!open) b.classList.add('open');
  }));
}

function bandLabel(ctx, prime, m, rows) {
  const n = ctx.night;
  const parts = [];
  if (n.sunset) parts.push(`Sunset ${fmtTime(n.sunset)}`);
  if (n.dark) parts.push(`full darkness ${fmtTime(n.dark[0])} to ${fmtTime(n.dark[1])}`);
  if (m.rise || m.set) parts.push(`moonrise ${fmtTime(m.rise)}, moonset ${fmtTime(m.set)}`);
  if (rows.length) parts.push(`cloud cover ${Math.min(...rows.map((r) => r.cloud ?? 0))}–${Math.max(...rows.map((r) => r.cloud ?? 0))}%`);
  if (prime) parts.push(`best viewing ${fmtTime(prime.from)} to ${fmtTime(prime.to)}`);
  if (n.sunrise) parts.push(`sunrise ${fmtTime(n.sunrise)}`);
  return `Tonight's timeline: ${parts.join('; ')}.`;
}
