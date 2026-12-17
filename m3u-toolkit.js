/*!
 * m3u-toolkit: read, clean, split, merge and convert M3U playlists, and check them against an XMLTV guide.
 * No dependencies. Works in Node.js (18+) and in the browser.
 * MIT License. https://github.com/xtreamcube/m3u-toolkit
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.M3UToolkit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ATTR_RE = /([A-Za-z0-9_-]+)="([^"]*)"/g;

  /** Parse the attributes and title of an #EXTINF line. */
  function parseExtinf(line) {
    const body = line.replace(/^#EXTINF:/i, '');
    // The title is everything after the last comma that is not inside quotes.
    let inQuote = false, split = -1;
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (c === '"') inQuote = !inQuote;
      else if (c === ',' && !inQuote) split = i;
    }
    const head = split >= 0 ? body.slice(0, split) : body;
    const title = split >= 0 ? body.slice(split + 1).trim() : '';
    const duration = parseFloat(head) || -1;
    const attrs = {};
    let m;
    ATTR_RE.lastIndex = 0;
    while ((m = ATTR_RE.exec(head)) !== null) attrs[m[1].toLowerCase()] = m[2];
    return { duration, attrs, title };
  }

  /**
   * Parse M3U text into { header, entries }.
   * Each entry: { title, url, duration, attrs, group, extra[] }.
   */
  function parse(text) {
    const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/);
    const header = { attrs: {} };
    const entries = [];
    let pending = null, extra = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (/^#EXTM3U/i.test(line)) {
        let m; ATTR_RE.lastIndex = 0;
        while ((m = ATTR_RE.exec(line)) !== null) header.attrs[m[1].toLowerCase()] = m[2];
        continue;
      }
      if (/^#EXTINF:/i.test(line)) { pending = parseExtinf(line); extra = []; continue; }
      if (/^#EXTGRP:/i.test(line)) { if (pending) pending.extgrp = line.slice(8).trim(); continue; }
      if (line.startsWith('#')) { extra.push(line); continue; }
      const info = pending || { duration: -1, attrs: {}, title: '' };
      entries.push({
        title: info.title || line,
        url: line,
        duration: info.duration,
        attrs: info.attrs,
        group: info.attrs['group-title'] || info.extgrp || '',
        extra,
      });
      pending = null; extra = [];
    }
    return { header, entries };
  }

  function quote(v) { return String(v).replace(/"/g, "'"); }

  /** Turn { header, entries } back into M3U text. */
  function stringify(playlist) {
    const h = playlist.header && playlist.header.attrs ? playlist.header.attrs : {};
    const headAttrs = Object.keys(h).map(k => ` ${k}="${quote(h[k])}"`).join('');
    const out = ['#EXTM3U' + headAttrs];
    for (const e of playlist.entries) {
      const attrs = Object.assign({}, e.attrs);
      if (e.group) attrs['group-title'] = e.group; else delete attrs['group-title'];
      const a = Object.keys(attrs).map(k => ` ${k}="${quote(attrs[k])}"`).join('');
      out.push(`#EXTINF:${e.duration == null ? -1 : e.duration}${a},${e.title}`);
      for (const x of e.extra || []) out.push(x);
      out.push(e.url);
    }
    return out.join('\n') + '\n';
  }

  /** Counts per group, duplicates and entries without a usable URL. */
  function analyze(playlist) {
    const groups = {};
    const seen = new Map();
    let duplicates = 0, invalid = 0, withEpgId = 0, withLogo = 0;
    for (const e of playlist.entries) {
      const g = e.group || '(no group)';
      groups[g] = (groups[g] || 0) + 1;
      if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(e.url)) invalid++;
      if (seen.has(e.url)) duplicates++; else seen.set(e.url, true);
      if (e.attrs['tvg-id']) withEpgId++;
      if (e.attrs['tvg-logo']) withLogo++;
    }
    return {
      entries: playlist.entries.length,
      groups: Object.keys(groups).length,
      perGroup: groups,
      duplicates,
      invalid,
      withEpgId,
      withLogo,
    };
  }

  /**
   * Clean a playlist.
   * options: { dedupe=true, dropInvalid=true, dropEmptyTitles=false,
   *            keepGroups=[], dropGroups=[], sortBy: null|'title'|'group' }
   */
  function clean(playlist, options) {
    const o = Object.assign({ dedupe: true, dropInvalid: true, dropEmptyTitles: false,
      keepGroups: [], dropGroups: [], sortBy: null }, options || {});
    const keep = new Set(o.keepGroups.map(s => s.toLowerCase()));
    const drop = new Set(o.dropGroups.map(s => s.toLowerCase()));
    const seen = new Set();
    let entries = playlist.entries.filter(e => {
      const g = (e.group || '').toLowerCase();
      if (keep.size && !keep.has(g)) return false;
      if (drop.has(g)) return false;
      if (o.dropInvalid && !/^[a-z][a-z0-9+.-]*:\/\//i.test(e.url)) return false;
      if (o.dropEmptyTitles && !e.title.trim()) return false;
      if (o.dedupe) { if (seen.has(e.url)) return false; seen.add(e.url); }
      return true;
    });
    if (o.sortBy === 'title') entries = entries.slice().sort((a, b) => a.title.localeCompare(b.title));
    if (o.sortBy === 'group') entries = entries.slice().sort((a, b) =>
      (a.group || '').localeCompare(b.group || '') || a.title.localeCompare(b.title));
    return { header: playlist.header, entries };
  }

  /** Split into one playlist per group: returns { groupName: playlist }. */
  function splitByGroup(playlist) {
    const out = {};
    for (const e of playlist.entries) {
      const g = e.group || '(no group)';
      (out[g] = out[g] || { header: playlist.header, entries: [] }).entries.push(e);
    }
    return out;
  }

  /** Merge several playlists; later duplicates (same URL) are dropped. */
  function merge(playlists) {
    const seen = new Set();
    const entries = [];
    const header = { attrs: {} };
    for (const p of playlists) {
      Object.assign(header.attrs, p.header && p.header.attrs);
      for (const e of p.entries) {
        if (seen.has(e.url)) continue;
        seen.add(e.url); entries.push(e);
      }
    }
    return { header, entries };
  }

  function trimSlash(s) { return String(s).replace(/\/+$/, ''); }

  /**
   * Build the standard Xtream Codes URLs from server, username and password.
   * output: 'ts' (default) or 'm3u8'.
   */
  function xtreamToUrls(server, username, password, output) {
    if (!server || !username || !password) throw new Error('server, username and password are required');
    let base = trimSlash(server.trim());
    if (!/^https?:\/\//i.test(base)) base = 'http://' + base;
    const u = encodeURIComponent(username), p = encodeURIComponent(password);
    const fmt = output === 'm3u8' ? 'm3u8' : 'ts';
    return {
      m3u: `${base}/get.php?username=${u}&password=${p}&type=m3u_plus&output=${fmt}`,
      epg: `${base}/xmltv.php?username=${u}&password=${p}`,
      api: `${base}/player_api.php?username=${u}&password=${p}`,
    };
  }

  /** Read server, username and password back from an Xtream-style M3U link. */
  function urlToXtream(link) {
    let url;
    try { url = new URL(String(link).trim()); } catch (e) { throw new Error('Not a valid URL'); }
    const username = url.searchParams.get('username');
    const password = url.searchParams.get('password');
    if (!username || !password) throw new Error('This link has no username/password parameters');
    return { server: `${url.protocol}//${url.host}`, username, password };
  }

  /* ---- TV guide (XMLTV) ---- */

  function unescapeXml(v) {
    return v.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (all, c) => {
      const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[c.toLowerCase()];
      if (named) return named;
      const n = /^#x/i.test(c) ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
      return n <= 0x10ffff ? String.fromCodePoint(n) : all;
    });
  }

  function xmlAttr(text, name) {
    const m = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(text);
    return m ? unescapeXml(m[1] != null ? m[1] : m[2]) : '';
  }

  /** "20261217183000 +0100" -> milliseconds (UTC). No offset means UTC. NaN if unreadable. */
  function xmltvTime(v) {
    const m = /^(\d{4})(\d\d)(\d\d)(\d\d)?(\d\d)?(\d\d)?\s*(?:([+-])(\d\d):?(\d\d))?/.exec(v || '');
    if (!m) return NaN;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    const off = m[7] ? (m[7] === '-' ? -1 : 1) * (+m[8] * 60 + +m[9]) * 60000 : 0;
    return t - off;
  }

  /**
   * Read an XMLTV guide piece by piece, so that large files fit in memory.
   * const r = xmltvReader(); r.push(text); r.push(more); const guide = r.end();
   * guide: { channels: Map(id -> { id, names[], programmes, first, last }), programmes, first, last }
   */
  function xmltvReader() {
    const channels = new Map();
    const guide = { channels, programmes: 0, first: NaN, last: NaN };
    const RE = /<channel\b([^>]*?)\/>|<channel\b([^>]*)>([\s\S]*?)<\/channel>|<programme\b([^>]*)>/g;
    let buffer = '';
    const get = id => {
      let c = channels.get(id);
      if (!c) channels.set(id, c = { id, names: [], programmes: 0, first: NaN, last: NaN, declared: false });
      return c;
    };
    const widen = (o, start, stop) => {
      if (!(o.first <= start)) o.first = start;
      if (!(o.last >= stop)) o.last = stop;
    };
    function scan() {
      let m, used = 0;
      RE.lastIndex = 0;
      while ((m = RE.exec(buffer)) !== null) {
        used = RE.lastIndex;
        if (m[4] != null) {
          const id = xmlAttr(m[4], 'channel');
          if (!id) continue;
          const c = get(id), start = xmltvTime(xmlAttr(m[4], 'start'));
          c.programmes++; guide.programmes++;
          if (!isNaN(start)) {
            const end = xmltvTime(xmlAttr(m[4], 'stop')), stop = isNaN(end) ? start : end;
            widen(c, start, stop); widen(guide, start, stop);
          }
        } else {
          const id = xmlAttr(m[1] != null ? m[1] : m[2], 'id');
          if (!id) continue;
          const c = get(id); c.declared = true;
          for (const n of (m[3] || '').matchAll(/<display-name\b[^>]*>([\s\S]*?)<\/display-name>/g)) {
            const name = unescapeXml(n[1].trim());
            if (name && !c.names.includes(name)) c.names.push(name);
          }
        }
      }
      // Keep only what may be the start of an element cut by the end of this piece.
      const rest = buffer.slice(used);
      const open = Math.max(rest.lastIndexOf('<channel'), rest.lastIndexOf('<programme'));
      buffer = open >= 0 ? rest.slice(open) : rest.slice(-12);
    }
    return {
      push(text) { buffer += text; scan(); },
      end() { scan(); buffer = ''; return guide; },
    };
  }

  /** Read a whole XMLTV text at once. */
  function parseXmltv(text) { const r = xmltvReader(); r.push(String(text || '')); return r.end(); }

  /** Films and series episodes have no TV guide: spot them by their address. */
  function isVod(entry) {
    return /\/(movie|series)\//i.test(entry.url) || /\.(mp4|mkv|avi|mov|m4v|wmv|flv)(\?|$)/i.test(entry.url);
  }

  /** "UK: News One HD" and "News One" give the same key. */
  function nameKey(v) {
    return String(v).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/^\s*[[(|]?[a-z]{2,3}[\])|:]+\s*/, '')
      .replace(/\b(8k|4k|uhd|fhd|hd|sd|hevc|h\.?26[45]|1080p?|720p?)\b/g, '')
      .replace(/[^\p{L}\p{N}+]/gu, '');
  }

  /**
   * Compare a playlist with a guide. Each live entry gets a status:
   *  ok        the guide has programmes now or later
   *  outdated  the guide knows the channel but its programmes are over
   *  empty     the guide knows the channel but has no programmes for it
   *  unknown   the entry has an ID that the guide does not contain
   *  no-id     the entry has no tvg-id
   * suggestion: the guide ID that fits, only when there is exactly one candidate.
   */
  function checkEpg(playlist, guide, now) {
    const t = now == null ? Date.now() : +now;
    const byId = new Map(), byName = new Map();
    const add = (map, key, id) => { if (key) { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(id); } };
    for (const c of guide.channels.values()) {
      if (!c.programmes) continue;
      add(byId, c.id.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), c.id);
      for (const n of c.names) add(byName, nameKey(n), c.id);
    }
    const only = set => set && set.size === 1 ? [...set][0] : '';
    const rows = [], counts = { ok: 0, outdated: 0, empty: 0, unknown: 0, 'no-id': 0 };
    let vod = 0, fixable = 0;
    for (const entry of playlist.entries) {
      if (isVod(entry)) { vod++; continue; }
      const id = entry.attrs['tvg-id'] || '', c = id && guide.channels.get(id);
      let status, suggestion = '';
      if (c && c.programmes) status = c.last < t ? 'outdated' : 'ok';
      else {
        status = c ? 'empty' : id.trim() ? 'unknown' : 'no-id';
        suggestion = only(byId.get(id.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')))
          || only(byName.get(nameKey(entry.title))) || only(byName.get(nameKey(entry.attrs['tvg-name'] || '')));
        if (suggestion) fixable++;
      }
      counts[status]++;
      rows.push({ entry, status, suggestion });
    }
    return { rows, counts, live: rows.length, vod, fixable };
  }

  /** New playlist with the suggested IDs filled in. The original is not changed. */
  function applyEpgSuggestions(playlist, report) {
    const fix = new Map(report.rows.filter(r => r.suggestion).map(r => [r.entry, r.suggestion]));
    return { header: playlist.header, entries: playlist.entries.map(e => fix.has(e)
      ? Object.assign({}, e, { attrs: Object.assign({}, e.attrs, { 'tvg-id': fix.get(e) }) }) : e) };
  }

  return { parse, stringify, analyze, clean, splitByGroup, merge, xtreamToUrls, urlToXtream, parseExtinf,
    xmltvReader, parseXmltv, xmltvTime, checkEpg, applyEpgSuggestions };
});
