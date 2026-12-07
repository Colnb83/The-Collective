// The Collective page in the DSH web UI: every lead, the workers under it, and what each is doing right now.
// Plain JavaScript on purpose, so the add-on needs no build step.
window.__ModuleLoader__.load({ id: 'dsh-crew', factory: (require) => {
  const React = require('react')
  const { useEffect, useMemo, useRef, useState, createElement: h } = React
  const PANEL_ID = 'dsh-crew'

  const CSS = `
/* ---- the look: every colour comes from these, so "Borg" and "Plain" are the same page with different values */
.crew { --bg: #020604; --panel: #04110a; --panel2: #082015; --line: #12452a; --line2: #1f7a45; --ink: #cfffe0; --ink2: #86d9a8; --ink3: #5aa87c; --live: #4dff88; --on-live: #021a0c; --warn: #ffc04d; --bad: #ff6b5e; --good: #4dff88; --hover: rgba(77, 255, 136, .09); --active: rgba(77, 255, 136, .16); --glow: 0 0 8px rgba(77, 255, 136, .35); --radius: 0px; --font: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace; --caps: uppercase; --track: .12em; --grid: rgba(18, 69, 42, .35); --scan: rgba(77, 255, 136, .025);
  box-sizing: border-box; height: 100%; display: flex; flex-direction: column; position: relative; overflow: hidden; color: var(--ink); background: var(--bg); font-family: var(--font); font-size: 13px; line-height: 20px; container-type: inline-size; color-scheme: dark; }
.crew[data-look='plain'] { --bg: transparent; --panel: var(--dsw-alias-bg-layer-1, transparent); --panel2: var(--dsw-alias-interactive-bg-hover); --line: var(--dsw-alias-border-l3); --line2: var(--dsw-alias-border-l2); --ink: var(--dsw-alias-label-primary); --ink2: var(--dsw-alias-label-secondary); --ink3: var(--dsw-alias-label-tertiary); --live: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); --on-live: #fff; --warn: var(--dsw-alias-state-warn-primary); --bad: var(--dsw-alias-state-error-primary); --good: var(--dsw-alias-state-success-primary); --hover: var(--dsw-alias-interactive-bg-hover); --active: var(--dsw-alias-interactive-bg-active, var(--dsw-alias-interactive-bg-hover)); --glow: none; --radius: 8px; --font: inherit; --caps: none; --track: 0; color-scheme: normal; }
/* more looks: each one only changes the values */
.crew[data-look='amber'] { --bg: #070400; --panel: #120a00; --panel2: #221300; --line: #4a2c00; --line2: #8a5200; --ink: #ffe2b0; --ink2: #e0a85a; --ink3: #a87a3c; --live: #ffb000; --on-live: #1a0f00; --warn: #ff7a3d; --bad: #ff5a4d; --good: #ffd060; --hover: rgba(255, 176, 0, .09); --active: rgba(255, 176, 0, .17); --glow: 0 0 8px rgba(255, 176, 0, .35); --grid: rgba(74, 44, 0, .4); --scan: rgba(255, 176, 0, .03); }
.crew[data-look='ice'] { --bg: #01050a; --panel: #041220; --panel2: #082338; --line: #123f66; --line2: #1f6fae; --ink: #d6f1ff; --ink2: #8cc8ea; --ink3: #5a93b8; --live: #4dd2ff; --on-live: #00131f; --warn: #ffd166; --bad: #ff6b7a; --good: #5cf0c8; --hover: rgba(77, 210, 255, .09); --active: rgba(77, 210, 255, .17); --glow: 0 0 8px rgba(77, 210, 255, .35); --grid: rgba(18, 63, 102, .4); --scan: rgba(77, 210, 255, .025); }
.crew[data-look='alert'] { --bg: #080102; --panel: #150406; --panel2: #26080c; --line: #551018; --line2: #a01c2a; --ink: #ffdcdc; --ink2: #f09a9a; --ink3: #b86a6a; --live: #ff3b4e; --on-live: #1f0004; --warn: #ffb347; --bad: #ff8c1a; --good: #7dffa0; --hover: rgba(255, 59, 78, .1); --active: rgba(255, 59, 78, .19); --glow: 0 0 8px rgba(255, 59, 78, .4); --grid: rgba(85, 16, 24, .4); --scan: rgba(255, 59, 78, .03); }
.crew[data-look='neon'] { --bg: #06020d; --panel: #110726; --panel2: #1e0d40; --line: #3d1a78; --line2: #7a2fd0; --ink: #f3e6ff; --ink2: #c9a3f5; --ink3: #9070c0; --live: #ff4fd8; --on-live: #1a0016; --warn: #ffe14d; --bad: #ff5c5c; --good: #4dffe1; --hover: rgba(255, 79, 216, .1); --active: rgba(255, 79, 216, .18); --glow: 0 0 10px rgba(255, 79, 216, .45); --grid: rgba(61, 26, 120, .45); --scan: rgba(77, 255, 225, .025); }
.crew[data-look='midnight'] { --bg: #0e1016; --panel: #161922; --panel2: #1f2330; --line: #2a2f3f; --line2: #3d4459; --ink: #e8ebf4; --ink2: #aab1c5; --ink3: #7d8499; --live: #7c9cff; --on-live: #0a0f22; --warn: #f2b24a; --bad: #f2706b; --good: #58d39b; --hover: rgba(124, 156, 255, .09); --active: rgba(124, 156, 255, .17); --glow: none; --radius: 9px; --font: inherit; --caps: none; --track: 0; }
.crew[data-look='paper'] { --bg: #f6f1e7; --panel: #fffaf0; --panel2: #efe7d6; --line: #dcd2bd; --line2: #b9ac90; --ink: #2b2620; --ink2: #5e5546; --ink3: #8a7f6c; --live: #a8451f; --on-live: #fffaf0; --warn: #b3730a; --bad: #b3261e; --good: #2f7d4f; --hover: rgba(168, 69, 31, .07); --active: rgba(168, 69, 31, .14); --glow: none; --radius: 6px; --font: Georgia, 'Iowan Old Style', 'Times New Roman', serif; --caps: none; --track: 0; color-scheme: light; }
.crew[data-look='contrast'] { --bg: #000; --panel: #000; --panel2: #1a1a1a; --line: #8c8c8c; --line2: #fff; --ink: #fff; --ink2: #fff; --ink3: #d0d0d0; --live: #ffff00; --on-live: #000; --warn: #ffb000; --bad: #ff7b7b; --good: #6dff6d; --hover: rgba(255, 255, 0, .14); --active: rgba(255, 255, 0, .26); --glow: none; --radius: 4px; --font: inherit; --caps: none; --track: 0; }
.crew-looks { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.crew-looks .crew-btn { display: flex; align-items: center; gap: 8px; text-align: left; }
.crew-swatch { flex: none; width: 22px; height: 14px; border: 1px solid var(--line2); background: linear-gradient(90deg, var(--a) 0 60%, var(--b) 60% 100%); }
[data-platform='darwin'] .crew { padding-top: var(--dsh-frame-top-clearance, 0px); }
.crew * { box-sizing: border-box; }
.crew[data-deco='tech'] { background-image: linear-gradient(var(--bg), var(--bg)), none; }
.crew[data-deco='tech']::before { content: ''; position: absolute; inset: 0; pointer-events: none; opacity: .5; background-image: linear-gradient(to right, var(--grid) 1px, transparent 1px), linear-gradient(to bottom, var(--grid) 1px, transparent 1px); background-size: 40px 40px; }
.crew[data-deco='tech']::after { content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 5; background: repeating-linear-gradient(to bottom, transparent 0 3px, var(--scan) 3px 4px); }
.crew > * { position: relative; z-index: 1; }
.crew ::selection { background: var(--live); color: var(--on-live); }
.crew :focus-visible { outline: 2px solid var(--live); outline-offset: 1px; }
.crew ::-webkit-scrollbar { width: 10px; height: 10px; }
.crew ::-webkit-scrollbar-thumb { background: var(--line); border: 2px solid transparent; background-clip: padding-box; }
.crew ::-webkit-scrollbar-thumb:hover { background: var(--line2); background-clip: padding-box; }

/* ---- top bar */
.crew-top { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding: 10px 16px; border-bottom: 1px solid var(--line); background: var(--panel); }
.crew-brand { display: flex; align-items: center; gap: 12px; }
.crew-title { margin: 0; font-size: 14px; font-weight: 600; text-transform: var(--caps); letter-spacing: var(--track); color: var(--live); white-space: nowrap; }
.crew-title small { display: block; font-size: 10.5px; font-weight: 400; color: var(--ink3); letter-spacing: .06em; }
.crew-cube { width: 26px; height: 26px; flex: none; perspective: 120px; }
.crew-cube i { display: block; position: relative; width: 100%; height: 100%; transform-style: preserve-3d; animation: crew-tumble 14s linear infinite; }
.crew-cube b { position: absolute; inset: 0; border: 1.5px solid var(--live); background: color-mix(in srgb, var(--live) 7%, transparent); }
.crew-cube b:nth-child(1) { transform: translateZ(13px); } .crew-cube b:nth-child(2) { transform: rotateY(180deg) translateZ(13px); }
.crew-cube b:nth-child(3) { transform: rotateY(90deg) translateZ(13px); } .crew-cube b:nth-child(4) { transform: rotateY(-90deg) translateZ(13px); }
.crew-cube b:nth-child(5) { transform: rotateX(90deg) translateZ(13px); } .crew-cube b:nth-child(6) { transform: rotateX(-90deg) translateZ(13px); }
.crew-cube[data-busy='true'] i { animation-duration: 4s; }
.crew-cube[data-busy='true'] b { box-shadow: var(--glow); }
@keyframes crew-tumble { from { transform: rotateX(-24deg) rotateY(0deg); } to { transform: rotateX(-24deg) rotateY(360deg); } }
.crew-stats { display: flex; gap: 6px; flex-wrap: wrap; margin-left: auto; }
.crew-stat { font: inherit; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); padding: 2px 10px; min-width: 70px; text-align: left; cursor: pointer; line-height: 16px; }
.crew-stat:hover { border-color: var(--line2); background: var(--hover); }
.crew-stat small { display: block; font-size: 9.5px; color: var(--ink3); text-transform: var(--caps); letter-spacing: var(--track); }
.crew-stat b { font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--ink); }
.crew-stat[data-on='true'] { border-color: var(--live); } .crew-stat[data-on='true'] b { color: var(--live); }
.crew-stat[data-alert='true'] { border-color: var(--warn); animation: crew-alert 1.6s ease-in-out infinite; }
@keyframes crew-alert { 50% { border-color: var(--line); } } .crew-stat[data-alert='true'] b { color: var(--warn); }
.crew-count { color: var(--ink3); font-variant-numeric: tabular-nums; }
.crew-update { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 16px; border-bottom: 1px solid var(--warn); background: var(--panel); }
.crew-update p { flex: 1 1 360px; margin: 0; }

/* ---- frame: rail on the left, the screen on the right */
.crew-main { flex: 1; min-height: 0; display: flex; }
.crew-rail { flex: none; width: 204px; display: flex; flex-direction: column; gap: 2px; padding: 12px 8px; border-right: 1px solid var(--line); background: var(--panel); overflow: auto; }
.crew-nav { display: flex; align-items: center; gap: 8px; width: 100%; font: inherit; color: var(--ink2); background: transparent; border: 0; border-left: 3px solid transparent; border-radius: var(--radius); padding: 7px 8px; cursor: pointer; text-align: left; text-transform: var(--caps); letter-spacing: .06em; white-space: nowrap; }
.crew-nav:hover { background: var(--hover); color: var(--ink); }
.crew-nav[aria-current='page'] { background: var(--active); color: var(--live); border-left-color: var(--live); font-weight: 600; }
.crew-nav i { font-style: normal; font-size: 10.5px; color: var(--ink3); width: 18px; flex: none; }
.crew-nav em { font-style: normal; margin-left: auto; padding: 0 6px; font-size: 11px; line-height: 17px; background: var(--live); color: var(--on-live); font-weight: 600; border-radius: var(--radius); }
.crew-nav em[data-k='alert'] { background: var(--warn); }
.crew-rail-foot { margin-top: auto; padding-top: 12px; display: flex; flex-direction: column; gap: 6px; }
.crew-view { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: 0 20px; }
.crew-view > .crew-scroll { flex: 1; min-height: 0; }
.crew-cmdrow { padding: 10px 0 0; }

/* ---- buttons, fields */
.crew-btn { font: inherit; color: var(--ink); background: transparent; border: 1px solid var(--line2); border-radius: var(--radius); padding: 4px 12px; cursor: pointer; text-transform: var(--caps); letter-spacing: .05em; font-size: 12px; white-space: nowrap; }
.crew-btn:hover { background: var(--hover); border-color: var(--live); }
.crew-btn[aria-pressed='true'], .crew-btn[data-main='true'] { background: var(--live); color: var(--on-live); border-color: var(--live); font-weight: 600; }
.crew-btn[aria-pressed='true']:hover, .crew-btn[data-main='true']:hover { box-shadow: var(--glow); }
.crew-btn.crew-danger { color: var(--bad); border-color: var(--bad); }
.crew-btn.crew-big { padding: 9px 18px; font-size: 13px; }
.crew-btn:disabled { opacity: .45; cursor: default; box-shadow: none; }
.crew-link { font: inherit; color: var(--live); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.crew-check { display: flex; align-items: center; gap: 6px; color: var(--ink2); cursor: pointer; }
.crew input[type=checkbox] { accent-color: var(--live); }
.crew select option { background-color: var(--panel); color: var(--ink); }
.crew[data-look='plain'] select option { background-color: var(--dsw-alias-bg-layer-1, Canvas); color: var(--dsw-alias-label-primary, CanvasText); }
.crew input[type=text], .crew input[type=number], .crew input:not([type]), .crew select, .crew textarea { font: inherit; color: var(--ink); background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); padding: 6px 9px; max-width: 100%; }
.crew input:focus, .crew select:focus, .crew textarea:focus { outline: none; border-color: var(--live); box-shadow: var(--glow); }
.crew ::placeholder { color: var(--ink3); opacity: 1; }
.crew textarea { min-height: 64px; resize: vertical; width: 100%; display: block; }
.crew-field { display: flex; flex-direction: column; gap: 3px; margin: 0 0 12px; }
.crew-field > .crew-voice, .crew-field > .crew-voice[data-line='true'] { display: block; flex: none; }
.crew-field > span:not(.crew-voice) { font-size: 11px; font-weight: 600; color: var(--ink2); text-transform: var(--caps); letter-spacing: .06em; }
.crew-field > small { color: var(--ink3); font-size: 12px; }
.crew-form { max-width: 720px; }
.crew-inline { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }

/* ---- voice */
.crew-voice { position: relative; display: block; }
.crew-voice > textarea, .crew-voice > input { width: 100%; padding-right: 44px !important; }
.crew-mic-wrap { position: relative; display: inline-flex; flex: none; }
.crew-voice > .crew-mic-wrap { position: absolute; right: 5px; bottom: 5px; }
.crew-voice[data-line='true'] { display: inline-block; flex: 1 1 240px; }
.crew-voice[data-line='true'] > .crew-mic-wrap { top: 50%; bottom: auto; transform: translateY(-50%); }
.crew-mic { position: relative; flex: none; width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; font: inherit; color: var(--ink2); background: var(--panel); border: 1px solid var(--line2); border-radius: var(--radius); cursor: pointer; padding: 0; }
.crew-mic:hover { color: var(--live); border-color: var(--live); }
.crew-mic[data-big='true'] { width: 54px; height: 54px; }
.crew-mic[data-phase='listening'] { color: var(--on-live); background: var(--live); border-color: var(--live); box-shadow: 0 0 0 calc(var(--level, 0) * 9px) color-mix(in srgb, var(--live) 28%, transparent); transition: box-shadow .08s linear; }
.crew-mic[data-phase='working'] { color: var(--live); border-color: var(--live); animation: crew-pulse 1s ease-in-out infinite; }
.crew-mic[data-way='none'] { opacity: .65; }
.crew-mic-note { position: absolute; right: 0; top: calc(100% + 4px); z-index: 8; width: max-content; max-width: 320px; padding: 6px 10px; font-size: 12px; line-height: 17px; color: var(--ink); background: var(--panel2); border: 1px solid var(--line2); border-radius: var(--radius); text-transform: none; letter-spacing: 0; text-align: left; white-space: normal; }
.crew-mic-note[data-k='error'] { border-color: var(--warn); }

/* ---- command bar */
.crew-cmd { position: relative; display: flex; align-items: stretch; gap: 8px; }
.crew-cmd-box { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; background: var(--bg); border: 1px solid var(--line2); border-radius: var(--radius); padding: 0 6px 0 10px; }
.crew-cmd-box:focus-within { border-color: var(--live); box-shadow: var(--glow); }
.crew-cmd-box > span { color: var(--live); font-weight: 600; }
.crew-cmd-box input, .crew-cmd-box textarea { flex: 1; min-width: 0; border: 0 !important; box-shadow: none !important; background: transparent !important; padding: 7px 0 !important; }
.crew-cmd-box textarea { min-height: 84px; resize: none; padding: 10px 0 !important; font-size: 14px; line-height: 21px; }
.crew-cmd-means { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 6px; min-height: 22px; color: var(--ink2); font-size: 12px; }
.crew-cmd-means b { color: var(--live); font-weight: 600; }
.crew-cmd[data-big='true'] .crew-cmd-box { align-items: flex-start; padding: 4px 10px 8px 14px; }
.crew-cmd[data-big='true'] .crew-cmd-box > span { padding-top: 10px; font-size: 14px; }
.crew-cmd-side { display: flex; flex-direction: column; gap: 8px; align-items: center; justify-content: flex-start; }
.crew-kbd { display: inline-block; padding: 0 5px; font-size: 11px; line-height: 16px; color: var(--ink2); border: 1px solid var(--line2); border-radius: var(--radius); }

/* ---- home */
.crew-home { display: grid; grid-template-columns: minmax(0, 3fr) minmax(280px, 2fr); gap: 20px; padding: 16px 0 32px; overflow: auto; flex: 1; min-height: 0; align-content: start; }
.crew-home-col { min-width: 0; display: flex; flex-direction: column; gap: 16px; }
.crew-hello { margin: 0; font-size: 18px; line-height: 26px; font-weight: 600; color: var(--live); text-transform: var(--caps); letter-spacing: .08em; }
.crew-hello small { display: block; font-size: 13px; line-height: 20px; font-weight: 400; color: var(--ink2); text-transform: none; letter-spacing: 0; }
.crew-panel { position: relative; border: 1px solid var(--line); border-radius: var(--radius); background: var(--panel); padding: 12px 14px; }
.crew[data-deco='tech'] .crew-panel::before, .crew[data-deco='tech'] .crew-card::before { content: ''; position: absolute; left: -1px; top: -1px; width: 12px; height: 12px; border-left: 2px solid var(--live); border-top: 2px solid var(--live); pointer-events: none; }
.crew[data-deco='tech'] .crew-panel::after, .crew[data-deco='tech'] .crew-card::after { content: ''; position: absolute; right: -1px; bottom: -1px; width: 12px; height: 12px; border-right: 2px solid var(--live); border-bottom: 2px solid var(--live); pointer-events: none; }
.crew-panel > h2 { margin: 0 0 8px; font-size: 11.5px; font-weight: 600; color: var(--live); text-transform: var(--caps); letter-spacing: var(--track); display: flex; align-items: center; gap: 8px; }
.crew-panel > h2 .crew-count { letter-spacing: 0; }
.crew-panel > h2 .crew-link { margin-left: auto; text-transform: none; letter-spacing: 0; font-weight: 400; }
.crew-panel[data-k='alert'] { border-color: var(--warn); } .crew-panel[data-k='alert'] > h2 { color: var(--warn); }
.crew-steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 10px; }
.crew-step { border: 1px solid var(--line); border-radius: var(--radius); padding: 10px 12px; background: var(--bg); display: flex; flex-direction: column; gap: 6px; }
.crew-step[data-on='true'] { border-color: var(--live); }
.crew-step[data-done='true'] { opacity: .6; }
.crew-step i { font-style: normal; color: var(--live); font-size: 11px; letter-spacing: var(--track); text-transform: var(--caps); }
.crew-step b { font-size: 14px; }
.crew-step p { margin: 0; color: var(--ink2); flex: 1; }
.crew-map { height: 340px; display: flex; }
.crew-map .crew-live { margin: 0; border: 0; }
.crew-rowbtns { margin-left: auto; display: flex; gap: 6px; flex: none; }
.crew-item { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 4px 0; border-top: 1px solid var(--line); }
.crew-item:first-of-type { border-top: 0; }
.crew-item > .crew-node { flex: 1; min-width: 0; }
.crew-hint { position: relative; color: var(--ink2); max-width: 90ch; margin: 12px 0; padding: 8px 34px 8px 12px; border-left: 3px solid var(--line2); background: var(--panel); }
.crew-hint > button { position: absolute; right: 6px; top: 6px; font: inherit; color: var(--ink3); background: none; border: 0; cursor: pointer; padding: 0 6px; }
.crew-hint > button:hover { color: var(--live); }
p.crew-hint { padding: 0; border: 0; background: none; margin: 0 0 12px; color: var(--ink3); }

/* ---- pop-up panels: settings, shortcuts */
.crew-pop { position: absolute; z-index: 9; right: 16px; top: 54px; width: min(480px, calc(100% - 32px)); max-height: calc(100% - 70px); overflow: auto; background: var(--panel); border: 1px solid var(--live); border-radius: var(--radius); padding: 14px 16px; box-shadow: 0 8px 30px rgba(0, 0, 0, .5); }
.crew[data-look='plain'] .crew-pop { background: var(--dsw-alias-bg-layer-1, Canvas); border-color: var(--line2); }
.crew-pop h2 { margin: 0 0 10px; font-size: 12px; color: var(--live); text-transform: var(--caps); letter-spacing: var(--track); display: flex; }
.crew-pop h2 button { margin-left: auto; }
.crew-pop h3 { margin: 14px 0 6px; font-size: 11px; color: var(--ink2); text-transform: var(--caps); letter-spacing: .06em; }
.crew-pop p { margin: 4px 0; color: var(--ink2); font-size: 12px; line-height: 18px; }
.crew-seg { display: flex; } .crew-seg .crew-btn { flex: 1; } .crew-seg .crew-btn + .crew-btn { border-left: 0; }
.crew-keys { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; align-items: baseline; }
.crew-says { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 4px 12px; align-items: baseline; }
.crew-fold > summary { cursor: pointer; color: var(--ink2); margin: 0 0 10px; text-transform: var(--caps); letter-spacing: .06em; font-size: 11px; font-weight: 600; }
.crew-fold > summary:hover { color: var(--live); }

/* ---- lists and details shared by the screens */
.crew-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(280px, 2fr) 3fr; gap: 0; }
.crew-tree { overflow: auto; padding: 12px 12px 24px 0; border-right: 1px solid var(--line); }
.crew-detail { overflow: hidden; display: flex; flex-direction: column; padding: 12px 0 0 16px; min-width: 0; }
.crew-empty { color: var(--ink3); padding: 24px 0; max-width: 60ch; }
.crew-lead { margin: 0 0 14px; }
.crew-kids { margin: 0 0 0 11px; padding: 0 0 0 12px; border-left: 1px solid var(--line2); list-style: none; }
.crew-node { display: flex; flex-direction: column; gap: 0; width: 100%; text-align: left; font: inherit; color: inherit; background: transparent; border: 0; border-radius: var(--radius); padding: 5px 8px; cursor: pointer; }
.crew-node:hover { background: var(--hover); }
.crew-node[aria-current='true'] { background: var(--active); box-shadow: inset 3px 0 0 var(--live); }
.crew-line { display: flex; align-items: center; gap: 8px; min-width: 0; }
.crew-name { font-weight: 600; white-space: nowrap; }
.crew-role { color: var(--ink2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.crew-meta { margin-left: auto; color: var(--ink3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.crew-doing { color: var(--ink3); font-size: 12px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-left: 16px; }
.crew-dot { flex: none; width: 8px; height: 8px; border-radius: var(--radius); background: var(--ink3); opacity: .7; }
.crew:not([data-deco='tech']) .crew-dot { border-radius: 50%; }
.crew-dot[data-s='running'] { background: var(--live); opacity: 1; box-shadow: var(--glow); animation: crew-pulse 1.4s ease-in-out infinite; }
.crew-dot[data-s='done'] { background: var(--good); opacity: 1; }
.crew-node[data-working='true'] { border-color: var(--live); box-shadow: inset 3px 0 0 var(--live); }
.crew-node[data-working='true'] .crew-name { color: var(--live); }
.crew-dot[data-s='failed'], .crew-dot[data-s='lost'] { background: var(--bad); opacity: 1; }
.crew-dot[data-s='stopped'] { background: var(--warn); opacity: 1; }
@keyframes crew-pulse { 50% { opacity: .35; } }
.crew-dhead { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.crew-dname { margin: 0; font-size: 15px; font-weight: 600; }
.crew-facts { display: flex; flex-wrap: wrap; gap: 2px 16px; color: var(--ink3); margin: 4px 0 8px; }
.crew-label { margin: 12px 0 4px; font-size: 11px; font-weight: 600; color: var(--ink2); text-transform: var(--caps); letter-spacing: .06em; }
.crew-task { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 120px; overflow: auto; padding: 8px 10px; border-radius: var(--radius); background: var(--panel); border: 1px solid var(--line); font: inherit; }
.crew-log { flex: 1; min-height: 0; overflow: auto; margin: 0 0 16px; padding: 8px 10px; border-radius: var(--radius); border: 1px solid var(--line); background: var(--bg); font-family: var(--ds-font-family-code, ui-monospace, monospace); font-size: 12px; line-height: 18px; }
.crew-ev { display: grid; grid-template-columns: 62px 1fr; gap: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
.crew-ev time { color: var(--ink3); }
.crew-ev[data-k='tool'] span { color: var(--live); }
.crew-ev[data-k='result'] span, .crew-ev[data-k='info'] span, .crew-ev[data-k='note'] span { color: var(--ink3); }
.crew-ev[data-k='error'] span { color: var(--bad); }
.crew-error { color: var(--bad); margin: 8px 0; }
.crew-row { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
.crew-scroll { overflow: auto; padding: 12px 0 32px 16px; min-width: 0; }
.crew-pane { overflow: auto; padding: 12px 12px 24px 0; border-right: 1px solid var(--line); }
.crew-group { margin: 14px 0 4px; font-size: 11px; font-weight: 600; color: var(--ink2); display: flex; gap: 6px; text-transform: var(--caps); letter-spacing: .06em; }
.crew-group:first-child { margin-top: 0; }
.crew-chip { display: inline-block; padding: 0 7px; border-radius: var(--radius); font-size: 11px; line-height: 18px; white-space: nowrap; border: 1px solid var(--line2); color: var(--ink2); text-transform: var(--caps); letter-spacing: .04em; }
.crew:not([data-deco='tech']) .crew-chip { border-radius: 9px; border: 0; background: var(--hover); }
.crew-chip[data-s='in_progress'], .crew-chip[data-s='running'] { color: var(--live); border-color: var(--live); }
.crew-chip[data-s='in_review'] { color: var(--warn); border-color: var(--warn); }
.crew-chip[data-s='blocked'], .crew-chip[data-s='denied'] { color: var(--bad); border-color: var(--bad); }
/* "What now?": one sentence about the task and the buttons that move it on */
.crew-now { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; padding: 8px 10px; background: var(--panel); border: 1px solid var(--line); border-left: 3px solid var(--live); border-radius: var(--radius); }
.crew-now[data-s='in_review'], .crew-now[data-s='blocked'] { border-left-color: var(--warn); }
.crew-now[data-s='done'], .crew-now[data-s='cancelled'] { border-left-color: var(--line); }
.crew-now-words { margin: 0; flex: 1 1 260px; min-width: 0; }
.crew-now-ask { color: var(--ink2); }
.crew-said { margin-top: 8px; padding: 8px 10px; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); } .crew-said-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; } .crew-said-head span { color: var(--ink2); } .crew-said-text { margin: 4px 0 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
.crew-chip[data-s='done'], .crew-chip[data-s='approved'] { color: var(--good); border-color: var(--good); }
.crew-search { display: flex; gap: 6px; margin: 0 0 12px; } .crew-search input { flex: 1; min-width: 0; }
.crew-hit { display: flex; flex-direction: column; align-items: stretch; gap: 2px; height: auto; padding-top: 7px; padding-bottom: 8px; text-align: left; }
.crew-hit-where { font-size: 11px; color: var(--ink3); padding-left: 18px; }
.crew-hit-text { font-size: 12px; line-height: 17px; color: var(--ink2); padding-left: 18px; white-space: normal; text-transform: none; letter-spacing: 0; }
.crew-listen { margin-left: auto; display: inline-flex; gap: 8px; align-items: center; }
.crew-thread { display: flex; flex-direction: column; gap: 8px; margin: 6px 0 12px; }
.crew-msg { padding: 8px 10px; border-radius: var(--radius); border: 1px solid var(--line); border-left: 3px solid var(--line2); max-width: 860px; background: var(--panel); }
.crew-msg[data-mine='true'] { border-left-color: var(--live); background: var(--panel2); }
.crew-msg[data-k='ask'] { border-color: var(--warn); }
.crew-msg-head { display: flex; gap: 8px; align-items: baseline; font-size: 12px; color: var(--ink3); }
.crew-msg-head b { color: var(--ink); font-size: 13px; }
.crew-msg-body { white-space: pre-wrap; overflow-wrap: anywhere; }
.crew-event { font-size: 12px; color: var(--ink3); white-space: pre-wrap; overflow-wrap: anywhere; }
.crew-event button { font: inherit; color: var(--live); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; }
.crew-card { position: relative; border: 1px solid var(--line); border-radius: var(--radius); background: var(--panel); padding: 10px 12px; margin: 0 0 10px; max-width: 860px; }
.crew:not([data-deco='tech']) .crew-card { border-radius: 12px; }
.crew-card h3 { margin: 0 0 4px; font-size: 13px; font-weight: 600; }
.crew-quote { white-space: pre-wrap; overflow-wrap: anywhere; margin: 4px 0 8px; }
.crew-rc-head { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: baseline; }
.crew-rc-text { white-space: pre-wrap; overflow-wrap: anywhere; margin: 2px 0 8px; color: var(--ink2); }
.crew-failed { border-color: var(--bad, #f85149); }
.crew-minilog { height: 180px; flex: none; margin: 0 0 12px; max-width: 860px; }
.crew-desc { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0 0 10px; max-width: 860px; color: var(--ink2); }
.crew-h2 { margin: 0; font-size: 15px; font-weight: 600; }
.crew-sub { color: var(--ink3); }
.crew-muted { color: var(--ink3); }

/* ---- the Collective: the live map */
.crew-live { flex: 1; min-height: 0; position: relative; overflow: hidden; display: flex; margin: 12px 0 16px; border-radius: var(--radius); background: var(--bg); border: 1px solid var(--line); --dim: var(--line2); }
.crew-live svg { flex: 1; min-width: 0; height: 100%; display: block; }
.crew-live .ping { fill: none; stroke: var(--live); stroke-width: 2; opacity: 0; transform-box: fill-box; transform-origin: center; animation: crew-ping 1.1s ease-out 1; }
.crew-live text.stat { fill: var(--ink); font-size: 12px; letter-spacing: .04em; }
.crew-feed { flex: none; width: min(380px, 38%); border-left: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; z-index: 1; background: var(--panel); color: var(--ink); font-size: 11px; line-height: 16px; }
.crew-feed h2 { margin: 0; padding: 12px 12px 8px; font: inherit; color: var(--live); text-transform: var(--caps); letter-spacing: var(--track); }
.crew-feed h2 small { display: block; color: var(--ink3); letter-spacing: .06em; }
.crew-feed-list { flex: 1; overflow: auto; padding: 0 12px 12px; }
.crew-feed-line { display: block; width: 100%; font: inherit; color: inherit; background: none; border: 0; padding: 1px 0; text-align: left; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.crew-feed-line:hover { color: var(--live); }
.crew-feed-line time { color: var(--ink3); margin-right: 6px; }
.crew-feed-line b { color: var(--live); font-weight: 600; margin-right: 6px; }
.crew-feed-line[data-k='tool'] span { color: var(--ink2); }
.crew-feed-line[data-k='old'] { opacity: .6; }
.crew-feed-line.new { animation: crew-arrive .8s ease-out 1; }
@keyframes crew-ping { 0% { opacity: .9; transform: scale(1); } 100% { opacity: 0; transform: scale(1.9); } }
@keyframes crew-arrive { 0% { background: var(--active); } 100% { background: transparent; } }
.crew-live .grid { stroke: var(--line); stroke-width: 1; fill: none; opacity: .6; }
.crew-live .ring { fill: none; stroke: var(--dim); stroke-width: 1; opacity: .45; }
.crew-live .ticks { fill: none; stroke: var(--dim); stroke-width: 8; stroke-dasharray: 2 16; opacity: .5; }
.crew-live .link { stroke: var(--dim); stroke-width: 1.5; fill: none; opacity: .7; }
.crew-live .link.on { stroke: var(--live); stroke-width: 2; opacity: 1; stroke-dasharray: 5 9; animation: crew-flow 0.9s linear infinite; }
.crew-live .spin { transform-box: fill-box; transform-origin: center; }
.crew-live .ticks.spin { animation: crew-spin 90s linear infinite; }
.crew-live.busy .ticks.spin { animation-duration: 24s; opacity: .9; stroke: var(--live); }
.crew-live .disc { fill: var(--panel); stroke: var(--dim); stroke-width: 1.5; }
.crew-live .agent { cursor: pointer; }
.crew-live .agent[data-s='off'] .disc { stroke-dasharray: 3 4; opacity: .6; }
.crew-live .agent[data-s='paused'] .disc { stroke: var(--warn); }
.crew-live .agent[data-s='stuck'] .disc { stroke: var(--bad); stroke-width: 2.5; stroke-dasharray: 9 5; }
.crew-live .agent[data-s='stuck'] .core { fill: var(--bad); }
.crew-live .agent[data-s='stuck'] text.sub { fill: var(--bad); }
.crew-live .agent .fold { cursor: pointer; }
.crew-live .agent .fold rect { fill: var(--panel); stroke: var(--line2); }
.crew-live .agent .fold:hover rect, .crew-live .agent .fold:focus rect { stroke: var(--live); }
.crew-live .agent .fold text { fill: var(--ink); font-size: 13px; text-anchor: middle; }
.crew-live .agent[data-in='running'] .fold rect { stroke: var(--live); }
.crew-live .agent[data-in='stuck'] .fold rect { stroke: var(--bad); }
.crew-live .agent text.within { fill: var(--ink2); font-size: 11px; }
.crew-live .agent[data-in='stuck'] text.within { fill: var(--bad); }
.crew-live svg[data-held] { cursor: grab; touch-action: none; }
.crew-live svg[data-held]:active { cursor: grabbing; }
.crew-zoom { position: absolute; left: 12px; bottom: 12px; display: flex; gap: 6px; align-items: center; z-index: 2; }
.crew-zoom .crew-btn { min-width: 34px; padding: 4px 8px; }
.crew-live .agent[data-s='running'] .disc { stroke: var(--live); stroke-width: 2.5; }
.crew-live .halo { fill: var(--live); opacity: 0; }
.crew-live .agent[data-s='running'] .halo { animation: crew-halo 2.2s ease-in-out infinite; }
.crew-live .arc { fill: none; stroke: var(--live); stroke-width: 2; opacity: 0; }
.crew-live .agent[data-s='running'] .arc { opacity: 1; animation: crew-spin 5s linear infinite; }
.crew-live .agent[data-s='running'] .arc.b { animation-duration: 8s; animation-direction: reverse; opacity: .5; }
.crew-live .core { fill: var(--dim); }
.crew-live .agent[data-s='running'] .core { fill: var(--live); animation: crew-pulse 1.4s ease-in-out infinite; }
.crew-live text { fill: var(--ink); font-size: 15px; text-anchor: middle; pointer-events: none; text-transform: var(--caps); letter-spacing: .06em; font-family: var(--font); }
.crew-live text.sub { fill: var(--ink3); font-size: 12px; }
.crew-live text.model { fill: var(--live); font-size: 13px; font-weight: 600; text-transform: none; letter-spacing: .02em; }
.crew-live .agent[data-s='off'] text.model { fill: var(--ink3); }
.crew-live text.doing { fill: var(--live); font-size: 12px; text-transform: none; letter-spacing: 0; }
.crew-live-head { position: absolute; left: 16px; top: 12px; color: var(--live); text-transform: var(--caps); letter-spacing: var(--track); font-size: 12px; pointer-events: none; }
.crew-pace { display: block; margin-top: 6px; font-size: 22px; letter-spacing: .04em; font-variant-numeric: tabular-nums; color: var(--live); font-weight: 600; }
.crew-live-head small { display: block; color: var(--ink3); letter-spacing: .08em; font-size: 10.5px; margin-top: 2px; }
@keyframes crew-spin { to { transform: rotate(360deg); } }
@keyframes crew-flow { to { stroke-dashoffset: -14; } }
@keyframes crew-halo { 0%, 100% { opacity: .06; } 50% { opacity: .22; } }

.crew-diff { margin: 6px 0 10px; padding: 8px 10px; max-height: 420px; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius, 0); font: 11px/16px ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre; }
.crew-diff span { display: block; }
.crew-diff span[data-k='add'] { color: var(--ok, #3fb950); }
.crew-diff span[data-k='del'] { color: var(--bad, #f85149); }
.crew-diff span[data-k='head'] { color: var(--ink2); font-weight: 600; margin-top: 6px; }
.crew-files { display: grid; grid-template-columns: 1fr auto auto; gap: 2px 12px; margin: 6px 0; font-size: 12px; }
.crew-files b { font-weight: 500; overflow-wrap: anywhere; }
.crew-brief { border-color: var(--live); }
.crew-brief p { margin: 0 0 8px; line-height: 20px; }
.crew-brief .crew-link { margin-right: 12px; }
.crew-hands { margin-top: 8px; }
.crew-hands[data-on='true'] .crew-btn[aria-pressed='true'] { animation: none; }

/* ---- small screens, and people who want it still */
@container (max-width: 900px) { .crew-home { grid-template-columns: 1fr; } .crew-stats { margin-left: 0; } }
@container (max-width: 760px) {
  .crew-body { grid-template-columns: 1fr; } .crew-feed { display: none; }
  .crew-main { flex-direction: column; }
  .crew-rail { width: auto; flex-direction: row; border-right: 0; border-bottom: 1px solid var(--line); padding: 4px 8px; overflow-x: auto; }
  .crew-nav { width: auto; border-left: 0; border-bottom: 3px solid transparent; } .crew-nav[aria-current='page'] { border-bottom-color: var(--live); }
  .crew-nav i, .crew-rail-foot { display: none; }
  .crew-view { padding: 0 12px; }
}
/* a phone: one column, things big enough for a thumb, nothing wider than the screen */
@container (max-width: 520px) {
  .crew-top { flex-wrap: wrap; row-gap: 6px; padding: 6px 10px; height: auto; }
  .crew-stats { display: none; }
  .crew-view { padding: 0 8px; }
  .crew-btn, .crew-nav, .crew select, .crew input[type='text'], .crew input[type='number'] { min-height: 38px; }
  .crew-nav { padding: 6px 10px; white-space: nowrap; }
  .crew-inline { flex-wrap: wrap; }
  .crew-item { flex-direction: column; align-items: stretch; }
  .crew-rowbtns { margin-left: 0; }
  .crew-cmd[data-big='true'] { flex-direction: column; }
  .crew-cmd-side { flex-direction: row; justify-content: flex-end; }
  .crew-pop { left: 8px; right: 8px; top: 8px; width: auto; max-height: calc(100% - 16px); }
  .crew-hello { font-size: 18px; }
  .crew-panel, .crew-card { padding: 10px; }
  .crew-looks { grid-template-columns: repeat(2, 1fr) !important; }
  .crew-files { grid-template-columns: 1fr auto auto; }
  .crew-says, .crew-keys { grid-template-columns: 1fr; }
  .crew-rc-text { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; }
}
.crew[data-still='true'] *, .crew[data-still='true']::after { animation: none !important; transition: none !important; }
@media (prefers-reduced-motion: reduce) { .crew *, .crew::after { animation: none !important; transition: none !important; } }
`

  let company = (() => { try { return localStorage.getItem('dsh-crew-company') || 'main' } catch { return 'main' } })()
  const setCompany = id => { company = id; try { localStorage.setItem('dsh-crew-company', id) } catch { /* private window */ } }
  const api = async (path, method = 'GET', body) => {
    const response = await fetch(`/crew/api/${path}${path.includes('?') ? '&' : '?'}c=${encodeURIComponent(company)}`, { method, headers: { 'x-crew-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    const value = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(value.error || `Request failed (${response.status})`)
    return value
  }
  /** One short line on what a working agent is in the middle of, so working, waiting and circling can be told apart. */
  const pulseOf = (worker, nowAt) => {
    if (!worker || worker.status !== 'running') return null
    const secs = from => Math.max(0, Math.round((Date.parse(nowAt) - Date.parse(from)) / 1000))
    const span = seconds => seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`
    const quiet = secs(worker.lastAt ?? worker.startedAt)
    const what = !worker.phase ? (quiet > 120 ? `no sign of life for ${span(quiet)}` : 'working')
      : worker.phase === 'command' ? `waiting for a command to finish, ${span(secs(worker.phaseAt))}`
      : quiet > 300 ? `thinking, silent for ${span(quiet)}` : `thinking, ${span(secs(worker.phaseAt))}`
    // a long wait for a command is normal (tests, builds): only a long silence while it should be thinking is a warning
    const warn = worker.circling >= 8 ? `the same commands ${worker.circling} times over, with the same answers: may be going round in circles` : worker.same >= 5 ? `ran the same command ${worker.same} times: may be going in circles` : quiet > 600 && worker.phase !== 'command' ? 'nothing new for a long time: may be stuck' : ''
    return h('span', { className: 'crew-doing', style: { opacity: 0.85, fontStyle: 'normal' }, title: 'What this agent is in the middle of. A long wait for a command is normal for tests and builds. The same command many times over, or a long silence, is the sign of an agent that is stuck.' },
      `${what}${worker.steps ? ` · ${worker.steps} step${worker.steps === 1 ? '' : 's'}` : ''}`, warn ? h('b', { style: { color: 'var(--bad, #e5484d)', marginLeft: 6 } }, `⚠ ${warn}`) : null)
  }
  const ago = (from, to) => {
    const s = Math.max(0, Math.round((new Date(to) - new Date(from)) / 1000))
    return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}m`
  }
  const clock = at => new Date(at).toLocaleTimeString([], { hour12: false })
  const STATUS = { running: 'running', done: 'finished', failed: 'failed', stopped: 'stopped', lost: 'lost when DSH restarted' }

  // ---- what the owner chose in this browser: how much to show, the look, movement, spoken updates
  const PREFS = 'dsh-crew-prefs'
  /** Every look: id, name, one line about it, whether it wears the grid-and-brackets style, and two colours for its swatch. */
  const LOOKS = [
    ['ice', 'Ice', 'Cold blue, like a ship\'s bridge. The look it starts with.', true, '#01050a', '#4dd2ff'],
    ['borg', 'Borg', 'The dark green original.', true, '#020604', '#4dff88'],
    ['amber', 'Amber', 'An old amber terminal.', true, '#070400', '#ffb000'],
    ['alert', 'Red alert', 'Everything in warning red.', true, '#080102', '#ff3b4e'],
    ['neon', 'Neon', 'Purple night with pink lights.', true, '#06020d', '#ff4fd8'],
    ['midnight', 'Midnight', 'Dark and calm, with rounded corners and ordinary lettering.', false, '#161922', '#7c9cff'],
    ['paper', 'Paper', 'Light and warm, like a printed page.', false, '#f6f1e7', '#a8451f'],
    ['contrast', 'High contrast', 'Black, white and yellow, for the easiest reading.', false, '#000', '#ffff00'],
    ['plain', 'Plain', 'Follows the colours of your DSH.', false, '#fff', '#888'],
  ]
  const lookOf = id => LOOKS.find(look => look[0] === id) ?? LOOKS[0]
  let prefs = (() => { const base = { mode: '', look: 'ice', motion: true, speak: false, notify: false, hints: {} }; try { return { ...base, ...JSON.parse(localStorage.getItem(PREFS) || '{}') } } catch { return base } })()
  const prefWatchers = new Set()
  const setPrefs = change => { prefs = { ...prefs, ...change }; try { localStorage.setItem(PREFS, JSON.stringify(prefs)) } catch { /* private window */ } for (const tell of prefWatchers) tell() }
  const usePrefs = () => { const [, bump] = useState(0); useEffect(() => { const tell = () => bump(count => count + 1); prefWatchers.add(tell); return () => { prefWatchers.delete(tell) } }, []); return prefs }
  /** The simple view shows less and explains more. It is what a new owner gets until they ask for everything. */
  const simple = () => prefs.mode !== 'full'

  // ---- the screens: key, name in the full view, name in the simple view, shown in the simple view, what you can call it out loud
  const SCREENS = [
    ['home', 'Home', 'Home', true, ['home', 'start', 'main screen', 'home screen']],
    ['inbox', 'Inbox', 'Needs you', true, ['inbox', 'needs you', 'needs me', 'what needs me', 'my inbox']],
    ['tasks', 'Tasks', 'Work', true, ['tasks', 'task', 'work', 'jobs', 'task list', 'the work']],
    ['live', 'Collective', 'Team', true, ['collective', 'team', 'map', 'live', 'live map', 'team map']],
    ['org', 'Org', 'Agents', true, ['org', 'org chart', 'agents', 'organisation', 'organization']],
    ['models', 'Models', 'Models', false, ['models', 'model', 'model settings', 'rank models', 'my models']],
    ['goals', 'Goals', 'Goals', false, ['goals', 'goal']],
    ['routines', 'Routines', 'Routines', false, ['routines', 'routine', 'schedule', 'schedules']],
    ['runs', 'Runs', 'Runs', false, ['runs', 'run', 'activity', 'logs']],
    ['builder', 'Builder', 'Build collective', true, ['build collective', 'builder', 'collective builder', 'company builder', 'build', 'build a collective', 'build a company', 'new collective', 'new company']],
  ]
  const screenName = id => {
    const screen = SCREENS.find(entry => entry[0] === id)
    return simple() ? screen[2] : screen[1]
  }
  const HINTS = {
    inbox: 'Everything that is waiting for you: questions from agents, finished work to check, and tasks that are stuck.',
    tasks: 'Every job given to an agent. Click one to see what was done, reply to it, or accept it as finished.',
    live: 'Your team as a live map. A lit square is an agent working right now; the list on the right is what they are doing, as it happens.',
    org: 'Your agents and who reports to whom. Click one to change it or to give it a task.',
    goals: 'What you are trying to achieve. A task linked to a goal tells the agent why its work matters.',
    routines: 'A routine gives the same task to an agent again and again, on a schedule.',
    runs: 'Every time an agent worked, with a full record of what it did. Stop ends a run and anything it started.',
    builder: 'Describe the team you want in your own words. The builder asks a few questions, shows you a plan, and creates nothing until you say so.',
  }
  function Hint({ id }) {
    usePrefs()
    if (!HINTS[id] || !simple() || prefs.hints?.[id] === false) return null
    return h('div', { className: 'crew-hint' }, HINTS[id], h('button', { title: 'Hide this tip', 'aria-label': 'Hide this tip', onClick: () => setPrefs({ hints: { ...prefs.hints, [id]: false } }) }, '×'))
  }
  /** In the simple view the less common settings fold away; in the full view they are simply there. */
  const Fold = ({ title, children }) => simple() ? h('details', { className: 'crew-fold' }, h('summary', null, title), children) : h(React.Fragment, null, children)

  // ---- voice: speak instead of typing. Words are worked out on this computer when the voice add-on is set up.
  let voiceInfo = { installed: false }
  const recogniser = () => window.SpeechRecognition || window.webkitSpeechRecognition
  const voiceWay = () => voiceInfo?.installed ? 'local' : recogniser() ? 'browser' : 'none'
  const voiceScript = () => voiceInfo?.script || 'add-voice.sh (in the folder The Collective was installed into)'
  const voiceSetup = () => `Voice needs a one-time setup. In a terminal run  ${voiceScript()}  and then restart DSH.`
  function useDictation(onText) {
    const [phase, setPhase] = useState('idle'), [note, setNote] = useState(''), [level, setLevel] = useState(0)
    const job = useRef(null), sink = useRef(onText), starting = useRef(false); sink.current = onText // starting: the microphone is being asked for, so a second press must wait
    useEffect(() => () => { job.current?.cancel() }, [])
    const fail = message => { setPhase('idle'); setLevel(0); setNote(message); job.current = null }
    const start = async () => {
      setNote('')
      const way = voiceWay()
      if (way === 'none') { setNote(voiceSetup()); return }
      if (way === 'browser') {
        const Recogniser = recogniser(), listener = new Recogniser()
        listener.lang = navigator.language || 'en-GB'; listener.interimResults = false; listener.maxAlternatives = 1
        listener.onresult = event => { const words = [...event.results].map(result => result[0].transcript).join(' ').trim(); if (words) sink.current(words) }
        listener.onerror = event => setNote(event.error === 'not-allowed' ? 'The browser did not allow the microphone. Allow it for this page and try again.' : event.error === 'no-speech' ? 'I did not hear anything. Press the microphone and speak.' : `This browser's own voice typing did not work (${event.error}). ${voiceSetup()}`)
        listener.onend = () => { setPhase('idle'); setLevel(0); job.current = null }
        job.current = { stop: () => listener.stop(), cancel: () => { listener.onresult = null; listener.onerror = null; listener.onend = null; listener.abort() } }
        listener.start(); setPhase('listening'); setLevel(0.4)
        return
      }
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { setNote('The microphone only works when DSH is opened on this computer (127.0.0.1 or localhost) or over https.'); return }
      let stream
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }) }
      catch { setNote('The browser did not allow the microphone. Allow it for this page and try again.'); return }
      const Context = window.AudioContext || window.webkitAudioContext
      const audio = new Context(), analyser = audio.createAnalyser()
      analyser.fftSize = 1024
      audio.createMediaStreamSource(stream).connect(analyser)
      const recorder = new MediaRecorder(stream), chunks = [], samples = new Float32Array(analyser.fftSize)
      let heard = false, quietAt = 0, timer, dropped = false
      const began = performance.now()
      const close = () => { clearTimeout(timer); for (const track of stream.getTracks()) track.stop() }
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.onstop = async () => {
        close()
        if (dropped) { audio.close().catch(() => {}); return }
        if (!heard) { audio.close().catch(() => {}); fail('I did not hear anything. Press the microphone and speak.'); return }
        setPhase('working'); setLevel(0)
        try {
          const decoded = await audio.decodeAudioData(await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer())
          // The speech model wants one channel at 16,000 samples a second, as plain 16-bit numbers.
          const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * 16000)), 16000)
          const source = offline.createBufferSource()
          source.buffer = decoded; source.connect(offline.destination); source.start()
          const mono = (await offline.startRendering()).getChannelData(0)
          const pcm = new Int16Array(mono.length)
          for (let index = 0; index < mono.length; index++) pcm[index] = Math.max(-32768, Math.min(32767, Math.round(mono[index] * 32767)))
          const response = await fetch('/crew/api/voice', { method: 'POST', headers: { 'x-crew-request': '1', 'content-type': 'application/octet-stream' }, body: pcm.buffer })
          const value = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(value.error || `Voice did not work (${response.status})`)
          if (dropped) return
          const words = String(value.text ?? '').trim()
          if (words) { setPhase('idle'); job.current = null; sink.current(words) } else fail('I could not make out any words. Try again, a little closer to the microphone.')
        } catch (cause) { if (!dropped) fail(String(cause.message || cause)) }
        finally { audio.close().catch(() => {}) }
      }
      // Stops by itself: a moment after you go quiet, if you never speak, or after a minute.
      const watch = () => {
        analyser.getFloatTimeDomainData(samples)
        let sum = 0
        for (const value of samples) sum += value * value
        const loud = Math.sqrt(sum / samples.length), now = performance.now()
        setLevel(Math.min(1, loud * 9))
        if (loud > 0.015) { heard = true; quietAt = now }
        if ((heard && now - quietAt > 1600) || (!heard && now - began > 9000) || now - began > 60000) { if (recorder.state !== 'inactive') recorder.stop(); return }
        timer = setTimeout(watch, 90)
      }
      job.current = { stop: () => { if (recorder.state !== 'inactive') recorder.stop() }, cancel: () => { dropped = true; if (recorder.state !== 'inactive') recorder.stop(); else close() } }
      recorder.start(); setPhase('listening'); watch()
    }
    const toggle = () => { if (phase === 'idle' && !starting.current) { starting.current = true; start().catch(cause => fail(String(cause.message || cause))).finally(() => { starting.current = false }) } else if (phase === 'listening') job.current?.stop() }
    return { phase, note, level, toggle, clear: () => setNote('') }
  }
  function MicIcon({ size }) {
    return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'square', 'aria-hidden': true },
      h('rect', { x: 9, y: 3, width: 6, height: 11 }), h('path', { d: 'M5 11v2a7 7 0 0 0 14 0v-2M12 20v-0.5M8 21h8' }))
  }
  /** A microphone button. What you say is handed to onText as words. */
  function Mic({ onText, big, micRef }) {
    const talk = useDictation(onText)
    if (micRef) micRef.current = talk
    const title = talk.phase === 'listening' ? 'Listening — click to stop' : talk.phase === 'working' ? 'Writing down what you said…' : 'Speak instead of typing'
    return h('span', { className: 'crew-mic-wrap' },
      h('button', { type: 'button', className: 'crew-mic', 'data-phase': talk.phase, 'data-way': voiceWay(), 'data-big': big ? 'true' : undefined, style: { '--level': talk.level }, title, 'aria-label': title, onClick: talk.toggle }, h(MicIcon, { size: big ? 24 : 15 })),
      talk.phase === 'listening' ? h('span', { className: 'crew-mic-note', role: 'status' }, 'Listening… it stops by itself when you go quiet.')
        : talk.phase === 'working' ? h('span', { className: 'crew-mic-note', role: 'status' }, 'Writing down what you said…')
        : talk.note ? h('span', { className: 'crew-mic-note', 'data-k': 'error', role: 'alert', onClick: talk.clear, title: 'Click to hide' }, talk.note) : null)
  }
  /** A text box you can also speak into: what you say is added to what is there. */
  function VoiceArea({ value, onChange, line, ...rest }) {
    const add = words => onChange(value && !/\s$/.test(value) ? `${value} ${words}` : `${value}${words}`)
    return h('span', { className: 'crew-voice', 'data-line': line ? 'true' : undefined },
      h(line ? 'input' : 'textarea', { ...(line ? { type: 'text' } : {}), value, onChange: event => onChange(event.target.value), ...rest }), h(Mic, { onText: add }))
  }
  // ---- talking back: the voice on this computer if it is set up, else the browser's own
  /** 'local' (the small voice model on this computer), 'browser' (the browser's built-in voice) or 'none'. */
  const speechWay = () => voiceInfo?.speech?.installed ? 'local' : window.speechSynthesis ? 'browser' : 'none'
  let talking = null // what is being said right now: { stop }
  let hushes = 0 // how many times something being said was cut off
  const hush = () => { const now = talking; talking = null; if (now) hushes++; try { now?.stop() } catch { /* already quiet */ } }
  /** Reads text out loud. Resolves when it has finished, was stopped, or could not be said. */
  const readAloud = async words => {
    hush()
    const text = String(words ?? '').trim()
    if (!text) return
    if (speechWay() === 'local') {
      const abort = new AbortController()
      const mine = talking = { stop: () => abort.abort() }
      try {
        const response = await fetch(`/crew/api/speak?c=${encodeURIComponent(company)}`, { method: 'POST', signal: abort.signal, headers: { 'x-crew-request': '1', 'content-type': 'application/json' }, body: JSON.stringify({ text: text.slice(0, 4000), voice: (voiceInfo.speech.voices ?? []).includes(prefs.voice) ? prefs.voice : undefined }) })
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `Request failed (${response.status})`)
        const url = URL.createObjectURL(await response.blob())
        if (talking !== mine) { URL.revokeObjectURL(url); return }
        const audio = new Audio(url)
        await new Promise((done, fail) => {
          mine.stop = () => { audio.pause(); done() }
          audio.onended = done
          audio.onerror = () => fail(new Error('The sound could not be played'))
          audio.play().catch(fail)
        })
        URL.revokeObjectURL(url)
        return
      } catch (error) { if (error?.name === 'AbortError') return; if (!window.speechSynthesis) throw error /* else: the browser's own voice says it, below */ }
      finally { if (talking === mine) talking = null }
    }
    if (window.speechSynthesis) {
      await new Promise(done => {
        const line = new SpeechSynthesisUtterance(text.slice(0, 4000))
        line.pitch = 0.4; line.rate = 0.95
        const mine = talking = { stop: () => { window.speechSynthesis.cancel(); done() } }
        line.onend = line.onerror = () => { if (talking === mine) talking = null; done() }
        window.speechSynthesis.speak(line)
      })
    }
  }
  /** Says a short update out loud, when the owner switched that on. */
  let handsFree = false // while on, the page listens by itself and says its answers out loud
  let lastAsked // the question last read out loud, as { company, id }: a spoken yes or no answers that one and no other
  /** A desktop notification, when the owner switched them on and is looking at something else. */
  const notify = words => {
    try {
      if (!prefs.notify || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
      if (!document.hidden && document.hasFocus()) return
      new Notification('The Collective', { body: words, tag: words })
    } catch { /* a notification is a nicety */ }
  }
  // When each collective was last looked at, as it stood when this page was opened: what the "while you were away" note counts from.
  const AWAY = 'dsh-crew-away'
  const awayAt = (() => { try { return JSON.parse(localStorage.getItem(AWAY) || '{}') } catch { return {} } })()
  const briefed = new Set()
  const lookedAt = company => { try { const all = JSON.parse(localStorage.getItem(AWAY) || '{}'); all[company] = new Date().toISOString(); localStorage.setItem(AWAY, JSON.stringify(all)) } catch { /* private window */ } }
  const say = (words, force) => { if (prefs.speak || force || handsFree) readAloud(words).catch(() => { /* a spoken update is a nicety; say nothing rather than complain */ }) }
  /** A small "Listen" button that reads a piece of text out loud, and stops it when pressed again. */
  function Listen({ text }) {
    const [phase, setPhase] = useState('idle'), [note, setNote] = useState('')
    const alive = useRef(true)
    useEffect(() => () => { alive.current = false }, [])
    usePrefs()
    if (prefs.listen === false || speechWay() === 'none' || !String(text ?? '').trim()) return null
    const press = () => {
      if (phase !== 'idle') { hush(); setPhase('idle'); return }
      setPhase('talking'); setNote('')
      readAloud(text).catch(error => { if (alive.current) setNote(String(error?.message ?? error)) }).finally(() => { if (alive.current) setPhase('idle') })
    }
    return h('span', { className: 'crew-listen' }, h('button', { className: 'crew-link', onClick: press, 'aria-label': phase === 'idle' ? 'Read this out loud' : 'Stop reading' }, phase === 'idle' ? '▶ Listen' : '■ Stop'), note ? h('small', { className: 'crew-error' }, note) : null)
  }

  // ---- commands: one line, typed or spoken, turned into what it means before anything happens
  const plainName = value => String(value ?? '').toLowerCase().replace(/[-_]+/g, ' ').replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim()
  const topAgent = state => {
    const known = name => state.agents.some(agent => agent.name.toLowerCase() === String(name ?? '').toLowerCase())
    const tops = state.agents.filter(agent => !known(agent.reportsTo))
    return tops.find(agent => agent.cli) ?? tops[0]
  }
  const titleFrom = words => { const first = String(words).split(/(?<=[.!?])\s|\n/)[0].trim(); return first.length > 80 ? `${first.slice(0, 77)}…` : first }
  const quote = words => { const flat = String(words).replace(/\s+/g, ' '); return `“${flat.length > 70 ? `${flat.slice(0, 69)}…` : flat}”` }
  const upperFirst = words => words ? words[0].toUpperCase() + words.slice(1) : words
  const interpret = (raw, state, preferred) => {
    const text = String(raw ?? '').trim()
    if (!text) return null
    const bare = plainName(text).replace(/^((please|can you|could you|computer) )+/, '')
    const target = bare.replace(/^(go to|go|open|show me|show|take me to|switch to|view|use) (the |my )?/, '').replace(/ (page|tab|screen|view)$/, '')
    const screen = SCREENS.find(entry => entry[4].includes(target))
    if (screen) return { kind: 'nav', nav: { tab: screen[0] }, say: `Open ${simple() ? screen[2] : screen[1]}` }
    let found
    if ((found = bare.match(/^(?:open |show |go to )?(?:task )?t ?(\d+)$/))) {
      const task = state.tasks.find(entry => entry.id === `T-${found[1]}`)
      return task ? { kind: 'nav', nav: { tab: 'tasks', task: task.id }, say: `Open ${task.id}`, detail: task.title } : { kind: 'none', say: `There is no task T-${found[1]} in this collective.` }
    }
    if ((found = bare.match(/^(?:accept|approve|finish|close) (?:task )?t ?(\d+)(?: as done)?$/))) {
      const task = state.tasks.find(entry => entry.id === `T-${found[1]}`)
      return task ? { kind: 'accept', id: task.id, say: `Mark ${task.id} as done`, detail: task.title } : { kind: 'none', say: `There is no task T-${found[1]} in this collective.` }
    }
    // "try T-3 again": only for a task that is stuck because its run failed; one task at a time, never all of them
    if ((found = bare.match(/^(?:try|retry|run) (?:task )?t ?(\d+)(?: again)?$|^try again (?:on |with )?(?:task )?t ?(\d+)$/)) && (found[0].startsWith('retry') || / again/.test(found[0]))) {
      const id = `T-${found[1] ?? found[2]}`, task = state.tasks.find(entry => entry.id === id)
      if (!task) return { kind: 'none', say: `There is no task ${id} in this collective.` }
      if (task.status !== 'blocked' || !task.failed) return { kind: 'none', say: `${id} is not stuck after a failed run, so there is nothing to try again. Open it to see where it stands.` }
      if (!task.assignee) return { kind: 'none', say: `Nobody has ${id}. Give it to an agent first, then it can be tried again.` }
      return { kind: 'retry', id, say: `Try ${id} again: ${task.assignee} is woken with a note to try again`, detail: task.title }
    }
    if (/^(stop|halt) ?(everything|all|all runs|all agents|all work|it all|them all)?$/.test(bare)) {
      const count = state.workers.filter(worker => worker.status === 'running').length
      return count ? { kind: 'stopall', say: `Stop all ${count} running agent${count === 1 ? '' : 's'}` } : { kind: 'none', say: 'Nothing is running.' }
    }
    if (/^(simple|simple (mode|view)|beginner (mode|view)|keep it simple)$/.test(bare)) return { kind: 'mode', mode: 'simple', say: 'Switch to the simple view' }
    if (/^(full|full (mode|view)|expert (mode|view)|advanced (mode|view)|show everything)$/.test(bare)) return { kind: 'mode', mode: 'full', say: 'Switch to the full view' }
    if (/^(help|shortcuts|what can i say|what can you do)$/.test(bare)) return { kind: 'help', say: 'Show what you can say, and the shortcuts' }
    if ((found = bare.match(/^(?:new|add|create|make) (?:a |an )?(task|job|agent|goal|collective|company|routine)$/))) {
      const nav = { task: { tab: 'tasks', task: undefined }, job: { tab: 'tasks', task: undefined }, agent: { tab: 'org', agent: '+' }, goal: { tab: 'goals', goal: '+' }, company: { tab: 'builder' }, collective: { tab: 'builder' }, routine: { tab: 'routines' } }[found[1]]
      return { kind: 'nav', nav, say: found[1] === 'company' || found[1] === 'collective' ? 'Open the Collective Builder' : `Start a new ${found[1]}` }
    }
    // "find the python decision", "search for division by zero", "what did we decide about tests"
    if ((found = text.match(/^\s*(?:please\s+)?(?:find|search(?:\s+for)?|look\s+for|look\s+up|what did we (?:decide|say|agree)(?:\s+(?:about|on))?|where did we)\s+(.+)$/i))) {
      const query = found[1].trim().replace(/[?.!]+$/, '')
      if (query) return { kind: 'search', query, say: `Search past work for ${quote(query)}` }
    }
    const wanted = target.replace(/^(?:collective|company) /, '').replace(/ (?:collective|company)$/, '')
    const firm = state.companies.find(entry => entry.id !== state.company && plainName(entry.name) === wanted)
    if (firm) return { kind: 'company', id: firm.id, say: `Switch to the collective ${firm.name}` }
    // "tell Tester to …", "task for Builder: …", "Manager, …"
    const lead = text.replace(/^\s*(please\s+)?(task for|tell|ask|give|have|get|order)\s+(the\s+)?/i, '')
    const direct = lead !== text
    for (const agent of [...state.agents].sort((left, right) => right.name.length - left.name.length)) {
      const name = plainName(agent.name)
      if (!name) continue
      const hit = lead.match(new RegExp(`^${name.split(' ').join('[\\s_-]+')}(?![a-z0-9])[\\s,:;-]*`, 'i'))
      if (!hit || (!direct && !/[,:]/.test(hit[0]))) continue
      const words = lead.slice(hit[0].length).replace(/^(a task|a job|this task|this job|an order)(?![a-z])[\s,:;-]*/i, '').replace(/^(to|that it should|that)\s+/i, '').trim()
      if (words) return { kind: 'task', assignee: agent.name, words: upperFirst(words), say: `Give ${agent.name} this task`, detail: quote(upperFirst(words)) }
    }
    const who = (preferred && state.agents.find(agent => agent.name === preferred)) || topAgent(state)
    if (!who) return { kind: 'nav', nav: { tab: 'builder' }, say: 'There are no agents yet. Open the Collective Builder to make a team' }
    return { kind: 'task', assignee: who.name, words: text, say: `Give ${who.name} this task`, detail: quote(text) }
  }
  const SAY_EXAMPLES = ['open inbox', 'tell Tester to run every test again', 'open T-3', 'accept T-3', 'stop everything', 'new agent', 'full view']

  /** The command line: type or say what you want, see what it will do, then press Enter. */
  /**
   * What hands-free does with one thing it heard. Returns what to say back. It reaches the outside only through
   * answer (a question), run (an order) and off (stop listening), so it can be tried without a browser.
   */
  const hearSpoken = async (words, state, { answer, run, off }) => {
    let reply = ''
    const said = words.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim()
    const box = inboxOf(state)
    // a yes or a no answers only the question that was just read out, and only when it is the whole of what was said
    // (every collective counts its own questions from 1, so the collective is part of which question it was)
    const ask = lastAsked?.company === state.company ? box.asks.find(entry => entry.id === lastAsked.id) : undefined
    const about = ask ? ` the question "${String(ask.text).split(/\s+/).slice(0, 8).join(' ')}${String(ask.text).split(/\s+/).length > 8 ? '…' : ''}"` : ''
    // a number, or "go with yours", answers a question that offered numbered choices
    const pick = ask && (/^(option |number |choice )?(one|two|three|four|five|1|2|3|4|5)$/.exec(said)?.[2] ?? (/^(go with yours|your choice|your recommendation|go with your recommendation|whatever you recommend)$/.test(said) ? 'yours' : undefined))
    if (/^(stop listening|hands ?free off|thats all|that is all|go to sleep)$/.test(said)) { off(); reply = 'Hands-free is off.' }
    else if (pick) { const number = { one: 1, two: 2, three: 3, four: 4, five: 5 }[pick] ?? pick; await answer(ask.id, { approved: true, note: pick === 'yours' ? 'Go with your recommendation.' : `Option ${number}.` }); reply = pick === 'yours' ? `Told ${ask.by} to go with its recommendation.` : `Told ${ask.by}: option ${number}.`; lastAsked = undefined }
    else if (ask && /^(yes|yes please|approve|approved|approve it|go ahead|do it|okay|ok)$/.test(said)) { await answer(ask.id, { approved: true, note: '' }); reply = `Approved${about}. ${ask.by} carries on.`; lastAsked = undefined }
    else if (ask && /^(no|deny|denied|deny it|dont|do not|refuse)$|^(no|deny) because /.test(said)) { await answer(ask.id, { approved: false, note: /because/i.test(words) ? words.replace(/^.*?because\s*/i, '') : '' }); reply = `Denied${about}. ${ask.by} is told.`; lastAsked = undefined }
    else if (/^(what needs me|whats new|what is new|anything new|report|status)$/.test(said)) {
      const parts = [box.asks.length ? `${box.asks.length} question${box.asks.length === 1 ? '' : 's'}` : '', box.review.length ? `${box.review.length} ready to check` : '', box.blocked.length ? `${box.blocked.length} stuck` : ''].filter(Boolean)
      const first = box.asks[0]
      lastAsked = first ? { company: state.company, id: first.id } : undefined
      reply = parts.length ? `Waiting for you: ${parts.join(', ')}.${first ? ` ${first.by} asks: ${first.text} Say approve, deny, or the number of a choice.` : ''}` : 'Nothing needs you.'
    } else {
      // an opening word like "okay" or "right" is not part of the order
      const order = words.replace(/^\s*((okay|ok|right|hey|so|well|um|uh|no|please)[,.!]?\s+)+(?=\S)/i, '')
      const plain = order.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim(), count = plain ? plain.split(' ').length : 0
      const meaning = interpret(order, state, '')
      const taskish = !meaning || meaning.kind === 'none' || meaning.kind === 'task' // not one of the page's own commands
      // does it name one of the agents, or a task?
      const named = [...(state.team ?? []), ...(state.agents ?? [])].some(member => { const name = String(member.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); return name && ` ${plain} `.includes(` ${name} `) }) || /\bt ?\d+\b/.test(plain)
      // The brake: a stop word anywhere in a short sentence. It is the brake or nothing, never work for an agent.
      const brake = count <= 7 && (/\b(stop|halt|abort|kill)\b/.test(plain) || /\bshut (it |them |everything |it all |all )?down\b|\bemergency\b/.test(plain))
      if (taskish && brake) {
        const all = interpret('stop everything', state, '')
        if (named) reply = 'By voice I can only stop everything at once. Say "stop everything" to do that.'
        else { if (all?.kind === 'stopall') await run(all); reply = all?.kind === 'stopall' ? `Done: ${all.say}.` : all?.say || 'Nothing is running.' }
      }
      // While a question is waiting for an answer, nothing that is said becomes a task: it is an answer, or it is asked again.
      else if (ask && taskish) {
        if (/^(yes|yeah|yep|sure|approve|approved|go ahead|do it|thats fine|that is fine|fine)\b/.test(plain) && count <= 6 && !/\b(but|not|dont|except|instead|unless|only)\b/.test(plain)) { await answer(ask.id, { approved: true, note: '' }); reply = `Approved${about}. ${ask.by} carries on.`; lastAsked = undefined }
        else if (/^(no|nope|deny|denied|dont|do not|refuse)\b/.test(said) || /^(dont|do not|deny|refuse)\b/.test(plain)) { await answer(ask.id, { approved: false, note: count > 2 ? words : '' }); reply = `Denied${about}. ${ask.by} is told.`; lastAsked = undefined }
        else reply = 'Say approve, deny, or the number of a choice.'
      }
      // An order by voice must say who it is for: thanks, "give me a second" and the like never start paid work.
      else if (taskish && /^(stop|halt|abort|kill|cancel)\b/.test(plain)) reply = 'I did not catch what to stop. Say "stop everything" to stop all agents.'
      else if (taskish && meaning?.kind === 'task' && (!(named && count >= 4) || /^(thank|thanks|cheers|sorry|hello|hi|well done|good job|good work|nice|great|perfect|lovely|brilliant|never ?mind)\b/.test(plain))) reply = `I did not catch who that is for. Say, for example, "tell ${topAgent(state)?.name ?? 'an agent'} to" and then what to do.`
      else if (meaning && meaning.kind !== 'none') { await run(meaning); reply = meaning.kind !== 'task' ? `Done: ${meaning.say}.` : state.team.find(member => member.name === meaning.assignee)?.cli ? `Given to ${meaning.assignee}.` : `Given to ${meaning.assignee}, who has nothing to run on yet, so it will wait.` }
      else reply = meaning?.say || 'I did not understand that. Say it another way.'
    }
    return reply
  }
  /** For the tests: which question was last read out, and a way to set it. */
  const asked = value => { if (value !== undefined) lastAsked = value || undefined; return lastAsked }
  /** Hands-free: it listens by itself, does what you say, and says the answer. "Approve" and "deny" answer the oldest question. */
  function HandsFree({ state, actions }) {
    const [on, setOn] = useState(false), [last, setLast] = useState('')
    const live = useRef({}), busy = useRef(false)
    const heard = async words => {
      const { state, actions, on } = live.current
      if (!on) return
      busy.current = true
      let reply = ''
      try {
        reply = await hearSpoken(words, state, { answer: (id, body) => api(`approvals/${id}`, 'POST', body), run: meaning => actions.run(meaning), off: () => { handsFree = false; setOn(false) } })
      } catch (cause) { reply = `That did not work. ${String(cause.message || cause)}` }
      setLast(`You said: "${words}"  →  ${reply}`)
      try { await readAloud(reply) } catch { /* said nothing */ }
      busy.current = false
    }
    const talk = useDictation(heard)
    live.current = { state, actions, on, talk }
    useEffect(() => {
      if (!on) return
      // listen again whenever it is quiet: not while it is talking, working something out, or already listening
      const timer = setInterval(() => { const now = live.current; if (now.on && !busy.current && !talking && now.talk.phase === 'idle') now.talk.toggle() }, 900)
      return () => clearInterval(timer)
    }, [on])
    useEffect(() => () => { handsFree = false }, [])
    if (voiceWay() === 'none') return null
    const flip = () => { const next = !on; handsFree = next; setOn(next); if (next) { setLast(''); readAloud('Hands-free is on. Say what you want done.').catch(() => {}) } else { hush(); if (talk.phase === 'listening') talk.toggle() } }
    return h('div', { className: 'crew-hands', 'data-on': on ? 'true' : undefined },
      h('div', { className: 'crew-inline' },
        h('button', { className: 'crew-btn', 'aria-pressed': on, onClick: flip, title: 'It keeps listening, does what you say and answers out loud' }, on ? 'Hands-free is on — press to stop' : 'Hands-free'),
        h('span', { className: 'crew-sub', role: 'status' }, on ? (talk.phase === 'listening' ? 'Listening…' : talk.phase === 'working' ? 'Writing down what you said…' : 'One moment…') : 'Talk to it without touching anything. Say "approve" or "deny" to answer a question, "what needs me" for a report, "stop listening" to end.')),
      last ? h('p', { className: 'crew-sub', style: { margin: '6px 0 0' } }, last) : null,
      on && talk.note ? h('p', { className: 'crew-sub', style: { margin: '4px 0 0' } }, talk.note) : null)
  }
  /** What happened in this collective since you last had it open. */
  function Briefing({ state, go }) {
    const [, redraw] = useState(0)
    const since = awayAt[state.company]
    if (!since || briefed.has(state.company) || Date.now() - Date.parse(since) < 20 * 60000) return null
    const after = stamp => stamp && stamp > since
    const count = (number, one, many) => number ? `${number} ${number === 1 ? one : many}` : ''
    const done = state.tasks.filter(task => task.status === 'done' && after(task.updatedAt))
    const review = state.tasks.filter(task => task.status === 'in_review' && after(task.updatedAt))
    const stuck = state.tasks.filter(task => task.status === 'blocked' && after(task.updatedAt))
    const asks = state.approvals.filter(approval => approval.status === 'pending' && after(approval.askedAt))
    const runs = state.workers.filter(worker => after(worker.startedAt))
    const cost = runs.reduce((total, worker) => total + (worker.costUsd ?? 0), 0)
    if (!done.length && !review.length && !stuck.length && !asks.length && !runs.length) return null
    const hours = (Date.now() - Date.parse(since)) / 3600000
    const gone = hours < 1 ? `${Math.round(hours * 60)} minutes` : hours < 48 ? `${Math.round(hours)} hour${Math.round(hours) === 1 ? '' : 's'}` : `${Math.round(hours / 24)} days`
    const happened = [count(done.length, 'task was finished', 'tasks were finished'), count(review.length, 'is ready for you to check', 'are ready for you to check'), count(stuck.length, 'is stuck', 'are stuck'), count(asks.length, 'question is waiting for you', 'questions are waiting for you')].filter(Boolean)
    const words = `You were away for ${gone}. ${happened.length ? `${happened.join(', ')}.` : 'Nothing was finished and nothing needs you.'} The agents ran ${count(runs.length, 'time', 'times') || 'no times'}${cost ? `, which cost ${money(cost)}` : ''}.`
    const names = list => list.slice(0, 4).map(task => h('button', { key: task.id, className: 'crew-link', onClick: () => go({ tab: 'tasks', task: task.id }) }, `${task.id} ${task.title}`))
    return h('div', { className: 'crew-panel crew-brief' },
      h('h2', null, 'While you were away', h(Listen, { text: words })),
      h('p', null, words),
      done.length ? h('p', { className: 'crew-sub' }, 'Finished: ', names(done)) : null,
      review.length ? h('p', { className: 'crew-sub' }, 'Ready to check: ', names(review)) : null,
      stuck.length ? h('p', { className: 'crew-sub' }, 'Stuck: ', names(stuck)) : null,
      h('button', { className: 'crew-btn', onClick: () => { briefed.add(state.company); redraw(value => value + 1) } }, 'Got it'))
  }
  function CommandBar({ state, actions, big, focusRef, micRef }) {
    const [text, setText] = useState(''), [to, setTo] = useState(''), [done, setDone] = useState('')
    const [error, run] = useAction()
    const meaning = interpret(text, state, to)
    const ready = meaning && meaning.kind !== 'none'
    const fire = () => { if (!ready) return; const was = meaning; run(actions.run(was)).then(ok => { if (ok) { setText(''); setDone(was.kind === 'task' ? (state.team.find(member => member.name === was.assignee)?.cli ? `Given to ${was.assignee}. It starts right away.` : `Given to ${was.assignee}, but ${was.assignee} has nothing to run on yet, so it will not start. Open ${was.assignee} under Agents and choose what it runs on.`) : '') } }) }
    const keys = { value: text, ref: focusRef, 'aria-label': 'Say or type what you want', onChange: event => { setText(event.target.value); setDone('') },
      onKeyDown: event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); fire() } if (event.key === 'Escape') { setText(''); event.target.blur() } } }
    const heard = words => { setText(previous => previous && !/\s$/.test(previous) ? `${previous} ${words}` : `${previous}${words}`); setDone('') }
    const lead = topAgent(state)
    const what = meaning ? h(React.Fragment, null, h('span', null, 'This will:'), h('b', null, meaning.say), meaning.detail ? h('span', null, `— ${meaning.detail}`) : null,
      ready ? h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: fire }, big ? 'Send' : 'Do it') : null, ready ? h('span', { className: 'crew-kbd' }, 'Enter') : null)
      : done ? h('span', null, done)
      : big ? h(React.Fragment, null, h('span', null, 'Try:'), (lead ? [`Tell ${lead.name} to …`, 'open inbox', 'stop everything'] : ['open builder']).map(words => h('button', { key: words, className: 'crew-link', onClick: () => { setText(words.replace(' …', ' ')); focusRef?.current?.focus() } }, words)))
      : null
    return h('div', null,
      h('div', { className: 'crew-cmd', 'data-big': big ? 'true' : undefined },
        h('label', { className: 'crew-cmd-box' }, h('span', { 'aria-hidden': true }, '>'),
          big ? h('textarea', { ...keys, placeholder: lead ? `Say or type what you want done. It goes to ${lead.name} unless you name someone else.` : 'Say or type what you want' })
            : h('input', { ...keys, type: 'text', placeholder: 'Say or type what you want:  open inbox  ·  tell Tester to run the tests  ·  stop everything' }),
          big ? null : h(Mic, { onText: heard, micRef })),
        big ? h('div', { className: 'crew-cmd-side' }, h(Mic, { onText: heard, big: true, micRef })) : null),
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-cmd-means', 'aria-live': 'polite' }, what,
        big && state.agents.length > 1 && (!meaning || meaning.kind === 'task') ? h('label', { className: 'crew-inline', style: { marginLeft: 'auto' } }, h('span', { className: 'crew-sub' }, 'Give it to'),
          h('select', { value: to, onChange: event => setTo(event.target.value), 'aria-label': 'Who gets the task' }, h('option', { value: '' }, lead ? `${lead.name} (the top agent)` : 'the top agent'),
            inRank(state.agents.filter(agent => agent.name !== lead?.name), state.agents).map(({ member: agent, depth }) => h('option', { key: agent.name, value: agent.name }, `${rankMark(depth)}${agent.name}`)))) : null))
  }

  /** Settings for this browser: how much to show, the look, movement, voice. */
  function SettingsPop({ close, state, refresh, change }) {
    usePrefs()
    const [firm, setFirm] = useState({ budgetUsd: state?.settings?.budgetUsd ?? '', notifyUrl: state?.settings?.notifyUrl ?? '', maxRunning: state?.settings?.maxRunning ?? '', maxRunMinutes: state?.settings?.maxRunMinutes ?? '', quietMinutes: state?.settings?.quietMinutes ?? '', loopLimit: state?.settings?.loopLimit ?? '' }), [firmNote, setFirmNote] = useState('')
    const [firmError, runFirm] = useAction()
    const saveFirm = () => runFirm(api('settings', 'PUT', firm)).then(done => { if (done) { setFirmNote('Saved.'); refresh() } })
    const testFirm = () => runFirm(api('settings', 'PUT', { notifyUrl: firm.notifyUrl }).then(() => api('settings/notify-test', 'POST', {}))).then(done => { if (done) setFirmNote('Sent. It should arrive in a few seconds.') })
    const download = () => runFirm(api('export')).then(plan => {
      if (!plan) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' }))
      link.download = `${String(plan.name || 'collective').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.collective.json`
      link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    })
    const upload = event => {
      const file = event.target.files?.[0]; event.target.value = ''
      if (!file) return
      runFirm(file.text().then(text => { let plan; try { plan = JSON.parse(text) } catch { throw new Error('That file is not a saved collective') } return api('import', 'POST', { plan }) }))
        .then(made => { if (made) { setFirmNote(`Loaded as "${made.name}".${made.skipped?.length ? ` Left out: ${made.skipped.join('; ')}` : ''}`); change(made.id) } })
    }
    const alerts = typeof Notification === 'undefined' ? 'none' : Notification.permission
    const setAlerts = async wanted => {
      if (!wanted) { setPrefs({ notify: false }); return }
      const answer = alerts === 'granted' ? 'granted' : await Notification.requestPermission()
      setPrefs({ notify: answer === 'granted' })
    }
    const way = voiceWay()
    const pick = (key, options) => h('div', { className: 'crew-seg' }, options.map(([value, text]) => h('button', { key: String(value), className: 'crew-btn', 'aria-pressed': (key === 'mode' ? (simple() ? 'simple' : 'full') : prefs[key]) === value, onClick: () => setPrefs({ [key]: value }) }, text)))
    return h('div', { className: 'crew-pop', role: 'dialog', 'aria-label': 'Settings' },
      h('h2', null, 'Settings', h('button', { className: 'crew-btn', onClick: close }, 'Close')),
      h('h3', null, 'How much to show'), pick('mode', [['simple', 'Simple'], ['full', 'Full']]),
      h('p', null, simple() ? 'Simple: the few screens you need, with tips. Good when you are new to this.' : 'Full: every screen and every setting, with keyboard shortcuts.'),
      h('h3', null, 'Look'), h('div', { className: 'crew-looks' }, LOOKS.map(([id, name, , , a, b]) => h('button', { key: id, className: 'crew-btn', 'aria-pressed': lookOf(prefs.look)[0] === id, onClick: () => setPrefs({ look: id }) }, h('span', { className: 'crew-swatch', style: { '--a': a, '--b': b } }), name))),
      h('p', null, `${lookOf(prefs.look)[1]}: ${lookOf(prefs.look)[2]}`),
      h('h3', null, 'Movement'), pick('motion', [[true, 'On'], [false, 'Off']]),
      h('p', null, 'Off stops every animation. Use it on a slow computer or if movement bothers you.'),
      h('h3', null, 'Notifications'),
      h('div', { className: 'crew-seg' }, [[true, 'On'], [false, 'Off']].map(([value, text]) => h('button', { key: text, className: 'crew-btn', disabled: alerts === 'none', 'aria-pressed': Boolean(prefs.notify) === value, onClick: () => setAlerts(value) }, text))),
      h('p', null, alerts === 'none' ? 'This browser has no notifications.' : alerts === 'denied' ? 'The browser is blocking notifications for this page. Allow them in the browser\'s site settings, then switch this on.' : 'On: this computer shows a notification when an agent has a question, work is ready for you, or a task is stuck, while you are looking at something else. This page has to stay open in a tab.'),
      h('h3', null, 'Voice input'),
      h('p', null, way === 'local' ? `Ready. Your voice is turned into words on this computer${voiceInfo.model ? ` (${voiceInfo.model})` : ''}. Nothing is sent anywhere.`
        : way === 'browser' ? `Using this browser's own voice typing, which may send what you say to the browser's maker. For voice that stays on this computer, run  ${voiceScript()}  once and restart DSH.`
        : voiceSetup()),
      voiceInfo?.error ? h('p', { className: 'crew-error' }, voiceInfo.error) : null,
      h('h3', null, 'Voice output'),
      h('div', { className: 'crew-seg' }, [['off', 'Off', { listen: false, speak: false }], ['buttons', 'Listen buttons', { listen: true, speak: false }], ['updates', 'Buttons and spoken updates', { listen: true, speak: true }]].map(([id, text, change]) =>
        h('button', { key: id, className: 'crew-btn', 'aria-pressed': (prefs.listen === false && !prefs.speak ? 'off' : prefs.speak ? 'updates' : 'buttons') === id, onClick: () => { if (id === 'off') hush(); setPrefs(change) } }, text))),
      h('p', null, prefs.listen === false && !prefs.speak ? 'Off: the page never talks.' : prefs.speak ? 'Every message in a task has a Listen button, and the page says out loud when an agent has a question or work is ready for you. ' : 'Every message in a task has a Listen button that reads it out loud. The page does not talk by itself. ', h('button', { className: 'crew-link', onClick: () => say('Your attention is required. The collective is listening.', true) }, 'Hear a test')),
      speechWay() === 'local' && (voiceInfo.speech.voices ?? []).length > 1 ? h('div', { className: 'crew-looks', style: { gridTemplateColumns: 'repeat(5, 1fr)', marginBottom: 8 } }, voiceInfo.speech.voices.map(name => h('button', { key: name, className: 'crew-btn', title: `${name[0] === 'F' ? 'Woman' : 'Man'} ${name.slice(1)}`, 'aria-pressed': (prefs.voice || voiceInfo.speech.voice) === name, onClick: () => { setPrefs({ voice: name }); say(`This is voice ${name[0]} ${name.slice(1)}.`, true) } }, name))) : null,
      h('p', null, speechWay() === 'local' ? `It speaks with a voice made on this computer (${voiceInfo.speech.model}). Nothing is sent anywhere. Pick a voice above to hear it: F are women, M are men.` : speechWay() === 'browser' ? `It speaks with this browser's built-in voice. For a better voice made on this computer, run  ${voiceScript()}  once and restart DSH.` : 'This browser cannot speak.'),
      state ? h(React.Fragment, null,
        h('h3', null, `This collective: ${state.companies.find(entry => entry.id === state.company)?.name ?? ''}`),
        h('label', { className: 'crew-field' }, h('span', null, 'Most it may spend in a month, in $ (empty for no limit)'), h('input', { type: 'number', min: 0, step: 'any', value: firm.budgetUsd, onChange: event => setFirm({ ...firm, budgetUsd: event.target.value }) })),
        h('p', null, `Spent so far this month: ${money(state.spendUsd)}. At the limit every agent waits, and a run in the middle is stopped. Only tools that report a cost count.`),
        h('label', { className: 'crew-field' }, h('span', null, `Most agents working at once (empty for the usual ${state.settings?.maxRunning ? 12 : state.maxRunning ?? 12})`), h('input', { type: 'number', min: 1, step: 1, value: firm.maxRunning, onChange: event => setFirm({ ...firm, maxRunning: event.target.value }) })),
        h('p', null, 'When this many are working, further tasks wait their turn and start by themselves. There is no upper limit: you decide. Each agent takes memory, local models get slower the more agents share them, and paid providers may refuse requests when too many arrive at once. It applies straight away.'),
        h('label', { className: 'crew-field' }, h('span', null, 'Stop a run after this many minutes (empty for the usual 360)'), h('input', { type: 'number', min: 1, step: 1, value: firm.maxRunMinutes, onChange: event => setFirm({ ...firm, maxRunMinutes: event.target.value }) })),
        h('label', { className: 'crew-field' }, h('span', null, 'Stop an agent that repeats itself this many commands in a row, going round in circles (empty for the usual 40, 0 to only warn)'), h('input', { type: 'number', min: 0, step: 1, value: firm.loopLimit, onChange: event => setFirm({ ...firm, loopLimit: event.target.value }) })),
        h('label', { className: 'crew-field' }, h('span', null, 'Stop a run that has been silent for this many minutes (empty for the usual 60, 0 for never)'), h('input', { type: 'number', min: 0, step: 1, value: firm.quietMinutes, onChange: event => setFirm({ ...firm, quietMinutes: event.target.value }) })),
        h('p', null, 'A run that goes on longer than the first number, or gives no sign of life for the second, is stopped and its task is marked stuck, so a hung agent cannot hold a place for ever. A long build that prints nothing needs a bigger second number.'),
        h('label', { className: 'crew-field' }, h('span', null, 'Send a message to your phone (optional)'), h('input', { type: 'text', value: firm.notifyUrl, placeholder: 'https://ntfy.sh/a-name-only-you-know', onChange: event => setFirm({ ...firm, notifyUrl: event.target.value }) })),
        h('p', null, 'When an agent has a question, work is ready or a task is stuck, one line is sent to this address. It works with the free ntfy app: pick a hard-to-guess name, put it here and subscribe to it in the app. The line holds the task title or the question, and it leaves this computer, so leave this empty for private work.'),
        firmError ? h('p', { className: 'crew-error' }, firmError) : null,
        h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: saveFirm }, 'Save'), firm.notifyUrl ? h('button', { className: 'crew-btn', onClick: testFirm }, 'Send a test') : null, h('span', { className: 'crew-count' }, firmNote)),
        h('h3', null, 'Keep or share this collective'),
        h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', onClick: download }, 'Save as a file'),
          h('label', { className: 'crew-btn', style: { cursor: 'pointer' } }, 'Load from a file', h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onChange: upload }))),
        h('p', null, 'The file holds the team, its instructions, goals, projects and routines. It does not hold tasks, what was said, costs or folder names, so it is safe to pass on. Loading one makes a new collective.')) : null)
  }
  function HelpPop({ close }) {
    return h('div', { className: 'crew-pop', role: 'dialog', 'aria-label': 'Help' },
      h('h2', null, 'What you can say or type', h('button', { className: 'crew-btn', onClick: close }, 'Close')),
      h('p', null, 'Use the line at the top of any screen, or the big box on Home. It shows what it will do before you press Enter. Press the microphone to speak instead.'),
      h('div', { className: 'crew-says' }, [
        ['open inbox', 'go to any screen by its name'], ['tell Tester to …', 'give a task to that agent'], ['anything else', 'becomes a task for the top agent'],
        ['open T-3', 'open that task'], ['find the python decision', 'search past tasks and what was said'], ['accept T-3', 'mark it as done'], ['switch to Reverse Works', 'change collective'], ['stop everything', 'stop every running agent'],
        ['new task / new agent / new goal', 'start one'], ['simple view / full view', 'show less or more'],
      ].flatMap(([words, does]) => [h('b', { key: words }, words), h('span', { key: `${words}-does`, className: 'crew-sub' }, does)])),
      h('h3', null, 'Keys'),
      h('div', { className: 'crew-keys' }, [['/', 'jump to the command line'], ['1 – 9', 'switch screen (the numbers in the list on the left)'], ['n', 'new task'], ['m', 'start or stop the microphone'], ['?', 'this help'], ['Esc', 'close, or leave a text box']]
        .flatMap(([key, does]) => [h('span', { key, className: 'crew-kbd' }, key), h('span', { key: `${key}-does`, className: 'crew-sub' }, does)])))
  }

  function CrewIcon({ size }) {
    return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('rect', { x: 9, y: 3, width: 6, height: 5, rx: 1 }), h('rect', { x: 3, y: 16, width: 6, height: 5, rx: 1 }), h('rect', { x: 15, y: 16, width: 6, height: 5, rx: 1 }),
      h('path', { d: 'M12 8v4M6 16v-4h12v4' }))
  }

  function Node({ worker, state, selected, select, depth }) {
    const kids = state.workers.filter(other => other.parent.kind === 'worker' && other.parent.id === worker.id)
    return h('li', null,
      h('button', { className: 'crew-node', 'aria-current': selected === worker.id, onClick: () => select(worker.id) },
        h('span', { className: 'crew-line' },
          h('span', { className: 'crew-dot', 'data-s': worker.status, title: STATUS[worker.status] }),
          h('span', { className: 'crew-name' }, worker.name),
          h('span', { className: 'crew-role' }, [worker.taskId, worker.role, worker.cli, worker.model].filter(Boolean).join(' · ')),
          h('span', { className: 'crew-meta' }, worker.status === 'running' ? ago(worker.startedAt, state.now) : STATUS[worker.status])),
        worker.status === 'running' && worker.lastLine ? h('span', { className: 'crew-doing' }, worker.lastLine) : null,
        pulseOf(worker, state.now)),
      kids.length ? h('ul', { className: 'crew-kids' }, kids.map(kid => h(Node, { key: kid.id, worker: kid, state, selected, select, depth: depth + 1 }))) : null)
  }

  function SessionNode({ session, state, selected, select, titleOf, open, top }) {
    const subs = state.sessions.filter(other => other.parent === session.id)
    const workers = state.workers.filter(worker => worker.parent.kind !== 'worker' && worker.parent.id === session.id)
    if (!top && !subs.length && !workers.length) return null
    return h(top ? 'div' : 'li', { className: top ? 'crew-lead' : undefined },
      h('button', { className: 'crew-node', onClick: () => open(session.id), title: 'Open this session' },
        h('span', { className: 'crew-line' },
          h('span', { className: 'crew-dot', 'data-s': session.status === 'running' ? 'running' : 'idle' }),
          h('span', { className: 'crew-name' }, session.id === 'board' ? 'Agents' : top ? 'Lead' : 'Subagent'),
          h('span', { className: 'crew-role' }, titleOf(session.id)),
          h('span', { className: 'crew-meta' }, session.status === 'running' ? 'working' : session.status === 'closed' ? 'closed' : 'idle'))),
      h('ul', { className: 'crew-kids' },
        workers.map(worker => h(Node, { key: worker.id, worker, state, selected, select, depth: 1 })),
        subs.map(sub => h(SessionNode, { key: sub.id, session: sub, state, selected, select, titleOf, open }))))
  }

  function Detail({ id, state }) {
    const [data, setData] = useState({ id: undefined, worker: undefined, events: [] })
    const [error, setError] = useState('')
    const box = useRef(null), stick = useRef(true)
    useEffect(() => {
      let live = true, after = 0, timer
      setData({ id, worker: undefined, events: [] }); stick.current = true
      const tick = async () => {
        try {
          const next = await api(`workers/${id}?after=${after}`)
          if (!live) return
          after = next.events.length ? next.events[next.events.length - 1].n : after
          setData(prev => ({ id, worker: next.worker, events: prev.id === id ? [...prev.events, ...next.events].slice(-3000) : next.events }))
          setError('')
          timer = setTimeout(tick, next.worker.status === 'running' ? 1000 : 4000)
        } catch (cause) { if (live) { setError(String(cause.message || cause)); timer = setTimeout(tick, 3000) } }
      }
      tick()
      return () => { live = false; clearTimeout(timer) }
    }, [id])
    useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [data.events.length])
    const worker = data.worker
    if (!worker) return h('div', { className: 'crew-detail' }, error ? h('p', { className: 'crew-error' }, error) : h('p', { className: 'crew-empty' }, 'Loading…'))
    const boss = worker.parent.kind === 'worker' ? state.workers.find(other => other.id === worker.parent.id)?.name ?? 'a worker' : worker.parent.kind === 'board' ? 'the task board' : 'the lead'
    const stop = () => { api(`workers/${id}/stop`, 'POST').catch(cause => setError(String(cause.message || cause))) }
    return h('div', { className: 'crew-detail' },
      h('div', { className: 'crew-dhead' },
        h('span', { className: 'crew-dot', 'data-s': worker.status }),
        h('h2', { className: 'crew-dname' }, worker.name),
        h('span', { className: 'crew-count' }, STATUS[worker.status]),
        worker.status === 'running' ? h('button', { className: 'crew-btn crew-danger', style: { marginLeft: 'auto' }, onClick: stop }, 'Stop') : null),
      h('div', { className: 'crew-facts' },
        worker.role ? h('span', null, worker.role) : null,
        h('span', null, `reports to ${boss}`),
        h('span', null, [worker.cli, worker.model].filter(Boolean).join(' · ')),
        h('span', null, `started ${clock(worker.startedAt)}, ${worker.endedAt ? `ran ${ago(worker.startedAt, worker.endedAt)}` : `running ${ago(worker.startedAt, state.now)}`}`),
        h('span', null, worker.cwd)),
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-label' }, 'Task'),
      h('pre', { className: 'crew-task' }, worker.task),
      h('div', { className: 'crew-label' }, worker.status === 'running' ? 'Live activity' : 'Activity'),
      h('div', { className: 'crew-log', ref: box, onScroll: event => { const el = event.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40 } },
        data.events.map(event => h('div', { key: event.n, className: 'crew-ev', 'data-k': event.kind },
          h('time', null, clock(event.at)), h('span', null, event.kind === 'tool' ? `▸ ${event.text}` : event.text)))))
  }

  const who = by => by === 'you' ? 'You' : by === 'board' ? 'Board' : String(by).startsWith('session:') ? 'Lead session' : String(by).startsWith('routine:') ? `Routine ${String(by).slice(8)}` : by
  const label = status => String(status).replace('_', ' ')
  const STATUS_WORDS = { todo: 'waiting to start', in_progress: 'being worked on', in_review: 'ready for you to check', blocked: 'stuck', done: 'done', cancelled: 'cancelled' }
  /**
   * "What now?": one plain sentence about where a task stands and who has to act, and the steps that move it on.
   * The first rule that fits is used. The steps are names from give, cancel, reopen, accept, stop, retry and reply.
   */
  const taskNext = task => {
    const name = task.assignee || '', status = task.status
    const open = (task.subtasks ?? []).filter(part => part.status !== 'done' && part.status !== 'cancelled').length
    const why = task.waiting ? ` ${task.waiting}` : '' // the server's own reason, word for word
    if (status === 'cancelled') return { words: 'This task was cancelled. Nobody is working on it.', steps: ['reopen'] }
    if (status === 'done') return { words: 'This task is finished.', steps: ['reopen'] }
    if (task.running) return { words: `${name || 'Someone'} is working on this now. You do not need to do anything.`, steps: ['stop', 'cancel'] }
    const failed = failedHelp(task)
    if (failed) return { words: `${failed.words}${why}`, steps: name ? ['retry', 'reply', 'give', 'cancel'] : ['retry', 'give', 'cancel'] }
    if (status === 'in_review') return { words: `${name ? `${name} says this is finished` : 'This task is said to be finished'}. Check it, then accept it or say what is wrong.${why}`, steps: ['accept', 'reply', 'cancel'] }
    if (status === 'blocked') return name ? { words: `${name} is stuck and needs a word from you.${why}`, steps: ['reply', 'give', 'cancel'] }
      : { words: `This task is stuck and nobody has it. Nothing happens until you give it to someone.${why}`, steps: ['give', 'cancel'] }
    if (!name) return { words: 'Nobody has this task yet. Nothing happens until you give it to someone.', steps: ['give', 'cancel'] }
    if (task.waiting) return { words: `This task is waiting.${why}`, steps: ['give', 'reply', 'cancel'] }
    if (open) return { words: `${name} is waiting for ${open} ${open === 1 ? 'part' : 'parts'} of this task to finish.`, steps: ['cancel'] }
    return { words: `${name} has this task but is not working on it right now. A reply wakes ${name}.`, steps: ['reply', 'give', 'cancel'] }
  }
  /** The words on the button for one step of taskNext. */
  const stepWords = (step, task) => step === 'give' ? (task.assignee ? 'Give it to someone else' : 'Give it to…')
    : step === 'retry' ? 'Try again'
    : step === 'cancel' ? 'Cancel this task'
    : step === 'reopen' ? (task.status === 'done' ? 'Not finished after all' : 'Start it again')
    : step === 'accept' ? 'Accept as done'
    : step === 'stop' ? 'Stop the work'
    : task.status === 'in_review' ? 'Say what is wrong' : task.assignee ? `Reply to ${task.assignee}` : 'Reply'
  const money = value => !value ? '$0' : value < 0.995 ? `$${value.toFixed(value < 0.01 ? 4 : 3)}` : `$${value.toFixed(2)}`
  const when = at => { const d = new Date(at); return d.toDateString() === new Date().toDateString() ? clock(at) : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${clock(at)}` }
  const useAction = () => {
    const [error, setError] = useState('')
    const run = promise => promise.then(value => { setError(''); return value }).catch(cause => { setError(String(cause.message || cause)) })
    return [error, run]
  }

  // ---- a failed run explained, Try again, and the review cards of Inbox and Home
  /** The one fixed sentence Try again sends: an ordinary owner comment, which wakes the agent. Nothing sends it by itself. */
  const TRY_AGAIN = 'Please try again. The problem that stopped your last run may have been fixed.'
  /** Try again: exactly one comment request. `post` stands in for the server in the tests. */
  const tryAgain = (id, post = api) => post(`tasks/${id}/comments`, 'POST', { text: TRY_AGAIN })
  /** How long ago, in words: "just now", "12 minutes ago", "3 hours ago", "2 days ago". */
  const sinceWords = (at, nowAt) => {
    const minutes = Math.floor(Math.max(0, Date.parse(nowAt ?? new Date().toISOString()) - Date.parse(at)) / 60000)
    if (!Number.isFinite(minutes)) return ''
    const unit = (count, name) => `${count} ${name}${count === 1 ? '' : 's'} ago`
    return minutes < 1 ? 'just now' : minutes < 60 ? unit(minutes, 'minute') : minutes < 48 * 60 ? unit(Math.floor(minutes / 60), 'hour') : unit(Math.floor(minutes / 1440), 'day')
  }
  /**
   * What the page says and offers for a task stuck after a failed run, or null when it is not one:
   * { agent, words, actions: [{ key, label }] }. The server's comment instruction becomes the separate sentence "Then press Try again."
   */
  const failedHelp = task => {
    if (!task?.failed || task.status !== 'blocked') return null
    const agent = /^(.+?)'s run failed: /.exec(task.note?.text ?? '')?.[1] ?? task.assignee
    const reason = String(task.failed.words ?? '').trim()
      .replace(/,?\s*then comment on the task to let it try again\.?\s*$/i, '')
      .replace(/,?\s*comment on the task to let it try again\.?\s*$/i, '')
      .replace(/,?\s*then press Try again\.?\s*$/i, '')
      .replace(/[,\s]+$/, '')
    const recovery = `${reason}${reason && !/[.!?]$/.test(reason) ? '.' : ''}${reason ? ' ' : ''}Then press Try again.`
    const words = `${agent ?? 'The agent'}'s run failed: ${recovery.charAt(0).toLowerCase()}${recovery.slice(1)}`
    return { agent, words, actions: [{ key: 'try', label: 'Try again' }, ...(agent ? [{ key: 'settings', label: `Open ${agent}'s settings` }] : []), { key: 'raw', label: 'See what the tool said' }] }
  }
  /**
   * What a review card says and offers, for a task in review or stuck (null for anything else):
   * { head, label, text, more, actions: [{ key, label }] }. The agent's latest words are "Tester says", never a report.
   */
  const reviewCard = (task, nowAt) => {
    if (task?.status !== 'in_review' && task?.status !== 'blocked') return null
    const head = [`${task.id} ${task.title}`, task.assignee ?? 'given to nobody', sinceWords(task.updatedAt, nowAt)].filter(Boolean).join(' · ')
    if (task.status === 'in_review') {
      const says = task.says?.text ? task.says : undefined
      return { head, label: says ? `${says.by ?? task.assignee} says:` : '', text: says?.text ?? '', more: Boolean(says?.more),
        actions: [{ key: 'accept', label: 'Accept' }, { key: 'back', label: 'Send back…' }, { key: 'open', label: 'Open' }, ...(says?.more ? [{ key: 'all', label: 'Show all of it' }] : [])] }
    }
    const failed = failedHelp(task)
    const text = failed ? failed.words : task.note?.text ?? ''
    return { head, label: !failed && text ? 'Why it stopped:' : '', text, more: !failed && Boolean(task.note?.more),
      actions: [...(failed ? [{ key: 'try', label: 'Try again' }] : []), { key: 'reply', label: task.assignee ? `Send to ${task.assignee}` : 'Send' }, { key: 'open', label: 'Open' }, ...(!failed && task.note?.more ? [{ key: 'all', label: 'Show all of it' }] : [])] }
  }
  /** The Try again button. Sends one comment when pressed, and is disabled while that is on its way. */
  function TryAgain({ task, done, post, main }) {
    const [sending, setSending] = useState(false), [sent, setSent] = useState('')
    const [error, run] = useAction()
    const once = useRef(false)
    const press = () => {
      if (once.current) return
      if (!task.assignee) { setSent('Nobody has this task. Give it to an agent first.'); return } // there is no one to wake
      once.current = true; setSending(true); setSent('')
      // after a press that went through, the button stays off: the page shows the task working again a moment later
      run(tryAgain(task.id, post)).then(detail => { setSending(false); if (detail) { setSent(`Sent. ${task.assignee} is woken to try again.`); done?.(detail) } else once.current = false })
    }
    return h(React.Fragment, null,
      h('button', { className: 'crew-btn', 'data-main': 'true', disabled: sending, onClick: press, title: `Wakes ${task.assignee ?? 'the agent'} with a note to try again. This starts a new run, which may use some of your allowance.` }, sending ? 'Sending…' : 'Try again'),
      sent || error ? h('span', { className: error ? 'crew-error' : 'crew-sub', role: 'status' }, error || sent) : null)
  }
  /** On a task stuck after a failed run: why, in plain words, with Try again, the agent's settings and the tool's own lines. `above` leaves the first two to What now. */
  function FailedHelp({ task, go, done, above }) {
    const [raw, setRaw] = useState(false)
    const help = failedHelp(task)
    if (!help) return null
    const last = (task.thread ?? []).findLast?.(entry => entry.kind === 'run' && /^run failed/.test(String(entry.text ?? '')))
    const lines = last ? String(last.text).split('\n').slice(1).join('\n').trim() : ''
    const rawId = `crew-raw-${task.id}`
    return h('div', { className: 'crew-card crew-failed', role: 'group', 'aria-label': 'Why the run failed' },
      above ? null : h('p', { className: 'crew-quote', style: { marginTop: 0 } }, help.words),
      h('div', { className: 'crew-inline' },
        above ? null : h(TryAgain, { task, done }),
        help.agent ? h('button', { className: 'crew-btn', onClick: () => go({ tab: 'org', agent: help.agent }) }, `Open ${help.agent}'s settings`) : null,
        h('button', { className: 'crew-btn', 'aria-expanded': raw, 'aria-controls': rawId, onClick: () => setRaw(!raw) }, raw ? 'Hide what the tool said' : 'See what the tool said')),
      raw ? h('div', { id: rawId },
        lines ? h('pre', { className: 'crew-diff', style: { whiteSpace: 'pre-wrap' } }, lines) : h('p', { className: 'crew-sub' }, 'The tool printed nothing more before it stopped.'),
        last?.run ? h('button', { className: 'crew-link', onClick: () => go({ tab: 'runs', run: last.run }) }, 'See the whole run') : null) : null)
  }
  /** Send back…: a one-line box; what is written wakes the agent through the ordinary comment route. */
  function SendBack({ task, done, label, always }) {
    const [open, setOpen] = useState(Boolean(always)), [text, setText] = useState(''), [busy, setBusy] = useState(false)
    const [error, run] = useAction()
    const ask = label ?? `What is wrong? ${task.assignee ?? 'The agent'} is woken with what you write.`
    const send = () => { if (!text.trim() || busy) return; setBusy(true); run(api(`tasks/${task.id}/comments`, 'POST', { text })).then(reply => { setBusy(false); if (reply) { setText(''); if (!always) setOpen(false); done?.(reply) } }) }
    if (!open) return h('button', { className: 'crew-btn', 'aria-expanded': false, onClick: () => setOpen(true) }, 'Send back…')
    return h('div', { className: 'crew-inline', style: { flex: '1 1 100%', marginTop: 4 } },
      h(VoiceArea, { line: true, value: text, onChange: setText, 'aria-label': ask, placeholder: ask, autoFocus: !always,
        onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); send() } if (event.key === 'Escape' && !always) { event.stopPropagation(); setOpen(false) } } }),
      h('button', { className: 'crew-btn', 'data-main': 'true', disabled: !text.trim() || busy, onClick: send }, always ? (task.assignee ? `Send to ${task.assignee}` : 'Send') : 'Send back'),
      always ? null : h('button', { className: 'crew-btn', onClick: () => setOpen(false) }, 'Cancel'),
      error ? h('span', { className: 'crew-error' }, error) : null)
  }
  /**
   * The words to check a task by, shown under "What now" (null when there is nothing to read): { label, group, text, at }.
   * Ready to check: the agent's newest message, in full. Stuck: why it stopped, else the agent's newest message.
   * Nothing while the agent is working (older words would be out of date) and nothing after a failed run (its help covers it).
   */
  const latestWords = task => {
    if (!task || task.running || (task.status !== 'in_review' && task.status !== 'blocked')) return null
    if (task.status === 'blocked' && task.failed) return null
    const thread = Array.isArray(task.thread) ? task.thread : undefined
    const agent = String(task.assignee ?? '').toLowerCase()
    const wrote = entry => entry?.kind === 'comment' && agent && String(entry.by ?? '').toLowerCase() === agent && String(entry.text ?? '').trim()
    // what the agent said with the hand-in itself counts as its words too, when that is the newest thing it said
    const handIn = entry => entry?.kind === 'status' && agent && String(entry.by ?? '').toLowerCase() === agent ? /→ in review: ([\s\S]+)$/.exec(String(entry.text ?? ''))?.[1]?.trim() : undefined
    const newest = thread ? thread.findLast(entry => wrote(entry) || handIn(entry)) : task.says
    const said = newest && handIn(newest) ? { ...newest, text: handIn(newest) } : newest
    const says = () => { const by = said?.by ?? task.assignee; return said?.text && by ? { label: `${by} says`, group: `What ${by} said last`, text: String(said.text), at: said.at } : null }
    if (task.status === 'in_review') return says()
    // "in progress → blocked: the reason" gives the reason; a bare move gives none; anything else is shown as written
    const moved = thread ? thread.findLast(entry => entry?.kind === 'status') : task.note
    const words = String(moved?.text ?? ''), why = (/^[a-z ]+ → [a-z ]+: ([\s\S]+)$/.exec(words)?.[1] ?? (/^[a-z ]+ → [a-z ]+$/.test(words.trim()) ? '' : words)).trim()
    return why ? { label: 'Why the task stopped', group: 'Why this task stopped', text: why, at: moved.at } : says()
  }
  /** A long message shows its first part until the owner asks for the rest: { shown, folded }. */
  const foldWords = (text, whole, limit = 1500) => {
    const words = String(text ?? '')
    return whole || words.length <= limit ? { shown: words, folded: false } : { shown: words.slice(0, limit), folded: true }
  }
  /** A task in review or stuck, with the agent's latest words (or why it stopped) and what can be done about it, in place. */
  function ReviewCard({ task, state, go, refresh }) {
    const [error, run] = useAction()
    const card = reviewCard(task, state.now)
    if (!card) return null
    const has = key => card.actions.some(action => action.key === key)
    const open = () => go({ tab: 'tasks', task: task.id })
    return h('div', { className: 'crew-card', role: 'group', 'aria-label': `${task.id} ${task.title}` },
      h('div', { className: 'crew-rc-head' }, h('b', null, `${task.id} ${task.title}`), h('span', { className: 'crew-sub' }, card.head.split(' · ').slice(1).join(' · '))),
      card.text ? h('div', null, card.label ? h('div', { className: 'crew-sub' }, card.label) : null, h('p', { className: 'crew-rc-text' }, card.text)) : null,
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-inline' },
        has('accept') ? h('button', { className: 'crew-btn', 'data-main': 'true', title: 'Marks the task finished. It leaves the list of open work.', onClick: () => run(api(`tasks/${task.id}`, 'PATCH', { status: 'done' })).then(() => refresh?.()) }, 'Accept') : null,
        has('back') ? h(SendBack, { task, done: () => refresh?.() }) : null,
        has('try') ? h(TryAgain, { task, done: () => refresh?.() }) : null,
        h('button', { className: 'crew-btn', onClick: open }, 'Open'),
        has('all') ? h('button', { className: 'crew-link', onClick: () => go({ tab: 'tasks', task: task.id, whole: task.id }) }, 'Show all of it') : null,
        has('reply') ? h(SendBack, { task, always: true, label: `Reply to ${task.assignee ?? 'the task'}. ${task.assignee ? `${task.assignee} is woken with what you write.` : ''}`.trim(), done: () => refresh?.() }) : null))
  }

  /** The live activity of one run, small enough to sit inside a task. */
  function LiveLog({ id }) {
    const [events, setEvents] = useState([])
    const box = useRef(null)
    useEffect(() => {
      let live = true, after = 0, timer
      setEvents([])
      const tick = async () => {
        try {
          const next = await api(`workers/${id}?after=${after}`)
          if (!live) return
          if (next.events.length) { after = next.events[next.events.length - 1].n; setEvents(prev => [...prev, ...next.events].slice(-400)) }
          if (next.worker.status === 'running') timer = setTimeout(tick, 1000)
        } catch { if (live) timer = setTimeout(tick, 3000) }
      }
      tick()
      return () => { live = false; clearTimeout(timer) }
    }, [id])
    useEffect(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight }, [events.length])
    return h('div', { className: 'crew-log crew-minilog', ref: box }, events.map(event => h('div', { key: event.n, className: 'crew-ev', 'data-k': event.kind },
      h('time', null, clock(event.at)), h('span', null, event.kind === 'tool' ? `▸ ${event.text}` : event.text))))
  }

  function TaskRow({ task, selected, go }) {
    return h('button', { className: 'crew-node', 'aria-current': selected === task.id, onClick: () => go({ tab: 'tasks', task: task.id }) },
      h('span', { className: 'crew-line' },
        h('span', { className: 'crew-dot', 'data-s': task.running ? 'running' : task.status === 'done' ? 'done' : task.status === 'blocked' ? 'failed' : task.status === 'in_review' ? 'stopped' : 'idle' }),
        h('span', { className: 'crew-name' }, task.id),
        h('span', { className: 'crew-role' }, task.title),
        h('span', { className: 'crew-meta' }, task.assignee ?? 'nobody')))
  }

  function NewTask({ state, go, preset, presetFor }) {
    const [title, setTitle] = useState(''), [description, setDescription] = useState(''), [assignee, setAssignee] = useState(preset ?? ''), [target, setTarget] = useState(presetFor ?? '')
    const [error, run] = useAction(), [hard, setHard] = useState(false)
    const canStep = state.team.find(member => member.name === assignee)?.stepUp?.length
    const create = () => run(api('tasks', 'POST', { title, description, assignee: assignee || undefined, hard: hard && canStep ? true : undefined, goal: target.startsWith('G-') ? target : undefined, project: target.startsWith('P-') ? target : undefined })).then(task => { if (task) { setTitle(''); setDescription(''); go({ tab: 'tasks', task: task.id }) } })
    return h('div', { className: 'crew-form' },
      h('div', { className: 'crew-field' }, h('span', null, 'Title'), h(VoiceArea, { line: true, value: title, onChange: setTitle, 'aria-label': 'Title', placeholder: 'What needs doing' })),
      h('div', { className: 'crew-field' }, h('span', null, 'Details'), h(VoiceArea, { value: description, onChange: setDescription, 'aria-label': 'Details', placeholder: 'Goal, context, what done looks like. Type it, or press the microphone and say it.' })),
      h('label', { className: 'crew-field' }, h('span', null, 'Give it to'),
        h('select', { value: assignee, onChange: event => setAssignee(event.target.value) }, h('option', { value: '' }, 'nobody yet'), inRank(state.team).map(({ member, depth }) => h('option', { key: member.name, value: member.name }, `${rankMark(depth)}${member.name}${member.role ? ` — ${member.role}` : ''}`)))),
      state.goals.length || state.projects.length ? h('label', { className: 'crew-field' }, h('span', null, 'It is for'),
        h('select', { value: target, onChange: event => setTarget(event.target.value) }, h('option', { value: '' }, 'no goal or project'),
          state.projects.filter(project => !project.archived).map(project => h('option', { key: project.id, value: project.id }, `Project: ${project.name}`)),
          state.goals.filter(goal => goal.status === 'active').map(goal => h('option', { key: goal.id, value: goal.id }, `Goal: ${goal.title}`)))) : null,
      canStep ? h('label', { className: 'crew-inline' }, h('input', { type: 'checkbox', checked: hard, onChange: event => setHard(event.target.checked) }), h('span', null, `This is a hard one: start ${assignee} on its strongest model`)) : null,
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !title.trim(), onClick: create }, 'Create task'),
        h('span', { className: 'crew-muted' }, !assignee ? 'It waits until you give it to someone.' : state.team.find(member => member.name === assignee)?.paused ? `${assignee} is paused, so it will wait until you resume it.` : state.team.find(member => member.name === assignee)?.cli ? `${assignee} starts on it right away.` : `${assignee} has nothing to run on yet, so it will wait. Open ${assignee} under Agents to choose.`)))
  }

  /** The files a task changed, with the before and after of each, and the button that brings its work back. */
  function Changes({ task, onMerged }) {
    const [open, setOpen] = useState(false), [got, setGot] = useState(null)
    const [error, run] = useAction()
    const load = () => run(api(`tasks/${task.id}/changes`)).then(value => { if (value) setGot(value) })
    const flip = () => { const next = !open; setOpen(next); if (next) load() }
    const merge = () => run(api(`tasks/${task.id}/merge`, 'POST', {})).then(done => { if (done) { onMerged(); if (open) load() } })
    const line = (text, index) => h('span', { key: index, 'data-k': text.startsWith('diff --git') ? 'head' : text.startsWith('+') && !text.startsWith('+++') ? 'add' : text.startsWith('-') && !text.startsWith('---') ? 'del' : undefined }, text || ' ')
    return h('div', null,
      h('div', { className: 'crew-inline', style: { margin: '4px 0' } },
        h('button', { className: 'crew-btn', 'aria-pressed': open, onClick: flip }, open ? 'Hide what changed' : 'What changed'),
        task.copy && !task.copy.merged && !task.running ? h('button', { className: 'crew-btn', onClick: merge, title: 'Brings this task\'s files into the place they belong. If they clash with other work, nothing is changed and you are told which files.' }, task.parent ? `Merge into ${task.parent}` : 'Merge into the project') : null,
        task.copy ? h('span', { className: 'crew-sub' }, task.copy.merged ? 'Its work has been merged.' : `Works in its own copy (branch ${task.copy.branch}). Its files reach ${task.parent ? `${task.parent}'s copy` : 'the project'} when merged.`) : null),
      error ? h('p', { className: 'crew-error' }, error) : null,
      open && got ? h('div', null,
        got.note ? h('p', { className: 'crew-sub' }, got.note) : null,
        got.files.length ? h('div', { className: 'crew-files' }, got.files.flatMap(file => [h('b', { key: file.path }, file.path), h('span', { key: `${file.path}+`, style: { color: 'var(--ok, #3fb950)' } }, file.fresh ? 'new' : file.added === null ? 'binary' : `+${file.added}`), h('span', { key: `${file.path}-`, style: { color: 'var(--bad, #f85149)' } }, file.removed === null ? '' : `−${file.removed}`)]))
          : got.note && !got.own && !got.diff ? null : h('p', { className: 'crew-muted' }, 'No files were changed.'),
        got.diff ? h('pre', { className: 'crew-diff' }, got.diff.split('\n').map(line)) : null) : null)
  }
  /** The "What now?" strip at the top of a task: the sentence, then the buttons. The agent list and the cancel question open in place. */
  function WhatNow({ task, state, patch, accept, stop, toReply, done }) {
    const strip = useRef(null), first = useRef(null)
    const [open, setOpen] = useState(''), [back, setBack] = useState(''), [pick, setPick] = useState('')
    const { words, steps } = taskNext(task)
    const shown = steps.includes(open) ? open : '' // the task moved on meanwhile: the question no longer fits
    const others = state.team.filter(member => member.name !== task.assignee)
    const chosen = others.some(member => member.name === pick) ? pick : others[0]?.name ?? ''
    // Opening puts the keyboard on the safe answer, or on the list; closing puts it back on the button that opened it.
    useEffect(() => { if (shown) first.current?.focus(); else if (back) { strip.current?.querySelector(`[data-step="${back}"]`)?.focus(); setBack('') } }, [shown])
    const show = step => { setBack(step); setOpen(step) }
    const close = () => setOpen('')
    const act = { give: () => show('give'), cancel: () => show('cancel'), reopen: () => patch({ status: 'todo' }), accept, stop, reply: toReply }
    const onKeyDown = event => { if (event.key === 'Escape' && shown) { event.stopPropagation(); close() } }
    return h('div', { className: 'crew-now', 'data-s': task.status, ref: strip, onKeyDown },
      h('p', { className: 'crew-now-words', role: 'status' }, words),
      shown === 'cancel' ? h('span', { className: 'crew-inline' },
        h('span', { className: 'crew-now-ask', id: 'crew-now-ask' }, 'Cancel this task? Work on it stops, and so does work on its parts.'),
        h('button', { className: 'crew-btn crew-danger', onClick: () => { setBack(''); close(); patch({ status: 'cancelled' }) } }, 'Yes, cancel it'),
        h('button', { className: 'crew-btn', ref: first, 'aria-describedby': 'crew-now-ask', onClick: close }, 'No, keep it'))
        : shown === 'give' ? h('span', { className: 'crew-inline' },
          others.length ? h('label', { className: 'crew-inline' }, h('span', { className: 'crew-now-ask' }, 'Give this task to'),
            h('select', { ref: first, value: chosen, onChange: event => setPick(event.target.value) }, inRank(others, state.team).map(({ member, depth }) => h('option', { key: member.name, value: member.name }, `${rankMark(depth)}${member.name}${member.role ? ` — ${member.role}` : ''}`))))
            : h('span', { className: 'crew-now-ask' }, `There is nobody ${task.assignee ? 'else ' : ''}to give it to yet. Add an agent first, under ${screenName('org')}.`),
          others.length ? h('button', { className: 'crew-btn', 'data-main': 'true', onClick: () => { setBack(''); close(); patch({ assignee: chosen }) } }, 'Give') : null,
          h('button', { className: 'crew-btn', ref: others.length ? undefined : first, onClick: close }, 'Not now'))
          : h('span', { className: 'crew-inline' }, steps.map((step, at) => step === 'retry' ? h(TryAgain, { key: step, task, done, main: true }) : h('button', { key: step, 'data-step': step,
            className: step === 'stop' ? 'crew-btn crew-danger' : 'crew-btn', 'data-main': at === 0 && step !== 'stop' && step !== 'cancel' ? 'true' : undefined, onClick: act[step] }, stepWords(step, task)))))
  }
  /** The agent's newest words, or why the task stopped, straight under "What now". Not announced by itself; the thread below keeps the message too. */
  function LatestWords({ task, now, whole }) {
    const [open, setOpen] = useState(Boolean(whole))
    const said = latestWords(task)
    if (!said) return null
    const { shown, folded } = foldWords(said.text, open), long = foldWords(said.text, false).folded
    const since = said.at ? sinceWords(said.at, now) : '', id = `crew-said-${task.id}`
    return h('div', { className: 'crew-said', role: 'group', 'aria-label': said.group },
      h('div', { className: 'crew-said-head' }, h('b', null, said.label), since ? h('span', null, since) : null, h(Listen, { text: said.text })),
      h('p', { className: 'crew-said-text', id }, shown),
      long ? h('button', { className: 'crew-btn', 'aria-expanded': !folded, 'aria-controls': id, onClick: () => setOpen(!open) }, folded ? 'Show the rest' : 'Show less') : null)
  }
  function TaskDetail({ id, state, go, whole }) {
    const replyBox = useRef(null)
    const [task, setTask] = useState(undefined)
    const [text, setText] = useState('')
    const [error, run] = useAction()
    const [bump, setBump] = useState(0)
    useEffect(() => {
      let live = true, timer
      const tick = async () => {
        try { const next = await api(`tasks/${id}`); if (live) setTask(next) } catch { /* shown by the page poll */ }
        if (live) timer = setTimeout(tick, 1500)
      }
      tick()
      return () => { live = false; clearTimeout(timer) }
    }, [id, bump])
    if (!task || task.id !== id) return h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, 'Loading…'))
    const patch = change => run(api(`tasks/${id}`, 'PATCH', change)).then(() => setBump(bump + 1))
    const send = quiet => { if (text.trim()) run(api(`tasks/${id}/comments`, 'POST', { text, quiet: quiet === true })).then(done => { if (done) { setText(''); setTask(done) } }) }
    const pending = state.approvals.filter(approval => approval.taskId === id && approval.status === 'pending')
    // Jump to the reply box at the bottom, ready to type; and back up again.
    const toReply = () => { const box = replyBox.current; if (!box) return; box.scrollIntoView({ block: 'end', behavior: prefs.motion === false ? 'auto' : 'smooth' }); box.querySelector('textarea, input')?.focus({ preventScroll: true }) }
    const accept = () => run(api(`tasks/${id}`, 'PATCH', { status: 'done' })).then(done => { if (done) go({ task: undefined }); else setBump(bump + 1) })
    const stop = () => run(api(`workers/${task.running}/stop`, 'POST'))
    const toTop = () => replyBox.current?.closest('.crew-scroll')?.scrollTo({ top: 0, behavior: prefs.motion === false ? 'auto' : 'smooth' })
    return h('div', { className: 'crew-scroll' },
      h('div', { className: 'crew-inline' }, h('h2', { className: 'crew-h2' }, `${task.id}  ${task.title}`),
        h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: toReply, title: 'Jump to the end of the task, to the box where you reply' }, 'Go to reply ↓'), task.running ? h('span', { className: 'crew-chip', 'data-s': 'running' }, task.status === 'done' || task.status === 'cancelled' ? `${task.assignee} is finishing up` : `${task.assignee} is working`) : null),
      h(WhatNow, { key: task.id, task, state, patch, accept, stop, toReply, done: setTask }),
      h(LatestWords, { key: `said-${task.id}-${Boolean(whole)}`, task, now: state.now, whole }),
      h('div', { className: 'crew-inline', style: { margin: '8px 0 10px' } },
        simple() ? h('span', { className: 'crew-chip', 'data-s': task.status }, STATUS_WORDS[task.status] ?? label(task.status))
          : h('select', { value: task.status, onChange: event => patch({ status: event.target.value }), 'aria-label': 'Status' }, state.statuses.map(status => h('option', { key: status, value: status }, label(status)))),
        simple() ? h('span', { className: 'crew-sub' }, task.assignee ? `given to ${task.assignee}` : 'given to nobody yet')
          : h('select', { value: task.assignee ?? '', onChange: event => patch({ assignee: event.target.value }), 'aria-label': 'Assigned to' }, h('option', { value: '' }, 'nobody'), inRank(state.team).map(({ member, depth }) => h('option', { key: member.name, value: member.name }, `${rankMark(depth)}${member.name}`))),
        task.parent ? h('button', { className: 'crew-btn', onClick: () => go({ tab: 'tasks', task: task.parent }) }, `Part of ${task.parent}`) : null,
        h('span', { className: 'crew-sub' }, `from ${who(task.createdBy)}, ${when(task.createdAt)}`)),
      task.project || task.goal ? h('p', { className: 'crew-sub', style: { margin: '0 0 8px' } },
        [task.project ? `Project: ${state.projects.find(project => project.id === task.project)?.name ?? task.project}` : '',
          ...(() => { const out = []; for (let at = task.goal ?? state.projects.find(project => project.id === task.project)?.goal, n = 0; at && n < 10; n++) { const goal = state.goals.find(entry => entry.id === at); if (!goal) break; out.push(`${n ? 'serves' : 'Goal'}: ${goal.title}`); at = goal.parent } return out })()].filter(Boolean).join('  ·  ')) : null,
      task.on ? h('p', { className: 'crew-sub' }, `${task.assignee} works on this task with ${task.on}, a step up from what it normally runs on.`) : null,
      h(FailedHelp, { task, go, done: setTask, above: true }), // T-15: settings and the tool's own lines below What now
      error ? h('p', { className: 'crew-error' }, error) : null,
      task.description ? h('p', { className: 'crew-desc' }, task.description) : null,
      task.subtasks.length ? h('div', null, h('div', { className: 'crew-label' }, 'Subtasks'), task.subtasks.map(sub => h(TaskRow, { key: sub.id, task: sub, go }))) : null,
      pending.map(approval => h(Ask, { key: approval.id, approval, go: undefined })),
      task.copy || task.cwd ? h(Changes, { key: task.id, task, onMerged: () => setBump(bump + 1) }) : null,
      h('div', { className: 'crew-label' }, 'Thread'),
      h('div', { className: 'crew-thread' }, task.thread.map(entry => entry.kind === 'comment' || entry.kind === 'ask' || entry.kind === 'answer'
        ? h('div', { key: entry.n, className: 'crew-msg', 'data-mine': entry.by === 'you', 'data-k': entry.kind },
          h('div', { className: 'crew-msg-head' }, h('b', null, who(entry.by)), entry.kind === 'ask' ? h('span', null, 'asks you') : null, entry.quiet ? h('span', null, 'note') : null, h('span', null, when(entry.at)), h(Listen, { text: entry.text })),
          h('div', { className: 'crew-msg-body' }, entry.text))
        : h('div', { key: entry.n, className: 'crew-event' }, `${when(entry.at)}  ${who(entry.by)} ${entry.text} `,
          entry.run ? h('button', { onClick: () => go({ tab: 'runs', run: entry.run }) }, 'see run') : null))),
      task.running ? h('div', null, h('div', { className: 'crew-label' }, `${task.assignee} right now`), h(LiveLog, { key: task.running, id: task.running })) : null,
      h('div', { className: 'crew-form', ref: replyBox },
        h(VoiceArea, { value: text, onChange: setText, 'aria-label': 'Reply', placeholder: task.assignee ? `Reply, typed or spoken. Send wakes ${task.assignee} with what you write (Ctrl+Enter). Add a note just leaves it here.` : 'Reply',
          onKeyDown: event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) send() } }),
        h('div', { className: 'crew-inline', style: { marginTop: 6 } }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !text.trim(), onClick: () => send(false), title: task.assignee ? `${task.assignee} is woken with this${task.status === 'in_review' || task.status === 'blocked' || task.status === 'done' ? ', and the task goes back to in progress' : ''}` : undefined }, task.assignee ? `Send to ${task.assignee}` : 'Send'),
          task.assignee ? h('button', { className: 'crew-btn', disabled: !text.trim(), onClick: () => send(true), title: 'Leaves your words on the task. Nobody is woken and the task stays where it is.' }, 'Add a note') : null,
          task.status === 'in_review' ? h('button', { className: 'crew-btn', onClick: accept, title: 'Marks the task finished and closes it here. It leaves the list of open work.' }, 'Accept as done') : null,
          task.status === 'in_review' && simple() ? h('span', { className: 'crew-sub' }, 'Not right? Write what is wrong and press Send. Add a note leaves the task as it is.') : null,
          task.running ? h('button', { className: 'crew-btn crew-danger', onClick: stop }, 'Stop the run') : null,
          h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: toTop, title: 'Back to the top of the task' }, 'Top ↑'))))
  }

  function TasksTab({ state, nav, go }) {
    const [closed, setClosed] = useState(false)
    const order = ['in_review', 'blocked', 'in_progress', 'todo', ...(closed ? ['done', 'cancelled'] : [])]
    const recent = (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    const current = nav.task && state.tasks.some(task => task.id === nav.task) ? nav.task : undefined
    // search over past work: typed here, or sent here by "find …" on the command line
    const [query, setQuery] = useState(nav.find ?? ''), [found, setFound] = useState(undefined), [searchError, setSearchError] = useState('')
    useEffect(() => { if (nav.find !== undefined) setQuery(nav.find) }, [nav.find])
    useEffect(() => {
      const wanted = query.trim()
      if (!wanted) { setFound(undefined); setSearchError(''); return undefined }
      let alive = true
      const timer = setTimeout(() => api(`search?q=${encodeURIComponent(wanted)}&limit=20`).then(reply => { if (alive) { setFound(reply.hits); setSearchError('') } }, error => { if (alive) setSearchError(String(error?.message ?? error)) }), 250)
      return () => { alive = false; clearTimeout(timer) }
    }, [query, state.company])
    const clear = () => { setQuery(''); go({ find: undefined }) }
    const searching = Boolean(query.trim())
    return h('div', { className: 'crew-body' },
      h('div', { className: 'crew-pane' },
        h('div', { className: 'crew-search' },
          h('input', { type: 'text', value: query, placeholder: 'Search past work: what was done, said or decided', 'aria-label': 'Search past work', onChange: event => setQuery(event.target.value), onKeyDown: event => { if (event.key === 'Escape') { event.stopPropagation(); clear() } } }),
          searching ? h('button', { className: 'crew-btn', onClick: clear }, 'Clear') : null),
        searching ? h('div', null,
          searchError ? h('p', { className: 'crew-error' }, searchError) : null,
          found === undefined ? h('p', { className: 'crew-empty' }, 'Searching…')
            : found.length ? [h('div', { key: 'n', className: 'crew-group' }, 'Found', h('span', { className: 'crew-count' }, found.length)),
              ...found.map(hit => h('button', { key: hit.id, className: 'crew-node crew-hit', 'aria-current': current === hit.id, onClick: () => go(hit.kind === 'goal' ? { tab: 'goals', goal: hit.id } : { tab: 'tasks', task: hit.id }) },
                h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': hit.status === 'done' ? 'done' : hit.status === 'blocked' ? 'failed' : hit.status === 'in_review' ? 'stopped' : 'idle' }), h('span', { className: 'crew-name' }, hit.id), h('span', { className: 'crew-role' }, hit.title), h('span', { className: 'crew-meta' }, hit.kind === 'goal' ? 'goal' : hit.assignee ?? 'nobody')),
                h('span', { className: 'crew-hit-where' }, `${upperFirst(hit.where)}${hit.at ? `, ${when(hit.at)}` : ''}${hit.more ? ` (and ${hit.more} more place${hit.more === 1 ? '' : 's'})` : ''}`),
                h('span', { className: 'crew-hit-text' }, hit.snippet)))]
              : h('p', { className: 'crew-empty' }, `Nothing found for ${quote(query.trim())}. Try fewer or different words.`)) : null,
        searching ? null : h('div', null,
        h('div', { className: 'crew-inline', style: { marginBottom: 12 } },
          h('button', { className: 'crew-btn', 'aria-pressed': !current, onClick: () => go({ tab: 'tasks', task: undefined }) }, 'New task'),
          h('label', { className: 'crew-check' }, h('input', { type: 'checkbox', checked: closed, onChange: event => setClosed(event.target.checked) }), 'Show finished')),
        order.map(status => {
          const tasks = state.tasks.filter(task => task.status === status).sort(recent)
          return tasks.length ? h('div', { key: status }, h('div', { className: 'crew-group' }, simple() ? STATUS_WORDS[status] ?? label(status) : label(status), h('span', { className: 'crew-count' }, tasks.length)), tasks.map(task => h(TaskRow, { key: task.id, task, selected: current, go }))) : null
        }),
        state.tasks.length ? null : h('p', { className: 'crew-empty' }, `No ${screenName('tasks').toLowerCase()} yet.`))),
      current ? h(TaskDetail, { key: current, id: current, state, go, whole: nav.whole === current })
        : h('div', { className: 'crew-scroll' }, h('h2', { className: 'crew-h2', style: { marginBottom: 10 } }, 'New task'),
          state.team.length ? h(NewTask, { state, go }) : h('p', { className: 'crew-empty' }, `Add an agent on the ${screenName('org')} page first, then give it a task here.`)))
  }

  function Ask({ approval, go }) {
    const [note, setNote] = useState('')
    const [error, run] = useAction()
    const answer = approved => run(api(`approvals/${approval.id}`, 'POST', { approved, note }))
    return h('div', { className: 'crew-card' },
      h('h3', null, `${approval.by} asks`, approval.taskId && go ? h('button', { className: 'crew-btn', style: { marginLeft: 8 }, onClick: () => go({ tab: 'tasks', task: approval.taskId }) }, approval.taskId) : null),
      h('p', { className: 'crew-quote' }, approval.text),
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-inline' },
        h(VoiceArea, { line: true, value: note, onChange: setNote, 'aria-label': 'Your answer', placeholder: 'Your answer: a choice by its number, "go with yours", or a note (optional)' }),
        h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: () => answer(true) }, 'Approve'),
        h('button', { className: 'crew-btn crew-danger', onClick: () => answer(false) }, 'Deny')))
  }

  const inboxOf = state => {
    const top = task => !task.parent || !state.tasks.some(other => other.id === task.parent)
    const asks = state.approvals.filter(approval => approval.status === 'pending')
    const review = state.tasks.filter(task => task.status === 'in_review' && (top(task) || task.ownersToCheck))
    const blocked = state.tasks.filter(task => task.status === 'blocked' && !task.withBoss)
    return {
      asks,
      review,
      blocked,
      handled: state.tasks.filter(task => task.status === 'blocked' && task.withBoss === true),
      needs: asks.length + review.length + blocked.length,
      paused: state.agents.filter(agent => agent.paused),
      failed: state.workers.filter(worker => !worker.taskId && (worker.status === 'failed' || worker.status === 'lost') && Date.parse(state.now) - Date.parse(worker.endedAt || worker.startedAt) < 86400000),
    }
  }
  function Inbox({ state, go }) {
    const box = inboxOf(state)
    const empty = !box.asks.length && !box.review.length && !box.blocked.length && !box.paused.length && !box.failed.length
    const section = (title, hint, items) => items.length ? h('div', null, h('div', { className: 'crew-group' }, title, h('span', { className: 'crew-count' }, items.length)), hint ? h('p', { className: 'crew-hint' }, hint) : null, items) : null
    return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 900 } },
      empty ? h('p', { className: 'crew-empty' }, 'Nothing needs you right now.') : null,
      section('Waiting for your answer', '', box.asks.map(approval => h(Ask, { key: approval.id, approval, go }))),
      section('Ready for you to check', 'An agent says it is finished. Read what it says, then accept it or send it back.', box.review.map(task => h(ReviewCard, { key: task.id, task, state, go }))),
      section('Stuck', 'Blocked tasks. A reply from you wakes the agent again.', box.blocked.map(task => h(ReviewCard, { key: task.id, task, state, go }))),
      box.handled.length ? h('details', { className: 'crew-card' },
        h('summary', null, `Being handled by their boss (${box.handled.length})`),
        box.handled.map(task => h(ReviewCard, { key: task.id, task, state, go }))) : null,
      section('Paused agents', '', box.paused.map(agent => h('button', { key: agent.name, className: 'crew-node', onClick: () => go({ tab: 'org', agent: agent.name }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'stopped' }), h('span', { className: 'crew-name' }, agent.name), h('span', { className: 'crew-role' }, agent.pausedWhy === 'budget' ? 'reached its budget for this month' : 'paused by you'))))),
      section('Workers that failed today', '', box.failed.map(worker => h('button', { key: worker.id, className: 'crew-node', onClick: () => go({ tab: 'runs', run: worker.id }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'failed' }), h('span', { className: 'crew-name' }, worker.name), h('span', { className: 'crew-role' }, worker.lastLine))))))
  }

  /** What one agent learned from your corrections: the rules it works by, and what is waiting for a decision. */
  const rulesBlock = (existing, state, run, refresh) => {
    if (!existing) return null
    const own = (state.rules ?? []).find(entry => entry.name.toLowerCase() === existing.name.toLowerCase())
    const sections = own?.sections ?? 0
    const waiting = own?.proposals ?? []
    return h('div', { className: 'crew-field' },
      h('span', null, 'Rules from your corrections'),
      h('p', { className: 'crew-count' }, sections
        ? `${sections} rule${sections === 1 ? '' : 's'}, ${own.chars} characters added to every run${waiting.length ? ` · ${waiting.length} waiting for you` : ''}`
        : 'none yet — correct this agent on a task and it proposes one'),
      (own?.adopted ?? []).map(rule => h('div', { key: rule.id, style: { margin: '6px 0', whiteSpace: 'pre-wrap' } }, `${rule.title && rule.title !== rule.id ? `${rule.title}: ` : ''}${rule.text}`)),
      waiting.map(proposal => h('div', { key: proposal.id, style: { border: '1px solid var(--warn)', padding: 10, marginTop: 8 } },
        h('div', { className: 'crew-count' }, `${proposal.id} · ${proposal.summary || 'a rule it suggests'}`),
        (proposal.edits ?? []).map((edit, index) => h('div', { key: index, style: { margin: '6px 0', whiteSpace: 'pre-wrap' } },
          `${edit.op} ${edit.id}${edit.title ? ` (${edit.title})` : ''}: ${edit.text ?? ''}`)),
        h('div', { className: 'crew-inline', style: { marginTop: 6 } },
          h('button', { className: 'crew-btn', onClick: () => run(api('rules/adopt', 'POST', { agent: existing.name, version: proposal.id, lesson: proposal.summary })).then(done => { if (done) refresh() }) }, 'Adopt'),
          h('button', { className: 'crew-btn crew-danger', onClick: () => run(api('rules/reject', 'POST', { agent: existing.name, version: proposal.id })).then(done => { if (done) refresh() }) }, 'Turn down')))))
  }

  function AgentPanel({ name, state, go, refresh }) {
    const blank = { name: '', role: '', reportsTo: '', cli: '', model: '', extraArgs: '', instructions: '', budgetUsd: '', priceIn: '', priceCached: '', priceOut: '', maxRunsMonth: '', noRules: false, stepUp: [] }
    if (!name && (state.clis ?? []).includes('dsh')) blank.cli = 'dsh' // a new agent can work straight away, on DSH's own default model, unless you choose otherwise
    const existing = state.agents.find(agent => agent.name === name)
    const start = () => existing ? { ...blank, ...existing, reportsTo: existing.reportsTo ?? '', cli: existing.cli ?? '', model: existing.model ?? '', role: existing.role ?? '', instructions: existing.instructions ?? '', extraArgs: (existing.extraArgs || []).join(' '), budgetUsd: existing.budgetUsd ?? '', priceIn: existing.priceIn ?? '', priceCached: existing.priceCached ?? '', priceOut: existing.priceOut ?? '', maxRunsMonth: existing.maxRunsMonth ?? '', noRules: existing.noRules === true, stepUp: (existing.stepUp ?? []).map(step => ({ cli: step.cli, model: step.model ?? '', extraArgs: (step.extraArgs ?? []).join(' ') })) } : blank
    const [form, setForm] = useState(start)
    const [note, setNote] = useState('')
    const [error, run] = useAction()
    const set = (key, value) => setForm({ ...form, [key]: value })
    const runnerList = state.runners ?? (state.clis ?? []).map(id => ({ id, label: id }))
    const clean = member => ({ name: member.name, role: member.role, reportsTo: member.reportsTo, cli: member.cli, model: member.model, extraArgs: member.extraArgs, stepUp: member.stepUp, instructions: member.instructions, budgetUsd: member.budgetUsd, priceIn: member.priceIn, priceCached: member.priceCached, priceOut: member.priceOut, maxRunsMonth: member.maxRunsMonth, noRules: member.noRules, paused: member.paused, pausedWhy: member.pausedWhy })
    const save = () => {
      const entry = { ...clean(existing ?? {}), ...form, name: form.name.trim() || existing?.name, was: existing?.name }
      // paused or not is not this form's to say: it is taken as it stands now, not as it stood when the form was opened
      const live = existing && state.team.find(member => member.name === existing.name)
      entry.paused = live?.paused; entry.pausedWhy = live?.pausedWhy
      // a step that is the same as the one before it is no step; with nothing to run on there are no steps at all
      entry.stepUp = !entry.cli ? [] : (entry.stepUp ?? []).filter((step, at, all) => { const before = at ? all[at - 1] : { cli: entry.cli, model: entry.model }; return step.cli && !(step.cli === before.cli && (step.model ?? '') === (before.model ?? '') && !(step.extraArgs ?? []).length) })
      const team = existing ? state.team.map(member => member.name === existing.name ? entry : clean(member)) : [...state.team.map(clean), entry]
      run(api('team', 'PUT', { team })).then(done => { if (done) { setNote('Saved.'); refresh(); if (!existing || existing.name !== entry.name) go({ tab: 'org', agent: entry.name }) } })
    }
    const [sure, setSure] = useState(false) // removing an agent asks first: one slip would lose its role, instructions and limits
    const remove = () => run(api('team', 'PUT', { team: state.team.filter(member => member.name !== existing.name).map(clean) })).then(done => { if (done) { refresh(); go({ tab: 'org', agent: undefined }) } })
    const field = (key, title, placeholder, type = 'text') => h('label', { className: 'crew-field' }, h('span', null, title), h('input', { type, value: form[key], placeholder, onChange: event => set(key, event.target.value) }))
    const tasks = existing ? state.tasks.filter(task => task.assignee === existing.name && task.status !== 'done' && task.status !== 'cancelled') : []
    const runs = existing ? state.workers.filter(worker => worker.member === existing.name).slice(-8).reverse() : []
    return h('div', { className: 'crew-scroll' },
      h('div', { className: 'crew-inline', style: { marginBottom: 10 } },
        h('h2', { className: 'crew-h2' }, existing ? existing.name : 'New agent'),
        existing?.paused ? h('span', { className: 'crew-chip', 'data-s': 'blocked' }, existing.pausedWhy === 'budget' ? 'paused: budget reached' : 'paused') : null,
        existing ? h('span', { className: 'crew-sub' }, `${money(existing.spendUsd)} this month${existing.budgetUsd ? ` of ${money(existing.budgetUsd)}` : ''}`) : null,
        existing ? h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: () => run(api(`agents/${encodeURIComponent(existing.name)}`, 'PATCH', { paused: !existing.paused })).then(refresh) }, existing.paused ? 'Resume' : 'Pause') : null),
      existing && existing.cli ? h('div', { className: 'crew-card' }, h('h3', null, `Give ${existing.name} a task`), h(NewTask, { key: existing.name, state, go, preset: existing.name })) : null,
      tasks.length ? h('div', null, h('div', { className: 'crew-label' }, 'Open tasks'), tasks.map(task => h(TaskRow, { key: task.id, task, go }))) : null,
      runs.length ? h('div', null, h('div', { className: 'crew-label' }, 'Recent runs'), runs.map(worker => h('button', { key: worker.id, className: 'crew-node', onClick: () => go({ tab: 'runs', run: worker.id }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': worker.status }), h('span', { className: 'crew-name' }, worker.taskId ?? worker.name), h('span', { className: 'crew-role' }, worker.lastLine),
          h('span', { className: 'crew-meta' }, `${worker.costUsd ? `${money(worker.costUsd)} · ` : worker.tokens ? `${Math.round(worker.tokens / 1000)}k tokens · ` : ''}${when(worker.startedAt)}`))))) : null,
      h('div', { className: 'crew-label' }, existing ? 'Settings' : ''),
      h('div', { className: 'crew-form' },
        field('name', existing ? 'Name (changing it keeps its tasks, costs and rules)' : 'Name', 'Reviewer'),
        field('role', simple() ? 'What is this agent for?' : 'Role', 'what this agent is for'),
        h('label', { className: 'crew-field' }, h('span', null, simple() ? 'Who does it answer to?' : 'Reports to'), h('select', { value: form.reportsTo, onChange: event => set('reportsTo', event.target.value) },
          h('option', { value: '' }, 'you'), state.team.filter(member => member.name !== existing?.name).map(member => h('option', { key: member.name, value: member.name }, member.name)))),
        h('label', { className: 'crew-field' }, h('span', null, simple() ? 'Which tool should it use?' : 'Runs on'), h('select', { value: form.cli, onChange: event => set('cli', event.target.value) },
          h('option', { value: '' }, 'nothing — a person fills this place; tasks will NOT start by themselves'), (state.runners ?? (state.clis ?? []).map(id => ({ id, label: id }))).map(runner => h('option', { key: runner.id, value: runner.id, title: runner.note ?? '' }, runner.id === 'dsh' ? 'dsh (DSH itself, on any of its models)' : runner.label)))),
        form.cli === 'dsh' && state.dsh?.models?.length
          ? h('label', { className: 'crew-field' }, h('span', null, simple() ? 'Which model? (optional)' : 'Model'), h('select', { value: form.model, onChange: event => set('model', event.target.value) },
            h('option', { value: '' }, `your DSH default${state.dsh.fallback ? ` (${state.dsh.models.find(entry => entry.value === state.dsh.fallback)?.label ?? state.dsh.fallback})` : ''}`),
            form.model && !state.dsh.models.some(entry => entry.value === form.model) ? h('option', { value: form.model }, form.model) : null,
            state.dsh.models.map(entry => h('option', { key: entry.value, value: entry.value }, entry.label))))
          : field('model', simple() ? 'Which model? (optional)' : 'Model', simple() ? 'leave empty to use the tool\'s usual model' : form.cli === 'dsh' ? 'provider:model as DSH knows it — empty for your DSH default' : 'leave empty for the CLI\'s own default'),
        (state.modelBook?.uses ?? []).some(use => use.order.length) ? h('label', { className: 'crew-field' }, h('span', null, 'Or pick from your ranking (see Models)'),
          h('select', { value: '', onChange: event => { const at = event.target.value.indexOf('|'); if (at > 0) setForm({ ...form, cli: event.target.value.slice(0, at), model: event.target.value.slice(at + 1) }) } },
            h('option', { value: '' }, 'choose a use and a model…'),
            state.modelBook.uses.filter(use => use.order.length).map(use => h('optgroup', { key: use.name, label: use.name }, use.order.map((key, at) => { const entry = state.modelBook.models.find(model => modelKey(model) === key); return entry ? h('option', { key, value: key }, `${at + 1}. ${modelName(entry)}${bookLine(entry) ? ` — ${bookLine(entry)}` : ''}`) : null }))))) : null,
        bookLine(bookEntry(state, form.cli, form.model)) ? h('p', { className: 'crew-sub' }, `Your figures for this model: ${bookLine(bookEntry(state, form.cli, form.model))}.`) : null,
        // what to try next when the first choice was not enough; empty unless the owner fills it in
        form.cli ? h('div', { className: 'crew-field' }, h('span', null, 'If it gets stuck, step up to (optional)'),
          form.stepUp.map((step, index) => { const change = patch => set('stepUp', form.stepUp.map((entry, at) => at === index ? { ...entry, ...patch } : entry)); return h('div', { key: index, className: 'crew-inline', style: { margin: '2px 0' } },
            h('span', { className: 'crew-sub' }, `${index + 1}.`),
            h('select', { value: step.cli, 'aria-label': `Step ${index + 1} runs on`, onChange: event => change({ cli: event.target.value }) }, runnerList.map(runner => h('option', { key: runner.id, value: runner.id }, runner.id === 'dsh' ? 'dsh' : runner.label))),
            step.cli === 'dsh' && state.dsh?.models?.length
              ? h('select', { value: step.model, 'aria-label': `Step ${index + 1} model`, onChange: event => change({ model: event.target.value }) }, h('option', { value: '' }, 'your DSH default'),
                step.model && !state.dsh.models.some(entry => entry.value === step.model) ? h('option', { value: step.model }, step.model) : null,
                state.dsh.models.map(entry => h('option', { key: entry.value, value: entry.value }, entry.label)))
              : h('input', { value: step.model, 'aria-label': `Step ${index + 1} model`, placeholder: 'model (empty for its default)', onChange: event => change({ model: event.target.value }) }),
            h('input', { value: step.extraArgs, 'aria-label': `Step ${index + 1} extra flags`, placeholder: 'extra flags', onChange: event => change({ extraArgs: event.target.value }) }),
            h('button', { className: 'crew-link', onClick: () => set('stepUp', form.stepUp.filter((_entry, at) => at !== index)) }, 'remove')) }),
          form.stepUp.length < 5 ? h('button', { className: 'crew-link', onClick: () => set('stepUp', [...form.stepUp, { cli: form.cli, model: '', extraArgs: '' }]) }, form.stepUp.length ? 'Add another step' : 'Add a step') : null,
          (() => { // by your own scores, a step up should be a step up
            const chain = [{ cli: form.cli, model: form.model }, ...form.stepUp].map(step => bookEntry(state, step.cli, step.model)?.score)
            const flat = chain.findIndex((score, at) => at > 0 && score !== undefined && chain[at - 1] !== undefined && score <= chain[at - 1])
            return flat > 0 ? h('p', { className: 'crew-hint' }, `By your own scores on the Models page, step ${flat} (${chain[flat]}) is no stronger than what comes before it (${chain[flat - 1]}).`) : null
          })(),
          h('p', { className: 'crew-sub' }, form.stepUp.length ? 'A task starts on "Runs on" above. It moves one step up, for that task only, when its run fails or when its work is sent back. A task marked hard starts on the last step. A step that is the same as the one before it is left out when you save.' : 'For example a small cheap model above, and a stronger one here. The stronger one is then used only for the tasks that need it.')) : null,
        form.cli && sameAsBoss({ reportsTo: form.reportsTo, cli: form.cli, model: form.model }, state.team) ? h('p', { className: 'crew-hint' }, `This is the same model ${form.reportsTo} runs on, and ${form.reportsTo} checks this agent's work. A different model here, or there, catches more mistakes.`) : null,
        h('div', { className: 'crew-field' }, h('span', null, 'Standing instructions'), h(VoiceArea, { value: form.instructions, onChange: value => set('instructions', value), 'aria-label': 'Standing instructions', placeholder: 'How this agent should work, every time' })),
        h(Fold, { title: 'More settings: flags, rules, prices, budget' },
        field('extraArgs', simple() ? 'Extra options for the tool' : 'Extra flags for the CLI', simple() ? 'leave empty unless the tool\'s own instructions tell you to add something' : 'for example permission flags'),
        rulesBlock(existing, state, run, refresh),
        h('label', { className: 'crew-inline' }, h('input', { type: 'checkbox', checked: !form.noRules, onChange: event => set('noRules', !event.target.checked) }), h('span', null, 'Ask this agent to suggest a rule when I correct it')),
        form.cli === 'dsh' || form.cli === 'codex' ? h('div', { className: 'crew-field' }, h('span', null, 'Token price in $ per million tokens (empty = free)'),
          h('div', { className: 'crew-inline' }, [['priceIn', 'input'], ['priceCached', 'cached input'], ['priceOut', 'output']].map(([key, label]) =>
            h('input', { key, type: 'number', min: 0, step: 'any', style: { width: 130 }, value: form[key], placeholder: label, 'aria-label': `Price per million ${label} tokens`, onChange: event => set(key, event.target.value) })))) : null,
        field('budgetUsd', 'Monthly budget in $ (empty for none)', '', 'number'),
        field('maxRunsMonth', 'Most runs in a month (empty for none). Use this for tools that report no cost.', '', 'number')),
        error ? h('p', { className: 'crew-error' }, error) : null,
        h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !existing && !form.name.trim(), onClick: save }, existing ? 'Save' : 'Add agent'),
          !existing ? null : sure ? h('span', { className: 'crew-inline' }, h('span', { className: 'crew-now-ask' }, `Remove ${existing.name}? Its role, instructions and limits are lost.`),
            h('button', { className: 'crew-btn crew-danger', onClick: () => { setSure(false); remove() } }, 'Yes, remove'), h('button', { className: 'crew-btn', onClick: () => setSure(false) }, 'Keep'))
            : h('button', { className: 'crew-btn crew-danger', onClick: () => setSure(true) }, 'Remove agent'), h('span', { className: 'crew-count' }, note))))
  }

  /** True when an agent runs on exactly what its boss runs on: the boss then checks work with the same blind spots that made it. */
  const sameAsBoss = (agent, team) => {
    const boss = team.find(entry => entry.name.toLowerCase() === String(agent.reportsTo ?? '').toLowerCase())
    return Boolean(boss?.cli && agent.cli && boss.cli === agent.cli && String(boss.model ?? '').toLowerCase() === String(agent.model ?? '').toLowerCase())
  }
  function OrgTab({ state, nav, go, refresh }) {
    const alike = state.agents.filter(agent => sameAsBoss(agent, state.agents))
    const known = name => state.agents.some(agent => agent.name.toLowerCase() === String(name ?? '').toLowerCase())
    const under = boss => state.agents.filter(agent => boss ? agent.reportsTo?.toLowerCase() === boss.toLowerCase() : !known(agent.reportsTo))
    const box = agent => h('li', { key: agent.name },
      h('button', { className: 'crew-node', 'aria-current': nav.agent === agent.name, onClick: () => go({ tab: 'org', agent: agent.name }) },
        h('span', { className: 'crew-line' },
          h('span', { className: 'crew-dot', 'data-s': agent.paused ? 'stopped' : agent.running.length ? 'running' : 'idle' }),
          h('span', { className: 'crew-name' }, agent.name), h('span', { className: 'crew-role' }, [agent.role, agent.cli, agent.model].filter(Boolean).join(' · ')),
          sameAsBoss(agent, state.agents) ? h('span', { className: 'crew-chip', title: `${agent.name} runs on the same model as ${agent.reportsTo}, who checks its work. A different model on one of the two catches more mistakes.` }, 'same model as its boss') : null,
          h('span', { className: 'crew-meta' }, agent.paused ? 'paused' : agent.running.length ? `on ${agent.running[0].taskId ?? 'a job'}` : !agent.cli ? 'will not start by itself' : agent.openTasks ? `${agent.openTasks} open` : 'idle')),
        agent.running.length && agent.running[0].lastLine ? h('span', { className: 'crew-doing' }, agent.running[0].lastLine) : null,
        agent.running.length ? pulseOf(agent.running[0], state.now) : null),
      under(agent.name).length ? h('ul', { className: 'crew-kids' }, under(agent.name).map(box)) : null)
    const current = nav.agent === '+' || known(nav.agent) ? nav.agent : undefined
    return h('div', { className: 'crew-body' },
      h('div', { className: 'crew-pane' },
        h('div', { className: 'crew-inline', style: { marginBottom: 12 } }, h('button', { className: 'crew-btn', 'aria-pressed': current === '+', onClick: () => go({ tab: 'org', agent: '+' }) }, 'Add agent')),
        h('div', { className: 'crew-node', style: { cursor: 'default' } }, h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'done' }), h('span', { className: 'crew-name' }, 'You'), h('span', { className: 'crew-role' }, 'owner · and your DSH lead sessions'))),
        h('ul', { className: 'crew-kids' }, under(undefined).map(box)),
        alike.length ? h('p', { className: 'crew-hint' }, `${alike.length === 1 ? `${alike[0].name} runs` : `${alike.length} agents run`} on the same model as the boss who checks ${alike.length === 1 ? 'its' : 'their'} work. A model checking its own kind of work tends to miss the same mistakes it made. Where you can, give a boss and its reports different models.`) : null,
        state.agents.length ? null : h('p', { className: 'crew-empty' }, simple() ? 'No agents yet. Add one: give it a name, say what it is for, who it answers to, and which tool it should use.' : 'No agents yet. Add one: give it a name, a role, who it reports to, and which CLI it runs on.')),
      current ? h(AgentPanel, { key: current, name: current === '+' ? undefined : current, state, go, refresh })
        : h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, 'Pick an agent to see its work, give it a task, or change it.')))
  }

  // how many agents are at work in a collective right now: the open one from its own runs, the others as the server counts them
  const workingIn = (state, entry) => entry.id === state.company ? (state.workers ?? []).filter(worker => worker.status === 'running').length : entry.working ?? 0
  // Agents in the order of the chain of command, for any list to pick one from: the top first, then each agent
  // followed by the agents under it, set in a step for every level down. Agents left out of `list` are skipped but
  // their people keep their place. An agent whose boss is not on the team counts as being at the top.
  const inRank = (list, team = list) => {
    const lower = name => String(name ?? '').toLowerCase(), names = new Set(team.map(member => lower(member.name))), wanted = new Set(list.map(member => lower(member.name)))
    const under = boss => team.filter(member => boss === undefined ? !member.reportsTo || !names.has(lower(member.reportsTo)) || lower(member.reportsTo) === lower(member.name) : lower(member.reportsTo) === lower(boss) && lower(member.name) !== lower(boss))
    const out = [], seen = new Set()
    const walk = (boss, depth) => { for (const member of under(boss)) { if (seen.has(lower(member.name))) continue; seen.add(lower(member.name)); if (wanted.has(lower(member.name))) out.push({ member: list.find(one => lower(one.name) === lower(member.name)), depth }); walk(member.name, depth + 1) } }
    walk(undefined, 0)
    for (const member of list) if (!seen.has(lower(member.name))) out.push({ member, depth: 0 }) // caught in a circle of bosses: still listed
    return out
  }
  const rankMark = depth => depth ? `${'\u00a0\u00a0\u00a0'.repeat(depth - 1)}└ ` : ''
  const collectiveLabel = (state, entry) => {
    const needs = entry.id === state.company ? inboxOf(state).needs : entry.needs
    const working = workingIn(state, entry)
    return `${entry.name}${needs > 0 ? ` — ${needs} ${needs === 1 ? 'needs' : 'need'} you` : ''}${working > 0 ? ` · ${working} working` : ''}`
  }

  function CompanyPicker({ state, change }) {
    const [adding, setAdding] = useState(false), [name, setName] = useState(''), [sure, setSure] = useState(false)
    const [error, run] = useAction()
    const add = () => run(api('companies', 'POST', { name })).then(made => { if (made) { setAdding(false); setName(''); change(made.id) } })
    if (adding) return h('span', { className: 'crew-inline' },
      h('input', { type: 'text', value: name, placeholder: 'Collective name', autoFocus: true, onChange: event => setName(event.target.value), onKeyDown: event => { if (event.key === 'Enter') add(); if (event.key === 'Escape') setAdding(false) } }),
      h('button', { className: 'crew-btn', disabled: !name.trim(), onClick: add }, 'Create'), h('button', { className: 'crew-btn', onClick: () => setAdding(false) }, 'Cancel'),
      error ? h('span', { className: 'crew-error' }, error) : null)
    const here = state.companies.find(entry => entry.id === state.company)
    const remove = () => run(api(`companies/${state.company}`, 'DELETE')).then(done => { setSure(false); if (done) change('main') })
    return h('span', { className: 'crew-inline' },
      h('select', { value: state.company, 'aria-label': 'Collective', onChange: event => { setSure(false); event.target.value === '+' ? setAdding(true) : change(event.target.value) } },
        state.companies.map(entry => h('option', { key: entry.id, value: entry.id }, collectiveLabel(state, entry))), h('option', { value: '+' }, 'New collective…')),
      state.company === 'main' ? null : sure
        ? h('span', { className: 'crew-inline' }, h('span', { className: 'crew-sub' }, `Delete "${here?.name}" with its agents, tasks and goals?`),
          h('button', { className: 'crew-btn crew-danger', onClick: remove }, 'Yes, delete'), h('button', { className: 'crew-btn', onClick: () => setSure(false) }, 'Keep'))
        : h('button', { className: 'crew-btn', title: 'Delete this collective', onClick: () => setSure(true) }, 'Delete collective'),
      error ? h('span', { className: 'crew-error' }, error) : null)
  }

  function GoalPanel({ id, state, go, refresh }) {
    const goal = state.goals.find(entry => entry.id === id)
    const [form, setForm] = useState(() => goal ? { title: goal.title, description: goal.description ?? '', parent: goal.parent ?? '', status: goal.status } : { title: '', description: '', parent: '', status: 'active' })
    const [project, setProject] = useState({ name: '', cwd: '', isolate: false })
    const [note, setNote] = useState('')
    const [error, run] = useAction()
    const set = (key, value) => setForm({ ...form, [key]: value })
    const save = () => run(api(goal ? `goals/${goal.id}` : 'goals', 'POST', form)).then(saved => { if (saved) { setNote('Saved.'); refresh(); if (!goal) go({ tab: 'goals', goal: saved.id }) } })
    const addProject = () => run(api('projects', 'POST', { ...project, goal: goal.id })).then(saved => { if (saved) { setProject({ name: '', cwd: '', isolate: false }); refresh() } })
    const projects = goal ? state.projects.filter(entry => entry.goal === goal.id && !entry.archived) : []
    const tasks = goal ? state.tasks.filter(task => task.goal === goal.id || projects.some(entry => entry.id === task.project)) : []
    return h('div', { className: 'crew-scroll' },
      h('div', { className: 'crew-inline', style: { marginBottom: 10 } }, h('h2', { className: 'crew-h2' }, goal ? `${goal.id}  ${goal.title}` : 'New goal'),
        goal ? h('span', { className: 'crew-chip', 'data-s': goal.status === 'done' ? 'done' : goal.status === 'dropped' ? 'blocked' : 'in_progress' }, goal.status) : null,
        goal ? h('span', { className: 'crew-sub' }, `${goal.done} of ${goal.tasks} tasks done`) : null),
      h('div', { className: 'crew-form' },
        h('label', { className: 'crew-field' }, h('span', null, 'Goal'), h('input', { type: 'text', value: form.title, placeholder: 'What you want to achieve', onChange: event => set('title', event.target.value) })),
        h('label', { className: 'crew-field' }, h('span', null, 'What success looks like'), h('textarea', { value: form.description, onChange: event => set('description', event.target.value) })),
        h('label', { className: 'crew-field' }, h('span', null, 'Part of'), h('select', { value: form.parent, onChange: event => set('parent', event.target.value) },
          h('option', { value: '' }, 'nothing — a top goal'), state.goals.filter(entry => entry.id !== id).map(entry => h('option', { key: entry.id, value: entry.id }, `${entry.id} ${entry.title}`)))),
        goal ? h('label', { className: 'crew-field' }, h('span', null, 'Status'), h('select', { value: form.status, onChange: event => set('status', event.target.value) }, ['active', 'done', 'dropped'].map(status => h('option', { key: status, value: status }, status)))) : null,
        error ? h('p', { className: 'crew-error' }, error) : null,
        h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !form.title.trim(), onClick: save }, goal ? 'Save' : 'Add goal'), h('span', { className: 'crew-count' }, note))),
      goal ? h('div', null,
        h('div', { className: 'crew-label' }, 'Projects'),
        projects.map(entry => h('div', { key: entry.id, className: 'crew-node', style: { cursor: 'default' } }, h('span', { className: 'crew-line' }, h('span', { className: 'crew-name' }, entry.id), h('span', { className: 'crew-role' }, `${entry.name}${entry.cwd ? `  ·  ${entry.cwd}` : ''}${entry.isolate ? '  ·  each task in its own copy' : ''}`),
          entry.cwd ? h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, title: 'Each task works in its own copy of the folder (a git branch), so agents working at the same time cannot overwrite each other. Finished work is merged back. The folder must be a git repository.', onClick: () => run(api(`projects/${entry.id}`, 'POST', { isolate: !entry.isolate })).then(refresh) }, entry.isolate ? 'Share one folder' : 'Own copy per task') : null,
          h('button', { className: 'crew-btn', style: entry.cwd ? undefined : { marginLeft: 'auto' }, onClick: () => run(api(`projects/${entry.id}`, 'POST', { archived: true })).then(refresh) }, 'Archive')))),
        h('div', { className: 'crew-inline', style: { margin: '6px 0 4px' } },
          h('input', { type: 'text', value: project.name, placeholder: 'New project name', onChange: event => setProject({ ...project, name: event.target.value }) }),
          h('input', { type: 'text', style: { flex: '1 1 260px' }, value: project.cwd, placeholder: 'Folder the agents work in (optional)', onChange: event => setProject({ ...project, cwd: event.target.value }) }),
          h('label', { className: 'crew-inline', title: 'Each task works in its own copy of the folder (a git branch), so agents working at the same time cannot overwrite each other. The folder must be a git repository.' }, h('input', { type: 'checkbox', checked: project.isolate, onChange: event => setProject({ ...project, isolate: event.target.checked }) }), h('span', { className: 'crew-sub' }, 'own copy per task')),
          h('button', { className: 'crew-btn', disabled: !project.name.trim(), onClick: addProject }, 'Add project')),
        h('div', { className: 'crew-label' }, 'Tasks for this goal'),
        tasks.length ? tasks.map(task => h(TaskRow, { key: task.id, task, go })) : h('p', { className: 'crew-muted' }, 'None yet.'),
        state.team.length ? h('div', { className: 'crew-card', style: { marginTop: 12 } }, h('h3', null, 'New task for this goal'), h(NewTask, { key: goal.id, state, go, presetFor: goal.id })) : null) : null)
  }

  function GoalsTab({ state, nav, go, refresh }) {
    const under = parent => state.goals.filter(goal => parent ? goal.parent === parent : !goal.parent || !state.goals.some(other => other.id === goal.parent))
    const box = goal => h('li', { key: goal.id },
      h('button', { className: 'crew-node', 'aria-current': nav.goal === goal.id, onClick: () => go({ tab: 'goals', goal: goal.id }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': goal.status === 'done' ? 'done' : goal.status === 'dropped' ? 'failed' : goal.open ? 'running' : 'idle' }),
          h('span', { className: 'crew-name' }, goal.id), h('span', { className: 'crew-role' }, goal.title), h('span', { className: 'crew-meta' }, goal.tasks ? `${goal.done}/${goal.tasks} done` : goal.status))),
      under(goal.id).length ? h('ul', { className: 'crew-kids' }, under(goal.id).map(box)) : null)
    const current = nav.goal === '+' || state.goals.some(goal => goal.id === nav.goal) ? nav.goal : undefined
    return h('div', { className: 'crew-body' },
      h('div', { className: 'crew-pane' },
        h('div', { className: 'crew-inline', style: { marginBottom: 12 } }, h('button', { className: 'crew-btn', 'aria-pressed': current === '+', onClick: () => go({ tab: 'goals', goal: '+' }) }, 'New goal')),
        h('ul', { className: 'crew-kids', style: { marginLeft: 0, paddingLeft: 0, borderLeft: 0 } }, under(undefined).map(box)),
        state.goals.length ? null : h('p', { className: 'crew-empty' }, 'No goals yet. A goal says what you are trying to achieve. Tasks and projects linked to it tell the agents why their work matters.')),
      current ? h(GoalPanel, { key: current, id: current === '+' ? undefined : current, state, go, refresh })
        : h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, state.goals.length ? 'Pick a goal to see its projects and tasks.' : '')))
  }

  function RoutinesTab({ state, go, refresh }) {
    const blank = { title: '', description: '', assignee: '', how: 'every', minutes: 60, dailyAt: '09:00' }
    const [form, setForm] = useState(blank)
    const [error, run] = useAction()
    const set = (key, value) => setForm({ ...form, [key]: value })
    const add = () => run(api('routines', 'POST', { title: form.title, description: form.description, assignee: form.assignee || undefined,
      ...(form.how === 'daily' ? { dailyAt: form.dailyAt } : { minutes: Number(form.minutes) }) })).then(saved => { if (saved) { setForm(blank); refresh() } })
    const often = routine => routine.every.dailyAt ? `every day at ${routine.every.dailyAt}` : routine.every.minutes % 60 === 0 ? `every ${routine.every.minutes / 60} h` : `every ${routine.every.minutes} min`
    return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 900 } },
      h('p', { className: 'crew-hint' }, 'A routine gives the same task to an agent again and again on a schedule. A round is skipped while the task from the last round is still being worked on.'),
      state.routines.map(routine => h('div', { key: routine.id, className: 'crew-card' },
        h('div', { className: 'crew-inline' }, h('h3', { style: { margin: 0 } }, `${routine.id}  ${routine.title}`), h('span', { className: 'crew-chip', 'data-s': routine.enabled ? 'in_progress' : '' }, routine.enabled ? 'on' : 'off'),
          h('span', { className: 'crew-sub' }, `${routine.assignee ?? 'nobody'} · ${often(routine)}${routine.enabled && routine.nextAt ? ` · next ${when(routine.nextAt)}` : ''}`)),
        routine.description ? h('p', { className: 'crew-quote' }, routine.description) : null,
        routine.skipped ? h('p', { className: 'crew-muted' }, `Last round skipped: ${routine.skipped}`) : null,
        h('div', { className: 'crew-inline', style: { marginTop: 6 } },
          h('button', { className: 'crew-btn', onClick: () => run(api(`routines/${routine.id}/run`, 'POST', {})).then(made => { refresh(); if (made?.task) go({ tab: 'tasks', task: made.task }) }) }, 'Run now'),
          h('button', { className: 'crew-btn', onClick: () => run(api(`routines/${routine.id}`, 'POST', { enabled: !routine.enabled })).then(refresh) }, routine.enabled ? 'Turn off' : 'Turn on'),
          routine.lastTask ? h('button', { className: 'crew-btn', onClick: () => go({ tab: 'tasks', task: routine.lastTask }) }, `Last: ${routine.lastTask}`) : null,
          h('button', { className: 'crew-btn crew-danger', onClick: () => run(api(`routines/${routine.id}`, 'DELETE')).then(refresh) }, 'Delete')))),
      h('div', { className: 'crew-card' }, h('h3', null, 'New routine'),
        h('div', { className: 'crew-form' },
          h('label', { className: 'crew-field' }, h('span', null, 'Title'), h('input', { type: 'text', value: form.title, placeholder: 'What to do each time', onChange: event => set('title', event.target.value) })),
          h('label', { className: 'crew-field' }, h('span', null, 'Details'), h('textarea', { value: form.description, onChange: event => set('description', event.target.value) })),
          h('label', { className: 'crew-field' }, h('span', null, 'Give it to'), h('select', { value: form.assignee, onChange: event => set('assignee', event.target.value) }, h('option', { value: '' }, 'nobody yet'), inRank(state.team).map(({ member, depth }) => h('option', { key: member.name, value: member.name }, `${rankMark(depth)}${member.name}`)))),
          h('div', { className: 'crew-inline', style: { marginBottom: 10 } },
            h('select', { value: form.how, onChange: event => set('how', event.target.value), 'aria-label': 'How often' }, h('option', { value: 'every' }, 'Every … minutes'), h('option', { value: 'daily' }, 'Every day at')),
            form.how === 'daily' ? h('input', { type: 'text', value: form.dailyAt, style: { width: 90 }, 'aria-label': 'Time of day', onChange: event => set('dailyAt', event.target.value) })
              : h('input', { type: 'number', min: 1, value: form.minutes, style: { width: 90 }, 'aria-label': 'Minutes', onChange: event => set('minutes', event.target.value) })),
          error ? h('p', { className: 'crew-error' }, error) : null,
          h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !form.title.trim(), onClick: add }, 'Add routine'))))
  }

  const BUILDER_EXAMPLES = [
    ['Reverse Works', 'A collective called Reverse Works that reverse-engineers software and rebuilds it. A Manager who reports to me runs the collective: routes work to the right specialist, tracks progress, and reports to me in plain non-coder language. Under the Manager: a Dissector who takes the software apart and writes up how it works; an Auditor who does the heavy source audit and the work after decompiling, starting only once the dissection is done; a Rebuilder who rebuilds the software in the language I choose, following the findings; and two Testers who test the rebuilt program thoroughly, each on a different model. Goals: the top goal is to reverse-engineer and rebuild software; under it, dissect the software, rebuild it in the chosen language, and test the rebuilt program until it passes. A routine every morning at 08:00 for the Manager to give me a status update. Ask me what each agent should run on, because I want different agents on different tools and models.'],
    ['Small software team', 'A small software team for one code project. A lead who reports to me and breaks work into tasks, a builder who writes the code, and a reviewer who checks it before it comes back to me. The goal is to ship working features without breaking what is there.'],
    ['Research desk', 'A research desk. A lead who reports to me and decides what to look into, two researchers who each dig into a topic and bring back sources, and an editor who turns it into a short, clear briefing. A weekly routine to produce a briefing.'],
  ]

  function PlanCard({ plan, created, busy, refresh, change }) {
    const [startTasks, setStartTasks] = useState(false)
    const [error, run] = useAction()
    const list = (title, items, line) => items?.length ? h('div', null, h('div', { className: 'crew-label' }, title), items.map((item, index) => h('div', { key: index, className: 'crew-sub', style: { margin: '2px 0' } }, line(item)))) : null
    const under = boss => (plan.agents ?? []).filter(agent => (agent.reportsTo || '') === boss)
    const tree = (agent, depth) => [h('div', { key: agent.name, style: { margin: '2px 0', paddingLeft: depth * 18 } }, h('span', { className: 'crew-name' }, agent.name), h('span', { className: 'crew-role' }, `  ${[agent.role, agent.runsOn || 'dsh', agent.model || (agent.runsOn && agent.runsOn !== 'dsh' ? '' : 'DSH default')].filter(Boolean).join(' · ')}`)),
      ...(depth < 8 ? under(agent.name).flatMap(report => tree(report, depth + 1)) : [])]
    const tops = (plan.agents ?? []).filter(agent => !agent.reportsTo || !(plan.agents ?? []).some(other => other.name === agent.reportsTo))
    return h('div', { className: 'crew-card' },
      h('h3', null, `Plan: ${plan.name || 'unnamed collective'}`),
      h('div', { className: 'crew-label' }, 'Agents'), tops.flatMap(agent => tree(agent, 0)),
      list('Goals', plan.goals, goal => `${goal.title}${goal.parent ? `  (part of ${goal.parent})` : ''}`),
      list('Projects', plan.projects, project => `${project.name}${project.goal ? `  for ${project.goal}` : ''}${project.folder ? `  in ${project.folder}` : ''}`),
      list('Routines (created switched off)', plan.routines, routine => `${routine.title} — ${routine.assignee || 'nobody'}, ${routine.dailyAt ? `every day at ${routine.dailyAt}` : `every ${routine.minutes || 1440} min`}`),
      list('First tasks', plan.firstTasks, task => `${task.title} — ${task.assignee || 'nobody'}`),
      error ? h('p', { className: 'crew-error' }, error) : null,
      created ? h('div', { className: 'crew-inline', style: { marginTop: 8 } }, h('span', { className: 'crew-sub' }, `Created as "${created.name}".`), h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: () => change(created.id) }, 'Open it'))
        : h('div', { className: 'crew-inline', style: { marginTop: 8 } },
          h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: busy, onClick: () => run(api('builder/create', 'POST', { startTasks })).then(refresh) }, 'Create this collective'),
          plan.firstTasks?.length ? h('label', { className: 'crew-inline crew-sub' }, h('input', { type: 'checkbox', checked: startTasks, onChange: event => setStartTasks(event.target.checked) }), 'also give out the first tasks now (the agents start working)') : null))
  }

  /** What each rank runs on: the owner's choice, used for every collective the builder makes. */
  const RANK_TEXT = { commander: ['Commander', 'the top agent'], captain: ['Captains', 'heads over several departments'], sergeant: ['Sergeants', 'department leads'], specialist: ['Specialists', 'do the hands-on work'], private: ['Privates', 'helpers under a specialist'] }
  function RankTable({ state, refresh }) {
    const [error, run] = useAction()
    const ranks = state.ranks ?? {}
    const models = state.dsh?.models ?? []
    const runners = state.runners ?? (state.clis ?? []).map(id => ({ id, label: id }))
    const save = (rank, change) => {
      const next = { ...ranks, [rank]: { ...(ranks[rank] ?? {}), ...change } }
      if ('cli' in change) next[rank].model = ''
      run(api('ranks', 'PUT', { ranks: next })).then(refresh)
    }
    return h('div', { className: 'crew-card' },
      h('h3', null, 'What each rank runs on'),
      h('p', { className: 'crew-hint', style: { marginTop: 0 } }, 'Your choice, used for every agent of that rank when a collective is created. For example: a local model for the lower ranks, something stronger for sergeants and captains, and your best model for the commander. A rank left on "as the plan says" keeps the plan\'s choice, normally your DSH default. Where you can, give neighbouring ranks different models: a boss then checks its reports\' work with a second pair of eyes.'),
      (state.rankNames ?? Object.keys(RANK_TEXT)).map(rank => {
        const chosen = ranks[rank] ?? {}
        return h('div', { key: rank, className: 'crew-inline', style: { margin: '6px 0', flexWrap: 'nowrap' } },
          h('span', { style: { width: 280, flex: 'none' } }, h('span', { className: 'crew-name' }, RANK_TEXT[rank]?.[0] ?? rank), h('span', { className: 'crew-role' }, `  ${RANK_TEXT[rank]?.[1] ?? ''}`)),
          h('select', { value: chosen.cli ?? '', 'aria-label': `${rank} runs on`, onChange: event => save(rank, { cli: event.target.value }) },
            h('option', { value: '' }, 'as the plan says'), runners.map(runner => h('option', { key: runner.id, value: runner.id }, runner.id === 'dsh' ? 'dsh (a DSH model)' : runner.label))),
          !chosen.cli ? null : chosen.cli === 'dsh'
            ? h('select', { value: chosen.model ?? '', style: { maxWidth: 260 }, 'aria-label': `${rank} model`, onChange: event => save(rank, { model: event.target.value }) },
              h('option', { value: '' }, 'your DSH default'), models.map(entry => h('option', { key: entry.value, value: entry.value }, entry.label)))
            : h('input', { key: chosen.cli, defaultValue: chosen.model ?? '', placeholder: 'model (empty = its default)', 'aria-label': `${rank} model`, style: { width: 220 }, onBlur: event => { if (event.target.value.trim() !== (chosen.model ?? '')) save(rank, { model: event.target.value.trim() }) } }))
      }),
      error ? h('p', { className: 'crew-error' }, error) : null)
  }

  // ---- your models: what you have, what you know about each, and how you rank them for each kind of work
  const modelKey = entry => `${entry.cli}|${entry.model ?? ''}`
  const modelName = entry => entry.model ? `${entry.cli} · ${entry.model}` : `${entry.cli} (its default model)`
  /** What the owner wrote down about what an agent or a step runs on, if anything. */
  const bookEntry = (state, cli, model) => cli ? (state.modelBook?.models ?? []).find(entry => entry.cli === cli && (entry.model ?? '') === (model ?? '')) : undefined
  const bookLine = entry => entry ? [entry.score !== undefined ? `score ${entry.score}` : '', entry.priceIn !== undefined || entry.priceOut !== undefined ? `$${entry.priceIn ?? '?'} in / $${entry.priceOut ?? '?'} out` : ''].filter(Boolean).join(' · ') : ''
  function ModelsTab({ state, refresh, go }) {
    const [guide, setGuide] = useState(false)
    // While editing, a row is known by a number of its own, not by its name: a name being typed can pass through
    // another row's name, and the two must not run together. Names are only put back when saving.
    const next = useRef(0), newId = () => `m${++next.current}`
    const [book, setBook] = useState(() => {
      const models = (state.modelBook?.models ?? []).map(entry => ({ ...entry, id: newId() }))
      const idOf = key => models.find(entry => modelKey(entry) === key)?.id
      return { models, uses: (state.modelBook?.uses ?? []).map(use => ({ name: use.name, order: use.order.map(idOf).filter(Boolean) })) }
    })
    const [dirty, setDirty] = useState(false), [note, setNote] = useState('')
    const [error, run] = useAction()
    const runners = state.runners ?? (state.clis ?? []).map(id => ({ id, label: id }))
    const change = next => { setBook(next); setDirty(true); setNote('') }
    const setModel = (index, patch) => change({ ...book, models: book.models.map((entry, at) => at === index ? { ...entry, ...patch } : entry) })
    const dropModel = index => { const gone = book.models[index].id; change({ models: book.models.filter((_entry, at) => at !== index), uses: book.uses.map(use => ({ ...use, order: use.order.filter(id => id !== gone) })) }) }
    const setUse = (index, patch) => change({ ...book, uses: book.uses.map((use, at) => at === index ? { ...use, ...patch } : use) })
    const move = (index, at, by) => { const order = [...book.uses[index].order]; const to = at + by; if (to < 0 || to >= order.length) return; [order[at], order[to]] = [order[to], order[at]]; setUse(index, { order }) }
    // every model this collective's agents already run on or may step up to, that is not in the list yet
    const inUse = () => {
      const have = new Set(book.models.map(modelKey)), found = []
      for (const agent of state.team) for (const entry of [agent, ...(agent.stepUp ?? [])]) {
        if (!entry.cli) continue
        const item = { cli: entry.cli, model: entry.model ?? '' }
        if (!have.has(modelKey(item))) { have.add(modelKey(item)); found.push(item) }
      }
      return found
    }
    // two rows for one and the same model: say so, and do not save until one is changed or removed
    const twice = book.models.map(modelKey).filter((key, at, all) => all.indexOf(key) !== at)
    const save = () => run(api('models', 'PUT', { models: book.models.map(({ id: _id, ...entry }) => entry), uses: book.uses.map(use => ({ name: use.name, order: use.order.map(id => book.models.find(entry => entry.id === id)).filter(Boolean).map(modelKey) })) })).then(done => { if (done) { setDirty(false); setNote('Saved.'); refresh() } })
    const number = (index, key, label, width = 76) => h('input', { type: 'number', min: 0, step: 'any', value: book.models[index][key] ?? '', placeholder: label, title: label, 'aria-label': `${modelName(book.models[index])}: ${label}`, style: { width }, onChange: event => setModel(index, { [key]: event.target.value }) })
    const byKey = id => book.models.find(entry => entry.id === id)
    return h('div', { className: 'crew-scroll' },
      h('h2', { className: 'crew-h2' }, 'Your models'),
      guide ? h(SetupCard, { state, refresh, go, close: () => setGuide(false) }) : h('p', null, h('button', { className: 'crew-btn', onClick: () => setGuide(true) }, 'Walk me through it'), h('span', { className: 'crew-sub', style: { marginLeft: 8 } }, 'Two questions: which tools you have, and which models you want to use.')),
      h('p', { className: 'crew-hint' }, 'This page is your own notebook about the models you have: what each is like, what it costs, and which you prefer for which kind of work. Every figure and every order here is yours. Nothing on it picks a model for an agent: it is shown to you where you pick one.'),
      h('div', { className: 'crew-card' },
        h('h3', null, 'The models you have'),
        h('p', { className: 'crew-hint', style: { marginTop: 0 } }, 'Score is any measure you trust, for example a benchmark result, or your own mark out of 10: use the same measure for every model so they compare. Prices are in $ per million tokens: fresh input, input read again from the cache, and output. Leave anything you do not know empty.'),
        book.models.map((entry, index) => h('div', { key: entry.id, className: 'crew-inline', style: { margin: '6px 0' } },
          h('select', { value: entry.cli, 'aria-label': 'Runs on', onChange: event => setModel(index, { cli: event.target.value, model: '' }) }, runners.map(runner => h('option', { key: runner.id, value: runner.id }, runner.id === 'dsh' ? 'dsh' : runner.label))),
          entry.cli === 'dsh' && state.dsh?.models?.length
            ? h('select', { value: entry.model ?? '', style: { maxWidth: 240 }, 'aria-label': 'Model', onChange: event => setModel(index, { model: event.target.value }) }, h('option', { value: '' }, 'your DSH default'),
              entry.model && !state.dsh.models.some(known => known.value === entry.model) ? h('option', { value: entry.model }, entry.model) : null,
              state.dsh.models.map(known => h('option', { key: known.value, value: known.value }, known.label)))
            : h('input', { value: entry.model ?? '', placeholder: 'model (empty = its default)', 'aria-label': 'Model', style: { width: 200 }, onChange: event => setModel(index, { model: event.target.value.trim() }) }),
          number(index, 'score', 'score', 70), number(index, 'priceIn', '$ in'), number(index, 'priceCached', '$ cached'), number(index, 'priceOut', '$ out'),
          h('input', { value: entry.note ?? '', placeholder: 'your note: what it is good or bad at', 'aria-label': 'Note', style: { flex: 1, minWidth: 160 }, onChange: event => setModel(index, { note: event.target.value }) }),
          h('button', { className: 'crew-link', 'aria-label': `Remove ${modelName(entry)}`, onClick: () => dropModel(index) }, 'remove'))),
        twice.length ? h('p', { className: 'crew-error' }, `${[...new Set(twice)].map(key => modelName({ cli: key.slice(0, key.indexOf('|')), model: key.slice(key.indexOf('|') + 1) })).join(', ')} is in the list twice. Change or remove one of the two before saving.`) : null,
        h('div', { className: 'crew-inline', style: { marginTop: 8 } },
          h('button', { className: 'crew-btn', onClick: () => change({ ...book, models: [...book.models, { id: newId(), cli: runners[0]?.id ?? 'dsh', model: '' }] }) }, 'Add a model'),
          inUse().length ? h('button', { className: 'crew-btn', onClick: () => change({ ...book, models: [...book.models, ...inUse().map(entry => ({ ...entry, id: newId() }))] }) }, `Add the ${inUse().length} my agents here use`) : null)),
      h('div', { className: 'crew-card' },
        h('h3', null, 'Your ranking, by use'),
        h('p', { className: 'crew-hint', style: { marginTop: 0 } }, 'Name the kinds of work you care about, for example planning, writing code, checking work, or cheap bulk work, and put your models in the order you would reach for them, first choice at the top. The same model can be first for one use and last for another: smart, cheap and fast pull in different directions, and how to weigh them is your call.'),
        book.uses.map((use, index) => h('div', { key: index, style: { margin: '10px 0', paddingTop: 8, borderTop: '1px solid var(--line)' } },
          h('div', { className: 'crew-inline' },
            h('input', { value: use.name, placeholder: 'name of this use', 'aria-label': 'Name of this use', style: { width: 240 }, onChange: event => setUse(index, { name: event.target.value }) }),
            h('button', { className: 'crew-link', onClick: () => change({ ...book, uses: book.uses.filter((_use, at) => at !== index) }) }, 'remove this use')),
          use.order.map((key, at) => h('div', { key, className: 'crew-inline', style: { margin: '3px 0 3px 12px' } },
            h('span', { className: 'crew-name', style: { width: 22 } }, `${at + 1}.`),
            h('span', { style: { minWidth: 240 } }, byKey(key) ? modelName(byKey(key)) : key), h('span', { className: 'crew-sub' }, bookLine(byKey(key))),
            h('button', { className: 'crew-link', disabled: at === 0, 'aria-label': 'Move up', onClick: () => move(index, at, -1) }, '↑'),
            h('button', { className: 'crew-link', disabled: at === use.order.length - 1, 'aria-label': 'Move down', onClick: () => move(index, at, 1) }, '↓'),
            h('button', { className: 'crew-link', onClick: () => setUse(index, { order: use.order.filter(entry => entry !== key) }) }, 'take out'))),
          book.models.some(entry => !use.order.includes(entry.id))
            ? h('select', { value: '', 'aria-label': `Add a model to ${use.name || 'this use'}`, style: { marginLeft: 12 }, onChange: event => { if (event.target.value) setUse(index, { order: [...use.order, event.target.value] }) } },
              h('option', { value: '' }, 'add a model to this ranking…'), book.models.filter(entry => !use.order.includes(entry.id)).map(entry => h('option', { key: entry.id, value: entry.id }, modelName(entry))))
            : null)),
        h('button', { className: 'crew-btn', style: { marginTop: 8 }, onClick: () => change({ ...book, uses: [...book.uses, { name: '', order: [] }] }) }, 'Add a use')),
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', disabled: !dirty || twice.length > 0, onClick: save }, 'Save'), note ? h('span', { className: 'crew-muted' }, note) : dirty ? h('span', { className: 'crew-muted' }, 'Not saved yet.') : null))
  }

  const TOOL_CHECK_WORDS = {
    answered: 'Answered. Ready to use.',
    missing: 'Not found on this computer. Install it or untick it.',
    silent: 'Found, but it did not answer. It may need signing in or setting up. Fix that tool, then press Check again.',
  }
  function toolCheckWords(result) {
    const message = String(result?.message ?? '').trim()
    return message || TOOL_CHECK_WORDS[result?.code] || 'This tool\'s check gave no result. You can still continue.'
  }
  function toolCheckSummary(results) {
    const all = Object.values(results), answered = all.filter(result => result.code === 'answered').length
    return `${answered} of ${all.length} ${all.length === 1 ? 'tool' : 'tools'} answered. You can still continue.`
  }
  async function checkChosenTools(runners, tools, ask, progress = () => {}) {
    const chosen = runners.filter(runner => tools[runner.id]), results = {}
    for (const runner of chosen) {
      progress(runner.id, { checking: true })
      try {
        const answer = await ask(runner)
        results[runner.id] = { code: answer?.code, message: toolCheckWords(answer) }
      } catch (cause) {
        results[runner.id] = { code: 'error', message: `Could not check this tool. ${String(cause?.message || cause || 'The request did not complete.')}` }
      }
      progress(runner.id, results[runner.id])
    }
    return results
  }

  /** First steps for a new user: which tools they have, and which models they want to use. Fills in the Models page. */
  function SetupCard({ state, refresh, go, close }) {
    const runners = state.runners ?? (state.clis ?? []).map(id => ({ id, label: id }))
    const dshModels = state.dsh?.models ?? []
    const saved = state.modelBook?.models ?? []
    const [step, setStep] = useState(1)
    const [tools, setTools] = useState(() => Object.fromEntries(runners.map(runner => [runner.id, saved.length ? saved.some(entry => entry.cli === runner.id) : runner.found === true || runner.id === 'dsh'])))
    const [picks, setPicks] = useState(() => Object.fromEntries(runners.map(runner => {
      const entries = saved.filter(entry => entry.cli === runner.id)
      const known = new Set(runner.id === 'dsh' ? dshModels.map(entry => entry.value) : [])
      const chosen = Object.fromEntries(entries.filter(entry => entry.model && known.has(entry.model)).map(entry => [entry.model, true]))
      const names = entries.filter(entry => entry.model && !known.has(entry.model)).map(entry => entry.model).join(', ')
      return [runner.id, { usual: entries.length ? entries.some(entry => !entry.model) : true, names, chosen }]
    })))
    const [error, run] = useAction()
    const [offered, setOffered] = useState({}) // tool → what the tool itself said it has: { models, asked, note } or 'asking'
    const [checks, setChecks] = useState({}), [checking, setChecking] = useState(''), [checked, setChecked] = useState(false)
    const checkingNow = useRef(false)
    // on the second question each ticked tool is asked for its models, once; a tool that is not installed is never asked
    useEffect(() => {
      if (step !== 2) return
      for (const runner of runners) {
        if (!tools[runner.id] || runner.id === 'dsh' || !runner.lists || !runner.found || offered[runner.id]) continue
        setOffered(before => ({ ...before, [runner.id]: 'asking' }))
        api(`tools/${encodeURIComponent(runner.id)}/models`).then(answer => setOffered(before => ({ ...before, [runner.id]: answer })), () => setOffered(before => ({ ...before, [runner.id]: { models: [], asked: true, note: 'It did not answer.' } })))
      }
    }, [step])
    const pickOf = id => ({ usual: true, names: '', chosen: {}, ...picks[id] })
    const setPick = (id, patch) => setPicks({ ...picks, [id]: { ...pickOf(id), ...patch } })
    const ticked = runners.filter(runner => tools[runner.id])
    const nameOf = runner => runner.id === 'dsh' ? 'DSH itself' : runner.label
    const check = async () => {
      if (checkingNow.current || !ticked.length) return
      checkingNow.current = true
      setChecked(true); setChecks({})
      try {
        await checkChosenTools(runners, tools, runner => api(`tools/${encodeURIComponent(runner.id)}/check`, 'POST'), (id, result) => {
          if (result.checking) setChecking(id)
          else setChecks(before => ({ ...before, [id]: result }))
        })
      } finally { checkingNow.current = false; setChecking('') }
    }
    const wanted = () => {
      const list = []
      for (const runner of ticked) {
        const pick = pickOf(runner.id)
        if (pick.usual) list.push({ cli: runner.id, model: '' })
        for (const model of Object.keys(pick.chosen).filter(key => pick.chosen[key])) list.push({ cli: runner.id, model })
        for (const model of pick.names.split(',').map(name => name.trim()).filter(Boolean)) list.push({ cli: runner.id, model })
      }
      return list.filter((entry, at, all) => all.findIndex(other => modelKey(other) === modelKey(entry)) === at)
    }
    const save = () => {
      const have = state.modelBook?.models ?? [], known = new Set(have.map(modelKey))
      // what was saved before stays as it was written (its notes and prices too) while it is still ticked; what was
      // unticked here goes; tools this card does not show are left alone
      const want = wanted(), keep = new Set(want.map(modelKey)), shown = new Set(runners.map(runner => runner.id))
      const models = [...have.filter(entry => !shown.has(entry.cli) || keep.has(modelKey(entry))), ...want.filter(entry => !known.has(modelKey(entry)))]
      return run(api('models', 'PUT', { models, uses: state.modelBook?.uses ?? [] })).then(done => { if (done) { setPrefs({ hints: { ...prefs.hints, setup: false } }); refresh(); setStep(3) } })
    }
    const tick = (checked, onChange, words, sub) => h('label', { className: 'crew-inline', style: { margin: '4px 0' } }, h('input', { type: 'checkbox', checked, onChange: event => onChange(event.target.checked) }), h('span', null, words), sub ? h('span', { className: 'crew-sub' }, sub) : null)
    return h('div', { className: 'crew-panel' },
      h('h2', null, step === 1 ? 'Getting started, 1 of 2: which AI tools do you have?' : step === 2 ? 'Getting started, 2 of 2: which models do you want to use?' : 'You are set up'),
      step === 1 ? h('div', null,
        h('p', { className: 'crew-hint', style: { marginTop: 0 } }, 'Agents in a collective do their work through an AI tool that is already on this computer. Tick the ones you have and want to use. The ones found on this computer are ticked for you; DSH itself is always there.'),
        runners.map(runner => h('div', { key: runner.id }, tick(Boolean(tools[runner.id]), on => setTools({ ...tools, [runner.id]: on }), nameOf(runner), runner.id === 'dsh' ? 'always there' : runner.found ? 'found on this computer' : 'not found on this computer'),
          checking === runner.id ? h('span', { className: 'crew-sub', role: 'status' }, 'Checking…') : checks[runner.id] ? h('span', { className: checks[runner.id].code === 'error' ? 'crew-error' : 'crew-sub', role: 'status' }, checks[runner.id].message) : null)),
        ticked.some(runner => runner.id !== 'dsh' && !runner.found) ? h('p', { className: 'crew-error' }, `Not found on this computer: ${ticked.filter(runner => runner.id !== 'dsh' && !runner.found).map(nameOf).join(', ')}. You can still go on, but an agent set to run on it will fail until the tool is installed and signed in.`) : null,
        h('p', { className: 'crew-hint' }, "This sends each tool you ticked one tiny request: 'Reply with READY and nothing else.' It may use a small amount of your allowance. It does not create an agent or a task."),
        h('div', { className: 'crew-inline', style: { marginTop: 8 } },
          h('button', { className: 'crew-btn', disabled: !ticked.length || Boolean(checking), onClick: check }, checked ? 'Check again' : 'Check these tools'),
          h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !ticked.length, onClick: () => setStep(2) }, 'Next'),
          h('button', { className: 'crew-link', onClick: () => { setPrefs({ hints: { ...prefs.hints, setup: false } }); close?.() } }, 'Skip this'),
          !ticked.length ? h('span', { className: 'crew-sub' }, 'Tick at least one tool before checking.') : null,
          h('span', { className: 'crew-sub' }, 'Recommended: do it now, it takes a minute. You can change everything later on the Models page.')),
        checked && !checking && Object.keys(checks).length ? h('p', { className: 'crew-sub', role: 'status' }, toolCheckSummary(checks)) : null)
      : step === 2 ? h('div', null,
        h('p', { className: 'crew-hint', style: { marginTop: 0 } }, 'For each tool, say which of its models you want to be able to give to agents. This only makes your list: it does not put any agent on any model. You choose that yourself, agent by agent.'),
        ticked.map(runner => { const pick = pickOf(runner.id); return h('div', { key: runner.id, style: { margin: '10px 0', paddingTop: 8, borderTop: '1px solid var(--line)' } },
          h('b', null, nameOf(runner)),
          tick(pick.usual, on => setPick(runner.id, { usual: on }), runner.id === 'dsh' ? 'Whatever model DSH is set to use' : 'Whatever model the tool uses by itself', 'the simple choice'),
          runner.id === 'dsh' && dshModels.length
            ? h('div', { style: { marginLeft: 12 } }, h('p', { className: 'crew-sub', style: { margin: '4px 0' } }, 'And these, from the models your DSH knows:'),
              dshModels.map(known => h('div', { key: known.value }, tick(Boolean(pick.chosen[known.value]), on => setPick(runner.id, { chosen: { ...pick.chosen, [known.value]: on } }), known.label))))
            : h('div', { style: { marginLeft: 12 } },
              offered[runner.id] === 'asking' ? h('p', { className: 'crew-sub', style: { margin: '4px 0' } }, `Asking ${nameOf(runner)} which models it has…`)
              : offered[runner.id]?.models?.length ? h('div', null, h('p', { className: 'crew-sub', style: { margin: '4px 0' } }, `And these, which ${nameOf(runner)} says it has today:`),
                offered[runner.id].models.map(known => h('div', { key: known.value }, tick(Boolean(pick.chosen[known.value]), on => setPick(runner.id, { chosen: { ...pick.chosen, [known.value]: on } }), known.label))))
              : h('p', { className: 'crew-sub', style: { margin: '4px 0' } }, !runner.found ? 'It is not on this computer, so it cannot be asked which models it has.' : runner.lists ? `${nameOf(runner)} could not be asked for its models just now (it may not be signed in).` : `${nameOf(runner)} has no way to list its models.`),
              h('label', { className: 'crew-field' }, h('span', null, offered[runner.id]?.models?.length ? 'Any other model, by the name the tool knows it by (separate with commas; optional)' : 'You can type model names, by the name the tool knows them by (separate with commas; leave empty if you are not sure)'),
                h('input', { value: pick.names, placeholder: 'for example: a-big-model, a-small-model', onChange: event => setPick(runner.id, { names: event.target.value }) })))) }),
        error ? h('p', { className: 'crew-error' }, error) : null,
        h('div', { className: 'crew-inline', style: { marginTop: 8 } },
          h('button', { className: 'crew-btn', onClick: () => setStep(1) }, 'Back'),
          h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !wanted().length, onClick: save }, `Save ${wanted().length} to my models`)))
      : h('div', null,
        h('p', null, 'Your tools and models are on the Models page. There you can add what each costs, your own score for it, and rank them by the kind of work.'),
        h('p', { className: 'crew-hint' }, 'What next? Recommended: 1. Build a team. Or 2. look at your models first.'),
        h('div', { className: 'crew-inline' },
          h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: () => { close?.(); go({ tab: 'builder' }) } }, '1. Build a collective'),
          h('button', { className: 'crew-btn', onClick: () => { close?.(); go({ tab: 'models' }) } }, '2. See my models'),
          close ? h('button', { className: 'crew-link', onClick: close }, 'Close') : null)))
  }

  function BuilderTab({ state, refresh, change }) {
    const builder = state.builder
    const [model, setModel] = useState(''), [text, setText] = useState(''), [first, setFirst] = useState('')
    const [error, run] = useAction()
    const end = useRef(null)
    const count = builder?.messages.length ?? 0
    useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [count, builder?.busy])
    const send = () => { const words = text.trim(); if (!words || builder?.busy) return; setText(''); run(api('builder/message', 'POST', { text: words })).then(refresh) }
    const models = state.dsh?.models ?? []
    if (!builder) return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 760 } },
      h('h2', { className: 'crew-h2', style: { marginBottom: 8 } }, 'Collective Builder'),
      simple() ? null : h('p', { className: 'crew-hint' }, 'The builder asks you a few questions about what you want, then proposes a collective: its agents and who reports to whom, its goals, and anything that should repeat. Nothing is created until you press "Create this collective".'),
      h('div', { className: 'crew-form' },
        h('div', { className: 'crew-field' }, h('span', null, 'What should the collective do? (optional — the builder asks if you leave it empty)'),
          h(VoiceArea, { value: first, onChange: setFirst, style: { minHeight: 110 }, 'aria-label': 'What the collective should do', placeholder: 'Describe it in your own words, typed or spoken, or pick an example below' })),
        h('div', { className: 'crew-inline', style: { marginBottom: 10 } }, h('span', { className: 'crew-sub' }, 'Examples:'),
          BUILDER_EXAMPLES.map(([label, words]) => h('button', { key: label, className: 'crew-btn', onClick: () => setFirst(words) }, label))),
        h(Fold, { title: 'More choices: which models to use' },
          h('label', { className: 'crew-field' }, h('span', null, 'Model the builder runs on'), h('select', { value: model, onChange: event => setModel(event.target.value) },
            h('option', { value: '' }, `your DSH default${state.dsh?.fallback ? ` (${models.find(entry => entry.value === state.dsh.fallback)?.label ?? state.dsh.fallback})` : ''}`),
            models.map(entry => h('option', { key: entry.value, value: entry.value }, entry.label)))),
          h(RankTable, { state, refresh })),
        error ? h('p', { className: 'crew-error' }, error) : null,
        h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: () => run(api('builder/start', 'POST', { model, first })).then(refresh) }, 'Start')))
    return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 860 } },
      h('div', { className: 'crew-inline', style: { marginBottom: 10 } }, h('h2', { className: 'crew-h2' }, 'Collective Builder'),
        h('span', { className: 'crew-sub' }, `on ${builder.model ? models.find(entry => entry.value === builder.model)?.label ?? builder.model : 'your DSH default'}`),
        h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: () => run(api('builder', 'DELETE')).then(refresh) }, 'Start over')),
      builder.messages.map((message, index) => h('div', { key: index, style: { margin: '0 0 10px' } },
        h('div', { className: 'crew-label', style: { margin: 0 } }, message.role === 'you' ? 'You' : message.role === 'builder' ? 'Builder' : 'Note'),
        h('p', { className: message.role === 'note' ? 'crew-muted' : 'crew-quote', style: { margin: '2px 0 0' } }, message.text))),
      builder.busy ? h('p', { className: 'crew-muted' }, 'The builder is thinking…') : null,
      builder.plan ? h(RankTable, { state, refresh }) : null,
      builder.plan ? h(PlanCard, { plan: builder.plan, created: builder.created, busy: builder.busy, refresh, change }) : null,
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-form' },
        h(VoiceArea, { value: text, onChange: setText, 'aria-label': 'Your answer', placeholder: builder.busy ? 'Wait for the builder…' : 'Your answer, typed or spoken (Enter to send, Shift+Enter for a new line)',
          onKeyDown: event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send() } } }),
        h('div', { className: 'crew-inline', style: { marginTop: 6 } }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: builder.busy || !text.trim(), onClick: send }, 'Send'))),
      h('div', { ref: end }))
  }

  /** The collective as a live picture: who reports to whom, and who is working right now. */
  function LiveTab({ state, go, mini }) {
    const agents = state.agents
    // Everything the running agents report, as it happens, in one stream.
    const runningNow = state.workers.filter(worker => worker.status === 'running')
    const watch = useRef([]); watch.current = mini ? [] : runningNow.map(worker => ({ id: worker.id, name: worker.member || worker.name }))
    const [feed, setFeed] = useState([])
    const listBox = useRef(null)
    // The map can be looked at closer and moved about, and a branch can be folded down to its lead.
    const [folds, setFolds] = useState({}) // agent name → folded (true) or open (false), where the owner chose; otherwise the map decides
    const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })
    const svgBox = useRef(null), drag = useRef(null)
    useEffect(() => {
      const box = svgBox.current
      if (!box || mini) return undefined
      // (set by hand: the page must be able to say "this wheel turn is mine", so the screen does not scroll as well)
      const turn = event => { event.preventDefault(); setView(now => ({ ...now, zoom: Math.min(6, Math.max(0.4, now.zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15))) })) }
      box.addEventListener('wheel', turn, { passive: false })
      return () => box.removeEventListener('wheel', turn)
    }, [mini, state.agents.length > 0])
    // How fast the whole collective is writing: tokens written by every agent together, per second, over the last
    // twenty seconds or so. Agents report their counts a step at a time, so a short window would jump about.
    const pace = useRef([])
    const written = state.workers.reduce((sum, worker) => sum + (worker.usage?.output ?? 0), 0)
    const stamp = Date.parse(state.now) || Date.now()
    if (pace.current.at(-1)?.at !== stamp) pace.current = [...pace.current.filter(entry => stamp - entry.at <= 20000 && entry.written <= written), { at: stamp, written }]
    const since = pace.current[0], window = (stamp - since.at) / 1000
    const speed = runningNow.length && window >= 3 ? Math.round((written - since.written) / window) : 0
    useEffect(() => {
      let live = true, timer
      const cursors = new Map()
      const tick = async () => {
        const fresh = []
        for (const { id, name } of watch.current) {
          try {
            const first = !cursors.has(id)
            const next = await api(`workers/${id}?after=${cursors.get(id) ?? 0}`)
            if (!live) return
            const events = first ? next.events.slice(-8) : next.events
            if (next.events.length) cursors.set(id, next.events[next.events.length - 1].n); else if (first) cursors.set(id, 0)
            for (const event of events) fresh.push({ key: `${id}:${event.n}`, id, name, at: event.at, kind: event.kind, text: event.text, isNew: !first })
          } catch { /* that run is gone; the next round carries on */ }
        }
        if (!live) return
        if (fresh.length) setFeed(previous => [...previous.map(line => line.isNew ? { ...line, isNew: false } : line), ...fresh.sort((left, right) => String(left.at).localeCompare(String(right.at)))].slice(-250))
        timer = setTimeout(tick, document.hidden ? 5000 : 1000)
      }
      tick()
      return () => { live = false; clearTimeout(timer) }
    }, [state.company])
    useEffect(() => { const el = listBox.current; if (el) el.scrollTop = el.scrollHeight }, [feed.length])
    const runOf = id => state.workers.find(worker => worker.id === id)
    const span = from => { const total = Math.max(0, Math.round((Date.parse(state.now) - Date.parse(from)) / 1000)); return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}` }
    const count = tokens => !tokens ? '' : tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k tok` : `${tokens} tok`
    const recent = state.workers.filter(worker => worker.status !== 'running' && worker.endedAt).sort((left, right) => String(left.endedAt).localeCompare(String(right.endedAt))).slice(-12)
    const known = name => agents.some(agent => agent.name.toLowerCase() === String(name ?? '').toLowerCase())
    const under = boss => agents.filter(agent => boss ? agent.reportsTo?.toLowerCase() === boss.toLowerCase() : !known(agent.reportsTo))
    // A big team opens folded: the top, its leads, and a count on each lead of who is inside. A press opens a branch.
    const big = agents.length > 24, tops = under(undefined)
    const isFolded = agent => under(agent.name).length > 0 && !tops.includes(agent) && (folds[agent.name] ?? big) // the top is never folded away
    const kidsOf = agent => isFolded(agent) ? [] : under(agent.name)
    const inside = agent => { const found = [], walk = (boss, trail) => { for (const kid of under(boss.name)) if (!trail.includes(kid.name)) { found.push(kid); walk(kid, [...trail, kid.name]) } }; walk(agent, [agent.name]); return found }
    const stuckNames = new Set((state.tasks ?? []).filter(task => task.status === 'blocked' && task.assignee).map(task => task.assignee))
    const seen = new Set()
    const leaves = agent => { if (seen.has(agent.name)) return 0; seen.add(agent.name); const kids = kidsOf(agent); const total = kids.reduce((sum, kid) => sum + leaves(kid), 0); seen.delete(agent.name); return Math.max(1, total) }
    const GAP = 190
    const nodes = [], links = []
    let deepest = 0
    // Each agent gets a slice of the circle as wide as the team under it, one ring further out than its boss.
    const place = (list, from, to, depth, parent, trail) => {
      const total = list.reduce((sum, agent) => sum + leaves(agent), 0)
      let at = from
      for (const agent of list) {
        if (trail.includes(agent.name)) continue
        const span = (to - from) * leaves(agent) / total
        const angle = at + span / 2
        const node = { agent, x: Math.cos(angle) * GAP * depth, y: Math.sin(angle) * GAP * depth }
        nodes.push(node); deepest = Math.max(deepest, depth)
        if (parent) links.push({ from: parent, to: node })
        place(kidsOf(agent), at, at + span, depth + 1, node, [...trail, agent.name])
        at += span
      }
    }
    const top = tops
    // One agent at the top sits in the middle; otherwise you do, with your direct reports around you.
    const centre = top.length === 1 ? { agent: top[0], x: 0, y: 0 } : { you: true, x: 0, y: 0 }
    if (centre.agent) { nodes.push(centre); place(kidsOf(top[0]), -Math.PI / 2, Math.PI * 1.5, 1, centre, [top[0].name]) }
    else place(top, -Math.PI / 2, Math.PI * 1.5, 1, centre, [])
    const stateOf = agent => agent.paused ? 'paused' : agent.running.length ? 'running' : stuckNames.has(agent.name) ? 'stuck' : !agent.cli ? 'off' : 'idle'
    const busy = agents.filter(agent => agent.running.length)
    const others = state.workers.filter(worker => worker.status === 'running' && !worker.member)
    const reach = Math.max(1, deepest) * GAP + 160
    const spots = [centre, ...nodes]
    const left = Math.min(...spots.map(spot => spot.x)) - 150, right = Math.max(...spots.map(spot => spot.x)) + 150
    const upper = Math.min(...spots.map(spot => spot.y)) - (mini ? 90 : 130), lower = Math.max(...spots.map(spot => spot.y)) + 148
    // Never zoom in so far that a team of two fills the screen.
    const wide = Math.max(right - left, mini ? 520 : 640), tall = Math.max(lower - upper, mini ? 360 : 460)
    // what is shown of it: the whole map at zoom 1, less of it when zoomed in, moved by dragging
    const zoom = mini ? 1 : view.zoom, across = wide / zoom, down = tall / zoom
    const frame = `${(left + right) / 2 + (mini ? 0 : view.x) - across / 2} ${(upper + lower) / 2 + (mini ? 0 : view.y) - down / 2} ${across} ${down}`
    const grab = event => { if (mini || event.button) return; const box = event.currentTarget.getBoundingClientRect(); drag.current = { x: event.clientX, y: event.clientY, fromX: view.x, fromY: view.y, unit: Math.max(across / Math.max(1, box.width), down / Math.max(1, box.height)), moved: false } }
    const pull = event => {
      const held = drag.current
      if (!held || held.done) return
      const dx = event.clientX - held.x, dy = event.clientY - held.y
      if (!held.moved && Math.abs(dx) + Math.abs(dy) < 5) return // a press with a shaky hand is still a press
      held.moved = true
      setView(now => ({ ...now, x: held.fromX - dx * held.unit, y: held.fromY - dy * held.unit }))
    }
    const drop = () => { drag.current = drag.current?.moved ? { moved: true, done: true } : null }
    // a press that ended a drag opens nothing
    const pressed = act => event => { if (drag.current?.moved) { drag.current = null; return } drag.current = null; act(event) }
    const zoomBy = factor => setView(now => ({ ...now, zoom: Math.min(6, Math.max(0.4, now.zoom * factor)) }))
    const foldable = agents.filter(agent => under(agent.name).length > 0 && !tops.includes(agent))
    const setAll = folded => setFolds(Object.fromEntries(foldable.map(agent => [agent.name, folded])))
    const clip = (text, max) => { const flat = String(text ?? '').replace(/\s+/g, ' ').trim(); return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat }
    // What an agent runs on, in a few words: its model when one is set, otherwise the default of its tool.
    const modelOf = agent => {
      if (!agent.cli) return 'no model set'
      const label = value => { const parts = String(state.dsh?.models?.find(entry => entry.value === value)?.label ?? String(value).split(':').pop()).split(' · '); return parts.every(part => part === parts[0]) ? parts[0] : parts.join(' · ') }
      if (agent.model) return agent.cli === 'dsh' ? label(agent.model) : `${agent.model} · ${agent.cli}`
      return agent.cli === 'dsh' ? (state.dsh?.fallback ? label(state.dsh.fallback) : 'DSH default') : `${agent.cli} default`
    }
    if (!agents.length) return h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, `No agents yet. Add some on the ${screenName('org')} page, or let the Collective Builder make a collective, and they show here.`))
    return h('div', { className: `crew-live${busy.length ? ' busy' : ''}` },
      mini ? null : h('div', { className: 'crew-live-head' }, `The ${state.companies?.find(entry => entry.id === state.company)?.name ?? ''} Collective`.replace(/\s+/g, ' '), h('small', null, `${agents.length} linked · ${busy.length + others.length} active`),
        runningNow.some(worker => worker.usage) ? h('b', { className: 'crew-pace', title: 'Tokens written per second by all working agents together, averaged over the last twenty seconds. Only agents that run through an API report their counts while they work; agents on a command-line tool (CLI) are not counted, so this is a lower bound.' }, `${speed.toLocaleString()} tok/s`, h('small', { style: { fontWeight: 'normal', opacity: 0.7 } }, ' (api measured only, not cli)')) : null),
      h('svg', { ref: svgBox, viewBox: frame, role: 'img', 'aria-label': `${busy.length} of ${agents.length} agents working`, 'data-held': mini ? undefined : 'true', onPointerDown: grab, onPointerMove: pull, onPointerUp: drop, onPointerLeave: drop },
        h('defs', null, h('pattern', { id: 'crew-grid', width: 40, height: 40, patternUnits: 'userSpaceOnUse' }, h('path', { className: 'grid', d: 'M40 0H0V40' }))),
        h('rect', { x: -reach * 3, y: -reach * 3, width: reach * 6, height: reach * 6, fill: 'url(#crew-grid)' }),
        Array.from({ length: Math.max(1, deepest) }, (_, index) => h('circle', { key: index, className: 'ring', r: GAP * (index + 1) })),
        h('circle', { className: 'ticks spin', r: Math.max(1, deepest) * GAP + 118 }),
        links.map(({ from, to }) => h('line', { key: to.agent.name, className: `link${to.agent.running.length ? ' on' : ''}`, x1: from.x, y1: from.y, x2: to.x, y2: to.y })),
        centre.you ? h('g', { key: 'you' }, h('rect', { className: 'disc', x: -30, y: -30, width: 60, height: 60 }), h('text', { y: 5 }, 'You'), h('text', { className: 'sub', y: 50 }, busy.length ? `${busy.length} of ${agents.length} working` : 'all quiet')) : null,
        nodes.map(({ agent, x, y }) => {
          const run = agent.running[0]
          const folded = isFolded(agent), within = under(agent.name).length ? inside(agent) : []
          const atWork = folded ? within.filter(one => one.running.length).length : 0, stuckIn = folded ? within.filter(one => stateOf(one) === 'stuck').length : 0
          return h('g', { key: agent.name, className: 'agent', 'data-s': stateOf(agent), 'data-in': stuckIn ? 'stuck' : atWork ? 'running' : undefined, transform: `translate(${x} ${y})`, onClick: pressed(() => go({ tab: 'org', agent: agent.name })) },
            h('title', null, [agent.name, agent.role, agent.cli ? `runs on ${modelOf(agent)}` : 'nothing under Runs on, so it will not start by itself'].filter(Boolean).join(' · ')),
            h('rect', { className: 'halo', x: -46, y: -46, width: 92, height: 92 }),
            h('rect', { className: 'arc spin', x: -34, y: -34, width: 68, height: 68 }),
            h('rect', { className: 'arc b spin', x: -40, y: -40, width: 80, height: 80, strokeDasharray: '20 12' }),
            h('rect', { className: 'disc', x: -26, y: -26, width: 52, height: 52 }),
            h('rect', { className: 'core', x: -6, y: -6, width: 12, height: 12 }),
            run && runOf(run.id)?.lastAt ? h('rect', { key: runOf(run.id).lastAt, className: 'ping', x: -30, y: -30, width: 60, height: 60 }) : null,
            h('text', { className: 'sub', y: -52 }, `${agents.indexOf(agent) + 1} of ${agents.length}`),
            h('text', { y: 68 }, clip(agent.name, 20)),
            // a lead with people under it: a mark to fold its branch away or open it, with how many are inside
            within.length && !mini && !tops.includes(agent) ? h('g', { className: 'fold', role: 'button', tabIndex: 0, 'aria-label': folded ? `Open ${agent.name}'s branch: ${within.length} inside` : `Fold ${agent.name}'s branch away`,
              onClick: pressed(event => { event.stopPropagation(); setFolds(now => ({ ...now, [agent.name]: !folded })) }),
              onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setFolds(now => ({ ...now, [agent.name]: !folded })) } } },
              h('rect', { x: 22, y: -48, width: folded ? 46 : 22, height: 22 }), h('text', { x: folded ? 45 : 33, y: -32 }, folded ? `+${within.length}` : '−')) : within.length && folded ? h('text', { className: 'sub', x: 40, y: -32 }, `+${within.length}`) : null,
            folded && (atWork || stuckIn) ? h('text', { className: 'within', y: 122 }, [atWork ? `${atWork} working inside` : '', stuckIn ? `${stuckIn} stuck inside` : ''].filter(Boolean).join(' · ')) : null,
            h('text', { className: 'model', y: 86 }, clip(modelOf(agent), 26)),
            run && runOf(run.id) ? h('text', { className: 'stat', y: 122 }, [span(runOf(run.id).startedAt), count(runOf(run.id).tokens), runOf(run.id).costUsd ? money(runOf(run.id).costUsd) : '', run.taskId].filter(Boolean).join(' · ')) : null,
            run ? h('text', { className: 'doing', y: 104 }, clip(run.lastLine || (run.taskId ? `on ${run.taskId}` : 'starting'), 30))
              : h('text', { className: 'sub', y: 104 }, agent.paused ? 'paused' : stateOf(agent) === 'stuck' ? 'stuck: needs a look' : !agent.cli ? 'not linked' : agent.openTasks ? `${agent.openTasks} open` : agents.length > 8 ? '' : clip(agent.role, 24) || 'dormant'))
        })),
      mini ? null : h('div', { className: 'crew-zoom' },
        h('button', { className: 'crew-btn', onClick: () => zoomBy(1.3), title: 'Closer (or turn the mouse wheel)', 'aria-label': 'Closer' }, '+'),
        h('button', { className: 'crew-btn', onClick: () => zoomBy(1 / 1.3), title: 'Further away', 'aria-label': 'Further away' }, '−'),
        h('button', { className: 'crew-btn', onClick: () => setView({ zoom: 1, x: 0, y: 0 }), title: 'Show the whole map again' }, 'Fit'),
        foldable.length ? h('button', { className: 'crew-btn', onClick: () => setAll(false), title: 'Show every agent' }, 'Open all') : null,
        foldable.length ? h('button', { className: 'crew-btn', onClick: () => setAll(true), title: 'Show only the top and its leads' }, 'Fold all') : null,
        h('span', { className: 'crew-count' }, 'drag to move')),
      mini ? null : h('div', { className: 'crew-feed' },
        h('h2', null, 'Transmissions', h('small', null, runningNow.length ? `${runningNow.length} active · ${count(runningNow.reduce((sum, worker) => sum + (worker.tokens || 0), 0)) || 'no tokens reported'}` : 'nothing active — latest runs below')),
        h('div', { className: 'crew-feed-list', ref: listBox },
          feed.length ? null : recent.map(worker => h('button', { key: worker.id, className: 'crew-feed-line', 'data-k': 'old', onClick: () => worker.taskId ? go({ tab: 'tasks', task: worker.taskId }) : go({ tab: 'runs', run: worker.id }) },
            h('time', null, when(worker.endedAt)), h('b', null, worker.member || worker.name), h('span', null, `${STATUS[worker.status] ?? worker.status}${worker.taskId ? ` ${worker.taskId}` : ''}${worker.lastLine ? ` — ${clip(worker.lastLine, 80)}` : ''}`))),
          feed.map(line => h('button', { key: line.key, className: `crew-feed-line${line.isNew ? ' new' : ''}`, 'data-k': line.kind, title: line.text, onClick: () => { const run = runOf(line.id); run?.taskId ? go({ tab: 'tasks', task: run.taskId }) : go({ tab: 'runs', run: line.id }) } },
            h('time', null, clock(line.at)), h('b', null, line.name), h('span', null, line.kind === 'tool' ? `▸ ${clip(line.text, 200)}` : clip(line.text, 200)))))))
  }

  function RunsTab({ state, nav, go, ctx }) {
    const [runningOnly, setRunningOnly] = useState(false)
    const titleOf = id => { if (id === 'board') return 'Task board'; try { return ctx.get('sessions')?.list.getSnapshot().byId?.[id]?.title || id } catch { return id } }
    const open = id => { try { if (id !== 'board') ctx.get('uiWorkspace')?.openSession(id) } catch { /* the session is no longer listed */ } }
    const shown = runningOnly ? { ...state, workers: state.workers.filter(worker => worker.status === 'running' || state.workers.some(other => other.status === 'running' && other.root === worker.root && other.parent.id === worker.id)) } : state
    const latest = root => Math.max(0, ...state.workers.filter(worker => worker.root === root).map(worker => Date.parse(worker.lastAt || worker.startedAt)))
    const leads = [...new Set(shown.workers.map(worker => worker.root))].sort((a, b) => latest(b) - latest(a))
      .map(root => state.sessions.find(session => session.id === root) ?? { id: root, status: root === 'board' ? 'idle' : 'closed' })
    const board = { ...shown, workers: shown.workers.slice(-60) }
    const current = nav.run && state.workers.some(worker => worker.id === nav.run) ? nav.run : undefined
    const select = id => go({ tab: 'runs', run: id })
    return h('div', { className: 'crew-body' },
      h('div', { className: 'crew-tree' },
        h('label', { className: 'crew-check', style: { marginBottom: 10 } }, h('input', { type: 'checkbox', checked: runningOnly, onChange: event => setRunningOnly(event.target.checked) }), 'Running only'),
        leads.length ? leads.map(lead => h(SessionNode, { key: lead.id, session: lead, state: lead.id === 'board' ? board : shown, selected: current, select, titleOf, open, top: true }))
          : h('p', { className: 'crew-empty' }, runningOnly ? 'Nothing is running right now.' : 'No runs yet. Every time an agent works on a task, or a lead starts a worker, the run shows here with its live activity.')),
      current ? h(Detail, { key: current, id: current, state }) : h('div', { className: 'crew-detail' }, h('p', { className: 'crew-empty' }, leads.length ? 'Pick a run on the left to watch it.' : '')))
  }

  /** Home: say what you want, see what needs you, and watch who is working. */
  function Home({ state, go, actions, refresh, change, focusRef, micRef }) {
    usePrefs()
    // the getting-started card: there from the first look while no models are listed, and it stays until it is closed
    const [setup, setSetup] = useState(() => !(state.modelBook?.models?.length) && prefs.hints?.setup !== false)
    const [error, run] = useAction()
    const box = inboxOf(state)
    const firm = state.companies.find(entry => entry.id === state.company)?.name ?? ''
    const hasTeam = state.agents.length > 0, hasWork = state.tasks.length > 0
    const lead = topAgent(state)
    const needs = box.needs
    const working = state.workers.filter(worker => worker.status === 'running')
    const finished = state.tasks.filter(task => task.status === 'done').sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)).slice(0, 5)
    const item = (key, row, ...buttons) => h('div', { key, className: 'crew-item' }, row, h('span', { className: 'crew-rowbtns' }, buttons))
    const step = (number, title, words, on, done, ...buttons) => h('div', { className: 'crew-step', 'data-on': on ? 'true' : undefined, 'data-done': done ? 'true' : undefined },
      h('i', null, done ? `Step ${number} · done` : `Step ${number}`), h('b', null, title), h('p', null, words), on ? h('div', { className: 'crew-inline' }, buttons) : null)
    return h('div', { className: 'crew-home' },
      h('div', { className: 'crew-home-col' },
        h('h2', { className: 'crew-hello' }, hasTeam ? `What should ${firm || 'the collective'} do?` : 'Welcome to the Collective',
          h('small', null, hasTeam ? `Say it or type it. ${lead ? `It goes to ${lead.name}, who hands the work down the team.` : ''}` : 'A team of AI agents that works for you. You give the orders; they split the work between them and report back.')),
        prefs.mode === '' ? h('div', { className: 'crew-panel' }, h('h2', null, 'First, how much do you want to see?'),
          h('div', { className: 'crew-inline' },
            h('button', { className: 'crew-btn crew-big', 'aria-pressed': true, onClick: () => setPrefs({ mode: 'simple' }) }, 'Keep it simple'),
            h('button', { className: 'crew-btn crew-big', onClick: () => setPrefs({ mode: 'full' }) }, 'Show me everything'),
            h('span', { className: 'crew-sub' }, 'You can change this any time under Settings.'))) : null,
        prefs.mode !== '' && setup ? h(SetupCard, { state, refresh, go, close: () => setSetup(false) }) : null,
        prefs.mode !== '' && !setup ? h('div', { className: 'crew-panel' },
          h('button', { className: 'crew-btn', onClick: () => setSetup(true) }, 'Set up or check my tools'),
          h('p', { className: 'crew-sub', style: { margin: '8px 0 0' } }, 'Choose the tools and models you want to use, or check them again. Nothing starts until you give an agent a task.')) : null,
        hasTeam ? h(Briefing, { state, go }) : null,
        hasTeam ? h('div', { className: 'crew-panel' }, h(CommandBar, { state, actions, big: true, focusRef, micRef }), h(HandsFree, { state, actions })) : null,
        !hasTeam || !hasWork ? h('div', { className: 'crew-steps' },
          step(1, 'Make a team', 'Describe the team you want and the builder sets it up for you. Or add agents one at a time.', !hasTeam, hasTeam,
            h('button', { key: 'b', className: 'crew-btn', 'aria-pressed': true, onClick: () => go({ tab: 'builder' }) }, 'Build a collective'),
            h('button', { key: 'a', className: 'crew-btn', onClick: () => go({ tab: 'org', agent: '+' }) }, 'Add one agent')),
          step(2, 'Give it a job', 'Say or type what you want in the big box on this screen and press Enter. The top agent splits the job and hands the parts out.', hasTeam && !hasWork, hasWork),
          step(3, 'Answer when it asks', 'Questions and finished work show up here under "Needs you". The rest of the time you can leave them to it.', false, false)) : null,
        error ? h('p', { className: 'crew-error' }, error) : null,
        hasTeam ? h('div', { className: 'crew-panel', 'data-k': needs ? 'alert' : undefined },
          h('h2', null, 'Needs you', h('span', { className: 'crew-count' }, needs || ''), needs ? h('button', { className: 'crew-link', onClick: () => go({ tab: 'inbox' }) }, 'open all') : null),
          needs || box.paused.length ? null : h('p', { className: 'crew-muted', style: { margin: 0 } }, 'Nothing needs you. The collective is in order.'),
          box.asks.map(approval => h(Ask, { key: approval.id, approval, go })),
          box.review.map(task => h(ReviewCard, { key: task.id, task, state, go, refresh })),
          box.blocked.map(task => h(ReviewCard, { key: task.id, task, state, go, refresh })),
          box.paused.map(agent => item(agent.name, h('span', { className: 'crew-node', style: { cursor: 'default' } }, h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'stopped' }), h('span', { className: 'crew-name' }, agent.name), h('span', { className: 'crew-role' }, agent.pausedWhy === 'budget' ? `paused: reached its ${money(agent.budgetUsd)} budget` : 'paused by you'))),
            h('button', { key: 'go', className: 'crew-btn', onClick: () => run(api(`agents/${encodeURIComponent(agent.name)}`, 'PATCH', { paused: false })).then(refresh) }, 'Resume')))) : null,
        hasTeam ? h('div', { className: 'crew-panel' },
          h('h2', null, 'Working now', h('span', { className: 'crew-count' }, working.length || ''), working.length > 1 ? h('button', { className: 'crew-link', onClick: () => run(actions.run({ kind: 'stopall' })) }, 'stop everything') : null),
          working.length ? null : h('p', { className: 'crew-muted', style: { margin: 0 } }, 'All quiet. Nobody is working right now.'),
          working.map(worker => item(worker.id,
            h('button', { className: 'crew-node', onClick: () => worker.taskId ? go({ tab: 'tasks', task: worker.taskId }) : go({ tab: 'runs', run: worker.id }) },
              h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'running' }), h('span', { className: 'crew-name' }, worker.member || worker.name), h('span', { className: 'crew-role' }, worker.taskId ?? worker.role ?? ''), h('span', { className: 'crew-meta' }, ago(worker.startedAt, state.now))),
              worker.lastLine ? h('span', { className: 'crew-doing' }, worker.lastLine) : null,
              pulseOf(worker, state.now)),
            h('button', { key: 'stop', className: 'crew-btn crew-danger', onClick: () => run(api(`workers/${worker.id}/stop`, 'POST')) }, 'Stop')))) : null,
        finished.length ? h('div', { className: 'crew-panel' }, h('h2', null, 'Just finished'), finished.map(task => h(TaskRow, { key: task.id, task, go }))) : null),
      h('div', { className: 'crew-home-col' },
        hasTeam ? h('div', { className: 'crew-panel' }, h('h2', null, 'The team', h('button', { className: 'crew-link', onClick: () => go({ tab: 'live' }) }, 'open the live map')),
          h('div', { className: 'crew-map' }, h(LiveTab, { state, go, mini: true }))) : null,
        state.companies.length > 1 ? h('div', { className: 'crew-panel' }, h('h2', null, 'Your collectives'),
          state.companies.map(entry => h('button', { key: entry.id, className: 'crew-node', 'aria-current': entry.id === state.company, 'data-working': workingIn(state, entry) > 0 ? 'true' : undefined, onClick: () => { if (entry.id !== state.company) change(entry.id) } },
            h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': workingIn(state, entry) > 0 ? 'running' : entry.id === state.company ? 'done' : 'idle' }), h('span', { className: 'crew-name' }, collectiveLabel(state, entry)), h('span', { className: 'crew-meta' }, entry.id === state.company ? 'you are here' : 'switch'))))) : null,
        h('div', { className: 'crew-panel' }, h('h2', null, 'Good to know'),
          h('p', { className: 'crew-sub', style: { margin: '0 0 6px' } }, 'Press the microphone and talk, or type. The line under the box shows what will happen before anything does.'),
          h('p', { className: 'crew-sub', style: { margin: 0 } }, simple() ? 'This is the simple view. Settings (top right) switches to the full view with every screen.' : 'Press ? for everything you can say and the keyboard shortcuts.'))))
  }

  const PAGE_UPDATED = 'The Collective has been updated. Copy anything you are typing. Restart DSH, then press Reload to use the new page. Your agents and tasks are kept.'
  let pageFirst
  function pageNotice(before = {}, version) {
    const known = { ...(before ?? {}) }
    if (!version) return { ...known, show: false }
    if (!known.first) return { ...known, first: version, version, show: false }
    if (version === known.first) return { ...known, version, show: false }
    return { ...known, version, show: known.dismissed !== version }
  }
  function dismissPageNotice(before) {
    return { ...before, dismissed: before?.version, show: false }
  }

  function Page({ ctx }) {
    usePrefs()
    const [state, setState] = useState(undefined)
    const [error, setError] = useState('')
    const [update, setUpdate] = useState(() => (pageFirst ? { first: pageFirst } : {})) // the version this page started with outlives a redraw
    const [nav, setNav] = useState({ tab: undefined })
    const [bump, setBump] = useState(0)
    const [pop, setPop] = useState('')
    const root = useRef(null), focusRef = useRef(null), micRef = useRef(null), seen = useRef(null), live = useRef({})
    useEffect(() => {
      let alive = true, timer, tag = '', skipped = 0
      const tick = async () => {
        // nothing changed since last time: the server says so in a few bytes, and the page is left as it is
        try { const next = await api(tag && skipped < 20 ? `state?since=${tag}` : 'state'); if (alive && next.same) { skipped++; setError('') } else if (alive) { tag = next.tag ?? ''; skipped = 0; if (next.company && next.company !== company) setCompany(next.company); voiceInfo = next.voice ?? { installed: false }; setUpdate(before => { const now = pageNotice(before, next.pageVersion); pageFirst ??= now.first; return now }); setState(next); setError('') } }
        catch (cause) { if (alive) setError(String(cause.message || cause)) }
        if (alive) timer = setTimeout(tick, document.hidden ? 6000 : 1500)
      }
      tick()
      return () => { alive = false; clearTimeout(timer) }
    }, [bump])
    // Say out loud what newly needs the owner (only when they switched that on).
    useEffect(() => {
      if (!state) return
      const box = inboxOf(state)
      const now = new Set([...box.asks.map(approval => `ask:${approval.id}`), ...box.review.map(task => `review:${task.id}`), ...box.blocked.map(task => `blocked:${task.id}`)])
      const before = seen.current
      seen.current = { company: state.company, ids: now }
      lookedAt(state.company)
      if (!before || before.company !== state.company) { lastAsked = undefined; return } // another collective: nothing read out there yet
      const aloud = [] // everything new is said in one go, so no announcement cuts another off; a question comes last
      let asking
      for (const id of now) {
        if (before.ids.has(id)) continue
        const [kind, key] = id.split(':')
        const ask = kind === 'ask' ? box.asks.find(approval => approval.id === key) : undefined
        const words = kind === 'ask' ? `${ask?.by ?? 'An agent'} has a question for you.` : kind === 'review' ? `Task ${key.replace('T-', '')} is ready for you to check.` : `Task ${key.replace('T-', '')} is stuck.`
        notify(kind === 'ask' ? `${ask?.by ?? 'An agent'} asks: ${String(ask?.text ?? '').slice(0, 160)}` : `${words} ${state.tasks.find(task => task.id === key)?.title ?? ''}`)
        if (handsFree && ask) asking = ask; else aloud.push(words)
      }
      // one question at a time: the newest is read out in full and is the one a spoken answer goes to
      // A spoken answer goes to a question only once that question has been read out to the end. And a new question
      // does not push aside one that was read out and is still waiting: the owner may be answering it this moment.
      if (lastAsked && !(lastAsked.company === state.company && box.asks.some(entry => entry.id === lastAsked.id))) lastAsked = undefined // answered meanwhile
      const open = Boolean(lastAsked)
      if (asking && open) aloud.push(`${asking.by} also has a question. Answer the first one, then say "what needs me" to hear it.`)
      else if (asking) aloud.push(`${asking.by} asks: ${asking.text} Say approve, deny, or the number of a choice.`)
      if (aloud.length) {
        const company = state.company, id = asking && !open ? asking.id : undefined
        if (prefs.speak || handsFree) {
          const reading = readAloud(aloud.join(' ')), mark = hushes
          // only a question that was read out to its end, without being cut off, can be answered by voice; and it
          // never takes the place of another question that was read out meanwhile
          reading.then(() => { if (id && handsFree && hushes === mark && !lastAsked) lastAsked = { company, id } }, () => { /* not read out: not answerable by voice */ })
        }
      }
    }, [state])
    const go = next => setNav(previous => ({ ...previous, ...next }))
    const change = id => { setCompany(id); setState(undefined); setNav({ tab: undefined }); setBump(value => value + 1) }
    const shown = SCREENS.filter(entry => !simple() || entry[3] || entry[0] === (nav.tab ?? 'home'))
    live.current = { shown, go, pop, setPop }
    useEffect(() => {
      const onKey = event => {
        const page = root.current
        if (!page || !page.offsetParent || event.ctrlKey || event.metaKey || event.altKey) return
        const { shown, go, pop, setPop } = live.current
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? '') || event.target?.isContentEditable
        if (event.key === 'Escape') { if (pop) setPop(''); else if (typing && page.contains(event.target)) event.target.blur(); return }
        if (typing) return
        if (event.key === '/') { event.preventDefault(); focusRef.current?.focus() }
        else if (event.key === '?') setPop(pop === 'help' ? '' : 'help')
        else if (event.key === 'n') go({ tab: 'tasks', task: undefined })
        else if (event.key === 'm') micRef.current?.toggle()
        else if (/^[1-9]$/.test(event.key) && shown[Number(event.key) - 1]) go({ tab: shown[Number(event.key) - 1][0] })
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [])
    const frame = { ref: root, className: 'crew', 'data-look': lookOf(prefs.look)[0], 'data-deco': lookOf(prefs.look)[3] ? 'tech' : undefined, 'data-still': prefs.motion === false ? 'true' : undefined, 'data-mode': simple() ? 'simple' : 'full' }
    if (!state) return h('div', frame, h('style', null, CSS), h('p', { className: error ? 'crew-error' : 'crew-empty', style: { padding: 24 } }, error || 'Linking to the collective…'))
    const refresh = () => setBump(value => value + 1)
    const actions = { run: async meaning => {
      if (meaning.kind === 'nav') go(meaning.nav)
      else if (meaning.kind === 'task') { const title = titleFrom(meaning.words); const made = await api('tasks', 'POST', { title, description: meaning.words.length > title.length ? meaning.words : '', assignee: meaning.assignee }); go({ tab: 'tasks', task: made.id }) }
      else if (meaning.kind === 'accept') { await api(`tasks/${meaning.id}`, 'PATCH', { status: 'done' }); go({ tab: 'tasks', task: meaning.id }) }
      else if (meaning.kind === 'retry') { await tryAgain(meaning.id); go({ tab: 'tasks', task: meaning.id }) }
      else if (meaning.kind === 'stopall') await Promise.all(state.workers.filter(worker => worker.status === 'running').map(worker => api(`workers/${worker.id}/stop`, 'POST').catch(() => undefined)))
      else if (meaning.kind === 'company') change(meaning.id)
      else if (meaning.kind === 'mode') setPrefs({ mode: meaning.mode })
      else if (meaning.kind === 'help') setPop('help')
      else if (meaning.kind === 'search') go({ tab: 'tasks', find: meaning.query })
      return true
    } }
    const box = inboxOf(state)
    const needs = box.needs
    const tab = nav.tab ?? 'home'
    const running = state.workers.filter(worker => worker.status === 'running').length
    const busy = state.agents.filter(agent => agent.running.length).length
    const open = state.tasks.filter(task => task.status !== 'done' && task.status !== 'cancelled').length
    const badge = { inbox: needs, live: busy, runs: running, tasks: simple() ? open : 0 }
    const stat = (title, value, target, flags = {}) => h('button', { className: 'crew-stat', 'data-on': flags.on ? 'true' : undefined, 'data-alert': flags.alert ? 'true' : undefined, onClick: () => go({ tab: target }) }, h('small', null, title), h('b', null, value))
    return h('div', frame,
      h('style', null, CSS),
      h('div', { className: 'crew-top' },
        h('div', { className: 'crew-brand' },
          h('span', { className: 'crew-cube', 'data-busy': running ? 'true' : undefined, 'aria-hidden': true }, h('i', null, h('b'), h('b'), h('b'), h('b'), h('b'), h('b'))),
          h('h1', { className: 'crew-title' }, 'The Collective', h('small', null, busy ? `${busy} of ${state.agents.length} working` : running ? `${running} working` : state.agents.length ? `${state.agents.length} linked · all quiet` : 'no agents yet'))),
        h(CompanyPicker, { state, change }),
        h('div', { className: 'crew-stats' },
          stat('Working', String(running).padStart(2, '0'), 'live', { on: running > 0 }),
          stat('Open tasks', String(open).padStart(2, '0'), 'tasks'),
          stat('Needs you', String(needs).padStart(2, '0'), 'inbox', { alert: needs > 0 }),
          stat('This month', money(state.spendUsd), simple() ? 'live' : 'org')),
        h('button', { className: 'crew-btn', 'aria-pressed': pop === 'help', title: 'What you can say, and the shortcuts', onClick: () => setPop(pop === 'help' ? '' : 'help') }, 'Help'),
        h('button', { className: 'crew-btn', 'aria-pressed': pop === 'settings', onClick: () => setPop(pop === 'settings' ? '' : 'settings') }, 'Settings')),
      pop === 'settings' ? h(SettingsPop, { key: state?.company, close: () => setPop(''), state, refresh, change }) : pop === 'help' ? h(HelpPop, { close: () => setPop('') }) : null,
      update.show ? h('div', { className: 'crew-update', role: 'status' },
        h('p', null, PAGE_UPDATED),
        h('div', { className: 'crew-inline' },
          h('button', { className: 'crew-btn', 'data-main': 'true', onClick: () => window.location.reload() }, 'Reload'),
          h('button', { className: 'crew-btn', onClick: () => setUpdate(before => dismissPageNotice(before)) }, 'Not now'))) : null,
      h('div', { className: 'crew-main' },
        h('nav', { className: 'crew-rail', 'aria-label': 'Screens' },
          shown.map(([key, full, plain], index) => h('button', { key, className: 'crew-nav', 'aria-current': tab === key ? 'page' : undefined, onClick: () => go({ tab: key }) },
            h('i', null, String(index + 1).padStart(2, '0')), simple() ? plain : full, badge[key] ? h('em', { 'data-k': key === 'inbox' ? 'alert' : undefined }, badge[key]) : null)),
          h('div', { className: 'crew-rail-foot' },
            h('button', { className: 'crew-nav', onClick: () => setPrefs({ mode: simple() ? 'full' : 'simple' }), title: simple() ? 'Show every screen and setting' : 'Show only the screens you need, with tips' }, h('i', null, simple() ? '+' : '−'), simple() ? 'Show more' : 'Show less'))),
        h('div', { className: 'crew-view' },
          error ? h('p', { className: 'crew-error' }, error) : null,
          tab === 'home' ? null : h('div', { className: 'crew-cmdrow' }, h(CommandBar, { state, actions, focusRef, micRef })),
          h(Hint, { id: tab }),
          tab === 'home' ? h(Home, { state, go, actions, refresh, change, focusRef, micRef })
            : tab === 'inbox' ? h(Inbox, { state, go })
            : tab === 'tasks' ? h(TasksTab, { state, nav, go })
            : tab === 'models' ? h(ModelsTab, { key: `models-${state.modelBook?.models?.length ?? 0}`, state, refresh, go })
            : tab === 'goals' ? h(GoalsTab, { state, nav, go, refresh })
            : tab === 'builder' ? h(BuilderTab, { state, go, refresh, change: id => { setCompany(id); setState(undefined); setNav({ tab: 'home' }); setBump(value => value + 1) } })
            : tab === 'routines' ? h(RoutinesTab, { state, go, refresh })
            : tab === 'live' ? h(LiveTab, { state, go })
            : tab === 'org' ? h(OrgTab, { state, nav, go, refresh })
            : h(RunsTab, { state, nav, go, ctx }))))
  }

  const inject = ['slots']
  function apply(ctx) {
    ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, inject: () => ({}) }, () => h(Page, { ctx })))
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 11, label: () => 'The Collective' }, CrewIcon))
  }
  // `interpret` is handed out as well so the command line can be tested without a browser; `taskNext` and `stepWords` for the "What now?" strip.
  return { inRank, apply, inject, interpret, setPrefs, hearSpoken, asked, taskNext, stepWords, WhatNow, tryAgain, failedHelp, reviewCard, TRY_AGAIN, TryAgain, FailedHelp, ReviewCard, toolCheckWords, toolCheckSummary, checkChosenTools, pageNotice, dismissPageNotice, PAGE_UPDATED, SetupCard, latestWords, foldWords, LatestWords, inboxOf, collectiveLabel, Inbox, CompanyPicker, Home, AgentPanel, OrgTab, TasksTab, LiveTab, screenName }
} })
