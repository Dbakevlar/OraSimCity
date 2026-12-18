# OraSimCity
Oracle Simulation City


# OraSimCity

**See how Oracle multitenant works, as a 3D city you can explore, break and fix.**

### [Open OraSimCity](https://dbakevlar.github.io/OraSimCity/OraSimCity/) · [Take the tour](https://dbakevlar.github.io/OraSimCity/OraSimCity/#tour)

[![The OraSimCity skyline: clients at the front, then server processes, the SGA and the containers](OraSimCity/preview.png)](https://dbakevlar.github.io/OraSimCity/OraSimCity/)

## Dedication

This is dedicated to **Adrian Tan**, an awesome coworker, who asked for it. He knew it might help people who are trying to wrap their heads around Oracle, because sometimes the easiest way to understand an architecture is to see it.

Adrian, this one's for you.

## Inspiration

Thank you to **Nikolay Samokhvalov** ([@NikolayS](https://github.com/NikolayS)) for [PGSimCity](https://nikolays.github.io/PGSimCity/), which does this for Postgres. It's the project I was asked to use as the source of inspiration, and OraSimCity wouldn't exist without it. If you work with Postgres, go and explore it.

OraSimCity is a separate build for Oracle and contains none of PGSimCity's code or artwork.

## What it shows

The city is one Oracle instance, one container database (CDB) and the pluggable databases (PDBs) that share it. SQL travels from the clients, through memory, to disk while you watch. Click any building to read what it does, how it behaves in a multitenant database, and a query for looking at it in your own.

| In the city | What you'll learn |
|---|---|
| **SGA** | What the buffer cache, shared pool, redo log buffer and other shared areas hold, and how the PDBs share them |
| **PGA** | What is private to each session, and what happens when a sort doesn't fit |
| **Background processes** | What each process does, with a building for every one |
| **LGWR and DBWn** | Why redo is always written before the data blocks it protects |
| **CDB and PDBs** | What is shared, what is separate, and what happens when you open, close, unplug, plug in or create a PDB |

## Where to start

- **New to Oracle?** [Take the tour](https://dbakevlar.github.io/OraSimCity/OraSimCity/#tour). It has 18 short stops.
- **Want to know how a commit works?** [Trace an UPDATE and COMMIT](https://dbakevlar.github.io/OraSimCity/OraSimCity/#trace-update), then see [who writes first, LGWR or DBWn](https://dbakevlar.github.io/OraSimCity/OraSimCity/#trace-writers).
- **Already a DBA?** Pick a scenario, watch the waits build, and apply the fix.

### Break it, then fix it

| Scenario | What goes wrong | The fix to try |
|---|---|---|
| [No bind variables](https://dbakevlar.github.io/OraSimCity/OraSimCity/#scenario-literals) | Every statement is a hard parse | Use bind variables |
| [Noisy neighbor](https://dbakevlar.github.io/OraSimCity/OraSimCity/#scenario-noisy) | One PDB takes all the CPU it can get | Enable the CDB resource plan |
| [Sorts spill to temp](https://dbakevlar.github.io/OraSimCity/OraSimCity/#scenario-spill) | Big reports run with too little PGA | Raise `PGA_AGGREGATE_TARGET` |
| [Buffer cache too small](https://dbakevlar.github.io/OraSimCity/OraSimCity/#scenario-cache) | The working sets no longer fit in memory | Grow the buffer cache |
| [Slow redo disk](https://dbakevlar.github.io/OraSimCity/OraSimCity/#scenario-commit) | LGWR can't keep up with row-by-row commits | Commit in batches |
| [Checkpoint not complete](https://dbakevlar.github.io/OraSimCity/OraSimCity/#scenario-checkpoint) | LGWR comes full circle before DBWn has finished | Bigger redo logs, more writers |
| [Archiver stuck](https://dbakevlar.github.io/OraSimCity/OraSimCity/#scenario-archiver) | The recovery area fills up | Back up and delete archived logs |
| [Crash and recover](https://dbakevlar.github.io/OraSimCity/OraSimCity/#scenario-crash) | `SHUTDOWN ABORT` | `STARTUP` |

There is also [a normal day](https://dbakevlar.github.io/OraSimCity/OraSimCity/#scenario-steady) to compare against, and [creating a PDB](https://dbakevlar.github.io/OraSimCity/OraSimCity/#scenario-clone) from the seed.

### Follow one statement

Seven traces go step by step: LGWR and DBWn, a SELECT with a bind variable, a hard parse, an UPDATE and COMMIT, a report that spills, an AI Vector Search, and a connection to a PDB.

## Getting around

| Do this | To |
|---|---|
| Drag | Turn the city |
| Right-drag, or two fingers | Move across it |
| Scroll or pinch | Zoom |
| Click, double-click | Open a place, fly to it |
| <kbd>Space</kbd> | Pause |
| <kbd>,</kbd> <kbd>.</kbd> | Slower, faster |
| <kbd>T</kbd> <kbd>S</kbd> <kbd>Q</kbd> | Tour, scenarios, trace SQL |
| <kbd>C</kbd> <kbd>/</kbd> | Controls, list of places |
| <kbd>H</kbd> <kbd>N</kbd> <kbd>L</kbd> | Overview, night, labels |
| <kbd>←</kbd> <kbd>→</kbd> | Step through a tour or trace |
| <kbd>?</kbd> | Help |

## How far to trust it

This is a teaching model, not a running database. The order of events and the reasons sessions wait follow Oracle's documentation for Oracle AI Database 26ai, and most of it applies to 19c. Sizes, counts and timing are scaled so you can see them.

It models a single instance with dedicated servers, local undo and ARCHIVELOG mode. RAC, Exadata, Data Guard and shared servers are not included. Some pools are explained but not simulated, including the Java, large, streams and vector pools.

Found something wrong, or have an idea? [Open an issue](https://github.com/Dbakevlar/OraSimCity/issues).

## Run it locally

You need a browser with WebGL, Python 3 for the local web server, and Node.js if you want to run the tests. There is no build step.

```
git clone https://github.com/Dbakevlar/OraSimCity.git
cd OraSimCity/OraSimCity
python3 -m http.server 8080
```

Then open http://localhost:8080. Opening `index.html` straight from disk won't work, because browsers block JavaScript modules there.

`npm test` checks that each scenario shows its problem and that its fix works.

| File | What is in it |
|---|---|
| `js/content.js` | All the words: places, scenarios, traces and the tour. Start here to edit. |
| `js/sim.js` | The model, with no graphics |
| `js/world.js` | The 3D city |
| `js/main.js`, `style.css`, `index.html` | The interface |

## Credits

Created by Kellyn Gorman, [DBAKevlar](https://dbakevlar.com/), and built with Claude.

Uses [three.js](https://threejs.org/) (MIT) and the Archivo and JetBrains Mono fonts (SIL Open Font License). Their licenses are in the `vendor` and `fonts` folders.

Independent and non-commercial. Not affiliated with or endorsed by Oracle or Electronic Arts. Oracle is a trademark of Oracle Corporation. SimCity is a trademark of Electronic Arts Inc.
