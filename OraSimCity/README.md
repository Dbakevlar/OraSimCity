# OraSimCity

**How Oracle multitenant works, as a 3D city you can break and fix.** By [DBAKevlar](https://dbakevlar.com/).

![The city: clients at the front, server processes, the SGA, then the containers](preview.png)

One Oracle instance, one container database, and the pluggable databases that share it. Click a building to see what it does, how it behaves in a multitenant database, and a query to see it in your own.

- **Memory and processes:** the SGA, the PGA and the background processes each have an overview, plus a walk-in PGA and a building for every process.
- **LGWR and DBWn:** a lesson, a live gauge and a gate show why redo is always written first.
- **Break it:** ten scenarios, from missing bind variables to a stuck archiver. Nine of them come with a fix to try.
- **Trace SQL:** follow LGWR and DBWn, a SELECT, hard parse, UPDATE and COMMIT, spilling sort, vector search or connection, step by step.
- **Controls:** resize the caches, PGA and redo logs, switch on Resource Manager or In-Memory, or pull the plug.
- **PDBs:** open, close, unplug, plug in and create from seed. Set each one's workload, CPU shares and cache limit.

## Put it on GitHub Pages

There is no build step. Every file it needs is in this folder, and nothing loads from another site.

**In the browser, with the Pages repository you already have**

1. Unzip `OraSimCity.zip`. You get a folder called `orasimcity`.
2. Open your Pages repository on github.com. Choose **Add file**, then **Upload files**.
3. Drag the whole `orasimcity` folder onto the page. Wait for the files to list, then choose **Commit changes**.
4. After a minute or two it is live at `https://YOURNAME.github.io/orasimcity/`. If your repository is not named `YOURNAME.github.io`, the address is `https://YOURNAME.github.io/REPOSITORY/orasimcity/`.

**With git**

```
cp -r orasimcity /path/to/your-pages-repo/
cd /path/to/your-pages-repo
git add orasimcity && git commit -m "Add OraSimCity" && git push
```

**In its own repository:** make a public repository named `orasimcity`, put the contents of this folder at its root, then choose Settings, Pages, Deploy from a branch, `main`, `/ (root)`.

To try it locally, run `npm start` and open http://localhost:8080. Opening `index.html` straight from disk will not work, because browsers block modules there.

## Link or embed it on a WordPress blog

A link is simplest. To embed it, add a **Custom HTML** block and change the address:

```html
<iframe src="https://YOURNAME.github.io/orasimcity/" title="OraSimCity: how Oracle multitenant works"
        style="width:100%;height:760px;border:0;border-radius:10px" loading="lazy" allow="clipboard-write; fullscreen" allowfullscreen></iframe>
<p><a href="https://YOURNAME.github.io/orasimcity/">Open OraSimCity full screen</a></p>
```

Links can open on one thing: `#sgaall`, `#pgaall`, `#bgall`, `#redofirst`, `#trace-writers`, `#buffer`, `#lgwr`, `#pdb4`, `#tour`, `#scenario-literals`, `#scenario-noisy`, `#scenario-archiver`, `#trace-update`, `#trace-vector`.

## How far to trust it

It is a teaching model, not a running database. The order of events and the reasons sessions wait follow Oracle's documentation for Oracle AI Database 26ai, and most of it applies to 19c. Sizes, counts and timing are scaled so you can see them.

Known simplifications:

- A single instance with dedicated servers, local undo and ARCHIVELOG mode. No RAC, Exadata, Data Guard or shared servers.
- Buffer replacement is a sampled LRU with touch counts, not Oracle's real lists.
- One "DBWn" setting stands in for `FAST_START_MTTR_TARGET`, and a cache percentage stands in for a PDB's `SGA_TARGET`.
- LGWR keeps a small reserve in the current log so a checkpoint can always finish.
- The walk-in PGA shows the busiest session. Its session memory, private SQL and bitmap rooms are illustrations. So are the idle background processes.
- Hard-parse contention is shown only as `latch: shared pool`.
- The Java, large, streams, shared I/O and memoptimize pools, the flashback buffer and the vector pool are explained but not simulated.

## Files

| File | What is in it |
|---|---|
| `js/content.js` | All the words: places, scenarios, traces and the tour. Start here to edit. |
| `js/sim.js` | The model. No graphics. |
| `js/world.js` | The 3D city. |
| `js/main.js`, `style.css`, `index.html` | The interface. |
| `test/sim.test.mjs` | `npm test` checks that each scenario shows its problem and that the fix works. |

## Credits

Inspired by [PGSimCity](https://github.com/NikolayS/PGSimCity) by Nikolay Samokhvalov. OraSimCity is a separate work and contains none of its code or artwork. It uses [three.js](https://threejs.org/) (MIT) and the Archivo and JetBrains Mono fonts (SIL Open Font License). Their licenses are in `vendor/` and `fonts/`.

Independent and non-commercial. Not affiliated with or endorsed by Oracle or Electronic Arts. Oracle is a trademark of Oracle Corporation. SimCity is a trademark of Electronic Arts Inc.
