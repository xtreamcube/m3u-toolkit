#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const T = require('./m3u-toolkit');

const HELP = `m3u-toolkit: work with M3U playlists from the command line

Usage:
  node cli.js analyze <file.m3u>
  node cli.js clean   <file.m3u> [-o out.m3u] [--keep "Group A,Group B"] [--drop "Group C"] [--sort title|group]
  node cli.js split   <file.m3u> [-d out-folder]
  node cli.js merge   <a.m3u> <b.m3u> [...] [-o out.m3u]
  node cli.js xtream  <server> <username> <password> [--m3u8]
  node cli.js from-url "<m3u link>"
  node cli.js epg     <file.m3u> <guide.xml or guide.xml.gz> [-o fixed.m3u]

In your browser, nothing to install: https://xtreamcube.github.io/playlist-tool/`;

function opt(args, name) {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
}
function flag(args, name) {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
}
function load(file) { return T.parse(fs.readFileSync(file, 'utf8')); }
function list(s) { return s ? s.split(',').map(x => x.trim()).filter(Boolean) : []; }
function safeName(s) { return s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'group'; }

function main(argv) {
  const args = argv.slice();
  const cmd = args.shift();
  switch (cmd) {
    case 'analyze': {
      const r = T.analyze(load(args[0]));
      console.log(`Entries:          ${r.entries}`);
      console.log(`Groups:           ${r.groups}`);
      console.log(`Duplicate URLs:   ${r.duplicates}`);
      console.log(`Invalid URLs:     ${r.invalid}`);
      console.log(`With EPG id:      ${r.withEpgId}`);
      console.log(`With logo:        ${r.withLogo}`);
      console.log('\nPer group:');
      Object.entries(r.perGroup).sort((a, b) => b[1] - a[1])
        .forEach(([g, n]) => console.log(`  ${String(n).padStart(6)}  ${g}`));
      return 0;
    }
    case 'clean': {
      const out = opt(args, '-o');
      const keep = list(opt(args, '--keep'));
      const drop = list(opt(args, '--drop'));
      const sortBy = opt(args, '--sort');
      const before = load(args[0]);
      const after = T.clean(before, { keepGroups: keep, dropGroups: drop, sortBy });
      const text = T.stringify(after);
      if (out) fs.writeFileSync(out, text); else process.stdout.write(text);
      console.error(`Kept ${after.entries.length} of ${before.entries.length} entries.`);
      return 0;
    }
    case 'split': {
      const dir = opt(args, '-d') || 'split';
      fs.mkdirSync(dir, { recursive: true });
      const parts = T.splitByGroup(load(args[0]));
      for (const [g, p] of Object.entries(parts)) {
        fs.writeFileSync(path.join(dir, safeName(g) + '.m3u'), T.stringify(p));
      }
      console.error(`Wrote ${Object.keys(parts).length} files to ${dir}/`);
      return 0;
    }
    case 'merge': {
      const out = opt(args, '-o');
      const merged = T.merge(args.map(load));
      const text = T.stringify(merged);
      if (out) fs.writeFileSync(out, text); else process.stdout.write(text);
      console.error(`Merged ${args.length} playlists into ${merged.entries.length} entries.`);
      return 0;
    }
    case 'xtream': {
      const m3u8 = flag(args, '--m3u8');
      const r = T.xtreamToUrls(args[0], args[1], args[2], m3u8 ? 'm3u8' : 'ts');
      console.log(`M3U: ${r.m3u}\nEPG: ${r.epg}\nAPI: ${r.api}`);
      return 0;
    }
    case 'from-url': {
      const r = T.urlToXtream(args[0]);
      console.log(`Server:   ${r.server}\nUsername: ${r.username}\nPassword: ${r.password}`);
      return 0;
    }
    case 'epg': {
      const out = opt(args, '-o');
      if (args.length < 2) throw new Error('epg needs a playlist and a guide file');
      const playlist = load(args[0]);
      let raw = fs.readFileSync(args[1]);
      if (raw[0] === 0x1f && raw[1] === 0x8b) raw = require('zlib').gunzipSync(raw);
      const reader = T.xmltvReader(), decoder = new TextDecoder();
      for (let i = 0; i < raw.length; i += 1 << 20) reader.push(decoder.decode(raw.subarray(i, i + (1 << 20)), { stream: true }));
      const guide = reader.end(), r = T.checkEpg(playlist, guide);
      console.log(`Live channels:        ${r.live}${r.vod ? ` (plus ${r.vod} films or episodes, which have no guide)` : ''}`);
      console.log(`Guide works:          ${r.counts.ok}`);
      console.log(`Programmes are over:  ${r.counts.outdated}`);
      console.log(`No programmes:        ${r.counts.empty}`);
      console.log(`ID not in the guide:  ${r.counts.unknown}`);
      console.log(`No ID at all:         ${r.counts['no-id']}`);
      console.log(`Can be fixed by name: ${r.fixable}`);
      for (const x of r.rows.filter(x => x.suggestion)) console.log(`  ${x.entry.title}: ${x.entry.attrs['tvg-id'] || '(none)'} -> ${x.suggestion}`);
      if (out) { fs.writeFileSync(out, T.stringify(T.applyEpgSuggestions(playlist, r))); console.error(`Wrote ${out}`); }
      return 0;
    }
    default:
      console.log(HELP);
      return cmd ? 1 : 0;
  }
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (e) { console.error('Error: ' + e.message); process.exitCode = 1; }
}
module.exports = { main };
