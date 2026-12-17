# m3u-toolkit

[![Tests](https://github.com/xtreamcube/m3u-toolkit/actions/workflows/test.yml/badge.svg)](https://github.com/xtreamcube/m3u-toolkit/actions/workflows/test.yml) [![MIT license](https://img.shields.io/badge/license-MIT-3D7BFF)](LICENSE)

A small, dependency-free JavaScript library and command-line tool to **read, analyze, clean, split, merge and convert M3U playlists**, to turn **Xtream Codes** login details into M3U and EPG links (and back), and to find out **why channels have no TV guide**.

It runs in Node.js 18+ and in the browser. Everything happens on your own machine: no playlist or password is sent anywhere.

Maintained by [XtreamCube (now XtreamGate)](https://github.com/xtreamcube). Prefer a web page? The **[playlist tool](https://xtreamcube.github.io/playlist-tool/)** and the **[TV guide checker](https://xtreamcube.github.io/tv-guide-checker/)** are this library with buttons, and they also run entirely on your device. More online tools are at [xtreamcube.shop/iptv-tools](https://xtreamcube.shop/iptv-tools/).

## What it does

| Feature | Function | CLI |
|---|---|---|
| Parse an M3U file (attributes, groups, titles) | `parse(text)` | — |
| Write a playlist back to M3U text | `stringify(playlist)` | — |
| Count entries, groups, duplicates, broken URLs, logos, EPG ids | `analyze(playlist)` | `analyze` |
| Remove duplicates and broken lines, keep or drop groups, sort | `clean(playlist, options)` | `clean` |
| One file per group | `splitByGroup(playlist)` | `split` |
| Combine playlists without duplicates | `merge([a, b, ...])` | `merge` |
| Xtream Codes details → M3U, EPG and API links | `xtreamToUrls(server, user, pass)` | `xtream` |
| M3U link → server, username, password | `urlToXtream(link)` | `from-url` |
| Read an XMLTV guide, whole or in pieces | `parseXmltv(text)`, `xmltvReader()` | — |
| Compare a playlist with a guide, suggest the right IDs | `checkEpg(playlist, guide)` | `epg` |
| Fill in the suggested IDs | `applyEpgSuggestions(playlist, report)` | `epg … -o` |

## Command line

No install needed: download the repository and run it with Node.js.

```bash
node cli.js analyze playlist.m3u
node cli.js clean playlist.m3u -o clean.m3u --drop "Radio,Shopping" --sort group
node cli.js split playlist.m3u -d by-group
node cli.js merge a.m3u b.m3u -o all.m3u
node cli.js xtream http://your-server:8080 username password
node cli.js from-url "http://your-server:8080/get.php?username=abc&password=xyz&type=m3u_plus"
node cli.js epg playlist.m3u guide.xml.gz -o fixed.m3u
```

Try it on the included demo file:

```bash
node cli.js analyze examples/sample.m3u
node cli.js epg examples/sample.m3u examples/sample-guide.xml
```

<img src="https://xtreamcube.github.io/assets/img/fig-terminal.webp" alt="Output of the analyze command: 4 entries, 3 groups, 1 duplicate URL" width="600">

## As a library

```js
const T = require('./m3u-toolkit');
const fs = require('fs');

const playlist = T.parse(fs.readFileSync('playlist.m3u', 'utf8'));
console.log(T.analyze(playlist));            // { entries, groups, duplicates, invalid, ... }

const cleaned = T.clean(playlist, { dropGroups: ['Radio'], sortBy: 'group' });
fs.writeFileSync('clean.m3u', T.stringify(cleaned));

const links = T.xtreamToUrls('http://your-server:8080', 'username', 'password');
console.log(links.m3u, links.epg);
```

In the browser, load `m3u-toolkit.js` with a `<script>` tag and use `window.M3UToolkit`.

## Good to know

- **Titles with commas** are handled: the title is the text after the last comma that is *not* inside a quoted attribute, so `group-title="Movies, Drama"` stays intact.
- **Duplicates** are detected by stream URL, not by name, because the same channel name can point to different sources.
- **Guide suggestions** are made only when exactly one guide channel fits. Two channels with the same name give no suggestion.
- **Large guides** are read in pieces with `xmltvReader()`, so a file of several hundred megabytes does not have to fit in one string.
- **`clean()` never changes your original file**: it returns a new playlist you can save where you want.
- The Xtream links follow the common `get.php` / `xmltv.php` / `player_api.php` layout used by most Xtream Codes panels. If your provider uses a different layout, use the links they give you.

## Tests

```bash
node --test test.js
```

## Need help with a player or a device?

Step-by-step setup guides for Fire TV Stick, Apple devices, Roku, Smart TVs and more are on **[xtreamcube.shop](https://xtreamcube.shop/blog/)**. Video walkthroughs are on **[YouTube](https://www.youtube.com/@XtreamCube)**.

This tool only works with playlists you are entitled to use. It does not include or point to any streams.

## License

[MIT](LICENSE)
