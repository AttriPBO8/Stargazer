// Compact summaries for the top-of-page dashboard: one status chip plus up to three
// precise facts per starred section. Each reuses the section's own calculations, so
// the dashboard always agrees with the full card below it.
import { fmtTime, fmtDate, fmtDateYear, fmtDuration, relDays, compass, HOUR, DAY } from './util.js';
import { moonInfo, phaseEmoji, moonFreeDark } from './astro.js';
import { tonightSummary, scoreLabel, weatherWarnings, temp, speed, wmo } from './cards/weather.js';
import { auroraAssessment } from './cards/aurora.js';
import { lunarPhases, specialTags } from './cards/moon.js';
import { planetsTonight, planetEvents } from './cards/planets.js';
import { showerList } from './cards/meteors.js';
import { eclipseData } from './cards/eclipses.js';
import { allPasses } from './cards/satellites.js';
import { milkyWayCore } from './cards/darkness.js';
import { allEvents } from './cards/events.js';
import { launchList } from './cards/launches.js';
import { constellationsTonight } from './cards/sky.js';

export const SHORT_TITLES = {
  weather: 'Weather', aurora: 'Aurora', moon: 'Moon', planets: 'Planets', meteors: 'Meteors', eclipses: 'Eclipses',
  satellites: 'ISS', darkness: 'Darkness', spots: 'Dark-sky spot', events: 'Coming up', launches: 'Launches', sky: 'Sky tonight',
};

const pending = (st, what) => (!st || st.status === 'loading' ? { loading: `Loading ${what}…` } : st.status === 'error' ? { error: `${what[0].toUpperCase() + what.slice(1)} unavailable` } : null);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dist = (km, units) => (units === 'imperial' ? `${Math.round(km / 1.609)} mi` : `${Math.round(km)} km`);

export const BRIEFS = {
  weather(ctx) {
    const p = pending(ctx.data.weather, 'forecast');
    if (p) return p;
    const s = tonightSummary(ctx);
    if (!s) return { error: 'No forecast for tonight' };
    const [label, level] = scoreLabel(s.avg);
    const cur = ctx.data.weather.value.current || {};
    const curFresh = cur.time && Math.abs(ctx.now - cur.time * 1000) < 2 * HOUR;
    const warns = weatherWarnings(ctx).filter((w) => w.level !== 'info');
    return {
      status: [`${label} · ${s.avg}`, level],
      rows: [
        ['Cloud tonight', `${s.avgCloud}%${s.best ? ` · clearest ${fmtTime(s.best.t)}` : ''}`],
        ['Now', curFresh ? `${wmo(cur.weather_code)[1]} ${temp(cur.temperature_2m, ctx.units)} · wind ${speed(cur.wind_speed_10m, ctx.units)}` : '—'],
        ['Warnings', warns.length ? `${warns.length}: ${warns.map((w) => w.title).join(', ')}` : 'None'],
      ],
      alert: warns.some((w) => w.level === 'bad'),
    };
  },

  aurora(ctx) {
    if (!ctx.data.kp?.value && !ctx.data.ovation?.value) return pending(ctx.data.kp, 'space weather') || { error: 'Space weather unavailable' };
    const a = auroraAssessment(ctx);
    return {
      status: [a.label, a.level],
      rows: [
        ['Kp tonight', `${a.maxTonight != null ? a.maxTonight.toFixed(1) : '—'} · need ≈ ${a.need}`],
        ['Chance', `${a.local ?? '—'}% overhead · ${a.horizon != null ? Math.round(a.horizon) : '—'}% on horizon`],
        ['3-day peak', a.max3d ? `Kp ${a.max3d.kp.toFixed(1)} · ${fmtDate(a.max3d.t)} ${fmtTime(a.max3d.t)}` : '—'],
      ],
    };
  },

  moon(ctx) {
    const m = moonInfo(ctx.loc, ctx.now);
    const phases = lunarPhases(ctx.now, 2).filter((p) => p.t > ctx.now);
    const next = phases[0];
    const nextFull = phases.find((p) => p.quarter === 2);
    const tags = nextFull ? specialTags(nextFull).map((t) => t[0]).join(', ') : '';
    return {
      status: [`${phaseEmoji(m.phaseAngle)} ${Math.round(m.fraction * 100)}% lit`, 'info'],
      rows: [
        ['Phase', `${m.name} · in ${m.constellation}`],
        ['Rise / set', `${fmtTime(m.rise)} / ${fmtTime(m.set)}`],
        nextFull && next !== nextFull
          ? ['Full Moon', `${fmtDate(nextFull.t)}${tags ? ` · ${tags}` : ''}`]
          : ['Next', next ? `${next.name} · ${fmtDate(next.t)}${tags && next === nextFull ? ` · ${tags}` : ''}` : '—'],
      ],
    };
  },

  planets(ctx) {
    const list = planetsTonight(ctx.loc, ctx.night, ctx.now).filter((p) => p.best && p.nakedEye);
    const brightest = [...list].sort((a, b) => a.mag - b.mag)[0];
    const ev = planetEvents(ctx.now, 120).find((e) => !e.minor && e.t > ctx.now);
    return {
      status: [list.length >= 4 ? `Parade · ${list.length}` : `${list.length} visible`, list.length ? 'good' : 'info'],
      rows: [
        ['Tonight', list.length ? list.map((p) => p.name).join(', ') : 'No bright planets'],
        ['Best', brightest ? `${brightest.name} ${fmtTime(brightest.best.t)} · ${Math.round(brightest.best.alt)}° ${compass(brightest.best.az)}` : '—'],
        ['Next event', ev ? `${ev.title} · ${fmtDate(ev.t)}` : '—'],
      ],
    };
  },

  meteors(ctx) {
    const list = showerList(ctx.loc, ctx.now).filter((s) => s.visible);
    const s = list.find((x) => x.active && x.peak > ctx.now - 2 * DAY) || list.find((x) => x.peak > ctx.now) || list[0];
    if (!s) return { status: ['None soon', 'info'], rows: [['Showers', 'No visible showers ahead']] };
    const rate = Math.max(1, Math.round(s.best.rate));
    return {
      status: [s.active ? 'Active now' : relDays(s.peak, ctx.now), s.active || +s.peak - +ctx.now < 7 * DAY ? (rate >= 15 ? 'good' : 'ok') : 'info'],
      rows: [
        ['Shower', `${s.name} · peak ${fmtDate(s.peak)}`],
        ['Rate here', `~${rate}/hr · Moon ${Math.round(s.moonFrac * 100)}%`],
        ['Best time', `${fmtTime(s.best.t)} · look ${compass(s.best.radAz)}`],
      ],
    };
  },

  eclipses(ctx) {
    const { lunar, solar } = eclipseData(ctx.loc, ctx.now);
    const all = [
      ...lunar.filter((e) => e.visible).map((e) => ({ ...e, label: `${cap(e.kind)} lunar`, detail: `${e.vis} · Moon ${Math.round(e.moonAltPeak)}° up` })),
      ...solar.local.map((e) => ({ ...e, label: `${cap(e.kind)} solar`, detail: `${Math.round(e.obscuration * 100)}% covered · Sun ${Math.round(e.sunAlt)}° up` })),
    ].filter((e) => e.peak > ctx.now - 6 * HOUR).sort((a, b) => a.peak - b.peak);
    const e = all[0];
    if (!e) return { status: ['None soon', 'info'], rows: [['Next', 'No visible eclipses found']] };
    return {
      status: [relDays(e.peak, ctx.now), +e.peak - +ctx.now < 30 * DAY ? 'good' : 'info'],
      rows: [['Next visible', `${e.label} eclipse`], ['When', `${fmtDateYear(e.peak)} · peak ${fmtTime(e.peak)}`], ['From here', e.detail]],
    };
  },

  satellites(ctx) {
    const p0 = pending(ctx.data.tle, 'orbits');
    if (p0) return p0;
    const sats = allPasses(ctx) || [];
    const iss = sats.find((s) => s.id === 25544);
    const p = iss?.passes[0];
    if (!p) {
      const other = sats.find((s) => s.passes.length);
      const q = other?.passes[0];
      return { status: ['No ISS pass', 'info'], rows: [['Next 5 days', 'No visible ISS passes'], ...(q ? [[other.name, `${fmtDate(q.start.t)} ${fmtTime(q.start.t)} · max ${Math.round(q.max.el)}°`]] : [])] };
    }
    return {
      status: [relDays(p.start.t, ctx.now), p.max.el >= 40 ? 'good' : 'ok'],
      rows: [
        ['Next pass', `${fmtDate(p.start.t)} · ${fmtTime(p.start.t)}`],
        ['Path', `${compass(p.start.az)} → ${compass(p.end.az)} · max ${Math.round(p.max.el)}°`],
        ['Brightness', `mag ${p.mag.toFixed(1)} · ${Math.max(1, Math.round(p.duration / 60000))} min visible`],
      ],
    };
  },

  darkness(ctx) {
    const n = ctx.night;
    if (!n.dark) return { status: ['Twilight', 'warn'], rows: [['Tonight', n.polarKind === 'midnight-sun' ? 'Midnight sun' : 'No full darkness'], ['Sunset', fmtTime(n.sunset)]] };
    const mf = moonFreeDark(ctx.loc, n);
    const mw = milkyWayCore(ctx.loc, n);
    return {
      status: [fmtDuration(n.dark[1] - n.dark[0]), mf.ms > 3 * HOUR ? 'good' : mf.ms > HOUR ? 'ok' : 'warn'],
      rows: [
        ['Dark', `${fmtTime(n.dark[0])} – ${fmtTime(n.dark[1])}`],
        ['Moon-free', mf.ms ? `${fmtDuration(mf.ms)} · ${fmtTime(mf.from)}–${fmtTime(mf.to)}` : 'None (Moon up)'],
        ['Milky Way core', mw?.first ? `${fmtTime(mw.first)}–${fmtTime(mw.last)}` : 'Not tonight'],
      ],
    };
  },

  spots(ctx) {
    const st = ctx.data.spots;
    if (!st) return { status: ['Not searched', 'info'], rows: [['Best spot', 'Scroll to the section to search']] };
    const p = pending(st, 'nearby spots');
    if (p) return p;
    const s = st.value.sites[0];
    if (!s) return { status: ['None found', 'info'], rows: [['Best spot', 'Try a larger radius']] };
    const b = Math.round(s.bortle);
    return {
      status: [`Bortle ~${b}`, b <= 4 ? 'good' : b <= 6 ? 'ok' : 'warn'],
      rows: [
        ['Best spot', s.name],
        ['Where', `${dist(s.dist, ctx.units)} ${s.dir} · ${s.kind}`],
        ['Tonight', s.wx ? `${s.wx.cloud}% cloud` : `Your sky ~Bortle ${Math.round(st.value.userBortle)}`],
      ],
    };
  },

  events(ctx) {
    const ev = allEvents(ctx, 60).filter((e) => !e.dim).slice(0, 3);
    return {
      status: [`${allEvents(ctx, 30).filter((e) => !e.dim).length} in 30 days`, 'info'],
      rows: ev.length ? ev.map((e) => [fmtDate(e.t), `${e.icon} ${e.title}`]) : [['Next 60 days', 'Nothing notable']],
    };
  },

  launches(ctx) {
    const p = pending(ctx.data.launches, 'launches');
    if (p) return p;
    const list = launchList(ctx);
    const l = list.find((x) => x.visible || x.jellyfish) || list[0];
    if (!l) return { status: ['None listed', 'info'], rows: [['Next', 'No upcoming launches']] };
    return {
      status: [l.visible || l.jellyfish ? 'May be visible' : relDays(l.net, ctx.now), l.visible || l.jellyfish ? 'good' : 'info'],
      rows: [
        ['Next', l.name.split('|').pop().trim()],
        ['When', `${fmtDate(l.net)} · ${fmtTime(l.net)}`],
        ['From', `${l.location.split(',')[0] || l.pad}${l.km != null ? ` · ${dist(l.km, ctx.units)}` : ''}`],
      ],
    };
  },

  sky(ctx) {
    if (!ctx.catalog.constellations) return { loading: 'Loading star catalogue…' };
    const cons = constellationsTonight(ctx).filter((c) => c.rank === 1);
    const top = [...cons].sort((a, b) => b.best.alt - a.best.alt).slice(0, 3);
    const planets = planetsTonight(ctx.loc, ctx.night, ctx.now).filter((p) => p.best && p.nakedEye);
    const m = moonInfo(ctx.loc, ctx.now);
    return {
      status: [`${cons.length} major up`, 'info'],
      rows: [
        ['Highest', top.length ? top.map((c) => c.name).join(', ') : '—'],
        ['Planets', planets.length ? planets.map((p) => p.name).join(', ') : 'None bright'],
        ['Moon', `${Math.round(m.fraction * 100)}% · in ${m.constellation}`],
      ],
    };
  },
};
