'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('./m3u-toolkit');

const SAMPLE = `#EXTM3U x-tvg-url="http://example.com/epg.xml"
#EXTINF:-1 tvg-id="news.one" tvg-logo="http://example.com/n1.png" group-title="News",News One
http://example.com/live/1.ts
#EXTINF:-1 tvg-id="" group-title="News",News Two, Extra
http://example.com/live/2.ts
#EXTINF:-1 group-title="Sports",Sports One
http://example.com/live/3.ts
#EXTINF:-1 group-title="Sports",Sports One (copy)
http://example.com/live/3.ts
#EXTINF:-1,No group
not-a-url
`;

test('parse reads header, attributes, groups and titles', () => {
  const p = T.parse(SAMPLE);
  assert.strictEqual(p.header.attrs['x-tvg-url'], 'http://example.com/epg.xml');
  assert.strictEqual(p.entries.length, 5);
  assert.strictEqual(p.entries[0].attrs['tvg-id'], 'news.one');
  assert.strictEqual(p.entries[0].group, 'News');
  assert.strictEqual(p.entries[1].title, 'Extra'); // title = text after last unquoted comma
  assert.strictEqual(p.entries[4].group, '');
});

test('commas inside quoted attributes do not break the title', () => {
  const e = T.parseExtinf('#EXTINF:-1 group-title="Movies, Drama" tvg-name="A, B",Film Title');
  assert.strictEqual(e.attrs['group-title'], 'Movies, Drama');
  assert.strictEqual(e.title, 'Film Title');
});

test('analyze counts duplicates, invalid URLs, logos and EPG ids', () => {
  const r = T.analyze(T.parse(SAMPLE));
  assert.strictEqual(r.entries, 5);
  assert.strictEqual(r.duplicates, 1);
  assert.strictEqual(r.invalid, 1);
  assert.strictEqual(r.withLogo, 1);
  assert.strictEqual(r.withEpgId, 1);
  assert.strictEqual(r.perGroup.Sports, 2);
});

test('clean removes duplicates and invalid entries, filters groups', () => {
  const p = T.parse(SAMPLE);
  assert.strictEqual(T.clean(p).entries.length, 3);
  assert.strictEqual(T.clean(p, { keepGroups: ['news'] }).entries.length, 2);
  assert.strictEqual(T.clean(p, { dropGroups: ['Sports'] }).entries.length, 2);
  const sorted = T.clean(p, { sortBy: 'title' }).entries.map(e => e.title);
  assert.deepStrictEqual(sorted, ['Extra', 'News One', 'Sports One']);
});

test('stringify round-trips', () => {
  const p = T.parse(SAMPLE);
  const again = T.parse(T.stringify(p));
  assert.strictEqual(again.entries.length, p.entries.length);
  assert.strictEqual(again.entries[0].attrs['tvg-logo'], 'http://example.com/n1.png');
  assert.strictEqual(again.header.attrs['x-tvg-url'], 'http://example.com/epg.xml');
});

test('splitByGroup and merge', () => {
  const p = T.parse(SAMPLE);
  const parts = T.splitByGroup(p);
  assert.deepStrictEqual(Object.keys(parts).sort(), ['(no group)', 'News', 'Sports']);
  const merged = T.merge([parts.News, parts.Sports, parts.News]);
  assert.strictEqual(merged.entries.length, 3);
});

test('xtreamToUrls builds M3U, EPG and API links', () => {
  const r = T.xtreamToUrls('example.com:8080/', 'user name', 'p&ss');
  assert.strictEqual(r.m3u, 'http://example.com:8080/get.php?username=user%20name&password=p%26ss&type=m3u_plus&output=ts');
  assert.strictEqual(r.epg, 'http://example.com:8080/xmltv.php?username=user%20name&password=p%26ss');
  assert.ok(T.xtreamToUrls('https://example.com', 'a', 'b', 'm3u8').m3u.endsWith('output=m3u8'));
  assert.throws(() => T.xtreamToUrls('', 'a', 'b'));
});

test('urlToXtream reads the details back', () => {
  const r = T.urlToXtream('http://example.com:8080/get.php?username=abc&password=xyz&type=m3u_plus');
  assert.deepStrictEqual(r, { server: 'http://example.com:8080', username: 'abc', password: 'xyz' });
  assert.throws(() => T.urlToXtream('http://example.com/list.m3u'));
  assert.throws(() => T.urlToXtream('nonsense'));
});

/* ---- TV guide ---- */
const NOW = Date.UTC(2026, 11, 17, 12);
const GUIDE = `<?xml version="1.0" encoding="UTF-8"?>
<tv>
<channel id="news.one"><display-name>News One</display-name></channel>
<channel id='Sport&amp;More'><display-name lang="en">Sport &amp; More</display-name></channel>
<channel id="film.tv"><display-name>Film TV</display-name><icon src="http://example.com/f.png"/></channel>
<channel id="quiet.tv"/>
<channel id="old.tv"><display-name>Old TV</display-name></channel>
<programme start="20261217110000 +0000" stop="20261217130000 +0000" channel="news.one"><title>Now</title></programme>
<programme start="20261217130000 +0100" stop="20261217150000 +0100" channel="Sport&amp;More"><title>Match</title></programme>
<programme channel="film.tv" start="20261217200000 +0000" stop="20261217220000 +0000"><title>Film</title></programme>
<programme start="20261201100000 +0000" stop="20261201110000 +0000" channel="old.tv"><title>Past</title></programme>
</tv>`;
const line = (id, name, url) => `#EXTINF:-1${id === null ? '' : ` tvg-id="${id}"`},${name}\n${url || 'http://example.com/' + encodeURIComponent(name)}\n`;

test('xmltvTime applies the offset', () => {
  assert.strictEqual(T.xmltvTime('20261217130000 +0100'), NOW);
  assert.strictEqual(T.xmltvTime('20261217120000'), NOW);
  assert.ok(Number.isNaN(T.xmltvTime('soon')));
});

test('parseXmltv reads channels, names, entities and programmes', () => {
  const g = T.parseXmltv(GUIDE);
  assert.strictEqual(g.channels.size, 5);
  assert.strictEqual(g.programmes, 4);
  assert.deepStrictEqual(g.channels.get('Sport&More').names, ['Sport & More']);
  assert.strictEqual(g.channels.get('quiet.tv').programmes, 0);
  assert.strictEqual(g.last, Date.UTC(2026, 11, 17, 22));
});

test('reading in pieces of any size gives the same guide', () => {
  const whole = T.parseXmltv(GUIDE);
  for (const size of [1, 7, 64, 333]) {
    const r = T.xmltvReader();
    for (let i = 0; i < GUIDE.length; i += size) r.push(GUIDE.slice(i, i + size));
    assert.deepStrictEqual(r.end(), whole, 'piece size ' + size);
  }
});

test('checkEpg explains each channel and suggests only clear matches', () => {
  const p = T.parse('#EXTM3U\n' + line('news.one', 'News One') + line('NewsOne', 'Something else') + line(null, 'UK: Film TV FHD')
    + line('quiet.tv', 'Quiet TV') + line('old.tv', 'Old TV') + line('nope', 'Nobody') + line(null, 'A film', 'http://example.com/movie/u/p/1.mkv'));
  const r = T.checkEpg(p, T.parseXmltv(GUIDE), NOW);
  assert.deepStrictEqual(r.rows.map(x => [x.status, x.suggestion]),
    [['ok', ''], ['unknown', 'news.one'], ['no-id', 'film.tv'], ['empty', ''], ['outdated', ''], ['unknown', '']]);
  assert.strictEqual(r.vod, 1);
  assert.strictEqual(r.fixable, 2);
  const fixed = T.applyEpgSuggestions(p, r);
  assert.strictEqual(fixed.entries[2].attrs['tvg-id'], 'film.tv');
  assert.strictEqual(p.entries[2].attrs['tvg-id'], undefined);
  assert.strictEqual(T.checkEpg(fixed, T.parseXmltv(GUIDE), NOW).counts.ok, 3);
});

test('two guide channels with the same name give no suggestion', () => {
  const g = T.parseXmltv('<tv>' + ['a', 'b'].map(i => `<channel id="${i}"><display-name>Twin</display-name></channel><programme start="20261217110000" stop="20261217130000" channel="${i}"/>`).join('') + '</tv>');
  assert.strictEqual(T.checkEpg(T.parse('#EXTM3U\n' + line(null, 'Twin')), g, NOW).rows[0].suggestion, '');
});
