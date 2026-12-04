import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alertForConditions, bandForTemp, bandViolations, buildProse, decideDay, feelsGraph, pillDetailHTML,
  assertNotSelfEvident, coldWordingAccurate, buildAddendum, cardSentence,
} from './advice-rules.js';

// A day with no hourly series unless a test gives one. nowHour anchors rain
// timing; band defaults to DAY.
function baseP({ feels = 18, tMax = 18, diff = 0, evening = 18, maxRain = 0, wind = 0, tCode = 0, nowHour = 10, ...rest } = {}) {
  return { diff, tCode, feels, tMax, nowTemp: rest.nowTemp ?? tMax, maxRain, wind, nowHour, band: 'DAY',
    slots: [{ temp: 0 }, { temp: 0 }, { temp: evening }], temperatureUnit: 'C', ...rest };
}
// Hourly series from nowHour to 23 (inWindow) plus tomorrow to 33.
function series(nowHour, f) {
  return Array.from({ length: 24 }, (_, i) => {
    const hour = nowHour + i;
    return { hour, rain: 0, mm: 0, cm: 0, t: 10, feels: 10, gust: 10, code: 0, uv: 0, inWindow: hour <= 23, ...f(hour) };
  });
}
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const sentence = html => text(html.replace(/<(button|span) [^>]*class="pill[^"]*"[\s\S]*?<span class="pv">[^<]*<\/span>[\s\S]*?<\/(button|span)>/g, ' '));

// ---- temperature wording ----
test('bandForTemp boundaries, with 0–5°C called cold rather than freezing', () => {
  assert.equal(bandForTemp(30).name, 'hot');
  assert.equal(bandForTemp(25).name, 'warm');
  assert.equal(bandForTemp(20).name, 'mild');
  assert.equal(bandForTemp(15).name, 'cool');
  assert.equal(bandForTemp(10).name, 'chilly');
  assert.equal(bandForTemp(5).name, 'cold');
  assert.equal(bandForTemp(4).name, 'nearFreezing');
  assert.equal(bandForTemp(4).adjective, 'cold');
  assert.equal(bandForTemp(-1).name, 'freezing');
});

test('a 36° day that cooled never says chilly or colder; a cool day does', () => {
  for (const diff of [-2, -4, -7]) {
    const html = buildProse(baseP({ feels: 36, tMax: 36, diff, evening: 33 })).html;
    assert.ok(!/chilly|colder/.test(html), html);
  }
  assert.ok(/a bit colder/.test(buildProse(baseP({ feels: 12, tMax: 12, diff: -2, evening: 10 })).html));
  assert.ok(coldWordingAccurate(12) && !coldWordingAccurate(20));
});

test('hot day: no cold or garment words in the headline', () => {
  const html = buildProse(baseP({ feels: 33, tMax: 33, diff: 7, evening: 31 })).html;
  assert.deepEqual(bandViolations(33, html), []);
});

test('no 0° pill for "Same as yesterday"', () => {
  const html = buildProse(baseP({ diff: 0 })).html;
  assert.ok(/Same/.test(html) && !/data-pill="change"/.test(html), html);
});

test('a colder headline joins its evening drop with "and", a warmer one with "but"', () => {
  assert.ok(/and <\/span><span class="w">turning/.test(buildProse(baseP({ tMax: 12, feels: 12, diff: -4, evening: 5 })).html));
  assert.ok(/but <\/span><span class="w">turning/.test(buildProse(baseP({ tMax: 12, feels: 12, diff: 4, evening: 5 })).html));
});

test('overnight, a warmer morning is not called a drop', () => {
  const html = buildProse(baseP({ band: 'NIGHT', nowHour: 3, tMax: 21, nowTemp: 9, feels: 9, diff: -1, todayMorningTemp: 12 })).html;
  assert.ok(!/turning chilly this morning/.test(html), html);
});

// ---- C4: numbers in pills, not sentences ----
test('feels-like advice carries its number in a pill, not in the sentence', () => {
  const html = buildProse(baseP({ tMax: 6, nowTemp: 6, feels: 0, diff: 0 })).html;
  assert.ok(!/\d/.test(sentence(html).replace(/yesterday/g, '')), sentence(html));
  assert.ok(/data-pill="feels"/.test(html));
});

// ---- precipitation (C1, C2) ----
test('rain starting later: headline says what and when, action says what to do', () => {
  const p = baseP({ nowHour: 8, rainSeries: series(8, h => (h === 16 ? { rain: 70, mm: 1 } : {})) });
  const { html } = buildProse(p);
  assert.ok(/Rain .*from 4pm/.test(text(html)), html);
  assert.ok(/Take an umbrella\./.test(html));
  assert.equal(cardSentence(p), 'Rain from 4pm — take an umbrella.');
});

test('a chance with no measurable amount, or below 40%, is not a rain event', () => {
  assert.ok(!/Rain|Drizzle/.test(buildProse(baseP({ nowHour: 10, rainSeries: series(10, () => ({ rain: 80, mm: 0 })) })).html));
  assert.ok(!/Rain|Drizzle/.test(buildProse(baseP({ nowHour: 10, rainSeries: series(10, () => ({ rain: 35, mm: 1 })) })).html));
});

test('C2: strength words describe the first hours; a heavier spell later gets its own time', () => {
  const p = baseP({ nowHour: 9, rainSeries: series(9, h => ({ rain: 90, mm: h >= 20 ? 4 : 0.6 })) });
  const html = buildProse(p).html;
  assert.ok(/>Rain <\/span>/.test(html) && !/Heavy rain/.test(html), html);
  assert.ok(/heavier around 8pm/.test(html), html);
});

test('C1: snow is called snow, and settling snow shows its amount', () => {
  const p = baseP({ tMax: -1, nowTemp: -1, feels: -5, nowHour: 18, band: 'EVENING',
    rainSeries: series(18, () => ({ rain: 95, mm: 1, cm: 0.8, t: -1 })), ahead: { snowCm: 0 } });
  const { html } = buildProse(p);
  assert.ok(/Snow/.test(html) && !/>Rain </.test(html), html);
  assert.ok(/data-pill="snow"[\s\S]*?\d+cm/.test(html), html);
  assert.ok(/settle/.test(html));
  assert.match(pillDetailHTML('snow', p).html, /pd-scale/);
});

test('C1: rain mixed with snow says both', () => {
  const p = baseP({ tMax: 1, nowTemp: 1, feels: -2, nowHour: 10, rainSeries: series(10, h => ({ rain: 90, mm: 1, cm: h % 3 ? 0 : 0.7, t: 1 })) });
  assert.ok(/and snow/.test(buildProse(p).html));
});

test('daytime rain from tomorrow says dry today', () => {
  const p = baseP({ nowHour: 16, rainSeries: series(16, h => (h >= 28 ? { rain: 80, mm: 1 } : {})) });
  assert.ok(/Dry today\. Pack an umbrella for tomorrow\./.test(buildProse(p).html));
  assert.equal(cardSentence(p), 'Dry today, umbrella tomorrow.');
});

// ---- alerts (C5) ----
test('heat, freeze and wind alerts fire at their thresholds and show the proving number', () => {
  assert.equal(alertForConditions(baseP({ feels: 36 }))?.kind, 'heat');
  assert.equal(alertForConditions(baseP({ feels: 35 })), null);
  assert.equal(alertForConditions(baseP({ feels: -10 }))?.kind, 'freeze');
  assert.equal(alertForConditions(baseP({ feels: -9 })), null);
  assert.equal(alertForConditions(baseP({ wind: 60 }))?.kind, 'wind');
  assert.equal(alertForConditions(baseP({ wind: 59 })), null);
  assert.match(buildProse(baseP({ feels: -12 })).html, /pill-warn[\s\S]*?-12°C/);
});

test('alerts read the hours ahead: tonight\'s hard freeze is announced this afternoon', () => {
  const a = alertForConditions(baseP({ feels: 2, nowHour: 15, ahead: { feelsMin: { value: -12, hour: 22 } } }));
  assert.equal(a.kind, 'freeze');
  assert.match(a.headline, /tonight/);
});

test('ice: rain near 0°C warns of ice, shows the air temperature and names what falls', () => {
  const p = baseP({ tMax: 1, nowTemp: 1, feels: -2, nowHour: 10, ahead: { tLow: 0 }, rainSeries: series(10, () => ({ rain: 80, mm: 0.6, t: 0.5 })) });
  const { html } = buildProse(p);
  assert.match(html, /Icy surfaces/);
  assert.match(html, /data-pill="warn:ice"[\s\S]*?0°C/);
  assert.match(pillDetailHTML('warn:ice', p).html, /Rain · 80%/);
});

test('thunder ahead becomes a storm alert with its start time', () => {
  const p = baseP({ nowHour: 10, ahead: { thunder: { hour: 15, chance: 70 } } });
  const { html } = buildProse(p);
  assert.match(html, /Thunderstorms possible from 3pm/);
  assert.match(html, /data-pill="warn:storm"[\s\S]*?3pm/);
});

// ---- heads-up notes (C6, C7) ----
test('UV, air quality, pollen and gusts come with a pill that opens a low-to-high scale', () => {
  const p = baseP({ uvIndex: 9, europeanAqi: 85, pollenSpecies: { grass: 120 }, gust: 52, ahead: { uvMax: { value: 9, hour: 13 }, gustMax: { value: 52, hour: 15 } } });
  const { html } = buildProse(p);
  for (const key of ['uv', 'aqi', 'pollen', 'wind']) {
    assert.match(html, new RegExp(`data-pill="${key}"`), key);
    assert.match(pillDetailHTML(key, p).html, /pd-scale/, key);
  }
});

test('the action line holds at most two sentences; other must-mention items become pills', () => {
  const p = baseP({ uvIndex: 9, europeanAqi: 85, pollenSpecies: { grass: 120 }, ahead: { uvMax: { value: 9, hour: 13 } } });
  const d = decideDay(p);
  assert.ok(d.action && d.more);
  assert.equal((d.pills.match(/data-pill=/g) || []).length, 3);
});

test('a big swing gives a layer note only when the cool end is cool', () => {
  const cool = baseP({ nowHour: 9, tMax: 22, rainSeries: series(9, h => ({ t: h <= 14 ? 10 + h - 9 : 22 - (h - 14) * 1.5 })), ahead: { swing: 12 } });
  assert.match(buildProse(cool).html, /layer/);
  const tropical = baseP({ nowHour: 2, band: 'NIGHT', tMax: 31, nowTemp: 22, feels: 25, rainSeries: series(2, h => ({ t: 22 + Math.min(9, h - 2), inWindow: h <= 11 })), ahead: { swing: 10 } });
  assert.ok(!/layer/.test(buildProse(tropical).html));
});

test('C6: the action line never repeats the headline', () => {
  const p = baseP({ nowHour: 9, rainSeries: series(9, () => ({ rain: 95, mm: 4 })) });
  const d = decideDay(p);
  assert.ok(/Heavy rain/.test(d.lines[0]) && !/[Hh]eavy rain/.test(d.action), d.action);
});

// ---- card (C3) ----
test('the card repeats the day screen\'s lead in a few words', () => {
  assert.equal(cardSentence(baseP({ tMax: 12, feels: 10, diff: -4 })), 'Colder than yesterday — layer up.');
  assert.equal(cardSentence(baseP({ tMax: 26, feels: 27, diff: -2 })), 'A touch cooler than yesterday — T-shirt weather.');
  assert.equal(cardSentence(baseP({ feels: -12 })), 'Hard freeze — bundle up.');
});

test('a warmer but still cold day never tells the card to dress lighter', () => {
  assert.ok(!/lighter/.test(cardSentence(baseP({ tMax: 9, nowTemp: 9, feels: 6, diff: 3 }))));
});

// ---- self-evident gate and caption (kept from v1) ----
test('assertNotSelfEvident rejects empty text and banned phrases', () => {
  assert.throws(() => assertNotSelfEvident(''));
  assert.throws(() => assertNotSelfEvident('Stay hydrated today.'));
  assert.doesNotThrow(() => assertNotSelfEvident('Sunscreen and a hat today — skin burns fast at midday.'));
});

test('every action and card sentence across many inputs passes the self-evident gate', () => {
  const ps = [baseP(), baseP({ feels: 33, ahead: { feelsMax: { value: 33, hour: 14 } } }), baseP({ feels: -6, ahead: { feelsMin: { value: -6, hour: 22 } } }),
    baseP({ europeanAqi: 70 }), baseP({ uvIndex: 8 }), baseP({ feels: 37 }), baseP({ wind: 65 })];
  for (const p of ps) {
    const d = decideDay(p);
    for (const s of [d.action, d.more, d.card].filter(Boolean)) assert.doesNotThrow(() => assertNotSelfEvident(s), s);
  }
});

test('buildAddendum: the LOW caption needs an action line', () => {
  assert.equal(buildAddendum({ consensus: 'LOW', maxSpread: 5, temperatureUnit: 'C' }, false), '');
  assert.match(buildAddendum({ consensus: 'LOW', maxSpread: 5, temperatureUnit: 'C' }, true), /forecasts disagree/);
});

// ---- feels-like graph ----
// 12 h back, now, 24 h ahead (37 points); o = hours from now.
const tSeries = (nowHour, air, feel, back = 12, ahead = 24) => Array.from({ length: back + ahead + 1 }, (_, k) => {
  const o = k - back;
  return { hour: (((nowHour + o) % 24) + 24) % 24, time: 1795600000 + o * 3600, t: air(o), feels: feel(o) };
});
const gData = svg => JSON.parse(/data-g="([^"]+)"/.exec(svg)[1].replace(/&quot;/g, '"'));
const axisLabels = svg => [...svg.matchAll(/class="pg-axis[^"]*"[^>]*>([^<]+)</g)].map(m => m[1]);
const berlin = () => baseP({ feels: -3, tMax: 1, nowTemp: 1, nowHour: 13, timeZone: 'Europe/Berlin', tempNowIndex: 12, tempSeries: tSeries(13, o => 1 - Math.abs(o) * 0.2, o => -3 - Math.abs(o) * 0.2) });

test('feels dropdown draws one swipeable graph; Temp comes before Feels and Feels is the accent', () => {
  const { html } = pillDetailHTML('feels', berlin());
  assert.match(html, /<div class="pd-g pd-down" data-hero="feels">/);
  assert.equal((html.match(/<svg /g) || []).length, 1, 'one panel');
  assert.ok(!/pd-row/.test(html), 'rows are replaced by the graph');
  assert.match(html, /class="pg-scroll"/);
  assert.match(html, /<span class="pr-t">Now<\/span><span class="pr-a">Temp 1°<\/span><span class="pr-f pr-hero">Feels -3°<\/span>/);
  assert.match(html, /<polygon class="pg-fill"/);
  assert.match(html, /class="pg-axis pg-now"[^>]*>Now</);
});
test('temperature hero puts the accent on Temp', () => {
  const svg = feelsGraph(berlin(), 'down', 'temp');
  assert.match(svg, /data-hero="temp"/);
  assert.match(svg, /<span class="pr-a pr-hero">Temp 1°<\/span><span class="pr-f">Feels -3°<\/span>/);
  assert.notEqual(/class="pg-main" points="([^"]+)"/.exec(svg)[1], /class="pg-main" points="([^"]+)"/.exec(feelsGraph(berlin(), 'down', 'feels'))[1]);
});
test('feels graph covers 12 h back to 24 h ahead with Now at index 12', () => {
  const g = gData(feelsGraph(berlin(), 'down'));
  assert.equal(g.n, 12);
  assert.equal(g.g.length, 37);
  assert.equal(g.g[12][3], 'Now');
  assert.match(g.g[0][3], /^[A-Z][a-z]{2} \d\d:00$/);
  assert.equal(g.g[12][5], '-3°');
  assert.equal(g.g[12][4], '1°');
});
test('time labels are clock-aligned HH:00 and never crowd Now', () => {
  const labels = axisLabels(feelsGraph(baseP({ nowHour: 17, tempNowIndex: 12, tempSeries: tSeries(17, () => 4, () => 2) }), 'down'));
  const times = labels.filter(l => l !== 'Now');
  assert.ok(times.length >= 10);
  for (const l of times) assert.match(l, /^\d\d:00$/);
  assert.ok(times.every(l => Number(l.slice(0, 2)) % 3 === 0), 'multiples of 3');
  assert.ok(!times.includes('18:00'), 'a tick 1 h from Now is dropped (now = 17)');
  assert.ok(times.includes('15:00'), 'a tick 2 h from Now is kept');
  assert.ok(labels.includes('Now'));
});
test('midnight shows a divider with both weekdays', () => {
  const svg = feelsGraph(berlin(), 'down');
  assert.equal((svg.match(/class="pg-day"/g) || []).length, 1, 'window 01:00 to 13:00 next day crosses one midnight');
  const late = feelsGraph(baseP({ nowHour: 2, tempNowIndex: 12, tempSeries: tSeries(2, () => 3, () => 1) }), 'down');
  assert.equal((late.match(/class="pg-day"/g) || []).length, 2, 'now 02:00 -> 14:00 yesterday to 02:00 tomorrow crosses two');
  assert.match(svg, /pg-cap pg-cap-l"[^>]*>[A-Z][a-z]{2}</);
  assert.match(svg, /pg-cap pg-cap-r"[^>]*>[A-Z][a-z]{2}</);
});
test('feels graph prints the hero value on ticks and the low ahead, not every hour', () => {
  const svg = feelsGraph(berlin(), 'down');
  const n = (svg.match(/class="pg-lbl/g) || []).length;
  assert.ok(n >= 8 && n <= 16, `printed ${n}`);
  assert.equal((svg.match(/pg-ext/g) || []).length, 1, 'one low is emphasised');
  const flat = feelsGraph(baseP({ nowHour: 10, tempNowIndex: 12, tempSeries: tSeries(10, () => 14, () => 13) }), 'flat');
  assert.ok(!/pg-ext/.test(flat), 'no extreme on a flat day');
});
test('air and feels share one scale: equal values sit at the same height', () => {
  const g = gData(feelsGraph(baseP({ temperatureUnit: 'C', nowHour: 10, tempNowIndex: 12, tempSeries: tSeries(10, o => 5 + (Math.abs(o) % 3), o => 5 + (Math.abs(o) % 3)) }), 'flat')).g;
  assert.ok(g.every(r => r[1] === r[2]));
});
test('feels graph shows a 0° line only near freezing', () => {
  const cold = feelsGraph(berlin(), 'down');
  const mild = feelsGraph(baseP({ nowHour: 13, tempNowIndex: 12, tempSeries: tSeries(13, o => 16 + (Math.abs(o) % 4), o => 14 + (Math.abs(o) % 4)) }), 'down');
  assert.match(cold, /class="pg-zero"/);
  assert.match(cold, /class="pg-zl"[^>]*>0°</);
  assert.ok(!/pg-zero|pg-zl/.test(mild));
});
test('feels graph keeps index alignment across missing hours', () => {
  const s = tSeries(13, () => 3, () => 1); s[5].t = null; s[6].feels = null; s[0].t = null;
  const g = gData(feelsGraph(baseP({ nowHour: 13, tempNowIndex: 12, tempSeries: s }), 'down'));
  assert.equal(g.g.length, 37);
  assert.ok(g.g.every(r => r[4] !== 'NaN°' && r[5] !== 'NaN°'));
});
test('without tempSeries the graph draws rainSeries with Now at the left end', () => {
  const rs = Array.from({ length: 24 }, (_, i) => ({ hour: 13 + i, time: 1795600000 + i * 3600, t: 1 - i * 0.2, feels: -3 - i * 0.2 }));
  const g = gData(feelsGraph(baseP({ rainSeries: rs }), 'down'));
  assert.equal(g.n, 0);
  assert.equal(g.g.length, 24);
});
test('feels dropdown shows numbers only without hourly data', () => {
  const { html } = pillDetailHTML('feels', baseP({ feels: 9, tMax: 12, nowTemp: 12, wind: 20, humidity: 70 }));
  assert.ok(!/pd-graph|pd-viz/.test(html) && /pd-row/.test(html));
  const thin = feelsGraph(baseP({ tempNowIndex: 12, tempSeries: tSeries(10, o => (o < -8 ? 5 : null), () => 3) }), 'flat');
  assert.equal(thin, '');
});
test('feels graph converts to Fahrenheit', () => {
  const svg = feelsGraph(baseP({ temperatureUnit: 'F', nowHour: 10, tempNowIndex: 12, tempSeries: tSeries(10, () => 0, () => -10) }), 'down');
  const g = gData(svg).g;
  assert.equal(g[12][4], '32°');
  assert.equal(g[12][5], '14°');
  assert.match(svg, /class="pg-zero"/, 'freezing line sits at 32°F');
});

test('vs-yesterday card shows the swipe graph with Temp as hero, numbers only without hourly data', () => {
  const withG = pillDetailHTML('change', baseP({ diff: -5, nowTemp: 9, yesterdayNowTemp: 14, nowHour: 10, tempNowIndex: 12, tempSeries: tSeries(10, () => 0, () => -3) })).html;
  assert.match(withG, /data-hero="temp"/);
  assert.ok(!/pd-row/.test(withG), 'no duplicated Now/Yesterday rows next to the graph');
  assert.match(withG, /<span class="pr-a pr-hero">Temp/);
  const noG = pillDetailHTML('change', baseP({ diff: -5, nowTemp: 9, yesterdayNowTemp: 14 })).html;
  assert.ok(/pd-row/.test(noG) && !/pd-viz|pd-graph/.test(noG));
});
test('feels high/low cards show numbers only, no scale picture', () => {
  const r = pillDetailHTML('feelsLow', baseP({ ahead: { feelsMin: { value: -4, hour: 6 } }, tempSeries: tSeries(10, () => 0, () => -3), tempNowIndex: 12 }));
  assert.ok(!r || !/pd-viz/.test(r.html));
});

test('plain temperature change pills use arrow icons, thermometers stay on feels pills', () => {
  const lines = buildProse(baseP({ diff: 5, nowTemp: 14, yesterdayNowTemp: 9 })).html;
  assert.match(lines, /data-pill="change"[^>]*>(?:<span class="pi pi-svg")/);
  assert.ok(!/thermometer_gain|thermometer_loss/.test(lines));
  const dn = buildProse(baseP({ diff: -5, nowTemp: 4, yesterdayNowTemp: 9 })).html;
  assert.match(dn, /data-pill="change"[^>]*><span class="pi pi-svg"/);
});

test('a calm day still gets a clothing action line', () => {
  const html = buildProse(baseP({ diff: 0, nowTemp: 18, feels: 18 })).html;
  assert.match(html, /<span class="action">[^<]+<\/span>/);
});
