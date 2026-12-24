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

.crew-queen-session { height: 520px; min-height: 320px; resize: vertical; overflow: hidden; display: flex; flex-direction: column; border: 1px solid var(--line); margin-top: 8px; background: var(--dsw-alias-bg-layer-1, var(--panel)); color: var(--dsw-alias-text-primary, var(--ink)); }
.crew-queen-session > * { flex: 1; min-height: 0; }
/* ---- top bar */
.crew-top { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding: 10px 16px; border-bottom: 1px solid var(--line); background: var(--panel); }
.crew-brand { display: flex; align-items: center; gap: 12px; }
.crew-title { margin: 0; font-size: 14px; font-weight: 600; text-transform: var(--caps); letter-spacing: var(--track); color: var(--live); white-space: nowrap; }
.crew-title small { display: block; font-size: 10.5px; font-weight: 400; color: var(--ink3); letter-spacing: .06em; }
.crew-reconnect { flex: none; padding: 3px 9px; border: 1px solid var(--warn); border-radius: 9px; color: var(--warn-text, var(--warn)); background: color-mix(in srgb, var(--warn) 14%, transparent); font-size: 10.5px; font-weight: 700; text-transform: var(--caps); letter-spacing: var(--track); white-space: nowrap; }
.crew-tools { flex: 1 1 0; min-width: 120px; max-width: max-content; font-size: 10.5px; color: var(--ink3); letter-spacing: .06em; font-variant-numeric: tabular-nums; }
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
.crew-update[data-kind='limit'] { border-left: 3px solid var(--warn); background: color-mix(in srgb, var(--warn) 8%, var(--panel)); }
.crew-update[data-kind='limit'] .crew-btn { border-color: var(--warn); }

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
.crew-ev[data-k='result'] span, .crew-ev[data-k='info'] span, .crew-ev[data-k='note'] span, .crew-ev[data-k='thinking'] span { color: var(--ink3); }
.crew-ev[data-k='error'] span { color: var(--bad); }
.crew-activity-fold { margin: 0; color: var(--ink3); }
.crew-activity-fold > summary { cursor: pointer; color: var(--ink3); }
.crew-activity-fold > summary:hover { color: var(--ink2); }
.crew-thinking > summary { padding: 1px 0; font-size: 11px; line-height: 18px; }
.crew-thinking-lines { margin: 3px 0 6px; padding-left: 10px; border-left: 1px solid var(--line); }
.crew-result-full { margin: 2px 0 7px; padding: 6px 8px; max-width: 100%; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--ink2); background: var(--panel); border-left: 1px solid var(--line); font: inherit; }
.crew-feed-fold > summary { display: list-item; width: 100%; }
.crew-feed-result-body { padding: 3px 0 7px 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.crew-feed-result-body .crew-link { font-size: 11px; }
.crew-error { color: var(--bad); margin: 8px 0; }
.crew-row { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
.crew-scroll { overflow: auto; padding: 12px 0 32px 16px; min-width: 0; }
.crew-pane { overflow: auto; padding: 12px 12px 24px 0; border-right: 1px solid var(--line); }
.crew-group { margin: 14px 0 4px; font-size: 11px; font-weight: 600; color: var(--ink2); display: flex; gap: 6px; text-transform: var(--caps); letter-spacing: .06em; }
.crew-group:first-child { margin-top: 0; }
.crew-pills { gap: 6px; margin-bottom: 12px; } .crew-pill-n { margin-left: 6px; font-variant-numeric: tabular-nums; opacity: .75; }
.crew-chip { display: inline-block; padding: 0 7px; border-radius: var(--radius); font-size: 11px; line-height: 18px; white-space: nowrap; border: 1px solid var(--line2); color: var(--ink2); text-transform: var(--caps); letter-spacing: .04em; }
.crew:not([data-deco='tech']) .crew-chip { border-radius: 9px; border: 0; background: var(--hover); }
.crew-chip[data-s='in_progress'], .crew-chip[data-s='running'] { color: var(--live); border-color: var(--live); }
.crew-chip[data-s='in_review'] { color: var(--warn); border-color: var(--warn); }
.crew-chip[data-kind='filter'] { display: inline-flex; align-items: center; gap: 6px; line-height: 24px; color: var(--warn-text, var(--warn)); border-color: var(--warn); }
.crew-chip[data-kind='filter'] button { font: inherit; font-weight: 700; color: inherit; background: transparent; border: 0; padding: 0 2px; cursor: pointer; }
.crew-chip[data-s='hold'] { flex: none; color: var(--warn-text, var(--warn)); border-color: var(--warn); font-weight: 700; }
.crew:not([data-deco='tech']) .crew-chip[data-s='hold'] { background: color-mix(in srgb, var(--warn) 18%, transparent); }
.crew-btn[data-k='hold'] { color: var(--warn-text, var(--warn)); border-color: var(--warn); }
.crew-btn[data-k='hold'][aria-pressed='true'], .crew-btn[data-k='hold'][aria-pressed='true']:hover { color: var(--on-warn, var(--on-live)); background: var(--warn); border-color: var(--warn); box-shadow: none; }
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
.crew-live .agent[data-s='hold'] .disc { stroke: var(--warn); stroke-width: 2; stroke-dasharray: 6 5; }
.crew-live .agent[data-s='hold'] .core { fill: var(--warn); }
.crew-live .agent[data-s='hold'] text.sub { fill: var(--warn); }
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
.crew-queen-morning { grid-column: 1 / -1; }
.crew-queen-morning-list { margin: 8px 0 0; padding-left: 24px; }
.crew-queen-morning-list > li { padding: 8px 0; border-top: 1px solid var(--line); }
.crew-queen-morning-list > li:first-child { border-top: 0; }
.crew-queen-morning-list h4 { margin: 0 0 4px; font-size: 13px; }
.crew-queen-morning-list p { margin: 2px 0; overflow-wrap: anywhere; }
.crew-queen-morning-asked { white-space: pre-line; }
.crew-queen-morning-list .crew-link { display: block; margin: 2px 0 6px; }
.crew-queen-morning-list .crew-btn[data-main='true'] { margin-top: 6px; }
.crew-queen-chat .crew-thread { max-height: 320px; overflow: auto; }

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
/* ---- Layout: Improved (begin). The Layout choice in Settings. Every rule in this block starts with
   .crew[data-layout='next'], so with Layout on Today (no data-layout on the page) not one of them applies.
   Only add lines here, and keep the block above the two "stay still" rules that follow it: those must stay last. */
/* the open task: the What now box carries its own heading, on a line of its own */
.crew[data-layout='next'] .crew-now-title { flex: 1 1 100%; font-size: 12px; line-height: 18px; font-weight: 700; text-transform: var(--caps); letter-spacing: var(--track); color: var(--ink); }
/* the Team map: a mark inside each square says its state without colour (stuck: a cross, paused: two bars, working: a
   larger lit square, not linked: a slash), and the words under a square are large enough to read */
.crew[data-layout='next'] .crew-live .mark { fill: none; stroke: var(--bad); stroke-width: 3; pointer-events: none; }
.crew[data-layout='next'] .crew-live .mark.bars { fill: var(--warn); stroke: none; }
.crew[data-layout='next'] .crew-live .agent[data-s='off'] .mark { stroke: var(--ink2); stroke-width: 2; }
.crew[data-layout='next'] .crew-live .agent[data-s='off'] .disc { opacity: 1; }
/* ... the words are drawn at one calm size on the screen whatever the size of the map: the page tells the styles how many
   map units one screen pixel is (--map-k), and the words are drawn that much larger or smaller. A name is 15px on a map
   with room and 13px on a map drawn small; the lines under it are 12 to 12.5px. They start just under the square. */
.crew[data-layout='next'] .crew-live .words { transform: translate(0, 32px) scale(var(--map-k, 1)); }
.crew[data-layout='next'] .crew-live .agent[data-s='running'] .words { transform: translate(0, 46px) scale(var(--map-k, 1)); }
.crew[data-layout='next'] .crew-live text.name, .crew[data-layout='next'][data-deco='tech'] .crew-live text.name { font-size: clamp(13px, calc(19px - 3px * var(--map-k, 1)), 15px); font-weight: 600; letter-spacing: clamp(0em, calc(.09em - .045em * var(--map-k, 1)), .045em); }
.crew[data-layout='next'] .crew-live text.sub, .crew[data-layout='next'] .crew-live text.model, .crew[data-layout='next'] .crew-live text.doing, .crew[data-layout='next'] .crew-live text.stat, .crew[data-layout='next'] .crew-live .agent text.within, .crew[data-layout='next'] .crew-live .agent .fold text { font-size: clamp(12px, calc(13.5px - .75px * var(--map-k, 1)), 12.5px); }
.crew[data-layout='next'] .crew-live text.model { font-weight: 400; }
/* ... its number in the team sits just over the square, the same size as the lines */
.crew[data-layout='next'] .crew-live .agent > text.sub { transform: translate(0, -32px) scale(var(--map-k, 1)); }
.crew[data-layout='next'] .crew-live .agent[data-s='running'] > text.sub { transform: translate(0, -46px) scale(var(--map-k, 1)); }
/* ... on the small map on Home, how many are folded inside a lead is beside its square */
.crew[data-layout='next'] .crew-live .agent > text.sub.more { text-anchor: start; transform: translate(36px, 0) scale(var(--map-k, 1)); }
/* ... with no agent at the top, the words for your own square sit under it like everyone else's, at the same size */
.crew[data-layout='next'] .crew-live .you > text { transform: translate(0, 36px) scale(var(--map-k, 1)); paint-order: stroke; stroke: var(--bg); stroke-width: 3px; stroke-linejoin: round; }
/* ... and a word that would touch another word, a square, a fold mark or the map's buttons is not drawn (the page takes the
   lesser lines off first and the name last; the full words are still in the tip of each square and on its Agents page) */
.crew[data-layout='next'] .crew-live text[data-quiet] { opacity: 0; }
.crew[data-layout='next'] .crew-live .agent[data-s='paused'] .words text.sub { fill: var(--warn); }
.crew[data-layout='next'] .crew-live .agent[data-s='hold'] .words text.sub { fill: var(--warn); }
/* -- round two's styling. Three parts: 1 for all nine looks (sizes, room, what comes first, press areas), 2 for the five
   machine looks only (what glows, line weights, the warning frame, corner marks), 3 for narrow screens and phones.
   Nothing in here moves: no animation and no transition. Every colour comes from the look's own values. */
/* names for the sizes and the room, and a few colours made from each look's own; nothing glows unless a machine look says so below */
.crew[data-layout='next'] { --fs-small: 12px; --fs-detail: 13px; --fs-body: 14px; --lh-body: 22px; --fs-lead: 15px; --fs-head: 17px; --fs-hello: 20px; --pad: 16px; --gap: 20px; --edge: 3px;
  --on-warn: var(--on-live); --warn-text: var(--warn); --quiet: var(--line2); --panel-quiet: color-mix(in srgb, var(--panel) 55%, var(--bg)); --warn-wash: color-mix(in srgb, var(--warn) 7%, var(--panel)); --bad-line: color-mix(in srgb, var(--bad) 55%, var(--panel)); --bad-text: color-mix(in srgb, var(--bad) 80%, var(--ink));
  --glow-soft: none; --glow-warn: none; --glow-text: none; --ok: var(--good);
  font-size: var(--fs-body); line-height: var(--lh-body); }
/* the five machine looks make their glow, grid and scan lines from their own colours, and get brighter lines and brighter quiet text */
.crew[data-layout='next'][data-deco='tech'] { --glow: 0 0 2px color-mix(in srgb, var(--live) 85%, transparent), 0 0 12px color-mix(in srgb, var(--live) 55%, transparent); --glow-soft: 0 0 7px color-mix(in srgb, var(--live) 30%, transparent); --glow-warn: 0 0 2px color-mix(in srgb, var(--warn) 70%, transparent), 0 0 16px color-mix(in srgb, var(--warn) 36%, transparent); --glow-text: 0 0 10px color-mix(in srgb, var(--live) 50%, transparent); --grid: color-mix(in srgb, var(--line) 30%, transparent); --scan: color-mix(in srgb, var(--live) 1.6%, transparent); }
.crew[data-layout='next'][data-look='borg'] { --line: #164d30; --line2: #2a8f55; --ink2: #a9e6c3; --ink3: #7fc49e; }
.crew[data-layout='next'][data-look='amber'] { --line: #603900; --line2: #9e6200; --ink2: #eaba75; --ink3: #bf965b; --warn-text: #ffba94; --on-warn: #000; }
.crew[data-layout='next'][data-look='ice'] { --line: #164e7c; --line2: #257db9; --ink2: #a7d7f2; --ink3: #7eaecd; }
.crew[data-layout='next'][data-look='alert'] { --line: #72151f; --line2: #c82939; --ink2: #f6b2b2; --ink3: #cb8989; }
.crew[data-layout='next'][data-look='neon'] { --line: #522197; --line2: #af3cd3; --ink2: #d9bcf9; --ink3: #a98ed0; }
/* the calm looks: the faintest text and the warning colour are made strong enough to read on every surface of the look */
.crew[data-layout='next'][data-look='midnight'] { --ink3: #959cb1; }
.crew[data-layout='next'][data-look='paper'] { --ink3: #5d5546; --warn: #8a5600; --live: #9c3f1b; --good: #2a7046; }
/* Plain takes its colours from the host: the faintest text uses the host's second text colour, and words on a filled button take the colour of the host's own surface, so they read on a dark host as well as on a light one */
.crew[data-layout='next'][data-look='plain'] { --ink3: var(--dsw-alias-label-secondary); --on-live: var(--dsw-alias-bg-layer-1, Canvas); }

/* -- 1 · all nine looks: one type scale (nothing under 12px) and one spacing scale */
.crew[data-layout='next'] :focus-visible { outline-offset: 2px; }
.crew[data-layout='next'] .crew-btn { font-size: var(--fs-small); line-height: 18px; padding: 6px 14px; min-height: 32px; }
.crew[data-layout='next'] .crew-btn:active { background: var(--active); }
/* the main button of a card: the only filled shape in it */
.crew[data-layout='next'] .crew-btn[aria-pressed='true'], .crew[data-layout='next'] .crew-btn[data-main='true'] { font-weight: 700; padding-left: 20px; padding-right: 20px; }
.crew[data-layout='next'] .crew-btn[aria-pressed='true']:active, .crew[data-layout='next'] .crew-btn[data-main='true']:active { background: color-mix(in srgb, var(--live) 80%, var(--ink)); }
.crew[data-layout='next'] .crew-btn.crew-danger:active { background: color-mix(in srgb, var(--bad) 14%, transparent); }
.crew[data-layout='next'] .crew-btn.crew-big { padding: 10px 22px; font-size: var(--fs-body); }
.crew[data-layout='next'] .crew-looks .crew-btn, .crew[data-layout='next'] .crew-seg .crew-btn { padding-left: 10px; padding-right: 10px; }
.crew[data-layout='next'] .crew-link { text-decoration-thickness: 1px; text-underline-offset: 4px; }
.crew[data-layout='next'] input[type=text], .crew[data-layout='next'] input[type=number], .crew[data-layout='next'] input:not([type]), .crew[data-layout='next'] select, .crew[data-layout='next'] textarea { padding: 7px 10px; }
.crew[data-layout='next'] input[type=text], .crew[data-layout='next'] input[type=number], .crew[data-layout='next'] input:not([type]), .crew[data-layout='next'] select { min-height: 36px; }
.crew[data-layout='next'] .crew-mic[data-big='true'] { width: 56px; height: 56px; }
.crew[data-layout='next'] .crew-mic-note, .crew[data-layout='next'] .crew-kbd, .crew[data-layout='next'] .crew-chip, .crew[data-layout='next'] .crew-hit-where, .crew[data-layout='next'] .crew-hit-text, .crew[data-layout='next'] .crew-event, .crew[data-layout='next'] .crew-doing, .crew[data-layout='next'] .crew-msg-head, .crew[data-layout='next'] .crew-files, .crew[data-layout='next'] .crew-cmd-means, .crew[data-layout='next'] .crew-field > small, .crew[data-layout='next'] .crew-pop p, .crew[data-layout='next'] .crew-diff { font-size: var(--fs-small); line-height: 18px; }
.crew[data-layout='next'] .crew-field > span:not(.crew-voice), .crew[data-layout='next'] .crew-label, .crew[data-layout='next'] .crew-group, .crew[data-layout='next'] .crew-fold > summary, .crew[data-layout='next'] .crew-activity-fold > summary, .crew[data-layout='next'] .crew-pop h3, .crew[data-layout='next'] .crew-step i { font-size: var(--fs-small); line-height: 18px; }
.crew[data-layout='next'] .crew-chip { line-height: 20px; padding: 0 8px; }
.crew[data-layout='next'] .crew-empty { padding: 28px 0; }
/* a placeholder line with no words in it takes no room and draws no rule or dash */
.crew[data-layout='next'] .crew-empty:empty { display: none; }
/* top bar and the rail */
.crew[data-layout='next'] .crew-top { padding: 12px 20px; gap: 16px; }
.crew[data-layout='next'] .crew-update { padding: 10px 20px; }
.crew[data-layout='next'] .crew-title { font-size: 15px; line-height: 20px; }
.crew[data-layout='next'] .crew-title small { font-size: var(--fs-small); line-height: 16px; }
.crew[data-layout='next'] .crew-tools { font-size: var(--fs-small); line-height: 16px; }
.crew[data-layout='next'] .crew-stat { padding: 4px 12px 5px; min-width: 96px; line-height: 18px; }
.crew[data-layout='next'] .crew-stat small { font-size: var(--fs-small); line-height: 16px; }
.crew[data-layout='next'] .crew-stat b { font-size: 16px; line-height: 20px; }
.crew[data-layout='next'] .crew-rail { width: 220px; padding: 16px 10px; gap: 4px; }
.crew[data-layout='next'] .crew-nav { font-size: 13px; line-height: 20px; padding: 8px 10px; gap: 10px; }
.crew[data-layout='next'] .crew-nav i { font-size: var(--fs-small); width: 20px; }
.crew[data-layout='next'] .crew-nav em { font-size: var(--fs-small); line-height: 18px; min-width: 22px; text-align: center; padding: 0 6px; }
.crew[data-layout='next'] .crew-view { padding: 0 24px; }
.crew[data-layout='next'] .crew-cmdrow { padding-top: 14px; }
.crew[data-layout='next'] .crew-cmd-box { padding-left: 12px; }
.crew[data-layout='next'] .crew-cmd-box input, .crew[data-layout='next'] .crew-cmd-box textarea { min-height: 0; }
.crew[data-layout='next'] .crew-cmd-means { gap: 6px 14px; margin-top: 8px; }
.crew[data-layout='next'] .crew-cmdrow .crew-cmd-means { margin-top: 2px; }
/* Home: Needs you is drawn first when something waits (the page puts it there), the order box under it */
.crew[data-layout='next'] .crew-home { gap: var(--gap) 24px; padding: 20px 0 40px; }
.crew[data-layout='next'] .crew-home-col { gap: var(--gap); }
.crew[data-layout='next'] .crew-hello { font-size: var(--fs-hello); line-height: 28px; margin: 4px 0 -8px; }
.crew[data-layout='next'] .crew-hello small { font-size: var(--fs-body); line-height: var(--lh-body); margin-top: 4px; }
.crew[data-layout='next'] .crew-panel { padding: var(--pad) 18px 18px; }
.crew[data-layout='next'] .crew-panel > h2 { margin: 0 0 12px; font-size: var(--fs-small); line-height: 20px; gap: 10px; }
.crew[data-layout='next'] .crew-panel > h2 .crew-link { font-size: var(--fs-small); }
.crew[data-layout='next'] .crew-panel[data-k='alert'] > h2 { font-size: var(--fs-body); }
.crew[data-layout='next'] .crew-panel[data-k='alert'] .crew-card { margin-bottom: 10px; padding: 12px 16px 14px; }
.crew[data-layout='next'] .crew-panel[data-k='alert'] .crew-quote, .crew[data-layout='next'] .crew-panel[data-k='alert'] .crew-rc-text { margin-bottom: 12px; }
.crew[data-layout='next'] .crew-panel > p.crew-sub { max-width: 68ch; }
.crew[data-layout='next'] .crew-cmd[data-big='true'] { gap: 12px; }
.crew[data-layout='next'] .crew-cmd[data-big='true'] .crew-cmd-box { padding: 4px 12px 8px 14px; }
.crew[data-layout='next'] .crew-cmd-box textarea { font-size: var(--fs-lead); line-height: 24px; min-height: 76px; }
.crew[data-layout='next'] .crew-cmd[data-big='true'] .crew-cmd-box > span { font-size: var(--fs-lead); line-height: 24px; }
.crew[data-layout='next'] .crew-item { padding: 8px 0; gap: 12px; }
.crew[data-layout='next'] .crew-panel[data-k='alert'] .crew-item { padding: 10px 0 0; }
.crew[data-layout='next'] .crew-node { padding: 6px 10px; gap: 2px; }
.crew[data-layout='next'] .crew-line { gap: 10px; }
.crew[data-layout='next'] .crew-meta { font-size: var(--fs-detail); }
.crew[data-layout='next'] .crew-doing { padding-left: 18px; }
.crew[data-layout='next'] .crew-step { padding: 12px 14px; }
.crew[data-layout='next'] .crew-step b { font-size: var(--fs-lead); }
/* cards that ask something: title, words, then one row of buttons with the main one first */
.crew[data-layout='next'] .crew-card { padding: 14px 16px 16px; margin: 0 0 14px; }
.crew[data-layout='next'] .crew-card h3 { margin: 0 0 6px; font-size: var(--fs-lead); line-height: 24px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.crew[data-layout='next'] .crew-card h3 .crew-btn { margin-left: 0 !important; min-height: 26px; padding: 2px 8px; font-weight: 400; }
.crew[data-layout='next'] .crew-rc-head { gap: 2px 12px; margin-bottom: 6px; }
.crew[data-layout='next'] .crew-rc-head b { font-size: var(--fs-lead); line-height: 24px; }
.crew[data-layout='next'] .crew-card .crew-sub { font-size: var(--fs-detail); }
.crew[data-layout='next'] .crew-quote, .crew[data-layout='next'] .crew-rc-text { margin: 2px 0 14px; max-width: 76ch; }
.crew[data-layout='next'] .crew-card .crew-inline { gap: 10px; }
.crew[data-layout='next'] .crew-card .crew-inline > .crew-inline { flex: 1 1 320px !important; margin-top: 0 !important; order: -1; }
/* section headings: room above, the count beside the words */
.crew[data-layout='next'] .crew-view > .crew-scroll { padding-top: 12px; }
.crew[data-layout='next'] .crew-group { margin: 26px 0 10px; align-items: center; gap: 10px; }
.crew[data-layout='next'] .crew-scroll > .crew-group:first-child, .crew[data-layout='next'] .crew-inbox > div:first-child > .crew-group { margin-top: 0; }
.crew[data-layout='next'] .crew-label { margin: 26px 0 10px; }
.crew[data-layout='next'] p.crew-hint { margin: -4px 0 12px; }
.crew[data-layout='next'] .crew-inbox .crew-card { max-width: none; }
.crew[data-layout='next'] .crew-inbox > div > .crew-node { padding: 10px 14px; }
/* the open task: What now is read first, then what was said, then the thread */
.crew[data-layout='next'] .crew-pane { padding: 8px 16px 24px 0; }
.crew[data-layout='next'] .crew-pane .crew-group { margin-top: 20px; }
.crew[data-layout='next'] .crew-pane .crew-node { padding: 8px 10px; }
.crew[data-layout='next'] .crew-body > .crew-scroll { padding: 10px 0 40px 22px; }
.crew[data-layout='next'] .crew-h2, .crew[data-layout='next'] .crew-dname { font-size: var(--fs-head); line-height: 26px; }
.crew[data-layout='next'] .crew-now { display: block; margin-top: 14px; padding: 14px 18px 16px; max-width: 860px; }
.crew[data-layout='next'] .crew-now .crew-now-title { display: block; margin-bottom: 4px; }
.crew[data-layout='next'] .crew-now > p { margin: 0 0 10px; max-width: 76ch; }
.crew[data-layout='next'] .crew-now > p.crew-now-ask { font-size: 16px; line-height: 24px; font-weight: 600; color: var(--ink); }
.crew[data-layout='next'] .crew-now > .crew-inline:last-child, .crew[data-layout='next'] .crew-now > p:last-child { margin-bottom: 0; }
.crew[data-layout='next'] .crew-now > .crew-now-words { font-size: 16px; line-height: 24px; font-weight: 600; margin: 0 0 14px; }
.crew[data-layout='next'] .crew-now-ask { font-weight: 400; }
.crew[data-layout='next'] .crew-now .crew-inline { gap: 10px; }
.crew[data-layout='next'] .crew-now .crew-btn[data-main='true'] { padding: 9px 24px; font-size: 13px; }
.crew[data-layout='next'] .crew-said { margin-top: 12px; padding: 12px 18px 14px; max-width: 860px; }
.crew[data-layout='next'] .crew-said-head { gap: 12px; }
.crew[data-layout='next'] .crew-said-head span { font-size: var(--fs-detail); }
.crew[data-layout='next'] .crew-said-text { margin: 6px 0; max-width: 76ch; }
.crew[data-layout='next'] .crew-desc { max-width: 76ch; margin-bottom: 4px; }
.crew[data-layout='next'] .crew-thread { gap: 10px; }
.crew[data-layout='next'] .crew-msg { padding: 10px 14px 12px; }
.crew[data-layout='next'] .crew-msg-head { gap: 12px; margin-bottom: 2px; font-variant-numeric: tabular-nums; }
.crew[data-layout='next'] .crew-msg-head b { font-size: var(--fs-body); }
.crew[data-layout='next'] .crew-msg-body { max-width: 76ch; }
.crew[data-layout='next'] .crew-event { font-variant-numeric: tabular-nums; }
.crew[data-layout='next'] .crew-task, .crew[data-layout='next'] .crew-log { padding: 10px 12px; }
.crew[data-layout='next'] .crew-log { font-size: var(--fs-small); line-height: 20px; }
.crew[data-layout='next'] .crew-ev { grid-template-columns: 68px 1fr; padding: 1px 0; }
.crew[data-layout='next'] .crew-form > .crew-inline { gap: 10px; margin-top: 10px !important; }
.crew[data-layout='next'] .crew-form > .crew-inline > .crew-sub { font-size: var(--fs-detail); line-height: 18px; flex: 1 1 260px; }
/* pop-up panels, tips, Transmissions */
.crew[data-layout='next'] .crew-pop { padding: 18px 20px; }
.crew[data-layout='next'] .crew-pop h2 { font-size: 13px; margin-bottom: 14px; }
.crew[data-layout='next'] .crew-pop h3 { margin: 18px 0 8px; }
.crew[data-layout='next'] .crew-hint:not(p) { padding: 10px 36px 10px 14px; }
.crew[data-layout='next'] .crew-live-head small { font-size: var(--fs-small); line-height: 18px; }
.crew[data-layout='next'] .crew-feed { font-size: var(--fs-small); line-height: 18px; }
.crew[data-layout='next'] .crew-feed h2 { padding: 14px 14px 10px; }
.crew[data-layout='next'] .crew-feed-list { padding: 0 14px 14px; }
.crew[data-layout='next'] .crew-feed-line { padding: 3px 0; }

/* the cube takes the warning colour while something waits for you (the Needs you number says the same in words) */
.crew[data-layout='next'] .crew-cube[data-alert='true'] b { border-color: var(--warn); background: color-mix(in srgb, var(--warn) 7%, transparent); box-shadow: none; }
/* the cube rests at an angle, so it reads as a cube when nothing turns it */
.crew[data-layout='next'] .crew-cube i { transform: rotateX(-24deg) rotateY(-32deg); }
/* a reply box on a card keeps its Send button beside it */
.crew[data-layout='next'] .crew-card .crew-inline > .crew-inline { flex-wrap: nowrap; }
.crew[data-layout='next'] .crew-card .crew-inline > .crew-inline > .crew-voice { min-width: 0; }
/* a button that is both the main one and a dangerous one ("Yes, keep this one"): filled in the danger colour, with words you can read on it */
.crew[data-layout='next'] .crew-btn.crew-danger[data-main='true'], .crew[data-layout='next'] .crew-btn.crew-danger[data-main='true']:hover { color: var(--on-live); background: var(--bad); border-color: var(--bad); }
.crew[data-layout='next'] .crew-btn:disabled { opacity: 1; color: var(--ink3); background: transparent; border-color: var(--line2); border-style: dashed; font-weight: 400; }
/* what changed in the files: added and removed lines in the look's own good and bad colours */
.crew[data-layout='next'] .crew-diff span[data-k='add'] { color: var(--good); }
.crew[data-layout='next'] .crew-diff { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--bg); }
.crew[data-layout='next'] .crew-files { font-size: var(--fs-small); line-height: 18px; gap: 4px 14px; }
/* a question that asks "are you sure" (keep this attempt, stop or drop them all) is a warning: the warning edge, never the What now heading or its live edge */
.crew[data-layout='next'] .crew-now:not(:has(> .crew-now-title)) { border-left-color: var(--warn); }
/* on an attempt card only Keep this one is filled; What changed, when open, is an outlined button that looks pressed in */
.crew[data-layout='next'] .crew-steps > .crew-card .crew-btn[aria-pressed='true']:not([data-main='true']), .crew[data-layout='next'] .crew-steps > .crew-card .crew-btn[aria-pressed='true']:not([data-main='true']):hover { color: var(--ink); background: var(--active); border-color: var(--line2); font-weight: 400; box-shadow: none; padding-left: 14px; padding-right: 14px; }
/* the button above a list that shows what is open beside it (New task, Add agent) looks pressed in, not filled, so the one filled button is the one that acts */
.crew[data-layout='next'] .crew-pane .crew-inline > .crew-btn[aria-pressed='true'], .crew[data-layout='next'] .crew-pane .crew-inline > .crew-btn[aria-pressed='true']:hover { color: var(--ink); background: var(--active); border-color: var(--live); font-weight: 600; box-shadow: none; padding-left: 14px; padding-right: 14px; }
.crew[data-layout='next'] .crew-pane .crew-inline > .crew-btn[data-k='hold'][aria-pressed='true'], .crew[data-layout='next'] .crew-pane .crew-inline > .crew-btn[data-k='hold'][aria-pressed='true']:hover { color: var(--on-warn, var(--on-live)); background: var(--warn); border-color: var(--warn); }
/* Needs you: what a boss is already handling is folded away and quiet, with no warning edge */
.crew[data-layout='next'] .crew-inbox > details.crew-card { margin-top: 26px; padding: 4px 16px; }
.crew[data-layout='next'] .crew-inbox > details.crew-card > summary { cursor: pointer; padding: 8px 0; min-height: 36px; font-size: var(--fs-detail); font-weight: 600; color: var(--ink2); }
.crew[data-layout='next'] .crew-inbox > details.crew-card > summary:hover { color: var(--ink); }
.crew[data-layout='next'] .crew-inbox > details.crew-card[open] { padding-bottom: 6px; }
.crew[data-layout='next'] .crew-inbox > details.crew-card > .crew-card { margin: 6px 0 10px; }
/* the bar under the top when something about the computer needs you (the disk is nearly full, a tool has reached its limit) or the page was updated */
.crew[data-layout='next'] .crew-update { align-items: center; }
.crew[data-layout='next'] .crew-update p { max-width: 120ch; }
.crew[data-layout='next'] .crew-update[data-kind='limit'], .crew[data-layout='next'] .crew-update[data-kind='disk'] { padding-left: 17px; border-left: var(--edge) solid var(--warn); border-top: 1px solid var(--warn); margin-top: -1px; }
.crew[data-layout='next'] .crew-update[data-kind='limit'] p, .crew[data-layout='next'] .crew-update[data-kind='disk'] p { display: flex; align-items: flex-start; gap: 10px; color: var(--ink); font-weight: 600; }
.crew[data-layout='next'] .crew-update[data-kind='limit'] p::before, .crew[data-layout='next'] .crew-update[data-kind='disk'] p::before { content: '!'; flex: none; width: 22px; margin-top: 1px; text-align: center; font-weight: 700; line-height: 20px; color: var(--warn-text); border: 1px solid var(--warn); border-radius: var(--radius); }
/* several attempts at one task: the attempts side by side, each a card with its state on the first line */
.crew[data-layout='next'] .crew-panel > p { margin: 0 0 10px; max-width: 76ch; }
.crew[data-layout='next'] .crew-panel > p.crew-hint { margin: -4px 0 10px; }
.crew[data-layout='next'] .crew-panel > .crew-inline { gap: 10px; margin: 0 0 12px; }
.crew[data-layout='next'] .crew-panel > .crew-now { margin: 0 0 14px; }
.crew[data-layout='next'] .crew-panel > .crew-steps { grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 12px; align-items: start; }
.crew[data-layout='next'] .crew-steps > .crew-card { margin: 0; max-width: none; min-width: 0; padding: 14px 16px 16px; }
.crew[data-layout='next'] .crew-steps > .crew-card > .crew-inline:first-child { justify-content: space-between; gap: 6px 10px; margin-bottom: 8px; }
.crew[data-layout='next'] .crew-steps > .crew-card > .crew-inline:first-child h3 { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.crew[data-layout='next'] .crew-steps > .crew-card > p, .crew[data-layout='next'] .crew-steps > .crew-card > div > p { margin: 0 0 6px; overflow-wrap: anywhere; }
.crew[data-layout='next'] .crew-steps > .crew-card > div > div.crew-sub { padding-left: 12px; overflow-wrap: anywhere; font-size: var(--fs-small); line-height: 18px; color: var(--ink2); }
.crew[data-layout='next'] .crew-steps > .crew-card > .crew-inline { margin-top: 12px; }
.crew[data-layout='next'] .crew-steps > .crew-card .crew-said { margin: 8px 0 10px; padding: 10px 12px; max-width: none; background: var(--bg); }
.crew[data-layout='next'] .crew-steps > .crew-card > .crew-now { margin-top: 12px; padding: 12px 14px 14px; }
.crew[data-layout='next'] .crew-steps > .crew-card:has(> .crew-inline:first-child > .crew-chip[data-s='running']) { border-color: var(--live); }
.crew[data-layout='next'] .crew-steps > .crew-card:has(> .crew-inline:first-child > .crew-chip[data-s='blocked']) { border-color: var(--bad); }
.crew[data-layout='next'] .crew-check { gap: 8px; min-height: 28px; }
.crew[data-layout='next'] .crew-field { gap: 5px; margin-bottom: 16px; }
/* the chain of command: who answers to whom, as an indented list with room to press each name */
.crew[data-layout='next'] .crew-kids { margin-left: 13px; padding-left: 14px; }
.crew[data-layout='next'] .crew-kids > li { position: relative; }
.crew[data-layout='next'] .crew-lead { margin-bottom: 18px; }
.crew[data-layout='next'] .crew-kids .crew-line { flex-wrap: wrap; row-gap: 4px; }
.crew[data-layout='next'] .crew-kids .crew-role { flex: 1 1 0; min-width: 10ch; }
.crew[data-layout='next'] .crew-kids .crew-line > .crew-chip { order: 9; margin-left: 18px; }
.crew[data-layout='next'] .crew-pane > p.crew-hint { margin-top: 14px; }
.crew[data-layout='next'] small.crew-sub, .crew[data-layout='next'] .crew-pop small, .crew[data-layout='next'] .crew-feed h2 small { font-size: var(--fs-small); line-height: 18px; }
.crew[data-layout='next'] .crew-dhead { gap: 12px; margin-bottom: 4px; }
.crew[data-layout='next'] .crew-facts { gap: 4px 18px; margin: 6px 0 10px; font-size: var(--fs-detail); }
/* the Team map: the mark that folds a branch away grows with the words, so its number stays readable on a small drawing */
.crew[data-layout='next'] .crew-live .agent .fold { transform-box: fill-box; transform-origin: left bottom; transform: translate(6px, 6px) scale(var(--map-k, 1)); }
/* ... an agent and its fold mark each have an unseen press area; the page tells the styles how large it must be drawn to be thumb-sized on the screen */
.crew[data-layout='next'] .crew-live .hit { fill: transparent; stroke: none; pointer-events: all; transform-box: fill-box; }
.crew[data-layout='next'] .crew-live .agent > .hit { transform-origin: 0 0; transform: translate(calc(var(--press-x, 0) * 1px), calc(var(--press-y, 0) * 1px)) scale(calc(var(--press-w, 52) / 52), calc(var(--press-h, 52) / 52)); }
.crew[data-layout='next'] .crew-live .fold > .hit { transform-origin: left bottom; transform: scale(calc(var(--press-w, 22) / 22 / var(--map-k, 1)), calc(var(--press-h, 22) / 22 / var(--map-k, 1))); }
/* ... a fold mark that would lie on a square or on another mark is not drawn and takes no press; a word that is not drawn takes none either */
.crew[data-layout='next'] .crew-live .fold[data-quiet] { opacity: 0; }
.crew[data-layout='next'] .crew-live .fold[data-quiet], .crew[data-layout='next'] .crew-live .fold[data-quiet] > .hit, .crew[data-layout='next'] .crew-live text[data-quiet] { pointer-events: none; }
/* ... a lead that carries that mark has its number in the team beside the mark, not under it */
.crew[data-layout='next'] .crew-live .agent:has(> .fold) > text.sub, .crew[data-layout='next'] .crew-live .agent[data-s='running']:has(> .fold) > text.sub { text-anchor: end; transform: translate(16px, -28px) scale(var(--map-k, 1)); }
/* ... and every word on the map has a thin edge in the map's own colour, so a line or a square behind it never makes it hard to read */
.crew[data-layout='next'] .crew-live .agent text { paint-order: stroke; stroke: var(--bg); stroke-width: 3px; stroke-linejoin: round; }
.crew[data-layout='next'] .crew-live .agent .fold text { stroke: none; }
.crew[data-layout='next'] .crew-live .agent text.within { text-transform: none; letter-spacing: 0; }
.crew[data-layout='next'] .crew-live .agent .fold rect { stroke-width: 1.5; }
.crew[data-layout='next'] .crew-live .agent .fold text { font-weight: 600; }
.crew[data-layout='next'] .crew-live .agent text.within { fill: var(--ink); }
.crew[data-layout='next'] .crew-zoom { gap: 8px; flex-wrap: wrap; padding: 6px; background: color-mix(in srgb, var(--bg) 82%, transparent); border-radius: var(--radius); }
.crew[data-layout='next'] .crew-zoom .crew-btn { min-width: 36px; background: var(--panel); }
.crew[data-layout='next'] .crew-zoom .crew-count { font-size: var(--fs-small); color: var(--ink2); }
.crew[data-layout='next'] .crew-feed-line[data-k='old'] { opacity: 1; color: var(--ink2); }
.crew[data-layout='next'] .crew-feed-line[data-k='old'] b { color: var(--ink); }
.crew[data-layout='next'] .crew-pace small { font-size: var(--fs-small); opacity: 1 !important; color: var(--ink2); }

/* -- 2 · the five machine looks: thin bright lines, and glow only on what is live or needs the owner */
.crew[data-layout='next'][data-deco='tech'] .crew-btn { letter-spacing: .08em; color: var(--ink2); }
.crew[data-layout='next'][data-deco='tech'] .crew-btn:hover { color: var(--ink); box-shadow: var(--glow-soft); }
.crew[data-layout='next'][data-deco='tech'] .crew-btn:active { box-shadow: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-btn[aria-pressed='true'], .crew[data-layout='next'][data-deco='tech'] .crew-btn[data-main='true'], .crew[data-layout='next'][data-deco='tech'] .crew-btn[aria-pressed='true']:hover, .crew[data-layout='next'][data-deco='tech'] .crew-btn[data-main='true']:hover { color: var(--on-live); background: var(--live); }
.crew[data-layout='next'][data-deco='tech'] .crew-btn[aria-pressed='true']:hover, .crew[data-layout='next'][data-deco='tech'] .crew-btn[data-main='true']:hover { box-shadow: var(--glow); }
.crew[data-layout='next'][data-deco='tech'] .crew-btn[aria-pressed='true']:active, .crew[data-layout='next'][data-deco='tech'] .crew-btn[data-main='true']:active { background: color-mix(in srgb, var(--live) 80%, var(--ink)); box-shadow: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-btn[data-k='hold'] { color: var(--warn-text, var(--warn)); }
.crew[data-layout='next'][data-deco='tech'] .crew-btn[data-k='hold'][aria-pressed='true'], .crew[data-layout='next'][data-deco='tech'] .crew-btn[data-k='hold'][aria-pressed='true']:hover, .crew[data-layout='next'][data-deco='tech'] .crew-btn[data-k='hold'][aria-pressed='true']:active { color: var(--on-warn, var(--on-live)); background: var(--warn); border-color: var(--warn); box-shadow: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-btn.crew-danger, .crew[data-layout='next'][data-deco='tech'] .crew-btn.crew-danger:hover { color: var(--bad-text); border-color: var(--bad-line); box-shadow: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-btn.crew-danger:hover { border-color: var(--bad); background: color-mix(in srgb, var(--bad) 10%, transparent); }
.crew[data-layout='next'][data-deco='tech'] .crew-btn.crew-danger:active { background: color-mix(in srgb, var(--bad) 14%, transparent); }
/* cannot be pressed yet (or busy sending): an empty dashed outline you can still read, not a faded fill */
.crew[data-layout='next'][data-deco='tech'] .crew-btn:disabled, .crew[data-layout='next'][data-deco='tech'] .crew-btn:disabled:hover { opacity: 1; color: var(--ink3); background: transparent; border: 1px dashed var(--line2); box-shadow: none; font-weight: 400; cursor: default; }
.crew[data-layout='next'][data-deco='tech'] .crew-link:hover { text-shadow: var(--glow-text); }
.crew[data-layout='next'][data-deco='tech'] input[type=text], .crew[data-layout='next'][data-deco='tech'] input[type=number], .crew[data-layout='next'][data-deco='tech'] input:not([type]), .crew[data-layout='next'][data-deco='tech'] select, .crew[data-layout='next'][data-deco='tech'] textarea { border-color: var(--line2); }
.crew[data-layout='next'][data-deco='tech'] input[type=text]:hover, .crew[data-layout='next'][data-deco='tech'] select:hover, .crew[data-layout='next'][data-deco='tech'] textarea:hover { border-color: var(--ink3); }
.crew[data-layout='next'][data-deco='tech'] input:focus, .crew[data-layout='next'][data-deco='tech'] select:focus, .crew[data-layout='next'][data-deco='tech'] textarea:focus { border-color: var(--live); box-shadow: var(--glow-soft); }
.crew[data-layout='next'][data-deco='tech'] .crew-cmd-box:focus-within { box-shadow: var(--glow-soft); }
.crew[data-layout='next'][data-deco='tech'] .crew-mic { background: transparent; }
.crew[data-layout='next'][data-deco='tech'] .crew-mic:hover { box-shadow: var(--glow-soft); }
.crew[data-layout='next'][data-deco='tech'] .crew-mic[data-big='true'] { border-color: var(--live); color: var(--live); }
.crew[data-layout='next'][data-deco='tech'] .crew-mic[data-phase='listening'] { color: var(--on-live); background: var(--live); }
.crew[data-layout='next'][data-deco='tech'] .crew-field > span:not(.crew-voice), .crew[data-layout='next'][data-deco='tech'] .crew-label, .crew[data-layout='next'][data-deco='tech'] .crew-group, .crew[data-layout='next'][data-deco='tech'] .crew-fold > summary, .crew[data-layout='next'][data-deco='tech'] .crew-pop h3, .crew[data-layout='next'][data-deco='tech'] .crew-step i { letter-spacing: var(--track); }
.crew[data-layout='next'][data-deco='tech'] .crew-chip { letter-spacing: .08em; }
.crew[data-layout='next'][data-deco='tech'] .crew-chip[data-s='in_review'] { color: var(--on-warn); background: var(--warn); border-color: var(--warn); font-weight: 700; }
.crew[data-layout='next'][data-deco='tech'] .crew-chip[data-s='hold'] { color: var(--on-warn); background: var(--warn); border-color: var(--warn); }
.crew[data-layout='next'][data-deco='tech'] .crew-count { color: var(--ink2); }
.crew[data-layout='next'][data-deco='tech'] .crew-count:empty { display: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-empty { color: var(--ink2); border-top: 1px solid var(--line); }
.crew[data-layout='next'][data-deco='tech'] .crew-empty::before { content: '— '; color: var(--ink3); }
.crew[data-layout='next'][data-deco='tech'] .crew-error { padding: 8px 12px; border: 1px solid var(--bad-line); border-left: var(--edge) solid var(--bad); }
/* corner marks: thin and dim on everything, bright only where the eye should go */
.crew[data-layout='next'][data-deco='tech'] .crew-panel::before, .crew[data-layout='next'][data-deco='tech'] .crew-panel::after { width: 10px; height: 10px; border-width: 1px; border-color: var(--quiet); }
.crew[data-layout='next'][data-deco='tech'] .crew-card::before, .crew[data-layout='next'][data-deco='tech'] .crew-card::after { display: none; }
/* top bar and the rail */
.crew[data-layout='next'][data-deco='tech'] .crew-title { color: var(--ink); }
.crew[data-layout='next'][data-deco='tech'] .crew-title small { color: var(--ink2); letter-spacing: .08em; }
.crew[data-layout='next'][data-deco='tech'] .crew-tools { color: var(--ink2); }
.crew[data-layout='next'][data-deco='tech'] .crew-stat small { letter-spacing: .08em; }
.crew[data-layout='next'][data-deco='tech'] .crew-stat[data-on='true'] { border-color: var(--line2); }
.crew[data-layout='next'][data-deco='tech'] .crew-stat[data-on='true'] b { text-shadow: var(--glow-text); }
.crew[data-layout='next'][data-deco='tech'] .crew-stat[data-alert='true'] { background: var(--warn-wash); box-shadow: var(--glow-warn); }
.crew[data-layout='next'][data-deco='tech'] .crew-stat[data-alert='true'] small, .crew[data-layout='next'][data-deco='tech'] .crew-stat[data-alert='true'] b { color: var(--warn-text); }
.crew[data-layout='next'][data-deco='tech'] .crew-nav { letter-spacing: .08em; }
.crew[data-layout='next'][data-deco='tech'] .crew-nav[aria-current='page'] i { color: var(--live); }
/* counts on the rail: outlined and quiet, except the one that needs the owner */
.crew[data-layout='next'][data-deco='tech'] .crew-nav em { color: var(--ink); background: var(--bg); border: 1px solid var(--line2); }
.crew[data-layout='next'][data-deco='tech'] .crew-nav em[data-k='alert'] { color: var(--on-warn); background: var(--warn); border-color: var(--warn); font-weight: 700; box-shadow: var(--glow-warn); }
/* Home: Needs you strongest, the order box second, the rest steps back */
.crew[data-layout='next'][data-deco='tech'] .crew-hello { color: var(--ink); }
.crew[data-layout='next'][data-deco='tech'] .crew-panel > h2 { color: var(--ink2); }
.crew[data-layout='next'][data-deco='tech'] .crew-panel > h2 .crew-count, .crew[data-layout='next'][data-deco='tech'] .crew-group .crew-count { padding: 0 6px; border: 1px solid var(--line2); line-height: 18px; min-width: 22px; text-align: center; letter-spacing: 0; }
.crew[data-layout='next'][data-deco='tech'] .crew-panel[data-k='alert'] { border: 2px solid var(--warn); background: var(--warn-wash); box-shadow: var(--glow-warn); padding-top: 14px; }
.crew[data-layout='next'][data-deco='tech'] .crew-panel[data-k='alert']::before, .crew[data-layout='next'][data-deco='tech'] .crew-panel[data-k='alert']::after { width: 16px; height: 16px; border-width: 3px; border-color: var(--warn); }
.crew[data-layout='next'][data-deco='tech'] .crew-panel[data-k='alert'] > h2, .crew[data-layout='next'][data-deco='tech'] .crew-panel[data-k='alert'] > h2 .crew-link { color: var(--warn-text); }
.crew[data-layout='next'][data-deco='tech'] .crew-panel[data-k='alert'] > h2 .crew-count { color: var(--on-warn); background: var(--warn); border-color: var(--warn); font-weight: 700; }
.crew[data-layout='next'][data-deco='tech'] .crew-panel[data-k='alert'] .crew-card { background: var(--bg); border-color: color-mix(in srgb, var(--warn) 32%, var(--line)); }
.crew[data-layout='next'][data-deco='tech'] .crew-panel[data-k='alert'] .crew-item { border-top-color: color-mix(in srgb, var(--warn) 32%, var(--line)); }
.crew[data-layout='next'][data-deco='tech'] .crew-panel:has(> div > .crew-cmd) { border: 2px solid var(--line2); }
.crew[data-layout='next'][data-deco='tech'] .crew-panel:has(> div > .crew-cmd)::before, .crew[data-layout='next'][data-deco='tech'] .crew-panel:has(> div > .crew-cmd)::after { width: 12px; height: 12px; border-width: 2px; border-color: var(--live); }
.crew[data-layout='next'][data-deco='tech'] .crew-cmd[data-big='true'] .crew-cmd-box > span { text-shadow: var(--glow-text); }
/* quiet panels: tool setup and Good to know. Thin dashed line, still readable */
.crew[data-layout='next'][data-deco='tech'] .crew-home-col > .crew-panel:has(> .crew-btn:first-child), .crew[data-layout='next'][data-deco='tech'] .crew-home-col:last-child > .crew-panel:not(:has(.crew-map)) { background: var(--panel-quiet); border-style: dashed; }
.crew[data-layout='next'][data-deco='tech'] .crew-home-col > .crew-panel:has(> .crew-btn:first-child)::before, .crew[data-layout='next'][data-deco='tech'] .crew-home-col > .crew-panel:has(> .crew-btn:first-child)::after, .crew[data-layout='next'][data-deco='tech'] .crew-home-col:last-child > .crew-panel:not(:has(.crew-map))::before, .crew[data-layout='next'][data-deco='tech'] .crew-home-col:last-child > .crew-panel:not(:has(.crew-map))::after { display: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-panel > p.crew-sub, .crew[data-layout='next'][data-deco='tech'] p.crew-hint, .crew[data-layout='next'][data-deco='tech'] .crew-facts, .crew[data-layout='next'][data-deco='tech'] .crew-form > .crew-inline > .crew-sub { color: var(--ink2); }
/* rows: Working now, Just finished, paused */
.crew[data-layout='next'][data-deco='tech'] .crew-item > .crew-node, .crew[data-layout='next'][data-deco='tech'] .crew-panel > .crew-node { padding-left: 0; }
.crew[data-layout='next'][data-deco='tech'] .crew-panel > .crew-node { padding-right: 0; }
.crew[data-layout='next'][data-deco='tech'] .crew-item > .crew-node:hover, .crew[data-layout='next'][data-deco='tech'] .crew-panel > .crew-node:hover { background: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-item > .crew-node:hover .crew-name, .crew[data-layout='next'][data-deco='tech'] .crew-panel > .crew-node:hover .crew-name { text-decoration: underline; text-underline-offset: 4px; }
.crew[data-layout='next'][data-deco='tech'] .crew-panel > .crew-node[aria-current='true'], .crew[data-layout='next'][data-deco='tech'] .crew-panel > .crew-node[data-working='true'] { padding-left: 10px; }
.crew[data-layout='next'][data-deco='tech'] .crew-doing { color: var(--ink2); opacity: 1 !important; }
.crew[data-layout='next'][data-deco='tech'] .crew-doing + .crew-doing { color: var(--ink3); }
.crew[data-layout='next'][data-deco='tech'] .crew-dot { opacity: 1; }
.crew[data-layout='next'][data-deco='tech'] .crew-dot[data-s='done'] { background: transparent; border: 1px solid var(--good); }
.crew[data-layout='next'][data-deco='tech'] .crew-node[aria-current='true'] .crew-name { color: var(--ink); }
.crew[data-layout='next'][data-deco='tech'] .crew-step[data-on='true'] { box-shadow: var(--glow-soft); }
.crew[data-layout='next'][data-deco='tech'] .crew-step[data-done='true'] { opacity: 1; border-style: dashed; }
.crew[data-layout='next'][data-deco='tech'] .crew-step[data-done='true'] b, .crew[data-layout='next'][data-deco='tech'] .crew-step[data-done='true'] i { color: var(--ink3); }
.crew[data-layout='next'][data-deco='tech'] .crew-step i { color: var(--ink2); }
.crew[data-layout='next'][data-deco='tech'] .crew-step[data-on='true'] i { color: var(--live); }
.crew[data-layout='next'][data-deco='tech'] .crew-card .crew-sub { letter-spacing: .04em; }
.crew[data-layout='next'][data-deco='tech'] .crew-rc-text { color: var(--ink); }
/* Needs you: every card carries the warn edge, the section on top glows */
.crew[data-layout='next'][data-deco='tech'] .crew-group::after, .crew[data-layout='next'][data-deco='tech'] .crew-label::after { content: ''; flex: 1; height: 1px; background: var(--line); }
.crew[data-layout='next'][data-deco='tech'] .crew-label { display: flex; align-items: center; gap: 10px; }
.crew[data-layout='next'][data-deco='tech'] .crew-label::after { max-width: 780px; }
.crew[data-layout='next'][data-deco='tech'] .crew-inbox .crew-group { color: var(--warn-text); }
.crew[data-layout='next'][data-deco='tech'] .crew-inbox .crew-group::after { background: color-mix(in srgb, var(--warn) 32%, var(--line)); }
.crew[data-layout='next'][data-deco='tech'] .crew-inbox .crew-group .crew-count { color: var(--warn-text); border-color: var(--warn); }
.crew[data-layout='next'][data-deco='tech'] .crew-inbox > div:first-child > .crew-group .crew-count { color: var(--on-warn); background: var(--warn); font-weight: 700; }
.crew[data-layout='next'][data-deco='tech'] .crew-inbox .crew-card { border-left: var(--edge) solid var(--warn); }
.crew[data-layout='next'][data-deco='tech'] .crew-inbox > div:first-child > .crew-card { border: 2px solid var(--warn); border-left-width: var(--edge); background: var(--warn-wash); box-shadow: var(--glow-warn); }
.crew[data-layout='next'][data-deco='tech'] .crew-inbox > div > .crew-node { border: 1px solid var(--line); }
/* the open task */
.crew[data-layout='next'][data-deco='tech'] .crew-h2, .crew[data-layout='next'][data-deco='tech'] .crew-dname { letter-spacing: .02em; }
/* the live frame is for the real What now box only (the one that carries the heading); a question that asks "are you sure" is a warning */
.crew[data-layout='next'][data-deco='tech'] .crew-now:has(> .crew-now-title) { border: 2px solid var(--live); border-left-width: var(--edge); box-shadow: var(--glow-soft); }
.crew[data-layout='next'][data-deco='tech'] .crew-now:not(:has(> .crew-now-title)) { border: 1px solid var(--warn); border-left-width: var(--edge); background: var(--warn-wash); box-shadow: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-now[data-s='in_review'], .crew[data-layout='next'][data-deco='tech'] .crew-now[data-s='blocked'] { border-color: var(--warn); background: var(--warn-wash); box-shadow: var(--glow-warn); }
.crew[data-layout='next'][data-deco='tech'] .crew-now[data-s='done'], .crew[data-layout='next'][data-deco='tech'] .crew-now[data-s='cancelled'] { border: 1px solid var(--line); border-left: var(--edge) solid var(--line2); box-shadow: none; }
/* the thread: one thin line down the side, small marks for what happened, boxes for what was said */
.crew[data-layout='next'][data-deco='tech'] .crew-thread { margin: 0 0 20px 3px; padding: 2px 0 2px 18px; border-left: 1px solid var(--line2); }
.crew[data-layout='next'][data-deco='tech'] .crew-event { position: relative; color: var(--ink2); }
.crew[data-layout='next'][data-deco='tech'] .crew-event::before { content: ''; position: absolute; left: -22px; top: 6px; width: 7px; height: 7px; background: var(--bg); border: 1px solid var(--line2); }
.crew[data-layout='next'][data-deco='tech'] .crew-msg { position: relative; }
.crew[data-layout='next'][data-deco='tech'] .crew-msg::before { content: ''; position: absolute; left: -22px; top: 15px; width: 18px; height: 1px; background: var(--line2); }
.crew[data-layout='next'][data-deco='tech'] .crew-msg[data-k='ask'] { border-left-color: var(--warn); }
/* pop-up panels: depth by a bright line, not a drop shadow */
.crew[data-layout='next'][data-deco='tech'] .crew-pop { border: 2px solid var(--line2); box-shadow: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-pop h2 { color: var(--ink); }
.crew[data-layout='next'][data-deco='tech'] .crew-hint > button { color: var(--ink2); }
/* the Team map and Transmissions: idle things step back, each state has its own line (working solid and bright, paused long dashes, not linked short dashes) */
.crew[data-layout='next'][data-deco='tech'] .crew-live { --dim: var(--line); }
.crew[data-layout='next'][data-deco='tech'] .crew-live .grid { opacity: .42; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .ring { opacity: .32; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .ticks { stroke-width: 7; stroke-dasharray: 2 14; opacity: .48; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .link { stroke-width: 1; opacity: .58; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .link.on { stroke-width: 2; opacity: 1; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .disc { stroke-width: 1; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .core { fill: var(--ink3); }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='running'] .disc { stroke-width: 2; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='running'] .core { fill: var(--live); }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='paused'] .disc { stroke-width: 2; stroke-dasharray: 10 4; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='paused'] .core { fill: var(--warn); }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='paused'] text.sub { fill: var(--warn-text); }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='hold'] .disc { stroke: var(--warn); stroke-width: 2; stroke-dasharray: 6 5; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='hold'] .core { fill: var(--warn); }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='hold'] text.sub { fill: var(--warn-text); }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='off'] .disc { stroke: var(--ink3); stroke-dasharray: 3 5; opacity: 1; }
.crew[data-layout='next'][data-deco='tech'] .crew-live text { font-weight: 600; letter-spacing: .045em; }
.crew[data-layout='next'][data-deco='tech'] .crew-live text.sub { fill: var(--ink2); font-weight: 500; letter-spacing: .055em; }
.crew[data-layout='next'][data-deco='tech'] .crew-live text.doing, .crew[data-layout='next'][data-deco='tech'] .crew-live text.stat, .crew[data-layout='next'][data-deco='tech'] .crew-live text.model { font-weight: 400; letter-spacing: 0; }
.crew[data-layout='next'][data-deco='tech'] .crew-live-head { color: var(--ink2); }
.crew[data-layout='next'][data-deco='tech'] .crew-feed h2 { color: var(--ink2); }
.crew[data-layout='next'][data-deco='tech'] .crew-feed-line b { color: var(--ink); }
.crew[data-layout='next'][data-deco='tech'] .crew-feed-line[data-k='old'] { opacity: 1; color: var(--ink3); }
.crew[data-layout='next'][data-deco='tech'] .crew-feed-line[data-k='old'] b { color: var(--ink2); }
.crew[data-layout='next'][data-deco='tech'] .crew-feed-line:hover, .crew[data-layout='next'][data-deco='tech'] .crew-feed-line:hover b { color: var(--live); }
.crew[data-layout='next'][data-deco='tech'] .crew-ev[data-k='result'] span, .crew[data-layout='next'][data-deco='tech'] .crew-ev[data-k='info'] span, .crew[data-layout='next'][data-deco='tech'] .crew-ev[data-k='note'] span { color: var(--ink2); }

/* What now says what it is in the colour of its state */
.crew[data-layout='next'][data-deco='tech'] .crew-now .crew-now-title { color: var(--live); }
.crew[data-layout='next'][data-deco='tech'] .crew-now[data-s='in_review'] .crew-now-title, .crew[data-layout='next'][data-deco='tech'] .crew-now[data-s='blocked'] .crew-now-title { color: var(--warn-text); }
.crew[data-layout='next'][data-deco='tech'] .crew-now[data-s='done'] .crew-now-title, .crew[data-layout='next'][data-deco='tech'] .crew-now[data-s='cancelled'] .crew-now-title { color: var(--ink2); }
.crew[data-layout='next'][data-deco='tech'] .crew-btn.crew-danger[data-main='true'], .crew[data-layout='next'][data-deco='tech'] .crew-btn.crew-danger[data-main='true']:hover { color: var(--on-live); background: var(--bad); border-color: var(--bad); box-shadow: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-btn.crew-danger[data-main='true']:active { background: color-mix(in srgb, var(--bad) 80%, var(--ink)); }
/* the warning frame for the nearly-full disk and a tool at its limit: the same wash and edge as Needs you */
.crew[data-layout='next'][data-deco='tech'] .crew-update { border-bottom-color: var(--line2); }
.crew[data-layout='next'][data-deco='tech'] .crew-update[data-kind='limit'], .crew[data-layout='next'][data-deco='tech'] .crew-update[data-kind='disk'] { background: var(--warn-wash); border-bottom-color: var(--warn); }
.crew[data-layout='next'][data-deco='tech'] .crew-update[data-kind='limit'] p::before, .crew[data-layout='next'][data-deco='tech'] .crew-update[data-kind='disk'] p::before { color: var(--on-warn); background: var(--warn); }
/* several attempts: the one still working carries the live line and a soft glow, a failed one a dashed line */
.crew[data-layout='next'][data-deco='tech'] .crew-steps > .crew-card { background: var(--bg); }
.crew[data-layout='next'][data-deco='tech'] .crew-steps > .crew-card:has(> .crew-inline:first-child > .crew-chip[data-s='running']) { box-shadow: var(--glow-soft); }
.crew[data-layout='next'][data-deco='tech'] .crew-steps > .crew-card:has(> .crew-inline:first-child > .crew-chip[data-s='blocked']) { border-color: var(--bad-line); border-style: dashed; }
.crew[data-layout='next'][data-deco='tech'] .crew-chip[data-s='blocked'], .crew[data-layout='next'][data-deco='tech'] .crew-chip[data-s='denied'] { color: var(--bad-text); border-color: var(--bad-line); }
.crew[data-layout='next'][data-deco='tech'] .crew-steps > .crew-card .crew-said { border-style: dashed; }
/* the chain of command: one thin line down from each boss and a short tick to each agent under it */
.crew[data-layout='next'][data-deco='tech'] .crew-kids { border-left-color: var(--line2); }
.crew[data-layout='next'][data-deco='tech'] .crew-kids > li::before { content: ''; position: absolute; left: -14px; top: 19px; width: 10px; height: 1px; background: var(--line2); pointer-events: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-pane .crew-node[aria-current='true'] { box-shadow: inset var(--edge) 0 0 var(--live); }
/* Needs you: the fold of what a boss is handling, and the cards inside it, stay quiet: a thin line, no warning edge, no glow */
.crew[data-layout='next'][data-deco='tech'] .crew-inbox > details.crew-card, .crew[data-layout='next'][data-deco='tech'] .crew-inbox > details.crew-card > .crew-card { border: 1px solid var(--line); background: var(--panel-quiet); box-shadow: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-inbox > details.crew-card { border-style: dashed; }
/* a stuck agent keeps its thick red dashed outline, its red centre and its red words in the machine looks too */
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='stuck'] .disc { stroke: var(--bad); stroke-width: 2.5; stroke-dasharray: 9 5; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='stuck'] .core { fill: var(--bad); }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-s='stuck'] text.sub, .crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-in='stuck'] text.within { fill: var(--bad); }
/* the folded map: a lead that holds a branch has a boxed count; it lights only when someone inside works, and warns when someone inside is stuck */
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent .fold rect { fill: var(--bg); stroke: var(--line2); }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent .fold text { letter-spacing: 0; }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-in='running'] .fold rect { stroke: var(--live); }
.crew[data-layout='next'][data-deco='tech'] .crew-live .agent[data-in='stuck'] .fold rect { stroke: var(--bad); stroke-width: 2; }
.crew[data-layout='next'][data-deco='tech'] .crew-zoom .crew-btn { background: var(--bg); }

/* -- 3 · narrow and phone, all nine looks: nothing wider than the screen, every press area 44 by 44 or more */
@container (max-width: 900px) { .crew[data-layout='next'] .crew-stats { margin-left: 0; } }
@container (max-width: 760px) {
  .crew[data-layout='next'] .crew-rail { width: auto; padding: 4px 8px; gap: 2px; }
  .crew[data-layout='next'] .crew-view { padding: 0 14px; }
  .crew[data-layout='next'] .crew-body > .crew-scroll { padding-left: 0; }
}
@container (max-width: 520px) {
  /* first row: cube, title, Help and Settings together; the collective picker takes the second row on its own.
     The title gives way (its small line may wrap) so the two buttons never drop to a row of their own. */
  .crew[data-layout='next'] .crew-top { padding: 10px 12px; gap: 10px 6px; }
  .crew[data-layout='next'] .crew-top > .crew-inline { flex: 1 1 100%; order: 3; }
  .crew[data-layout='next'] .crew-top > .crew-inline select { width: 100%; }
  .crew[data-layout='next'] .crew-tools { flex: 1 1 100%; max-width: none; order: 3; }
  .crew[data-layout='next'] .crew-brand { flex: 1 1 0; min-width: 170px; margin-right: 0; gap: 8px; }
  .crew[data-layout='next'] .crew-title { flex: 1 1 0; min-width: 0; font-size: 14px; }
  .crew[data-layout='next'] .crew-title small { white-space: normal; letter-spacing: clamp(0px, calc((100cqw - 360px) * .025), .08em); }
  .crew[data-layout='next'] .crew-top > .crew-btn { flex: none; min-width: 44px; padding: 6px; }
  .crew[data-layout='next'] .crew-view { padding: 0 12px; }
  .crew[data-layout='next'] .crew-btn, .crew[data-layout='next'] .crew-nav, .crew[data-layout='next'] .crew-node, .crew[data-layout='next'] .crew-check, .crew[data-layout='next'] .crew-fold > summary, .crew[data-layout='next'] .crew-activity-fold > summary { min-height: 44px; }
  .crew[data-layout='next'] .crew-node { justify-content: center; }
  .crew[data-layout='next'] .crew-check { padding-right: 6px; }
  .crew[data-layout='next'] .crew-fold > summary { display: flex; align-items: center; }
  /* where the mark itself should stay small (the microphone inside a field, a link inside a line, the task number
     on a card, the close cross on a tip) an unseen area around it takes the press: 44 high, and 44 wide if the mark is narrower */
  .crew[data-layout='next'] .crew-link, .crew[data-layout='next'] .crew-card h3 .crew-btn { position: relative; }
  .crew[data-layout='next'] .crew-mic:not([data-big='true'])::before, .crew[data-layout='next'] .crew-link::before, .crew[data-layout='next'] .crew-card h3 .crew-btn::before, .crew[data-layout='next'] .crew-hint > button::before { content: ''; position: absolute; top: min(0px, 50% - 22px); bottom: min(0px, 50% - 22px); left: min(0px, 50% - 22px); right: min(0px, 50% - 22px); }
  .crew[data-layout='next'] .crew-card h3 .crew-btn { min-height: 32px; }
  /* links that share a wrapping line get the height for real, so two press areas never lie over each other */
  .crew[data-layout='next'] .crew-cmd-means { row-gap: 0; }
  .crew[data-layout='next'] .crew-cmd-means .crew-link, .crew[data-layout='next'] .crew-brief .crew-link { display: inline-flex; align-items: center; min-height: 44px; }
  .crew[data-layout='next'] .crew-nav { padding: 6px 12px; }
  .crew[data-layout='next'] .crew-home { gap: 16px; padding: 14px 0 32px; }
  .crew[data-layout='next'] .crew-home-col { gap: 16px; }
  .crew[data-layout='next'] .crew-hello { font-size: 18px; line-height: 26px; }
  .crew[data-layout='next'] .crew-panel { padding: 14px 14px 16px; }
  .crew[data-layout='next'] .crew-card { padding: 12px 14px 14px; }
  .crew[data-layout='next'] .crew-rc-text { display: block; overflow: visible; }
  /* one thumb-wide main button per card; the others share the next row */
  .crew[data-layout='next'] .crew-card .crew-inline > .crew-voice { flex: 1 1 100%; }
  .crew[data-layout='next'] .crew-card .crew-inline > .crew-btn { flex: 1 1 auto; }
  .crew[data-layout='next'] .crew-card .crew-inline > .crew-btn[data-main='true'], .crew[data-layout='next'] .crew-card .crew-inline > .crew-btn[aria-pressed='true'] { flex: 1 1 100%; order: -1; }
  .crew[data-layout='next'] .crew-card .crew-inline > .crew-voice ~ .crew-btn[data-main='true'], .crew[data-layout='next'] .crew-card .crew-inline > .crew-voice ~ .crew-btn[aria-pressed='true'] { order: 0; flex: 2 1 auto; }
  .crew[data-layout='next'] .crew-item { gap: 8px; }
  .crew[data-layout='next'] .crew-rowbtns { justify-content: flex-end; }
  .crew[data-layout='next'] .crew-now { padding: 12px 14px 14px; }
  .crew[data-layout='next'] .crew-now .crew-btn { flex: 1 1 100%; }
  .crew[data-layout='next'][data-deco='tech'] .crew-thread { padding-left: 14px; }
  .crew[data-layout='next'][data-deco='tech'] .crew-event::before { left: -18px; }
  .crew[data-layout='next'][data-deco='tech'] .crew-msg::before { left: -18px; width: 14px; }
  .crew[data-layout='next'] select, .crew[data-layout='next'] input[type=text], .crew[data-layout='next'] input[type=number], .crew[data-layout='next'] input:not([type]), .crew[data-layout='next'] .crew-cmd-box input { min-height: 44px; }
  .crew[data-layout='next'] .crew-card .crew-inline > .crew-inline { flex-wrap: wrap; }
  .crew[data-layout='next'] .crew-seg .crew-btn { white-space: normal; min-width: 0; }
  /* new parts on a phone: attempts one under the other, the chain list indented less, the map buttons thumb-sized */
  .crew[data-layout='next'] .crew-panel > .crew-steps { grid-template-columns: 1fr; }
  .crew[data-layout='next'] .crew-steps > .crew-card { padding: 12px 14px 14px; }
  .crew[data-layout='next'] .crew-update { padding: 10px 12px; }
  .crew[data-layout='next'] .crew-update[data-kind='limit'], .crew[data-layout='next'] .crew-update[data-kind='disk'] { padding-left: 9px; }
  .crew[data-layout='next'] .crew-kids { margin-left: 6px; padding-left: 8px; }
  .crew[data-layout='next'][data-deco='tech'] .crew-kids > li::before { left: -8px; width: 6px; top: 22px; }
  .crew[data-layout='next'] .crew-live:has(> .crew-zoom) { flex-direction: column; }
  .crew[data-layout='next'] .crew-zoom { position: static; flex: none; padding: 8px; border-top: 1px solid var(--line); background: var(--panel); }
  .crew[data-layout='next'] .crew-live:has(> .crew-zoom) svg { flex: 1 1 auto; min-height: 0; width: 100%; height: auto; }
  .crew[data-layout='next'] .crew-zoom .crew-btn { min-width: 44px; }
  .crew[data-layout='next'] input[type=checkbox], .crew[data-layout='next'] input[type=radio] { width: 20px; height: 20px; }
}
/* -- round two's movement. Every piece has one job: this arrived, this changed, work is going on, this needs you.
   It moves with transform and opacity only, is short, and ends by itself; the only loops left are the ones that say
   "working". Nothing here carries information alone: the 'new' mark, the colours, the words and the true numbers are
   all on the page with movement switched off. A piece that the script lays on the page (moveAfterDraw, further down)
   is see-through until its movement runs, so the two "stay still" rules after this block leave nothing of it showing.
   Those two rules do not reach ::before and ::after, so movement there is only ever switched ON, and only while the
   page is not still and the computer does not ask for less (see the last lines of this part). */
.crew[data-layout='next'] { --move-c: var(--live); --move-ease: cubic-bezier(.2, .7, .2, 1); }
.crew[data-layout='next'] [data-k='warn'] { --move-c: var(--warn); }
.crew[data-layout='next'] [data-k='bad'] { --move-c: var(--bad); }
.crew[data-layout='next'] [data-k='good'] { --move-c: var(--good); }
/* 1. the loops that had no job are gone. The cube rests when nobody works and turns slowly while somebody does. Its
   edges take the warning colour while something waits for you; the Team map keeps all its movement (the owner's word,
   2026-12-08). */
.crew[data-layout='next'] .crew-cube i { animation: none; }
.crew[data-layout='next'] .crew-cube[data-busy='true'] i { animation: crew-turn 24s linear infinite; }
@keyframes crew-turn { from { transform: rotateX(-24deg) rotateY(-32deg); } to { transform: rotateX(-24deg) rotateY(328deg); } }
/* Needs you keeps a steady warning colour; a frame flashes three times when the number goes up, then stops */
.crew[data-layout='next'] .crew-stat[data-alert='true'] { animation: none; }
.crew[data-layout='next'] .crew-stat, .crew[data-layout='next'] .crew-nav em, .crew[data-layout='next'] .crew-item, .crew[data-layout='next'] .crew-view .crew-node { position: relative; }
.crew[data-layout='next'] .crew-flash { position: absolute; inset: -1px; border: 2px solid var(--warn); border-radius: inherit; pointer-events: none; opacity: 0; animation: crew-flash 300ms ease-in-out 3; }
.crew[data-layout='next'] .crew-nav em > .crew-flash { inset: -4px; }
@keyframes crew-flash { 50% { opacity: 1; } }
/* a working dot keeps its full light (the ring that leaves it now and then is switched on at the end of this part) */
.crew[data-layout='next'] .crew-dot[data-s='running'] { animation: none; position: relative; }
/* 2. what arrived keeps a small 'new' mark for a few minutes, in every look, moving or not */
.crew[data-layout='next'] .crew-new { display: inline-block; flex: none; margin-left: 8px; padding: 0 6px; font-size: 12px; line-height: 16px; font-weight: 600; letter-spacing: .06em; text-transform: var(--caps); color: var(--ink); border: 1px solid var(--move-c); border-radius: var(--radius); vertical-align: middle; white-space: nowrap; }
/* ... and something passes over it once: a soft wash that fades in the calm looks, one bright line going down in the machine looks */
.crew[data-layout='next'] .crew-scan { display: block; position: absolute; inset: 0; overflow: hidden; border-radius: inherit; pointer-events: none; z-index: 2; }
.crew[data-layout='next'] .crew-scan > i { position: absolute; inset: 0; background: color-mix(in srgb, var(--move-c) 16%, transparent); opacity: 0; animation: crew-wash 300ms ease-out 1; }
@keyframes crew-wash { from { opacity: 1; } to { opacity: 0; } }
.crew[data-layout='next'][data-deco='tech'] .crew-scan > i { opacity: 0; border-bottom: 2px solid var(--move-c); background: linear-gradient(to bottom, transparent 55%, color-mix(in srgb, var(--move-c) 16%, transparent)); transform: translateY(-101%); animation: crew-scan 300ms cubic-bezier(.3, 0, .3, 1) 1; }
@keyframes crew-scan { 0% { transform: translateY(-101%); opacity: 1; } 75% { opacity: 1; } 100% { transform: translateY(0); opacity: 0; } }
/* 3. the machine looks, on a change of screen: the outline of each panel draws itself (top, right, bottom, left) and
   fades. The words and buttons are there from the first moment; nothing waits for the lines. */
.crew[data-layout='next'] .crew-trace { display: none; }
.crew[data-layout='next'][data-deco='tech'] .crew-trace { display: block; position: absolute; inset: -1px; pointer-events: none; z-index: 2; opacity: 0; animation: crew-trace 440ms linear 1; animation-delay: calc(var(--move-at, 0) * 20ms); }
.crew[data-layout='next'][data-deco='tech'] .crew-live > .crew-trace { inset: 0; }
.crew[data-layout='next'][data-deco='tech'] .crew-trace > b { position: absolute; background: var(--move-c); animation: crew-grow 60ms linear 1 both; animation-delay: calc(var(--move-at, 0) * 20ms + var(--move-n, 0) * 60ms); }
.crew[data-layout='next'][data-deco='tech'] .crew-trace > b:nth-child(1) { left: 0; right: 0; top: 0; height: 2px; transform-origin: left top; --move-n: 0; }
.crew[data-layout='next'][data-deco='tech'] .crew-trace > b:nth-child(2) { top: 0; bottom: 0; right: 0; width: 2px; transform-origin: right top; --move-n: 1; }
.crew[data-layout='next'][data-deco='tech'] .crew-trace > b:nth-child(3) { left: 0; right: 0; bottom: 0; height: 2px; transform-origin: right bottom; --move-n: 2; }
.crew[data-layout='next'][data-deco='tech'] .crew-trace > b:nth-child(4) { top: 0; bottom: 0; left: 0; width: 2px; transform-origin: left bottom; --move-n: 3; }
@keyframes crew-trace { 0%, 55% { opacity: 1; } 100% { opacity: 0; } }
@keyframes crew-grow { from { transform: scale(0); } }
/* 4. the Team map (the small one on Home too). Work is handed down: a light runs once along the line from the lead to
   the agent that starts. An agent starts, finishes or gets stuck: one ring opens from its square, in the colour of
   what happened. Both are drawn in the map's own measure, so they sit right however the map is zoomed, dragged or folded. */
.crew[data-layout='next'] .crew-live .crew-spark { fill: var(--live); pointer-events: none; opacity: 0; animation: crew-run 400ms linear 1; }
@keyframes crew-run { 0% { transform: translate(var(--x0), var(--y0)); opacity: 0; } 12%, 88% { opacity: 1; } 100% { transform: translate(var(--x1), var(--y1)); opacity: 0; } }
.crew[data-layout='next'] .crew-live .crew-ring { fill: none; stroke: var(--move-c); stroke-width: 3; pointer-events: none; opacity: 0; transform-box: fill-box; transform-origin: center; animation: crew-ring 300ms ease-out 1; animation-delay: var(--move-wait, 0ms); }
@keyframes crew-ring { 0% { opacity: 1; transform: scale(.9); } 100% { opacity: 0; transform: scale(1.8); } }
/* a new line in Transmissions: no coloured background behind it. It is there and readable at once, and comes up to
   full strength in a quarter of a second. Lines that are already there when the screen opens are not new, so they rest. */
.crew[data-layout='next'] .crew-feed-line.new { animation: crew-line 240ms ease-out 1; }
@keyframes crew-line { from { opacity: .6; } }
/* 5. movement on ::before and ::after, switched on only while the page moves. A working dot: a thin ring leaves it
   now and then. A number that changed runs to its new value: the true number stays in the page the whole time, and the
   running one is drawn over it and taken away again, so with movement off there is only ever the true number. */
@media (prefers-reduced-motion: no-preference) {
  .crew[data-layout='next']:not([data-still='true']) .crew-dot[data-s='running']::after { content: ''; position: absolute; inset: -1px; border: 1px solid var(--live); border-radius: inherit; opacity: 0; pointer-events: none; animation: crew-work 2.4s ease-out infinite; }
  .crew[data-layout='next']:not([data-still='true']) [data-count] { position: relative; visibility: hidden; }
  .crew[data-layout='next']:not([data-still='true']) [data-count]::after { content: attr(data-count); position: absolute; inset: 0; padding: inherit; text-align: inherit; visibility: visible; white-space: nowrap; }
}
@keyframes crew-work { 0% { opacity: .85; transform: scale(1); } 55%, 100% { opacity: 0; transform: scale(2.8); } }
/* 6. last fixes. The choice of agents for several attempts, when it sits inside another card (a new task for an agent
   or for a goal): no frame inside a frame. It keeps one thin line above it and lines up with the rest of the card. */
.crew[data-layout='next'] .crew-card .crew-form > .crew-card.crew-card { border: 0; border-top: 1px solid var(--line); border-radius: 0; background: transparent; box-shadow: none; padding: 14px 0 0; margin: 4px 0 12px; max-width: none; }
/* Needs you on a phone: the line that opens what a boss is handling is as high as a thumb needs */
@container (max-width: 760px) { .crew[data-layout='next'] .crew-inbox > details.crew-card > summary { min-height: 44px; padding: 12px 0; line-height: 20px; } }
/* ---- Layout: Improved (end) */
.crew[data-still='true'] *, .crew[data-still='true']::after { animation: none !important; transition: none !important; }
@media (prefers-reduced-motion: reduce) { .crew *, .crew::after { animation: none !important; transition: none !important; } }
`

  let company = (() => { try { return localStorage.getItem('dsh-crew-company') || 'main' } catch { return 'main' } })()
  const setCompany = id => { company = id; try { localStorage.setItem('dsh-crew-company', id) } catch { /* private window */ } }
  /**
   * A choice the owner made on one screen, kept in this browser for each collective on its own. What is read back is only
   * believed when it is one of the choices on offer; anything else, or a browser that keeps nothing, gives the usual one.
   */
  const keptChoice = (name, at, allowed, usual) => { try { const value = localStorage.getItem(`dsh-crew-${name}:${at}`); return allowed.includes(value) ? value : usual } catch { return usual } }
  const keepChoice = (name, at, value) => { try { localStorage.setItem(`dsh-crew-${name}:${at}`, value) } catch { /* private window */ } }
  const NO_ANSWER = 'The page got no answer. Check that The Collective is still running, then try again.'
  /** Where a request goes. DSH can serve its page under a prefix (/ui/, or /dsh/ behind a reverse proxy) and says so in the
   * page's base address; at the root this is /crew/api/… A base address that is the Collective page's own (/dsh/crew or
   * /dsh/crew/) names the same folder, so its closing crew/ is not said twice. */
  const crewUrl = path => {
    const base = new URL(globalThis.document?.baseURI ?? globalThis.location?.href ?? globalThis.location?.pathname ?? '/', 'http://localhost/')
    const folder = `/${base.pathname.slice(0, base.pathname.lastIndexOf('/') + 1)}`.replace(/\/{2,}/g, '/').replace(/\/crew\/$/, '/')
    const at = new URL(`${folder}crew/api/${path}`, 'http://localhost/')
    return at.pathname + at.search
  }
  /** `at` is the collective it is for: the one open at the moment of the call. An action that waits before or between its requests notes `company` when it starts and hands it to each, so a switch meanwhile cannot send them elsewhere. */
  const api = async (path, method = 'GET', body, at = company) => {
    const response = await fetch(crewUrl(`${path}${path.includes('?') ? '&' : '?'}c=${encodeURIComponent(at)}`), { method, headers: { 'x-crew-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
      .catch(cause => { throw cause instanceof TypeError ? new Error(NO_ANSWER) : cause }) // the browser's own "Failed to fetch" means nothing to the owner
    const value = await response.json().catch(() => ({}))
    if (!response.ok) {
      const error = new Error(value.error || `Request failed (${response.status})`)
      error.status = response.status; error.details = value
      throw error
    }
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
    const silent = Number.isInteger(worker.quietMinutes) && worker.quietMinutes >= 15 // counted by the server
    return h('span', { className: 'crew-doing', style: { opacity: 0.85, fontStyle: 'normal' }, title: 'What this agent is in the middle of. A long wait for a command is normal for tests and builds. The same command many times over, or a long silence, is the sign of an agent that is stuck.' },
      `${what}${worker.steps ? ` · ${worker.steps} step${worker.steps === 1 ? '' : 's'}` : ''}`, silent ? h('span', { style: { marginLeft: 6 } }, `Quiet for ${worker.quietMinutes} minutes.`) : null, warn ? h('b', { style: { color: 'var(--bad, #e5484d)', marginLeft: 6 } }, `⚠ ${warn}`) : null)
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
  let prefs = (() => { const base = { mode: '', look: 'ice', layout: '', motion: true, speak: false, notify: false, hints: {} }; try { return { ...base, ...JSON.parse(localStorage.getItem(PREFS) || '{}') } } catch { return base } })()
  const prefWatchers = new Set()
  const setPrefs = change => { prefs = { ...prefs, ...change }; try { localStorage.setItem(PREFS, JSON.stringify(prefs)) } catch { /* private window */ } for (const tell of prefWatchers) tell() }
  const usePrefs = () => { const [, bump] = useState(0); useEffect(() => { const tell = () => bump(count => count + 1); prefWatchers.add(tell); return () => { prefWatchers.delete(tell) } }, []); return prefs }
  /** The simple view shows less and explains more. It is what a new owner gets until they ask for everything. */
  const simple = () => prefs.mode !== 'full'
  /** The Layout choice: false is Today (the page as it has always been, also when nothing was ever chosen), true is Improved. Everything that is drawn differently asks only this. */
  const improved = () => prefs.layout === 'next'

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
    ['builder', 'Queen', 'New collective', true, ['queen', 'build collective', 'builder', 'collective builder', 'company builder', 'build', 'build a collective', 'build a company', 'new collective', 'new company']],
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
    builder: 'Tell the Queen what team you want in your own words. She asks a few questions, shows you a plan, and creates nothing until you say so.',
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
          const response = await fetch(crewUrl('voice'), { method: 'POST', headers: { 'x-crew-request': '1', 'content-type': 'application/octet-stream' }, body: pcm.buffer })
            .catch(cause => { throw cause instanceof TypeError ? new Error(NO_ANSWER) : cause })
          const value = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(value.error || NO_ANSWER)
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
  function VoiceArea({ value, onChange, line, focusRef, ...rest }) {
    const add = words => onChange(value && !/\s$/.test(value) ? `${value} ${words}` : `${value}${words}`)
    return h('span', { className: 'crew-voice', 'data-line': line ? 'true' : undefined },
      h(line ? 'input' : 'textarea', { ...(line ? { type: 'text' } : {}), ref: focusRef, value, onChange: event => onChange(event.target.value), ...rest }), h(Mic, { onText: add }))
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
        const response = await fetch(crewUrl(`speak?c=${encodeURIComponent(company)}`), { method: 'POST', signal: abort.signal, headers: { 'x-crew-request': '1', 'content-type': 'application/json' }, body: JSON.stringify({ text: text.slice(0, 4000), voice: (voiceInfo.speech.voices ?? []).includes(prefs.voice) ? prefs.voice : undefined }) })
          .catch(cause => { throw cause instanceof TypeError ? new Error(NO_ANSWER) : cause })
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || NO_ANSWER)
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
  let waitingOrder // a spoken task that could be mistaken for a choice between attempts, as { company, meaning, at }: it waits for a spoken yes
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
  // Queen is the owner's hive assistant, never a team member, even when old or corrupt state says otherwise.
  const isQueenName = value => /^(?:queen|the queen)$/i.test(String(value ?? '').trim())
  const hiveAgents = list => (list ?? []).filter(member => !isQueenName(member?.name))
  const hiveWorkers = list => (list ?? []).filter(worker => !isQueenName(worker?.name) && !isQueenName(worker?.member))
  const hiveTask = task => task && (isQueenName(task.assignee) || isQueenName(task.says?.by)) ? { ...task, assignee: isQueenName(task.assignee) ? undefined : task.assignee, says: task.says && isQueenName(task.says.by) ? { ...task.says, by: undefined } : task.says } : task
  const hiveAttempts = data => data ? { ...data, attempts: (data.attempts ?? []).filter(attempt => !isQueenName(attempt.agent)) } : data
  // ---- lists worked out once. The page asks for the state every 1.5 seconds; with thousands of tasks, sorting and
  // filtering them all again each time is what made it slow. Page keeps the very same list (keepSame) while nothing in it
  // changed, and what is worked out from a list is kept with that list. A list is never changed in place, only replaced.
  const once = make => { const kept = new WeakMap(); return list => { if (!list) return make([]); if (!kept.has(list)) kept.set(list, make(list)); return kept.get(list) } }
  const sameItems = (left, right) => left.length === right.length && left.every((item, at) => item === right[at])
  const same = (left, right) => {
    if (Object.is(left, right)) return true
    if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(left) !== Array.isArray(right)) return false
    const names = Object.keys(left)
    return names.length === Object.keys(right).length && names.every(name => Object.hasOwn(right, name) && same(left[name], right[name]))
  }
  const keepList = (before, next) => {
    if (!Array.isArray(before) || !Array.isArray(next)) return next
    const known = new Map(before.map(item => [item?.id ?? item?.name, item]))
    const list = next.map(item => { const old = known.get(item?.id ?? item?.name); return same(old, item) ? old : item })
    return sameItems(list, before) ? before : list
  }
  /** The new state, with every list (and every entry in one) that did not change being the one the page already had. */
  const keepSame = (before, next) => before ? { ...next, ...Object.fromEntries(['agents', 'team', 'tasks', 'workers', 'sessions', 'goals', 'projects'].map(name => [name, keepList(before[name], next[name])])) } : next
  const orSame = make => once(list => { const made = make(list); return sameItems(made, list) ? list : made })
  const agentsOnly = orSame(hiveAgents), workersOnly = orSame(hiveWorkers), tasksOnly = orSame(list => list.map(hiveTask))
  const runningOf = once(workers => workers.filter(worker => worker.status === 'running'))
  /** Who is working now, by tool, the most first: "claude: 12 · grok: 5". Empty when nobody is. */
  const toolLine = once(workers => {
    const counts = new Map()
    for (const { cli } of runningOf(workers)) if (cli) counts.set(cli, (counts.get(cli) ?? 0) + 1)
    return [...counts].sort(([left, some], [right, others]) => others - some || left.localeCompare(right)).map(([cli, count]) => `${cli}: ${count}`).join(' · ')
  })
  const workerById = once(workers => new Map(workers.map(worker => [worker.id, worker])))
  const writtenBy = once(workers => workers.reduce((sum, worker) => sum + (worker.usage?.output ?? 0), 0))
  /** The last runs that ended. A running worker changes at every look, so this is sorted again only when the ended ones changed. */
  let endedBefore = [], endedLast = []
  const lastEnded = once(workers => {
    const ended = workers.filter(worker => worker.status !== 'running' && worker.endedAt)
    if (!sameItems(ended, endedBefore)) { endedBefore = ended; endedLast = [...ended].sort((left, right) => String(left.endedAt).localeCompare(String(right.endedAt))).slice(-12) }
    return endedLast
  })
  /** The runs under each worker and under each session: { workers, sessions }, both id → runs. */
  const runsUnder = once(workers => {
    const under = { workers: new Map(), sessions: new Map() }
    for (const worker of workers) { const list = worker.parent.kind === 'worker' ? under.workers : under.sessions; if (list.has(worker.parent.id)) list.get(worker.parent.id).push(worker); else list.set(worker.parent.id, [worker]) }
    return under
  })
  /** The Runs page: the leads with the latest first, for all runs and for the running ones (with whoever started those). */
  const runsView = once(workers => {
    const latest = new Map()
    for (const worker of workers) latest.set(worker.root, Math.max(latest.get(worker.root) ?? 0, Date.parse(worker.lastAt || worker.startedAt)))
    const view = list => ({ workers: list, board: list.slice(-60), leads: [...new Set(list.map(worker => worker.root))].sort((a, b) => latest.get(b) - latest.get(a)) })
    const above = new Set(runningOf(workers).map(worker => JSON.stringify([worker.root, worker.parent?.id])))
    return { all: view(workers), running: view(workers.filter(worker => worker.status === 'running' || above.has(JSON.stringify([worker.root, worker.id])))) }
  })
  /** The tasks of each status, the latest change first. */
  const tasksByStatus = once(tasks => {
    const groups = new Map()
    for (const task of tasks) { if (groups.has(task.status)) groups.get(task.status).push(task); else groups.set(task.status, [task]) }
    for (const list of groups.values()) list.sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    return groups
  })
  const openCount = once(tasks => tasks.filter(task => task.status !== 'done' && task.status !== 'cancelled').length)
  const stuckIds = once(tasks => new Set(tasks.filter(task => task.status === 'blocked' && !task.setAside).map(task => task.id)))
  // who has a blocked task: one that needs the owner (stuck), or one their boss holds or the owner set aside (hold)
  const stuckAgents = once(tasks => new Set(tasks.filter(task => task.status === 'blocked' && task.assignee && !task.withBoss && !task.setAside).map(task => task.assignee)))
  /** Why an open task is not moving though nothing is wrong with it: 'hold' (with its boss, or set aside by the owner), 'waiting' (the server gave a reason and nobody is on it), or ''. */
  const heldKind = task => !task || task.status === 'done' || task.status === 'cancelled' ? '' : task.setAside || (task.status === 'blocked' && task.withBoss) ? 'hold' : task.waiting && !task.running ? 'waiting' : ''
  const HELD_WORDS = { hold: 'on hold', waiting: 'waiting' }
  /** The waiting and on-hold tasks, picked out once for each list of tasks and not at every look. */
  const heldTasks = once(tasks => tasks.filter(heldKind))
  const holdAgents = once(tasks => new Set(tasks.filter(task => task.status === 'blocked' && task.assignee && (task.withBoss || task.setAside)).map(task => task.assignee)))
  const hiveState = state => ({ ...state, agents: agentsOnly(state.agents), team: agentsOnly(state.team), tasks: tasksOnly(state.tasks), workers: workersOnly(state.workers), routines: (state.routines ?? []).map(routine => isQueenName(routine.assignee) ? { ...routine, assignee: undefined } : routine) })
  const topAgent = state => {
    const agents = hiveAgents(state.agents)
    const known = name => agents.some(agent => agent.name.toLowerCase() === String(name ?? '').toLowerCase())
    const tops = agents.filter(agent => !known(agent.reportsTo))
    return tops.find(agent => agent.cli) ?? tops[0]
  }
  const titleFrom = words => { const first = String(words).split(/(?<=[.!?])\s|\n/)[0].trim(); return first.length > 80 ? `${first.slice(0, 77)}…` : first }
  const quote = words => { const flat = String(words).replace(/\s+/g, ' '); return `“${flat.length > 70 ? `${flat.slice(0, 69)}…` : flat}”` }
  const upperFirst = words => words ? words[0].toUpperCase() + words.slice(1) : words
  // ---- several attempts: an order to keep, drop or stop them is settled on the page, and is never work for an agent
  // Only one complete, unmistakable shape is such an order: polite words or an agent's name, one of eight verbs, one thing
  // that names attempts or a numbered task, and a short tail. Anything longer is ordinary work for an agent.
  const ORDER_VERBS = 'keep|drop|stop|cancel|choose|pick|merge|accept'
  const ORDER_FRONT = ['i would like you to', 'i would like to', 'i want you to', 'i want to', 'id like you to', 'id like to', 'go ahead and', 'that it should', 'could you', 'would you', 'will you', 'can you', 'you should', 'we should', 'you can', 'let us', 'lets', 'please', 'kindly', 'computer', 'okay', 'ok', 'right', 'so', 'well', 'just', 'now', 'then', 'hey', 'tell', 'ask', 'have', 'get', 'order', 'the', 'to']
  const ORDER_SHAPE = new RegExp(`^(${ORDER_VERBS}) (?:(all attempts|both attempts|the attempts)|(?:attempt (?:number )?(?:t )?|task (?:number )?(?:t )?|number |t ?)?(\\d+))(?: (?:now|please|for me|as done))*$`)
  // Accept alone also takes a few more polite endings ("accept T-3 thanks", "approve T-3 right now"); the other seven verbs do not.
  const ACCEPT_SHAPE = /^(?:accept (?:attempt (?:number )?(?:t )?|task (?:number )?(?:t )?|number |t ?)?|(?:approve|finish|close) (?:task (?:number )?(?:t )?|t ?))(\d+)(?: (?:as done|now|right now|right away|please|for me|thanks|thank you))*$/
  const ORDER_WORD = new RegExp(`\\b(?:${ORDER_VERBS})\\b`) // the words the warning looks for: the eight, and no others
  // Every way a numbered task is named inside ordinary words: "attempt 2", "attempt number 2", "T-2", "task T-2", "task 2", "task number 2",
  // "number 2", and a bare number right after one of the warning's words ("keep 2 for later").
  const NAMED_NUMBER = new RegExp(`\\b(?:(?:attempt|task) (?:number )?(?:t ?)?|number |t ?)(\\d+)(?!\\d)|\\b(?:${ORDER_VERBS}) (\\d+)(?!\\d)`, 'g')
  // Stop everything: the whole of what was typed or said, in one of these shapes. A stop word inside a longer sentence is ordinary work.
  const STOP_ALL = /^(?:(?:emergency|everybody|everyone|all of you|just) )*(?:(?:stop|halt|abort|kill|pause)(?: (?:stop|halt))*(?: (?:it|them|that|this|working|work|everything|everyone|everybody|all|all runs|all agents|all work|all of it|all of them|it all|them all|the agents|all the agents|the runs|all the runs|the work|all the work))?|shut (?:it|them|everything|it all|all) down|make (?:it|them|everything) stop|emergency)(?: (?:now|right now|please))*$/
  /** The starting task of the attempts a task belongs to: itself, the one it is an attempt at, or the one above the attempt it is a part of. */
  const attemptStart = (state, task) => {
    for (let at = task, hops = 0; at && hops < 50; hops++) {
      if (at.group) return at
      if (at.attemptOf) return state.tasks.find(entry => entry.id === at.attemptOf) ?? { id: at.attemptOf }
      at = at.parent ? state.tasks.find(entry => entry.id === at.parent) : undefined
    }
    return undefined
  }
  const attemptsOpen = start => !['kept', 'dropped'].includes(start?.group?.state)
  const openGroups = state => state.tasks.filter(entry => entry.group && attemptsOpen(entry))
  const orWords = list => list.length > 1 ? `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}` : list.join('')
  /** Where the choice is made, or that it has been made already. */
  const attemptWords = (start, task) => task?.settledWhy ? task.settledWhy
    : attemptsOpen(start) ? `Open ${start.id} and use Compare attempts to keep, stop or drop them.`
    : `You already kept one attempt or dropped them all. Open ${start.id} to see your choice.`
  /** "Accept T-3": marks ordinary work as done; the starting task of several attempts, and anything under a choice already made, says why not. */
  const acceptMeaning = (state, number) => {
    const task = state.tasks.find(entry => entry.id === `T-${number}`)
    if (task && !task.acceptWhy && (task.group || task.settledWhy)) return { kind: 'none', say: attemptWords(task.group ? task : attemptStart(state, task), task), detail: task.title }
    return task?.acceptWhy ? { kind: 'none', say: task.acceptWhy, detail: task.title } : task ? { kind: 'accept', id: task.id, say: `Mark ${task.id} as done`, detail: task.title } : { kind: 'none', say: `There is no task T-${number} in this collective.` }
  }
  /**
   * The one order that never becomes work for an agent: "keep T-2", "tell Boss to drop all attempts now", "pick 3 please".
   * Returns what the page does or says instead, or null when the words are not in that exact shape.
   */
  /** The words with polite openings and agents' names taken off the front: what is left is matched against the exact order shapes. */
  const orderWords = (raw, state) => {
    const fronts = [...hiveAgents(state.agents).map(agent => plainName(agent.name)).filter(Boolean), ...ORDER_FRONT].sort((left, right) => right.length - left.length)
    let bare = plainName(raw)
    for (let piece; (piece = fronts.find(entry => bare.startsWith(`${entry} `)));) bare = bare.slice(piece.length + 1)
    return bare
  }
  /**
   * A collective that has never used several attempts is told nothing about them: there, "keep T-4", "pick 4" or "drop T-77"
   * is ordinary work for an agent. True when the words are that short numbered shape (never Accept), no task here is the start
   * of several attempts, and the numbered task is not an attempt or a part of one.
   */
  const plainNumbered = (raw, state) => {
    const found = orderWords(raw, state).match(ORDER_SHAPE)
    if (!found || !found[3] || found[1] === 'accept' || state.tasks.some(entry => entry.group)) return false
    const named = state.tasks.find(entry => entry.id === `T-${found[3]}`)
    return !(named && attemptStart(state, named))
  }
  const attemptOrder = (raw, state) => {
    const found = orderWords(raw, state).match(ORDER_SHAPE)
    if (!found || plainNumbered(raw, state)) return null
    const [, verb, , number] = found
    const hit = say => ({ kind: 'none', attempts: true, say })
    if (!number) {
      const open = openGroups(state)
      if (!open.length) return hit('There are no open attempts. Start a new task with several agents to compare them.')
      return hit(open.length === 1 ? attemptWords(open[0]) : `Which attempts do you mean: ${orWords(open.map(entry => entry.id))}? Open that task and use Compare attempts to keep, stop or drop them.`)
    }
    if (verb === 'accept') return acceptMeaning(state, number)
    const named = state.tasks.find(entry => entry.id === `T-${number}`)
    const start = named ? attemptStart(state, named) : undefined
    if (start) return hit(attemptWords(start, named))
    // a task was named, and it is not one of several attempts: never point to somebody else's
    return { kind: 'none', say: named ? `T-${number} is not one of several attempts. Name an attempt or its starting task.` : `There is no task T-${number} in this collective.` }
  }
  /**
   * Ordinary work that could be mistaken for a choice between attempts: it has one of the eight words and names an attempt,
   * its starting task or a part of one, or says "attempt" while attempts are open. It is still a task, shown with a plain warning.
   */
  const attemptCaution = (words, state) => {
    // for matching only, every mark becomes a space, so "T-2's", "T-2/T-3" and "T-2,please" still name their tasks; the task keeps the words as given
    const bare = String(words ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    if (!ORDER_WORD.test(bare)) return null
    const starts = [...bare.matchAll(NAMED_NUMBER)].map(match => state.tasks.find(entry => entry.id === `T-${match[1] ?? match[2]}`)).map(task => task && attemptStart(state, task)).filter(Boolean)
    const groups = starts.length ? starts : /\battempts?\b/.test(bare) ? openGroups(state) : []
    const ids = [...new Set(groups.map(entry => entry.id))]
    if (!ids.length) return null
    return groups.some(attemptsOpen) ? `No attempts will be kept, dropped or stopped. To do that yourself, open ${orWords(ids)} and use Compare attempts.` : `No attempts will be kept, dropped or stopped. Your choice on ${orWords(ids)} stays as it is.`
  }
  /** A task for an agent, with the warning when it could be mistaken for a choice between attempts. */
  const taskMeaning = (state, assignee, words) => {
    if (isQueenName(assignee)) return { kind: 'nav', nav: { tab: 'home' }, say: 'Ask the Queen in her chat on Home' }
    const caution = attemptCaution(words, state)
    return caution ? { kind: 'task', assignee, words, caution, say: `Open a new task for ${assignee}`, detail: `${quote(words)}. ${caution}` }
      : { kind: 'task', assignee, words, say: `Give ${assignee} this task`, detail: quote(words) }
  }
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
    // keep, drop, stop, cancel, choose, pick, merge or accept, said of attempts or of one numbered task and nothing more: settled here, never a task
    const order = attemptOrder(text, state)
    if (order) return order
    if ((found = orderWords(text, state).match(ACCEPT_SHAPE))) return acceptMeaning(state, found[1])
    // the same short numbered words where nobody has used several attempts: ordinary work, marked so a short spoken one is not taken for chatter
    const numbered = plainNumbered(text, state)
    const asTask = (assignee, words) => numbered ? { ...taskMeaning(state, assignee, words), numbered: true } : taskMeaning(state, assignee, words)
    // "try T-3 again": only for a task that is stuck because its run failed; one task at a time, never all of them
    if ((found = bare.match(/^(?:try|retry|run) (?:task )?t ?(\d+)(?: again)?$|^try again (?:on |with )?(?:task )?t ?(\d+)$/)) && (found[0].startsWith('retry') || / again/.test(found[0]))) {
      const id = `T-${found[1] ?? found[2]}`, task = state.tasks.find(entry => entry.id === id)
      if (!task) return { kind: 'none', say: `There is no task ${id} in this collective.` }
      if (task.status !== 'blocked' || !task.failed) return { kind: 'none', say: `${id} is not stuck after a failed run, so there is nothing to try again. Open it to see where it stands.` }
      if (!task.assignee || isQueenName(task.assignee)) return { kind: 'none', say: `Nobody has ${id}. Give it to an agent first, then it can be tried again.` }
      return { kind: 'retry', id, say: `Try ${id} again: ${task.assignee} is woken with a note to try again`, detail: task.title }
    }
    if (STOP_ALL.test(bare)) {
      const count = state.workers.filter(worker => worker.status === 'running').length
      return { kind: 'stopall', say: count ? `Stop all ${count} running agent${count === 1 ? '' : 's'}` : 'Stop everything' }
    }
    const RESUME = /^(?:resume)(?: (?:work|everything|everyone|everybody|all|now|right now|please))*$/
    if (RESUME.test(bare)) return { kind: 'resume', say: 'Let the Queen run again' }
    if (/^(simple|simple (mode|view)|beginner (mode|view)|keep it simple)$/.test(bare)) return { kind: 'mode', mode: 'simple', say: 'Switch to the simple view' }
    if (/^(full|full (mode|view)|expert (mode|view)|advanced (mode|view)|show everything)$/.test(bare)) return { kind: 'mode', mode: 'full', say: 'Switch to the full view' }
    if (/^(help|shortcuts|what can i say|what can you do)$/.test(bare)) return { kind: 'help', say: 'Show what you can say, and the shortcuts' }
    if ((found = bare.match(/^(?:new|add|create|make) (?:a |an )?(task|job|agent|goal|collective|company|routine)$/))) {
      const nav = { task: { tab: 'tasks', task: undefined }, job: { tab: 'tasks', task: undefined }, agent: { tab: 'org', agent: '+' }, goal: { tab: 'goals', goal: '+' }, company: { tab: 'builder' }, collective: { tab: 'builder' }, routine: { tab: 'routines' } }[found[1]]
      return { kind: 'nav', nav, say: found[1] === 'company' || found[1] === 'collective' ? 'Ask the Queen to make a collective' : `Start a new ${found[1]}` }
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
    for (const agent of hiveAgents(state.agents).sort((left, right) => right.name.length - left.name.length)) {
      const name = plainName(agent.name)
      if (!name) continue
      const hit = lead.match(new RegExp(`^${name.split(' ').join('[\\s_-]+')}(?![a-z0-9])[\\s,:;-]*`, 'i'))
      if (!hit || (!direct && !/[,:]/.test(hit[0]))) continue
      const words = lead.slice(hit[0].length).replace(/^(a task|a job|this task|this job|an order)(?![a-z])[\s,:;-]*/i, '').replace(/^(to|that it should|that)\s+/i, '').trim()
      if (words) return asTask(agent.name, upperFirst(words))
    }
    // Queen has her own chat on Home; an order addressed to her never becomes work for the team.
    if (/^\s*(?:please\s+)?(?:(?:task for|tell|ask|give|have|get|order)\s+(?:the\s+)?queen\b|(?:the\s+)?queen(?:\s*[,:;-]|\s+to\b))/i.test(text)) return { kind: 'nav', nav: { tab: 'home' }, say: 'Ask the Queen in her chat on Home' }
    const who = (preferred && hiveAgents(state.agents).find(agent => agent.name === preferred)) || topAgent(state)
    if (!who) return { kind: 'nav', nav: { tab: 'builder' }, say: 'There are no agents yet. Ask the Queen to make a team' }
    return asTask(who.name, text)
  }
  const SAY_EXAMPLES = ['open inbox', 'tell Tester to run every test again', 'open T-3', 'accept T-3', 'stop everything', 'new agent', 'full view']

  /** The command line: type or say what you want, see what it will do, then press Enter. */
  /**
   * What hands-free does with one thing it heard. Returns what to say back. It reaches the outside only through
   * answer (a question), run (an order) and off (stop listening), so it can be tried without a browser.
   */
  const givenWords = (state, assignee) => state.team.find(member => member.name === assignee)?.cli ? `Given to ${assignee}.` : `Given to ${assignee}, who has nothing to run on yet, so it will wait.`
  // The answers to a task read back with a warning: a short yes or no with its usual polite words, the whole of what was said.
  const WARNED_YES = /^(?:(?:yes|yeah|yep|yup|sure|okay|ok|alright|all right|fine|please|of course|certainly) )*(?:yes|yeah|yep|yup|sure|okay|ok|alright|all right|fine|of course|certainly|confirm|confirmed|confirm it|confirm that|go ahead|go on|do it|do that|open it|open the task|thats fine|that is fine)(?: (?:and )?(?:go ahead|go on|do it|do that|open it|open the task))?(?: (?:please|thanks|thank you|now|then|anyway))*$/
  const WARNED_NO = /^(?:(?:no|nope|nah|please) )*(?:no|nope|nah|stop|dont|do not|leave it|cancel|cancel it|cancel that|never ?mind|forget it|keep it as it is|leave it as it is|dont open it|do not open it|dont do it|do not do it)(?: (?:keep|leave) it as it is)?(?: (?:thanks|thank you|please|dont|do not|leave it|cancel it|forget it))*$/
  const warnedWords = meaning => `This would open a new task for ${meaning.assignee}: ${quote(meaning.words)}. ${meaning.caution} Say yes to open the task, or no to leave it.`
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
    // A task that was read back with a warning waits, for two minutes, for its own answer and nothing else: a yes opens that task once,
    // a no opens nothing, and anything else is asked again. What is said meanwhile never becomes a different task and never does
    // anything else: there are no exceptions, so "stop everything" and "stop listening" are asked again too. A plain "confirm" is a
    // yes and a plain "stop" is a no; only a clear answer counts.
    const waiting = waitingOrder?.company === state.company && Date.now() - waitingOrder.at < 120000 ? waitingOrder.meaning : undefined
    waitingOrder = undefined
    if (waiting) {
      const heard = said.replace(/\s+/g, ' ')
      // the warning is answered before a question from an agent: one yes never answers both
      const first = ask ? ` That answered the warning first. ${ask.by}'s question is still waiting: say approve or deny.` : ''
      if (WARNED_YES.test(heard)) { await run(waiting); return givenWords(state, waiting.assignee) + first }
      if (WARNED_NO.test(heard)) return `Left it. No task was opened.${first}`
      waitingOrder = { company: state.company, meaning: waiting, at: Date.now() }
      return `I am still waiting for a yes or a no. ${warnedWords(waiting)}`
    }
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
      // does it name one of the agents?
      const named = [...(state.team ?? []), ...(state.agents ?? [])].some(member => { const name = String(member.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); return name && ` ${plain} `.includes(` ${name} `) })
      // Stopping everything is only what interpret() takes as that: the whole sentence, never a stop word inside ordinary work.
      // A sentence that opens with a stop word and then points at an agent, or at "that" or "it", has nothing an agent could do.
      const stopLed = /^(stop|halt|abort|kill|cancel|pause)\b/.test(plain)
      const stopWho = stopLed && (named || /^\w+ (that|this|it|them|him|her|you)\b/.test(plain))
      // talk that is not an order: thanks, "give me a second", "that looks good to me"
      const TALK = /^(thank|thanks|cheers|sorry|hello|hi|well done|good job|good work|nice|great|perfect|lovely|brilliant|never ?mind|give me|let me|hang on|hold on|wait|just a|one (moment|second|minute)|that|thats|this|it|its)\b/
      const chatter = TALK.test(plain) || TALK.test(said) // said: with its opening word, so "well done" is still heard as that
      // an order that is settled on the page, about attempts, is answered first and is never work
      if (meaning?.attempts) reply = meaning.say
      // While a question is waiting for an answer, nothing that is said becomes a task: it is an answer, or it is asked again.
      else if (ask && taskish) {
        if (/^(yes|yeah|yep|sure|approve|approved|go ahead|do it|thats fine|that is fine|fine)\b/.test(plain) && count <= 6 && !/\b(but|not|dont|except|instead|unless|only)\b/.test(plain)) { await answer(ask.id, { approved: true, note: '' }); reply = `Approved${about}. ${ask.by} carries on.`; lastAsked = undefined }
        else if (/^(no|nope|deny|denied|dont|do not|refuse)\b/.test(said) || /^(dont|do not|deny|refuse)\b/.test(plain)) { await answer(ask.id, { approved: false, note: count > 2 ? words : '' }); reply = `Denied${about}. ${ask.by} is told.`; lastAsked = undefined }
        else reply = 'Say approve, deny, or the number of a choice.'
      }
      // a yes or a no with nothing waiting for it (said twice, or after the two minutes) is an answer to nothing, never work
      else if (meaning?.kind === 'task' && (WARNED_YES.test(said.replace(/\s+/g, ' ')) || WARNED_NO.test(said.replace(/\s+/g, ' ')))) reply = 'Nothing is waiting for a yes or a no. Say what you want done.'
      // work that could be mistaken for a choice between attempts is read back first, and waits for a yes
      else if (meaning?.kind === 'task' && meaning.caution) { waitingOrder = { company: state.company, meaning, at: Date.now() }; reply = warnedWords(meaning) }
      // Anything else is work for an agent, unless it is too short to be an order, is only talk, or tries to stop one agent by voice.
      // (the short numbered order of a collective with no attempts, "keep T-4", is whole as it stands and goes through)
      else if (meaning?.kind === 'task' && ((count < 4 && !meaning.numbered) || chatter || stopWho)) reply = stopLed && named ? 'By voice I can only stop everything at once. Say "stop everything" to do that.' : stopLed ? 'I did not catch what to stop. Say "stop everything" to stop all agents.' : `I did not catch who that is for. Say, for example, "tell ${topAgent(state)?.name ?? 'an agent'} to" and then what to do.`
      else if (meaning && meaning.kind !== 'none') { const result = await run(meaning); reply = (meaning.kind === 'stopall' || meaning.kind === 'resume') && (typeof result === 'string' || result?.confirming === true) ? (typeof result === 'string' ? result : result.words) : meaning.kind !== 'task' ? `Done: ${meaning.say}.` : givenWords(state, meaning.assignee) }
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
    const flip = () => { const next = !on; handsFree = next; setOn(next); if (next) { setLast(''); readAloud('Hands-free is on. Say what you want done.').catch(() => {}) } else { waitingOrder = undefined; hush(); if (talk.phase === 'listening') talk.toggle() } }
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
    const after = stamp => stamp && stamp > since
    const { done, review, stuck, runs } = useMemo(() => ({
      done: state.tasks.filter(task => task.status === 'done' && after(task.updatedAt)),
      review: state.tasks.filter(task => task.status === 'in_review' && after(task.updatedAt)),
      stuck: state.tasks.filter(task => task.status === 'blocked' && !task.setAside && after(task.updatedAt)),
      runs: state.workers.filter(worker => after(worker.startedAt)),
    }), [state.tasks, state.workers, since])
    if (!since || briefed.has(state.company) || Date.now() - Date.parse(since) < 20 * 60000) return null
    const count = (number, one, many) => number ? `${number} ${number === 1 ? one : many}` : ''
    const asks = state.approvals.filter(approval => approval.status === 'pending' && after(approval.askedAt))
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
    const [resume, setResume] = useState(null), [resumeWait, setResumeWait] = useState(null)
    const [error, run] = useAction()
    const seq = useRef(0), resumeBusy = useRef(false), resumePending = useRef(null), currentCompany = useRef(state.company)
    if (currentCompany.current !== state.company) { currentCompany.current = state.company; seq.current++; resumeBusy.current = false; resumePending.current = null }
    useEffect(() => { setResume(null); setResumeWait(null); resumeBusy.current = false; resumePending.current = null }, [state.company])
    useEffect(() => () => { seq.current++ }, [])
    const pending = resume?.company === state.company ? resume : null
    const waiting = resumeWait?.company === state.company ? resumeWait : null
    const meaning = interpret(text, state, to)
    const ready = !pending && !waiting && meaning && meaning.kind !== 'none'
    const finishResume = (ok, was, mine) => {
      if (mine !== seq.current || currentCompany.current !== state.company) return
      resumeBusy.current = false; setResumeWait(null)
      if (ok === undefined) return
      if (ok?.confirming === true) { const next = { company: state.company, held: Number(ok.held) || 0, words: String(ok.words ?? '') }; resumePending.current = next; setResume(next); setText(''); setDone(''); return }
      resumePending.current = null; setResume(null); setText(''); setDone(was.kind === 'task' ? (state.team.find(member => member.name === was.assignee)?.cli ? `Given to ${was.assignee}. It starts right away.` : `Given to ${was.assignee}, but ${was.assignee} has nothing to run on yet, so it will not start. Open ${was.assignee} under Agents and choose what it runs on.`) : (was.kind === 'stopall' || was.kind === 'resume') ? ok : '')
    }
    const fire = () => {
      if (resumeBusy.current) return
      if (pending) {
        const answer = text.trim().toLowerCase()
        if (answer === 'yes' || answer === 'no') answerResume(answer === 'yes')
        return
      }
      if (!ready) return
      const was = meaning, mine = ++seq.current
      if (was.kind === 'resume') { resumeBusy.current = true; setResumeWait({ company: state.company, choice: 'ask' }) }
      run(actions.run(was)).then(ok => { if (ok || was.kind === 'resume') finishResume(ok, was, mine) })
    }
    const answerResume = yes => {
      if (!pending || resumePending.current !== pending || resumeBusy.current) return
      const mine = ++seq.current
      resumeBusy.current = true; setResumeWait({ company: state.company, choice: yes ? 'yes' : 'no' })
      run(actions.run({ kind: 'resume', yes })).then(ok => finishResume(ok, { kind: 'resume' }, mine))
    }
    const keys = { value: text, ref: focusRef, 'aria-label': 'Say or type what you want', disabled: Boolean(waiting), onChange: event => { setText(event.target.value); setDone('') },
      onKeyDown: event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); fire() } if (event.key === 'Escape') { setText(''); event.target.blur() } } }
    const heard = words => { if (pending || waiting) return; setText(previous => previous && !/\s$/.test(previous) ? `${previous} ${words}` : `${previous}${words}`); setDone('') }
    const lead = topAgent(state)
    const what = pending ? h(React.Fragment, null,
      h('span', { role: 'status', 'aria-busy': waiting ? 'true' : 'false' }, h('b', null, `${pending.held} stopped task${pending.held === 1 ? '' : 's'} or paused agent${pending.held === 1 ? '' : 's'}`), ` — ${pending.words}`, waiting?.choice === 'yes' ? ' Starting them…' : waiting?.choice === 'no' ? ' Leaving them as they are…' : ' Choose yes or no.'),
      h('button', { type: 'button', className: 'crew-btn', 'data-main': 'true', disabled: Boolean(waiting), onClick: () => answerResume(true) }, 'Yes, let them carry on'),
      h('button', { type: 'button', className: 'crew-btn', disabled: Boolean(waiting), onClick: () => answerResume(false) }, 'No, leave them as they are'))
      : waiting ? h('span', { role: 'status' }, 'Checking what is waiting to start…')
      : meaning ? h(React.Fragment, null, h('span', null, 'This will:'), h('b', null, meaning.say), meaning.detail ? h('span', null, `— ${meaning.detail}`) : null,
        ready ? h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: fire }, big ? 'Send' : 'Do it') : null, ready ? h('span', { className: 'crew-kbd' }, 'Enter') : null)
      : done ? h('span', null, done)
      : big ? h(React.Fragment, null, h('span', null, 'Try:'), (lead ? [`Tell ${lead.name} to …`, 'open inbox', 'stop everything'] : ['open Queen']).map(words => h('button', { key: words, className: 'crew-link', onClick: () => { setText(words.replace(' …', ' ')); focusRef?.current?.focus() } }, words)))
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
        big && !pending && !waiting && hiveAgents(state.agents).length > 1 && (!meaning || meaning.kind === 'task') ? h('label', { className: 'crew-inline', style: { marginLeft: 'auto' } }, h('span', { className: 'crew-sub' }, 'Give it to'),
          h('select', { value: to, onChange: event => setTo(event.target.value), 'aria-label': 'Who gets the task' }, h('option', { value: '' }, lead ? `${lead.name} (the top agent)` : 'the top agent'),
            inRank(state.agents.filter(agent => agent.name !== lead?.name), state.agents).map(({ member: agent, depth }) => h('option', { key: agent.name, value: agent.name }, `${rankMark(depth)}${agent.name}`)))) : null))
  }

  const queenField = (entry, names) => {
    for (const name of names) {
      const value = entry?.[name]
      if (typeof value === 'string' && value.trim()) return value
      if (typeof value === 'number') return String(value)
      if (value && typeof value === 'object') {
        for (const key of ['title', 'name', 'text', 'id', 'value']) {
          if (typeof value[key] === 'string' && value[key].trim()) return value[key]
          if (typeof value[key] === 'number') return String(value[key])
        }
      }
    }
    return ''
  }
  const queenEntryText = entry => (typeof entry === 'string' || typeof entry === 'number' ? String(entry) : queenField(entry, ['text', 'message', 'content'])) || 'No words were supplied.'
  const queenEntryFrom = entry => {
    const from = queenField(entry, ['role', 'from', 'sender']) || 'Queen'
    return ['you', 'owner', 'user', 'human'].includes(from.toLowerCase()) ? 'You' : from.toLowerCase() === 'assistant' ? 'Queen' : from
  }
  const queenMorningView = entry => {
    const waiting = entry?.waiting === true || typeof entry?.waiting === 'string' || entry?.status === 'waiting' || entry?.kind === 'waiting'
    const taskId = queenField(entry, ['taskId', 'task_id']) || (typeof entry?.task === 'string' || typeof entry?.task === 'number' ? String(entry.task) : queenField(entry?.task, ['id']))
    return {
      waiting,
      asked: queenField(entry, ['asked', 'request', 'question', 'report']),
      answered: waiting ? '' : queenField(entry, ['answered', 'answer', 'response']),
      what: (typeof entry === 'string' || typeof entry === 'number' ? String(entry) : queenField(entry, ['what', 'did', 'action', 'summary', 'text', 'message', 'content', 'description', 'title', ...(waiting ? [] : ['answer']), 'waiting'])) || (waiting ? 'Waiting for you.' : 'No details were given.'),
      task: queenField(entry, ['task', 'taskTitle', 'taskId', 'task_id']) || 'No task was named.',
      taskId,
      taskTitle: queenField(entry, ['taskTitle', 'taskName']) || (entry?.task && typeof entry.task === 'object' ? queenField(entry.task, ['title', 'name']) : ''),
      collective: queenField(entry, ['collective', 'collectiveName', 'collectiveId', 'company', 'companyName', 'companyId', 'company_id']) || 'No collective was named.',
      collectiveId: queenField(entry, ['collectiveId', 'collective_id']) || queenField(entry?.collective, ['id']) || queenField(entry, ['companyId', 'company_id']),
      why: queenField(entry, ['why', 'reason', 'because']) || 'No reason was given.',
      undo: queenField(entry, ['undo', 'howToUndo', 'how_to_undo', 'undoWords', 'reversal', 'reverse']) || 'No undo steps were given.',
    }
  }
  const queenMorningPlain = value => String(value ?? '').replace(/\r\n?/g, '\n')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .split('\n').map(line => line
      .replace(/^\s{0,3}(?:#{1,6}|>)\s*/g, '')
      .replace(/^\s*(?:[-+*]|\d+[.)])\s+/, '')
      .replace(/\*\*|__|~~|`/g, '')
      .replace(/(^|\s)[*_](?=\S)/g, '$1')
      .replace(/[*_](?=\s|$)/g, ''))
    .join('\n').trim()
  const queenMorningReport = (value, whole = false) => {
    const full = queenMorningPlain(value)
    const lines = full.split('\n').filter(line => line.trim())
    const folded = lines.length > 2 || full.length > 280
    let shown = whole || !folded ? full : lines.slice(0, 2).join('\n')
    if (!whole && shown.length > 280) shown = `${shown.slice(0, 279).trimEnd()}…`
    return { shown, folded }
  }

  function QueenChat({ state }) {
    const [queen, setQueen] = useState(state?.queen ?? {})
    const [text, setText] = useState(''), [sending, setSending] = useState(false), [note, setNote] = useState('')
    const [starting, setStarting] = useState(false)
    const [error, run] = useAction()
    const seq = useRef(0), questionRef = useRef(null)
    useEffect(() => setQueen(state?.queen ?? {}), [state?.queen])
    const settings = queen?.settings ?? {}
    const off = queen?.off === true || !settings.cli || !settings.model
    const chat = Array.isArray(queen?.chat) ? queen.chat : []
    const directish = words => /^(please\s+)?(pause|stop|halt|abort|kill|resume)\b/i.test(String(words ?? '').trim())
    const confirming = queen?.confirming === true
    const answerish = words => /^(yes|yeah|yep|yup|sure|okay|ok|no|nope|nah|cancel|leave it|do it|go ahead|confirm)\b/i.test(String(words ?? '').trim())
    const direct = words => directish(words) || (confirming && answerish(words))
    const send = async () => {
      const words = text.trim()
      if (!words) { setNote('Type or say a question first.'); return }
      const isDirect = direct(words)
      if (off && !isDirect) { setNote('The Queen is off. Choose both a tool and a model under Settings, or say "pause" or "resume".'); return }
      if (sending && !isDirect) { setNote('The Queen is still answering. Wait, or say "pause" or "resume".'); return }
      const mine = ++seq.current; setSending(true); setStarting(false); setNote('Asking the Queen…')
      const answer = await run(api('queen/chat', 'POST', { text: words }))
      if (mine === seq.current) {
        if (answer) { setQueen(answer.queen ?? answer); setText('') }
        setNote(''); setSending(false)
      }
    }
    const startNew = async () => {
      if (sending) return
      const mine = ++seq.current; setSending(true); setStarting(true); setNote('Starting a new conversation…')
      const answer = await run(api('queen/chat/new', 'POST'))
      if (mine === seq.current) {
        if (answer) { setQueen(answer.queen ?? answer); questionRef.current?.focus() }
        setNote(''); setSending(false); setStarting(false)
      }
    }
    return h('div', { className: 'crew-panel crew-queen-chat' },
      h('h2', null, 'Ask the Queen'),
      h('p', { className: 'crew-sub', style: { margin: '0 0 8px' } }, 'Ask her yourself. This is a conversation with the Queen, not a task for your team.'),
      off ? h('p', { role: 'status' }, !settings.cli || !settings.model ? 'The Queen is off. Choose both a tool and a model under Settings.' : 'The Queen is off. Check Queen under Settings.') : null,
      chat.length ? h('div', { className: 'crew-thread', role: 'log', 'aria-live': 'polite', 'aria-relevant': 'additions', 'aria-label': 'Conversation with the Queen', 'aria-busy': sending },
        chat.map((entry, index) => {
          const from = queenEntryFrom(entry)
          return h('div', { key: entry?.id ?? entry?.at ?? index, className: 'crew-msg', 'data-mine': from === 'You' ? 'true' : undefined },
            h('div', { className: 'crew-msg-head' }, h('b', null, from)),
            h('div', { className: 'crew-msg-body' }, queenEntryText(entry)))
        })) : !off ? h('p', { className: 'crew-sub' }, 'Nothing asked yet.') : null,
      h('form', { onSubmit: event => { event.preventDefault(); send() } },
        h('label', { className: 'crew-field' }, h('span', null, 'Your question'),
          h(VoiceArea, { focusRef: questionRef, value: text, onChange: value => { setText(value); setNote('') }, placeholder: 'Ask the Queen a question', 'aria-label': 'Your question for the Queen' })),
        h('div', { className: 'crew-inline' },
          h('button', { type: 'submit', className: 'crew-btn', 'data-main': 'true', disabled: sending && !direct(text) }, sending ? 'Asking…' : 'Ask the Queen'),
          h('button', { type: 'button', className: 'crew-btn', disabled: sending, onClick: startNew }, starting ? 'Starting…' : 'Start a new conversation'),
          note ? h('span', { className: 'crew-sub', role: 'status', 'aria-live': 'polite' }, note) : null),
        h('p', { className: 'crew-sub', style: { margin: '8px 0 0' } }, 'Your earlier messages will still be here to read.')),
      error ? h('p', { className: 'crew-error', role: 'alert' }, error) : null)
  }

  // ---- the Queen's box: her own DSH session, shown with DSH's own conversation view, the same as any session.
  // `desk` is filled in when the page starts: the sessions service and the slot props that can show one session.
  const desk = { sessions: undefined, slot: undefined, picked: undefined }
  function QueenConversation({ sessionId, useSession, useConversation, useSessions, renderFactorySlot }) {
    const session = useSession(value => value)
    const active = useConversation(value => value).activeTargets.size > 0 || (!session.blank && !session.awaitingFirstTurn) || session.running
    const listedBlank = useSessions(value => value.byId[sessionId]?.blank)
    const settling = !active && session.openState === 'loading' && listedBlank !== true
    const hero = !active && (session.openState === 'open' || listedBlank === true)
    // DSH 0.3 shows a folder picker on a blank conversation. The Queen always works at her own desk, so a pick changes
    // nothing. Turning it down (a refusal, which DSH shows no error for) is what makes DSH drop the picked folder's name.
    const onWorkspaceSelected = async () => { desk.picked?.(); throw new Error('The Queen stays at her own desk') }
    return renderFactorySlot('conversation.content', { variant: 'embedded', phase: settling ? 'settling' : hero ? 'hero' : 'active', hero, onWorkspaceSelected, headline: 'Ask the Queen' },
      { slots: { views: props => props.renderSlot('conversation.session', { view: 'chat' }) } })
  }
  function QueenBox({ state }) {
    const [queen, setQueen] = useState(state?.queen ?? {})
    const [reference, setReference] = useState(undefined)
    const [error, run] = useAction()
    const [busy, setBusy] = useState(false), [lost, setLost] = useState(false), [pickNote, setPickNote] = useState('')
    useEffect(() => { desk.picked = () => setPickNote('The Queen always works at her own desk, so she stays there. She can still read every project from it.'); return () => { desk.picked = undefined } }, [])
    useEffect(() => setQueen(state?.queen ?? {}), [state?.queen])
    const id = queen?.desk?.session
    useEffect(() => {
      if (!id || !desk.sessions) return undefined
      const held = desk.sessions.retain(id, { source: 'crewQueen', facets: { conversation: true } }) // DSH 0.3 builds the transcript only for a reference that asks for it; older DSH ignores facets
      setReference(held); setLost(false)
      held.ready?.catch?.(() => setLost(true))
      return () => { setReference(undefined); held.release() }
    }, [id])
    const open = async (fresh = false) => {
      if (busy || !desk.sessions) return
      const at = company
      setBusy(true)
      const made = await run((async () => {
        const where = await api('queen/desk', 'POST', {}, at)
        const dir = where?.queen?.desk?.dir
        if (!dir) throw new Error('The server did not say where the Queen\'s desk is.')
        // DSH 0.3 gives a session made by folder no workspace, and its box stays greyed out; so the desk becomes a
        // workspace first (DSH returns the one that is already there). Older DSH has no workspaces and takes the folder.
        const workspace = await desk.workspaces?.create?.({ path: dir })
        const session = await desk.sessions.create(workspace?.workspaceId ? { workspaceId: workspace.workspaceId } : { cwd: dir })
        return api('queen/desk', 'POST', { session }, at)
      })())
      if (made?.queen) setQueen(made.queen)
      setBusy(false)
    }
    if (!desk.sessions || !desk.slot) return h(QueenChat, { state })
    const { SessionProvider, renderSlot } = desk.slot
    return h('div', { className: 'crew-panel crew-queen-box' },
      h('div', { className: 'crew-inline', style: { justifyContent: 'space-between' } },
        h('h2', { style: { margin: 0 } }, 'The Queen'),
        id ? h('button', { type: 'button', className: 'crew-btn', disabled: busy, onClick: () => open(true) }, busy ? 'Starting…' : 'Start a new conversation') : null),
      !id ? h('div', null,
        h('p', { className: 'crew-sub' }, 'Talk to the Queen here, as you would to any DSH session. She works in her own folder, keeps your rules and a diary there, and watches every collective.'),
        h('button', { type: 'button', className: 'crew-btn', 'data-main': 'true', disabled: busy, onClick: () => open() }, busy ? 'Opening…' : 'Open the Queen'))
        : lost ? h('div', null, h('p', { className: 'crew-sub', role: 'status' }, 'Her last conversation could not be opened.'), h('button', { type: 'button', className: 'crew-btn', 'data-main': 'true', disabled: busy, onClick: () => open() }, busy ? 'Opening…' : 'Start a new conversation'))
        : reference ? h('div', null, pickNote ? h('p', { className: 'crew-sub', role: 'status' }, pickNote) : null, h('div', { className: 'crew-queen-session' }, h(SessionProvider, { session: reference }, renderSlot('crew.queen.conversation', {}))))
        : h('p', { className: 'crew-sub', role: 'status' }, 'Opening the Queen…'),
      error ? h('p', { className: 'crew-error', role: 'alert' }, error) : null)
  }

  const queenInstructionsOf = queen => typeof queen?.instructions === 'string' ? queen.instructions : typeof queen?.playbook === 'string' ? queen.playbook : typeof queen?.settings?.instructions === 'string' ? queen.settings.instructions : typeof queen?.settings?.playbook === 'string' ? queen.settings.playbook : ''
  const queenHasInstructions = queen => typeof queen?.instructions === 'string' || typeof queen?.playbook === 'string' || typeof queen?.settings?.instructions === 'string' || typeof queen?.settings?.playbook === 'string'
  const queenAvailability = value => value === true ? 'found on this computer' : value === false ? 'not found on this computer' : ''
  const queenChoiceLabel = (state, cli, model) => {
    if (!cli || !model) return ''
    const runner = (state?.runners ?? []).find(entry => entry.id === cli)
    const known = (state?.modelBook?.models ?? []).find(entry => entry.cli === cli && entry.model === model)
    return `${runner?.label ?? cli} · ${known?.label ?? known?.name ?? model}`
  }

  function QueenToolModelFields({ state, cli, model, onChange, disabled, toolLabel = 'Queen tool', modelLabel = 'Queen model' }) {
    const runners = (state?.runners ?? []).filter(entry => (entry.available ?? entry.found) === true)
    const runner = runners.find(entry => entry.id === cli)
    const canList = runner?.lists === true
    const [listing, setListing] = useState({ cli: '', status: 'idle', models: [] })
    useEffect(() => {
      let live = true
      if (!cli || !canList) {
        setListing({ cli, status: 'idle', models: [] })
        return () => { live = false }
      }
      setListing({ cli, status: 'loading', models: [] })
      api(`tools/${encodeURIComponent(cli)}/models`).then(answer => {
        if (!live) return
        const models = Array.isArray(answer?.models) ? answer.models : []
        setListing({ cli, status: answer?.asked === false ? 'unsupported' : models.length ? 'ready' : 'empty', models })
      }, () => { if (live) setListing({ cli, status: 'failed', models: [] }) })
      return () => { live = false }
    }, [cli, canList])
    const asking = canList && (listing.cli !== cli || listing.status === 'loading')
    const failed = canList && listing.cli === cli && listing.status === 'failed'
    const empty = canList && listing.cli === cli && listing.status === 'empty'
    const unsupported = Boolean(cli) && (!canList || (listing.cli === cli && listing.status === 'unsupported'))
    const typed = Boolean(cli) && (failed || empty || unsupported)
    const models = [], seen = new Set()
    const add = entries => {
      for (const entry of entries) {
        const value = typeof entry?.value === 'string' ? entry.value : typeof entry?.model === 'string' ? entry.model : ''
        if (!value || seen.has(value)) continue
        seen.add(value)
        models.push({ ...entry, cli, model: value })
      }
    }
    add(cli === 'dsh' ? state?.dsh?.models ?? [] : [])
    add((state?.modelBook?.models ?? []).filter(entry => entry.cli === cli && entry.available !== false && entry.found !== false))
    if (listing.cli === cli && listing.status === 'ready') add(listing.models)
    if (model && !seen.has(model)) add([{ model }])
    const name = runner?.label ?? cli
    return h(React.Fragment, null,
      h('label', { className: 'crew-field' }, h('span', null, toolLabel),
        h('select', { value: cli, disabled, onChange: event => onChange({ cli: event.target.value, model: '' }) },
          h('option', { value: '' }, 'Choose a tool'),
          runners.map(runner => {
            const available = queenAvailability(runner.available ?? runner.found)
            return h('option', { key: runner.id, value: runner.id, title: runner.note ?? '' }, `${runner.label ?? runner.id}${available ? ` — ${available}` : ''}`)
          }))),
      asking ? h('p', { className: 'crew-sub', role: 'status' }, `Asking ${name} for its models…`) : null,
      failed ? h('p', { className: 'crew-sub', role: 'status' }, `Could not get the model list from ${name}. Type the exact model name below.`) : null,
      empty ? h('p', { className: 'crew-sub', role: 'status' }, `${name} did not list any models. Type the exact model name below.`) : null,
      unsupported ? h('p', { className: 'crew-sub' }, `${name} cannot list its models here. Type the exact model name below.`) : null,
      models.length || !typed ? h('label', { className: 'crew-field' }, h('span', null, modelLabel),
        h('select', { value: model, disabled: disabled || !cli || asking, onChange: event => onChange({ cli, model: event.target.value }) },
          h('option', { value: '' }, 'Choose a model'),
          models.map(entry => h('option', { key: `${cli}|${entry.model}`, value: entry.model, title: entry.note ?? '' }, entry.label ?? entry.name ?? entry.model)))) : null,
      typed ? h(React.Fragment, null,
        h('label', { className: 'crew-field' }, h('span', null, 'Model name'),
          h('input', { value: model, disabled: disabled || !cli, onChange: event => onChange({ cli, model: event.target.value }) })),
        h('p', { className: 'crew-sub' }, 'Type the exact name the tool uses for the model.')) : null)
  }

  function QueenSetup({ state, refresh }) {
    const saved = state?.queen?.settings ?? {}
    const [form, setForm] = useState({ cli: saved.cli ?? '', model: saved.model ?? '' })
    const [saving, setSaving] = useState(false), [note, setNote] = useState('')
    const [error, run] = useAction()
    const save = async () => {
      if (!form.cli || !form.model) { setNote('Choose both a tool and a model first.'); return }
      setSaving(true); setNote('Saving…')
      const done = await run(api('queen/settings', 'PUT', { cli: form.cli, model: form.model, away: saved.away === true, limit: saved.limit ?? 'nothing' }).then(() => true))
      if (done) { setNote('Saved. Opening the Queen…'); refresh?.() } else setNote('')
      setSaving(false)
    }
    return h('main', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 640 } },
      h('section', { className: 'crew-panel', 'aria-labelledby': 'crew-queen-setup-title' },
        h('h1', { id: 'crew-queen-setup-title', className: 'crew-h2' }, 'What should the Queen use?'),
        h('p', null, 'Choose a tool and a model for the Queen. Nothing else opens until both are saved.'),
        h(QueenToolModelFields, { state, cli: form.cli, model: form.model, disabled: saving, onChange: next => { setForm(next); setNote('') } }),
        h('div', { className: 'crew-inline' },
          h('button', { className: 'crew-btn', 'data-main': 'true', disabled: saving || !form.cli || !form.model, onClick: save }, saving ? 'Saving…' : 'Save and open the Queen'),
          note ? h('span', { className: 'crew-sub', role: 'status', 'aria-live': 'polite' }, note) : null),
        error ? h('p', { className: 'crew-error', role: 'alert' }, error) : null))
  }

  function QueenCollectiveChoice({ state, onChoose }) {
    const saved = state?.queen?.settings ?? {}
    const current = { cli: saved.cli ?? '', model: saved.model ?? '' }
    const [another, setAnother] = useState(false), [form, setForm] = useState(current), [note, setNote] = useState('')
    const choose = pair => { if (pair.cli && pair.model) onChoose(pair); else setNote('Choose both a tool and a model first.') }
    return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 640 } },
      h('section', { className: 'crew-panel', 'aria-labelledby': 'crew-queen-collective-title' },
        h('h2', { id: 'crew-queen-collective-title', className: 'crew-h2' }, 'What should the Queen use for this collective?'),
        another ? h(React.Fragment, null,
          h('p', null, 'This choice is only for the collective the Queen helps you make.'),
          h(QueenToolModelFields, { state, cli: form.cli, model: form.model, onChange: next => { setForm(next); setNote('') } }),
          h('div', { className: 'crew-inline' },
            h('button', { className: 'crew-btn', 'data-main': 'true', disabled: !form.cli || !form.model, onClick: () => choose(form) }, 'Use this choice'),
            h('button', { className: 'crew-btn', onClick: () => { setAnother(false); setForm(current); setNote('') } }, 'Back')))
          : h(React.Fragment, null,
            h('p', null, current.cli && current.model ? `The Queen uses ${queenChoiceLabel(state, current.cli, current.model)}.` : 'The Queen has no saved tool and model yet.'),
            h('div', { className: 'crew-inline' },
              h('button', { className: 'crew-btn', 'data-main': 'true', disabled: !current.cli || !current.model, onClick: () => choose(current) }, 'Keep this choice'),
              h('button', { className: 'crew-btn', onClick: () => { setAnother(true); setNote('') } }, 'Choose another tool and model'))),
        note ? h('p', { className: 'crew-sub', role: 'status' }, note) : null))
  }

  function QueenSettings({ state, refresh }) {
    const saved = state?.queen?.settings ?? {}
    const [form, setForm] = useState({ cli: saved.cli ?? '', model: saved.model ?? '', access: saved.access === 'default' ? '' : saved.access ?? 'full', away: saved.away === true, limit: saved.limit ?? 'nothing', instructions: queenInstructionsOf(state?.queen) })
    const [saving, setSaving] = useState(false), [resetting, setResetting] = useState(false), [note, setNote] = useState('')
    const [error, run] = useAction()
    const resetWaiting = useRef(false)
    useEffect(() => {
      if (!resetWaiting.current) return
      resetWaiting.current = false
      setForm(before => ({ ...before, instructions: queenInstructionsOf(state?.queen) }))
      setResetting(false); setNote('Original Queen instructions put back.')
    }, [state?.queen])
    const save = async () => {
      setSaving(true); setNote('Saving Queen settings…')
      const done = await run(api('queen/settings', 'PUT', { cli: form.cli, model: form.model, access: form.access ?? '', away: form.away, limit: form.limit, instructions: form.instructions }).then(() => true))
      if (done) { setNote('Queen settings saved.'); refresh?.() } else setNote('')
      setSaving(false)
    }
    const reset = async () => {
      if (!window.confirm('Put back the Queen’s original instructions? Your edited instructions will be replaced.')) return
      setResetting(true); setNote('Putting back the original…')
      const answer = await run(api('queen/playbook/reset', 'POST').then(value => ({ ok: true, value })))
      if (!answer) { setResetting(false); setNote(''); return }
      const returned = answer.value?.queen ?? answer.value
      if (queenHasInstructions(returned)) {
        setForm(before => ({ ...before, instructions: queenInstructionsOf(returned) }))
        setResetting(false); setNote('Original Queen instructions put back.')
      } else {
        resetWaiting.current = true; setNote('Refreshing Queen instructions…')
      }
      refresh?.()
    }
    const change = next => { setForm({ ...form, ...next }); setNote('') }
    return h(React.Fragment, null,
      h('h3', null, 'Queen'),
      h('p', null, 'Choose what the Queen uses. She stays off until both a tool and a model are chosen.'),
      h(QueenToolModelFields, { state, cli: form.cli, model: form.model, disabled: saving || resetting, onChange: next => change(next) }),
      h('label', { className: 'crew-check' },
        h('input', { type: 'checkbox', checked: form.away, disabled: saving || resetting, onChange: event => change({ away: event.target.checked }) }),
        'While I am away, decide for me'),
      h(AccessChoice, { state, cli: form.cli, value: form.access, recommended: 'full', who: 'she', onChange: access => setForm({ ...form, access }) }),
      h('label', { className: 'crew-field', style: { marginTop: 10 } }, h('span', null, 'What she may decide while you are away'),
        h('select', { value: form.limit, disabled: saving || resetting, onChange: event => change({ limit: event.target.value }) },
          h('option', { value: 'reports' }, 'accept routine reports'),
          h('option', { value: 'questions' }, 'also answer questions that only ask whether to carry on'),
          h('option', { value: 'nothing' }, 'nothing, keep everything for me'))),
      h('p', null, 'Anything else waits for you.'),
      h('label', { className: 'crew-field' }, h('span', null, 'Queen instructions'),
        h('textarea', { value: form.instructions, disabled: saving || resetting, style: { minHeight: 260 }, onChange: event => change({ instructions: event.target.value }), 'aria-label': 'Queen instructions' })),
      h('p', null, 'Everything the Queen follows, shown in full.'),
      h('div', { className: 'crew-inline' },
        h('button', { className: 'crew-btn', 'data-main': 'true', disabled: saving || resetting, onClick: save }, saving ? 'Saving…' : 'Save Queen settings'),
        h('button', { className: 'crew-btn crew-danger', disabled: saving || resetting, onClick: reset }, 'Put back the original'),
        note ? h('span', { className: 'crew-count', role: 'status', 'aria-live': 'polite' }, note) : null),
      error ? h('p', { className: 'crew-error', role: 'alert' }, error) : null)
  }

  const escalationOf = state => ({
    hive: Array.isArray(state?.escalation?.hive) ? state.escalation.hive : [],
    override: Array.isArray(state?.escalation?.override) ? state.escalation.override : null,
    cap: Number.isInteger(state?.escalation?.cap) ? state.escalation.cap : null,
    effective: Array.isArray(state?.escalation?.effective) ? state.escalation.effective : [],
  })
  const agentStepBounds = (state, agent = {}) => {
    const escalation = escalationOf(state)
    const highest = Math.max(0, Math.min(escalation.effective.length - 1, escalation.cap ?? Infinity))
    const bounded = (value, usual) => Number.isInteger(value) ? Math.min(highest, Math.max(0, value)) : usual
    const max = bounded(agent?.maxStep, highest)
    const start = Math.min(max, bounded(agent?.startStep, 0))
    return { start, max, highest }
  }
  const escalationStepWords = (state, step, index) => `Step ${index + 1}: ${queenChoiceLabel(state, step?.cli, step?.model) || step?.model || step?.cli || 'not chosen'}`
  const escalationStartWarning = (state, names, hard = false) => {
    const effective = escalationOf(state).effective
    const raised = (names ?? []).map(name => {
      const agent = hiveAgents(state?.team).find(member => member.name === name)
      if (!agent) return null
      const bounds = agentStepBounds(state, agent), step = hard ? bounds.max : bounds.start
      return step > 0 && effective[step] ? { cli: effective[step].cli, model: effective[step].model, words: queenChoiceLabel(state, effective[step].cli, effective[step].model) || effective[step].model } : null
    }).filter(Boolean)
    if (raised.length < 2) return ''
    const groups = []
    for (const entry of raised) {
      const found = groups.find(group => group.cli === entry.cli && group.model === entry.model)
      if (found) found.count++
      else groups.push({ ...entry, count: 1 })
    }
    if (groups.length === 1) return `${raised.length} agents will start on ${groups[0].words}`
    return `${raised.length} agents will start above the first step: ${groups.map(group => `${group.count} on ${group.words}`).join('; ')}`
  }
  const escalationMoveWords = agent => `Model moves: ${Math.max(0, Number(agent?.escalationCount) || 0)}`
  /** What a working agent moves to when its run ends; empty when no change is waiting. */
  const pendingSwitchWords = agent => { const next = agent?.pendingSwitch?.model || agent?.pendingSwitch?.cli; return next ? `switching to ${next} after this run` : '' }
  /** One sentence naming every tool that reached its usage limit lately; empty when none did. */
  const toolLimitWords = limits => {
    const tools = Object.keys(limits ?? {})
    if (!tools.length) return ''
    const names = tools.length > 1 ? `${tools.slice(0, -1).join(', ')} and ${tools.at(-1)}` : tools[0]
    return `${names} hit ${tools.length > 1 ? 'their usage limits' : 'its usage limit'} recently — switch agents or reset allowance`
  }
  /** Each tool that reached its usage limit lately with how often it did, in the order the server gave them. */
  const toolLimitHits = limits => Object.entries(limits ?? {}).map(([cli, hit]) => ({ cli, count: Math.max(1, Math.floor(Number(hit?.count)) || 1) }))
  const builderStartWarning = (state, plan) => {
    const shared = escalationOf(state).hive
    if (!shared.length) return ''
    const assigned = new Set((plan?.firstTasks ?? []).map(task => task?.assignee).filter(Boolean))
    const agents = new Map()
    for (const agent of plan?.agents ?? []) {
      if (assigned.has(agent?.name) && !agents.has(agent.name)) agents.set(agent.name, { ...agent, cli: agent.runsOn })
    }
    return escalationStartWarning({ ...state, team: [...agents.values()], escalation: { hive: shared, override: null, cap: null, effective: shared } }, [...agents.keys()])
  }

  function ModelLadderFields({ state, ladder, onChange, disabled }) {
    const runners = (state?.runners ?? []).filter(entry => (entry.available ?? entry.found) === true)
    const change = (index, next) => onChange(ladder.map((step, at) => at === index ? next : step))
    const move = (index, offset) => {
      const to = index + offset
      if (to < 0 || to >= ladder.length) return
      const next = ladder.slice()
      ;[next[index], next[to]] = [next[to], next[index]]
      onChange(next)
    }
    return h('div', null,
      ladder.map((step, index) => h('div', { key: index, className: 'crew-card' },
        h(QueenToolModelFields, { state, cli: step.cli ?? '', model: step.model ?? '', disabled, toolLabel: `Step ${index + 1} tool`, modelLabel: `Step ${index + 1} model`, onChange: next => change(index, next) }),
        h('div', { className: 'crew-inline' },
          h('button', { className: 'crew-link', disabled: disabled || index === 0, 'aria-label': `Move step ${index + 1} earlier`, onClick: () => move(index, -1) }, 'Move earlier'),
          h('button', { className: 'crew-link', disabled: disabled || index === ladder.length - 1, 'aria-label': `Move step ${index + 1} later`, onClick: () => move(index, 1) }, 'Move later'),
          h('button', { className: 'crew-link', disabled, onClick: () => onChange(ladder.filter((_step, at) => at !== index)) }, `Remove step ${index + 1}`)))),
      !ladder.length ? h('p', { className: 'crew-sub' }, 'No steps are set. Agents stay on their own model.') : null,
      h('button', { className: 'crew-btn', disabled: disabled || !runners.length, onClick: () => onChange([...ladder, { cli: runners[0]?.id ?? '', model: '' }]) }, ladder.length ? 'Add another step' : 'Add a step'))
  }

  function EscalationSettings({ state, refresh }) {
    const saved = escalationOf(state)
    const copy = ladder => (ladder ?? []).map(step => ({ cli: step.cli ?? '', model: step.model ?? '' }))
    const [hive, setHive] = useState(copy(saved.hive)), [override, setOverride] = useState(saved.override === null ? null : copy(saved.override))
    const [cap, setCap] = useState(saved.cap), [busy, setBusy] = useState(''), [note, setNote] = useState('')
    const [error, run] = useAction()
    const clean = ladder => ladder.map(step => ({ cli: step.cli, model: step.model }))
    const complete = ladder => ladder.every(step => step.cli && step.model)
    const save = (kind, body) => {
      if (busy) return
      setBusy(kind); setNote('')
      run(api('escalation', 'PUT', body)).then(answer => { if (answer) { setNote('Saved.'); refresh?.() } }).finally(() => setBusy(''))
    }
    const capChoices = saved.override ?? saved.hive
    return h(React.Fragment, null,
      h('h3', null, 'Model steps'),
      h('p', null, 'Choose the shared order of tools and models. An agent starts at its chosen step and can move up when more help is needed.'),
      h('p', null, 'Later choices usually cost more. You choose every entry.'),
      h('h4', null, 'Shared ladder'),
      h(ModelLadderFields, { state, ladder: hive, disabled: Boolean(busy), onChange: setHive }),
      h('div', { className: 'crew-inline' },
        h('button', { className: 'crew-btn', 'data-main': 'true', disabled: Boolean(busy) || !complete(hive), onClick: () => save('hive', { scope: 'hive', ladder: clean(hive) }) }, busy === 'hive' ? 'Saving…' : 'Save shared ladder'),
        hive.length ? h('button', { className: 'crew-btn', disabled: Boolean(busy), onClick: () => { setHive([]); save('hive', { scope: 'hive', ladder: [] }) } }, 'Remove shared ladder') : null),
      h('h4', null, 'This collective'),
      saved.override === null ? h('p', null, 'This collective uses the shared ladder.') : saved.override.length ? h('p', null, 'This collective has its own ladder. It replaces the shared ladder.') : h('p', null, 'This collective has no steps, so agents stay on their starting model. The shared ladder is not used.'),
      saved.effective.length ? h('div', null, saved.effective.map((step, index) => h('p', { key: index, className: 'crew-sub' }, escalationStepWords(state, step, index)))) : h('p', { className: 'crew-sub' }, 'There is no ladder for this collective.'),
      h('label', { className: 'crew-field' }, h('span', null, 'Highest step this collective may use'),
        h('select', { value: cap ?? '', disabled: Boolean(busy) || !capChoices.length, onChange: event => setCap(event.target.value === '' ? null : Number(event.target.value)) },
          h('option', { value: '' }, 'The top step'),
          capChoices.map((step, index) => h('option', { key: index, value: index }, escalationStepWords(state, step, index))))),
      h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', disabled: Boolean(busy) || !capChoices.length, onClick: () => save('cap', { scope: 'collective', ladder: saved.override, cap }) }, busy === 'cap' ? 'Saving…' : 'Save highest step')),
      override === null ? h('button', { className: 'crew-btn', disabled: Boolean(busy), onClick: () => setOverride(copy(saved.effective.length ? saved.effective : saved.hive)) }, 'Use a different ladder for this collective') : h(React.Fragment, null,
        h(ModelLadderFields, { state, ladder: override, disabled: Boolean(busy), onChange: setOverride }),
        h('div', { className: 'crew-inline' },
          h('button', { className: 'crew-btn', 'data-main': 'true', disabled: Boolean(busy) || !complete(override), onClick: () => save('override', { scope: 'collective', ladder: clean(override) }) }, busy === 'override' ? 'Saving…' : 'Save this collective’s ladder'),
          h('button', { className: 'crew-btn crew-danger', disabled: Boolean(busy), onClick: () => { setOverride(null); save('remove', { scope: 'collective', ladder: null }) } }, 'Remove this collective’s ladder'))),
      note ? h('p', { className: 'crew-count', role: 'status' }, note) : null,
      error ? h('p', { className: 'crew-error', role: 'alert' }, error) : null)
  }

  function QueenMorning({ queen, refresh, go, change, company }) {
    const items = Array.isArray(queen?.morning) ? queen.morning : []
    const [clearing, setClearing] = useState(false), [note, setNote] = useState('')
    const [wholeAsked, setWholeAsked] = useState({})
    const [whole, setWhole] = useState({ waiting: false, did: false })
    const [error, run] = useAction()
    if (!items.length) return null
    const clear = async () => {
      if (!window.confirm('Clear the Queen’s action list? Waiting items and tasks stay. The removed notes cannot be brought back.')) return
      setClearing(true); setNote('Clearing Queen’s action list…')
      const answer = await run(api('queen/morning/clear', 'POST').then(() => true))
      if (answer) { setNote('Queen’s action list cleared.'); refresh?.() } else setNote('')
      setClearing(false)
    }
    const views = items.map((entry, index) => ({ entry, index, item: queenMorningView(entry) }))
    const waiting = views.filter(({ item }) => item.waiting), did = views.filter(({ item }) => !item.waiting)
    const open = item => {
      if (!item.taskId) return
      if (item.collectiveId && company && item.collectiveId !== company) change?.(item.collectiveId)
      go?.({ tab: 'tasks', task: item.taskId })
    }
    const list = entries => h('ol', { className: 'crew-queen-morning-list' }, entries.map(({ entry, index, item }) => {
      const key = entry?.id ?? entry?.at ?? index
      const asked = queenMorningReport(item.asked, wholeAsked[key] === true)
      const askedId = `crew-queen-morning-asked-${index}`
      const askedName = item.taskTitle || item.taskId || item.what
      return h('li', { key },
        h('h4', null, item.waiting && item.taskTitle ? `${item.taskTitle} — in ${item.collective}` : item.what, item.waiting ? h('span', { className: 'crew-chip', style: { marginLeft: 8 } }, 'Waiting for you') : null),
        item.waiting && item.taskTitle ? h('p', null, item.what) : null,
        item.asked ? h('p', { id: askedId, className: 'crew-queen-morning-asked' }, `Asked: ${asked.shown}`) : null,
        item.asked && asked.folded ? h('button', { className: 'crew-link', 'aria-label': `${wholeAsked[key] === true ? 'Show less' : 'Show all'} for ${askedName}`, 'aria-expanded': wholeAsked[key] === true, 'aria-controls': askedId, onClick: () => setWholeAsked(before => ({ ...before, [key]: !before[key] })) }, wholeAsked[key] === true ? 'Show less' : 'Show all') : null,
        item.answered ? h('p', null, `Queen answered: ${item.answered}`) : null,
        h('p', null, `Collective: ${item.collective} · Task: ${item.waiting ? item.taskId || item.task : item.task}`),
        h('p', null, `Why: ${item.why}`),
        h('p', null, `${item.waiting ? 'What to do' : 'How to undo'}: ${item.undo}`),
        item.waiting && item.taskId ? h('button', { className: 'crew-btn', 'data-main': 'true', onClick: () => open(item) }, `Open ${item.taskId}`) : null)
    }))
    // The list is folded: the newest few of each section show, and a button opens the rest, so the page stays short.
    const FOLD = { waiting: 5, did: 3 }
    const folded = (name, entries) => {
      const all = whole[name] === true, shown = all ? entries : entries.slice(0, FOLD[name])
      return [list(shown), entries.length > FOLD[name] ? h('button', { key: 'more', className: 'crew-link', 'aria-expanded': all, onClick: () => setWhole(value => ({ ...value, [name]: !all })) },
        all ? 'Show fewer' : `Show all ${entries.length}`) : null]
    }
    return h('section', { className: 'crew-panel crew-queen-morning', 'aria-labelledby': 'crew-queen-morning-title' },
      h('h2', { id: 'crew-queen-morning-title' }, 'The Queen’s morning list'),
      h('p', { className: 'crew-sub', style: { margin: '0 0 8px' } }, waiting.length && did.length ? 'What needs you and what the Queen did. Newest first in each section.' : did.length ? 'What she did, newest first. Clearing this list never changes tasks.' : 'Open each task to deal with it. Waiting items stay here until they are dealt with.'),
      waiting.length ? h('section', { 'aria-labelledby': 'crew-queen-morning-waiting' },
        h('h3', { id: 'crew-queen-morning-waiting' }, 'Waiting for you'), ...folded('waiting', waiting)) : null,
      did.length ? h('section', { 'aria-labelledby': 'crew-queen-morning-did' },
        h('h3', { id: 'crew-queen-morning-did' }, 'What the Queen did'), ...folded('did', did)) : null,
      waiting.length && did.length ? h('p', { className: 'crew-sub' }, 'Clear removes only What the Queen did. Waiting for you items stay until you deal with them. Clearing never changes tasks.') : null,
      did.length || note ? h('div', { className: 'crew-inline', style: { marginTop: 10 } },
        did.length ? h('button', { className: 'crew-btn crew-danger', disabled: clearing, onClick: clear }, clearing ? 'Clearing…' : 'Clear Queen’s action list') : null,
        note ? h('span', { className: 'crew-sub', role: 'status', 'aria-live': 'polite' }, note) : null) : null,
      error ? h('p', { className: 'crew-error', role: 'alert' }, error) : null)
  }

  /** Settings for this browser: how much to show, the look, movement, voice. */
  function SettingsPop({ close, state, refresh, change, openCopies, openHealth }) {
    usePrefs()
    const [firm, setFirm] = useState({ budgetUsd: state?.settings?.budgetUsd ?? '', notifyUrl: state?.settings?.notifyUrl ?? '', maxRunning: state?.settings?.maxRunning ?? '', maxRunMinutes: state?.settings?.maxRunMinutes ?? '', quietMinutes: state?.settings?.quietMinutes ?? '', loopLimit: state?.settings?.loopLimit ?? '', ownScratch: state?.settings?.ownScratch === true }), [firmNote, setFirmNote] = useState('')
    const [firmError, runFirm] = useAction()
    const saveFirm = () => { const at = company; runFirm(api('settings', 'PUT', firm, at)).then(done => { if (done) { setFirmNote('Saved.'); refresh() } }) }
    const testFirm = () => { const at = company; runFirm(api('settings', 'PUT', { notifyUrl: firm.notifyUrl }, at).then(() => api('settings/notify-test', 'POST', {}, at))).then(done => { if (done) setFirmNote('Sent. It should arrive in a few seconds.') }) }
    const download = () => runFirm(api('export')).then(plan => {
      if (!plan) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' }))
      link.download = `${String(plan.name || 'collective').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.collective.json`
      link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    })
    const upload = event => {
      const at = company, file = event.target.files?.[0]; event.target.value = ''
      if (!file) return
      runFirm(file.text().then(text => { let plan; try { plan = JSON.parse(text) } catch { throw new Error('That file is not a saved collective') } return api('import', 'POST', { plan }, at) }))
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
      h('h3', null, 'Layout'), h('div', { className: 'crew-seg' }, [['', 'Original'], ['next', 'New']].map(([value, text]) => h('button', { key: text, className: 'crew-btn', 'aria-pressed': improved() === (value === 'next'), onClick: () => setPrefs({ layout: value }) }, text))),
      h('p', null, 'Original: the page as it has always been. New: bigger text and buttons, what needs you comes first on Home, and one main button on each card. It works with every look.'),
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
      state ? h(QueenSettings, { state, refresh }) : null,
      state ? h(EscalationSettings, { state, refresh }) : null,
      state ? h(React.Fragment, null,
        h('h3', null, `This collective: ${state.companies.find(entry => entry.id === state.company)?.name ?? ''}`),
        h('label', { className: 'crew-field' }, h('span', null, 'Most it may spend in a month, in $ (empty for no limit)'), h('input', { type: 'number', min: 0, step: 'any', value: firm.budgetUsd, onChange: event => setFirm({ ...firm, budgetUsd: event.target.value }) })),
        h('p', null, `Spent so far this month: ${money(state.spendUsd)}. At the limit every agent waits, and a run in the middle is stopped. Only tools that report a cost count.`),
        h('label', { className: 'crew-field' }, h('span', null, `Most agents working at once (empty for the usual ${state.settings?.maxRunning ? 12 : state.maxRunning ?? 12})`), h('input', { type: 'number', min: 1, step: 1, value: firm.maxRunning, onChange: event => setFirm({ ...firm, maxRunning: event.target.value }) })),
        h('p', null, 'When this many are working, further tasks wait their turn and start by themselves. There is no upper limit: you decide. Each agent takes memory, local models get slower the more agents share them, and paid providers may refuse requests when too many arrive at once. It applies straight away.'),
        h('label', { className: 'crew-field' }, h('span', null, 'Stop a run after this many minutes (empty for the usual 360)'), h('input', { type: 'number', min: 1, step: 1, value: firm.maxRunMinutes, onChange: event => setFirm({ ...firm, maxRunMinutes: event.target.value }) })),
        h('label', { className: 'crew-check' }, h('input', { type: 'checkbox', checked: firm.ownScratch === true, onChange: event => setFirm({ ...firm, ownScratch: event.target.checked }) }), 'Give every run its own scratch folder for temporary files, and remove it when the run ends'),
        h('small', { className: 'crew-sub' }, 'Keeps agents\' temporary files out of the computer\'s shared temporary folder, so a long project cannot fill it. The folder is on the same disk as the collective\'s own work. Try it on one task first: an AI tool that may not write outside its own folder could fail with it on.'),
        h('label', { className: 'crew-field' }, h('span', null, 'Stop an agent that repeats itself this many commands in a row, going round in circles (empty for the usual 40, 0 to only warn)'), h('input', { type: 'number', min: 0, step: 1, value: firm.loopLimit, onChange: event => setFirm({ ...firm, loopLimit: event.target.value }) })),
        h('label', { className: 'crew-field' }, h('span', null, 'Stop a run that has been silent for this many minutes (empty for the usual 60, 0 for never)'), h('input', { type: 'number', min: 0, step: 1, value: firm.quietMinutes, onChange: event => setFirm({ ...firm, quietMinutes: event.target.value }) })),
        h('p', null, 'A run that goes on longer than the first number, or gives no sign of life for the second, is stopped and its task is marked stuck, so a hung agent cannot hold a place for ever. A long build that prints nothing needs a bigger second number.'),
        h('label', { className: 'crew-field' }, h('span', null, 'Send a message to your phone (optional)'), h('input', { type: 'text', value: firm.notifyUrl, placeholder: 'https://ntfy.sh/a-name-only-you-know', onChange: event => setFirm({ ...firm, notifyUrl: event.target.value }) })),
        h('p', null, 'When an agent has a question, work is ready or a task is stuck, one line is sent to this address. It works with the free ntfy app: pick a hard-to-guess name, put it here and subscribe to it in the app. The line holds the task title or the question, and it leaves this computer, so leave this empty for private work.'),
        firmError ? h('p', { className: 'crew-error' }, firmError) : null,
        h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: saveFirm }, 'Save'), firm.notifyUrl ? h('button', { className: 'crew-btn', onClick: testFirm }, 'Send a test') : null, h('span', { className: 'crew-count' }, firmNote)),
        h('h3', null, 'Disk space'),
        h('button', { className: 'crew-btn', onClick: openCopies }, 'Copies & disk'),
        h('p', null, 'Shows which tasks have their own copy of a project, and how much disk space each copy uses.'),
        h('button', { className: 'crew-btn', onClick: openHealth }, 'Collective health'),
        h('p', null, 'Shows how long the collective has been up, how much work it has, and how each tool did in the last 24 hours.'),
        h('h3', null, 'Keep or share this collective'),
        h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', onClick: download }, 'Save as a file'),
          h('label', { className: 'crew-btn', style: { cursor: 'pointer' } }, 'Load from a file', h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onChange: upload }))),
        h('p', null, 'The file holds the team, its instructions, goals, projects and routines. It does not hold tasks, what was said, costs or folder names, so it is safe to pass on. Loading one makes a new collective.')) : null)
  }
  /** What came of a button press: the server's own sentence, or a plain one when it failed. */
  const resultLine = result => result?.words ? h('p', result.failed ? { className: 'crew-error', role: 'alert' } : { role: 'status' }, result.words) : null
  /** The copies tasks work in and the disk space each takes. The list is asked for once, when this opens. */
  function CopiesPop({ close, state }) {
    const [answer, setAnswer] = useState(undefined)
    const [failed, setFailed] = useState(false)
    useEffect(() => {
      let alive = true
      api('copies').then(value => { if (alive) setAnswer(value) }, () => { if (alive) setFailed(true) })
      return () => { alive = false }
    }, [])
    const [cleaning, setCleaning] = useState(false), [cleaned, setCleaned] = useState(undefined)
    const working = useRef(false)
    const clean = () => {
      if (working.current) return
      const at = company
      working.current = true; setCleaning(true); setCleaned(undefined)
      const failure = { failed: true, words: 'Idle build folders could not be cleaned. Try again in a moment.' }
      api('copies/clean-build', 'POST', undefined, at).then(value => setCleaned(value?.summary ? { words: value.summary } : failure), () => setCleaned(failure))
        .finally(() => { working.current = false; setCleaning(false) })
    }
    const copies = answer?.copies ?? []
    const size = mb => Number.isFinite(mb) ? `${Math.round(mb).toLocaleString()} MB` : 'not measured yet'
    return h('div', { className: 'crew-pop', role: 'dialog', 'aria-label': 'Copies & disk' },
      h('h2', null, 'Copies & disk', h('button', { className: 'crew-btn', onClick: close }, 'Close')),
      h('p', null, 'Some tasks work in their own copy of a project. These are the copies on this computer and the disk space they use.'),
      h('button', { className: 'crew-btn', disabled: cleaning, 'aria-busy': cleaning, onClick: clean }, 'Clean idle build folders'),
      resultLine(cleaned),
      failed ? h('p', { className: 'crew-error', role: 'alert' }, 'The list of copies could not be loaded. Close this and open it again to try once more.')
        : !answer ? h('p', { role: 'status' }, 'Loading the list…')
        : answer.scanning ? h('p', { role: 'status' }, `${copies.length ? 'Still measuring, so some sizes may change.' : 'Measuring the copies now.'} Close this and open it again in a moment to see the latest sizes.`)
        : !copies.length ? h('p', null, 'There are no copies on this computer.')
        : answer.measuredAt ? h('p', null, `Measured: ${when(answer.measuredAt)}`) : null,
      copies.map(copy => {
        const title = state.tasks.find(task => task.id === copy.id)?.title
        return h('div', { key: copy.id, style: { marginTop: 14 } },
          h('h3', null, title ? `${copy.id} · ${title}` : copy.id),
          h('p', null, `Status: ${STATUS_WORDS[copy.status] ?? copy.status ?? 'not known'}`),
          h('p', null, `Total size: ${size(copy.totalMb)}`),
          h('p', null, `Of that, build files in target: ${size(copy.targetMb)}, and in target-mw: ${size(copy.targetMwMb)}`))
      }))
  }
  /** A length of time in its two largest parts: "2 days 3 hours", "5 minutes". */
  const upWords = seconds => {
    if (!Number.isFinite(seconds)) return 'not known'
    const minutes = Math.floor(seconds / 60), unit = (count, name) => count ? `${count} ${name}${count === 1 ? '' : 's'}` : ''
    const parts = minutes < 1440 ? [unit(Math.floor(minutes / 60), 'hour'), unit(minutes % 60, 'minute')] : [unit(Math.floor(minutes / 1440), 'day'), unit(Math.floor(minutes % 1440 / 60), 'hour')]
    return parts.filter(Boolean).join(' ') || 'less than a minute'
  }
  const minuteWords = count => `${count} minute${count === 1 ? '' : 's'}`
  /** One worker the server calls stalled: "Ada on T-12 has been running for 95 minutes and quiet for 40 minutes." */
  const stalledWords = ({ member, taskId, runMinutes, quietMinutes }) => `${member}${taskId ? ` on ${taskId}` : ''} has been running for ${minuteWords(runMinutes)} and quiet for ${minuteWords(quietMinutes)}.`
  const FAILED_RUNS_SHOWN = 8
  const failedOf = once(workers => hiveWorkers(workers).filter(worker => worker.status === 'failed' || worker.status === 'lost'))
  /**
   * The runs that failed in the chosen window, the latest first: the server's own list when its answer carries one
   * (it was asked for that window), else picked from the runs already on the page.
   */
  const failedRuns = (answer, workers, now, hours) => {
    const sent = Array.isArray(answer?.failedRuns) ? hiveWorkers(answer.failedRuns.filter(Boolean)) : undefined
    const until = Date.parse(now) || Date.now(), at = run => Date.parse(run.endedAt || run.startedAt)
    const runs = sent ?? failedOf(workers).filter(run => until - at(run) < hours * 3600000)
    return [...runs].sort((left, right) => (at(right) || 0) - (at(left) || 0))
  }
  /** One failed run: "Ada on T-12 failed 5m 03s ago: usage limit." */
  const failedRunWords = (run, now) => {
    const who = run.member || run.name || 'A run', at = run.endedAt || run.startedAt, why = run.failedWhy ?? run.reason
    const reason = run.status === 'lost' ? 'lost when DSH restarted' : typeof why === 'string' && why && why !== 'other' ? REASON_WORDS.get(why) ?? why.replaceAll('-', ' ') : ''
    return `${who}${run.taskId ? ` on ${run.taskId}` : ''} failed${Number.isFinite(Date.parse(at)) ? ` ${ago(at, Date.parse(now) || Date.now())} ago` : ''}${reason ? `: ${reason}` : ''}.`
  }
  /** Who is on each tool right now, one line per tool by name, then how many are waiting to switch when that is known. */
  const balanceLines = balance => {
    if (!balance?.byTool) return ['The model balance is not in this answer.']
    const tools = Object.entries(balance.byTool).map(([tool, counts]) => [tool === '(none)' ? 'no tool' : tool, counts]).sort(([a], [b]) => a.localeCompare(b))
    const lines = tools.map(([tool, { total = 0, active = 0, idle = 0, paused = 0, pendingSwitch = 0 }]) => `${tool}: ${total} ${total === 1 ? 'seat' : 'seats'}, ${active} working, ${idle} idle, ${paused} paused, ${pendingSwitch} waiting to switch.`)
    return [...(lines.length ? lines : ['Nobody is on a tool yet.']), ...(Number.isFinite(balance.pendingSwitches) ? [`Waiting to switch: ${balance.pendingSwitches}.`] : [])]
  }
  /** How many tasks have their own copy of a project; none is a real answer, a missing count is not. */
  const copyCountWords = count => !Number.isFinite(count) ? 'The copy count is not in this answer.'
    : count === 0 ? 'No task has its own copy right now.'
    : count === 1 ? '1 task has its own copy of a project right now.'
    : `${count} tasks have their own copy of a project right now.`
  /** The windows the health drawer can look back over: the button, the hours asked for, and how its sentences name them. */
  const HEALTH_WINDOWS = [
    { label: '1h', hours: 1, last: 'last 1 hour', whose: 'last 1 hour\'s', kind: '1 hour' },
    { label: '24h', hours: 24, last: 'last 24 hours', whose: 'last day\'s', kind: '24 hour' },
    { label: '7d', hours: 168, last: 'last 7 days', whose: 'last 7 days\'', kind: '7 day' },
  ]
  /** What became of the window's tasks, and what sort of work it was when that is known. */
  const dayWords = (work, { last, kind }) => {
    if (!work) return `The ${kind} work summary is not in this answer.`
    const { done = 0, cancelled = 0, blocked = 0, inReview = 0, docOrTestOnly = 0, productCode = 0 } = work
    const kinds = docOrTestOnly > 0 || productCode > 0 ? ` ${docOrTestOnly} only changed notes or tests. ${productCode} changed the product.` : ''
    return `In the ${last}: ${done} done, ${cancelled} cancelled, ${blocked} blocked, and ${inReview} waiting for you to check.${kinds}`
  }
  /** Whether most of the last day's sorted work was only notes or tests: over 60%, and never judged on fewer than five tasks. */
  const mostlyPaperwork = work => {
    const paperwork = work?.docOrTestOnly ?? 0, sorted = paperwork + (work?.productCode ?? 0)
    return sorted >= 5 && paperwork / sorted > 0.6
  }
  /** Why the Health button in the top bar is marked, in plain words, from the state already on the page; '' when it is not. */
  const healthWarning = work => [work?.stalled?.length ? 'a worker looks stalled' : '', mostlyPaperwork(work?.workRatio24h) ? 'most of the day\'s sorted work only changed notes or tests' : ''].filter(Boolean).join(', and ')
  const spent = cost => Number.isFinite(cost) && cost > 0
  const REASON_WORDS = new Map([['limit', 'usage limit'], ['sign-in', 'sign-in'], ['session', 'saved session'], ['other', 'another reason'], ['disk', 'disk full'], ['not-found', 'tool not found'], ['model', 'model name'], ['connection', 'connection'], ['unknown', 'unrecognised error']])
  /** Why runs failed, counted: "2 usage limit, 1 sign-in"; '' when nothing did. */
  const reasonWords = byReason => Object.entries(byReason ?? {}).filter(([, count]) => count > 0).map(([reason, count]) => `${count} ${REASON_WORDS.get(reason) ?? reason.replaceAll('-', ' ')}`).join(', ')
  /** One tool's last day: its successes, then what it cost and why its runs failed when there is any of that. */
  const toolDayWords = (tool, { runs = 0, done = 0, costUsd, byReason }) => {
    const reasons = reasonWords(byReason), more = [spent(costUsd) ? `Spent ${money(costUsd)}.` : '', reasons ? `Failures: ${reasons}.` : ''].filter(Boolean)
    return [`${tool}: ${done} of ${runs} ${runs === 1 ? 'run' : 'runs'} succeeded${more.length ? '.' : ''}`, ...more].join(' ')
  }
  /**
   * The health figures as a few plain sentences to paste into a message: the work, who looks stalled, how much of the
   * sorted work was only notes or tests, the window's spend and failures, and who is on which tool. `failures` is how
   * many runs failed in the window when the drawer has listed them; the larger of that and the answer's own count is told.
   */
  const healthSummaryText = (answer, span = HEALTH_WINDOWS[1], failures) => {
    if (!answer) return ''
    const count = value => Number.isFinite(value) ? value : 'not known'
    const stalled = (answer.stalled ?? []).filter(Boolean), names = stalled.map(({ member, taskId }) => `${member || 'A worker'}${taskId ? ` on ${taskId}` : ''}`).join(', ')
    const work = answer.workHealth?.workRatio24h, paperwork = work?.docOrTestOnly ?? 0, sorted = paperwork + (work?.productCode ?? 0)
    const day = answer.recent24h, reasons = reasonWords(day?.byReason)
    const failed = Math.max(Number.isFinite(failures) ? failures : 0, Object.values(day?.byReason ?? {}).reduce((sum, each) => sum + (each > 0 ? each : 0), 0))
    const balance = balanceLines(answer.teamBalance)
    return [
      `Collective health, ${span.last}.`,
      `Working: ${count(answer.running)}. Queued: ${count(answer.queued)}. Blocked: ${count(answer.blocked)}.`,
      stalled.length ? `Stalled workers: ${stalled.length} (${names}).` : 'No workers look stalled.',
      !work ? `The ${span.kind} work summary is not in this answer.`
        : !sorted ? `Paperwork: no sorted work in the ${span.last}.`
        : `Paperwork: ${paperwork} of ${sorted} sorted ${sorted === 1 ? 'task' : 'tasks'} only changed notes or tests (${Math.round(paperwork / sorted * 100)}%).`,
      !day ? `The ${span.kind} figures are not in this answer.` : spent(day.costUsd) ? `Spent ${money(day.costUsd)} in the ${span.last}.` : `No spend recorded in the ${span.last}.`,
      failed ? `Failed runs in the ${span.last}: ${failed}${reasons ? ` (${reasons})` : ''}.` : `No runs failed in the ${span.last}.`,
      answer.teamBalance?.byTool ? `Model balance: ${balance.join(' ')}` : balance[0],
    ].join('\n')
  }
  /** The name the server gave a file it sent, or '' when it gave none that can be read. */
  const sentName = response => {
    const header = response.headers?.get('content-disposition') ?? '', coded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1]
    try { if (coded) return decodeURIComponent(coded.trim()) } catch { /* badly coded: the plain name will do */ }
    const plain = /filename="([^"]*)"|filename=([^;]+)/i.exec(header)
    return (plain?.[1] ?? plain?.[2] ?? '').trim()
  }
  /** How the collective is doing. The figures are asked for once when this opens and once for each new window; the backups when this opens, and after each new one. */
  function HealthPop({ close, go, workers, now }) {
    const [answer, setAnswer] = useState(undefined)
    const [failed, setFailed] = useState(false)
    // the window is remembered for each collective: this drawer is made afresh when the collective changes
    const [span, setSpan] = useState(() => { const label = keptChoice('health-window', company, HEALTH_WINDOWS.map(each => each.label), '24h'); return HEALTH_WINDOWS.find(each => each.label === label) }), looks = useRef(0)
    const load = ({ hours }) => {
      const look = ++looks.current, latest = () => look === looks.current // a slow answer for an earlier window never replaces a later one
      api(`health?hours=${hours}`).then(value => { if (latest()) setAnswer(value) }, () => { if (latest()) setFailed(true) })
    }
    useEffect(() => { load(span); return () => { looks.current++ } }, [])
    const choose = next => {
      if (next === span && !failed) return // pressing the chosen one again only tries a failed load once more
      if (next !== span) keepChoice('health-window', company, next.label)
      setSpan(next); setAnswer(undefined); setFailed(false); setExportFailed(false); setCopied(undefined); load(next)
    }
    const [backups, setBackups] = useState(undefined), [backupError, setBackupError] = useState(''), [saving, setSaving] = useState(false)
    const working = useRef(false), open = useRef(false), asks = useRef(0)
    const loadBackups = (at = company) => {
      const ask = ++asks.current, latest = () => open.current && ask === asks.current // a slow older list never replaces a newer one
      api('backups', 'GET', undefined, at).then(value => { if (latest()) setBackups(value?.backups ?? []) }, () => { if (latest()) setBackupError(before => before || 'The list of backups could not be loaded. Close this and open it again to try once more.') })
    }
    useEffect(() => { open.current = true; loadBackups(); return () => { open.current = false } }, [])
    const backUp = () => {
      if (working.current) return
      const at = company
      working.current = true; setSaving(true); setBackupError('')
      api('backups', 'POST', undefined, at).then(made => {
        if (!open.current) return
        setBackupError('') // a list that failed while this was being made; one still on its way is out of date from here on
        if (made?.filename) setBackups(before => [made, ...(before ?? []).filter(backup => backup.filename !== made.filename)])
        loadBackups(at)
      }, () => { if (open.current) setBackupError('The board could not be backed up. Try again in a moment.') })
        .finally(() => { working.current = false; setSaving(false) })
    }
    const [checks, setChecks] = useState({}), checking = useRef(new Set()) // by filename: each backup keeps its own result
    const verify = name => {
      if (checking.current.has(name)) return
      const at = company
      const settle = result => { checking.current.delete(name); setChecks(before => ({ ...before, [name]: result })) }
      const failure = { failed: true, words: 'That backup could not be checked. Try again in a moment.' }
      checking.current.add(name); setChecks(before => ({ ...before, [name]: { busy: true } }))
      api(`backups/${encodeURIComponent(name)}/verify`, 'POST', undefined, at).then(value => settle(value?.summary ? { words: value.summary } : failure), () => settle(failure))
    }
    const [exportFailed, setExportFailed] = useState(false), exporting = useRef(false)
    const exportUrl = crewUrl(`health/export?c=${encodeURIComponent(company)}&hours=${span.hours}`)
    // asked for here and not by following the link: a plain visit lacks the page's header and is refused
    const download = async event => {
      event.preventDefault()
      if (exporting.current) return
      exporting.current = true; setExportFailed(false)
      try {
        const response = await fetch(exportUrl, { headers: { 'x-crew-request': '1' } })
        if (!response.ok) throw new Error(`Request failed (${response.status})`)
        const link = document.createElement('a')
        link.href = URL.createObjectURL(await response.blob())
        link.download = sentName(response) || 'collective-health.json'
        link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000)
      } catch { if (open.current) setExportFailed(true) } finally { exporting.current = false }
    }
    // the summary goes to the clipboard; where the browser will not allow that, it is shown to be copied by hand
    const [copied, setCopied] = useState(undefined)
    const copySummary = async () => {
      const words = healthSummaryText(answer, span, failures.length)
      let result = { words: 'Summary copied.' }
      try { await navigator.clipboard.writeText(words) } catch { result = { failed: true, words: 'The summary could not be copied from here. Select the words below and copy them yourself.', summary: words } }
      if (open.current) setCopied(result)
    }
    const recent = [...(backups ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    const size = bytes => !Number.isFinite(bytes) ? 'not known' : bytes < 1024 ? `${bytes} bytes` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`
    const day = answer?.recent24h, byTool = day?.byTool, tools = Object.entries(byTool ?? {}), stalled = answer?.stalled ?? [], reasons = reasonWords(day?.byReason)
    const openTask = taskId => { go({ tab: 'tasks', task: taskId }); close() }
    const failures = answer ? failedRuns(answer, workers, now, span.hours) : []
    return h('div', { className: 'crew-pop', role: 'dialog', 'aria-label': 'Collective health' },
      h('h2', null, 'Collective health', h('button', { className: 'crew-btn', onClick: close }, 'Close')),
      h('div', { className: 'crew-inline', role: 'group', 'aria-label': 'How far back to look', style: { marginBottom: 10 } }, HEALTH_WINDOWS.map(each =>
        h('button', { key: each.label, className: 'crew-btn', 'aria-pressed': each === span, onClick: () => choose(each) }, each.label))),
      h('a', { className: 'crew-btn', href: exportUrl, style: { display: 'inline-block', textDecoration: 'none' }, onClick: download }, 'Download health report'),
      h('button', { className: 'crew-btn', 'data-k': 'copy-summary', disabled: !answer, style: { marginLeft: 8 }, title: 'Copy a short summary of these figures in plain words', onClick: copySummary }, 'Copy summary'),
      exportFailed ? h('p', { className: 'crew-error', role: 'alert' }, 'The health report could not be downloaded. Try again in a moment.') : null,
      resultLine(copied),
      copied?.summary ? h('textarea', { readOnly: true, rows: 7, 'aria-label': 'Health summary', value: copied.summary, style: { width: '100%' }, onFocus: event => event.target.select?.() }) : null,
      failed ? h('p', { className: 'crew-error', role: 'alert' }, 'The health figures could not be loaded. Close this and open it again to try once more.')
        : !answer ? h('p', { role: 'status' }, 'Loading the figures…')
        : h(React.Fragment, null,
          h('p', null, `Up for: ${upWords(answer.uptimeSeconds)}`),
          h('h3', null, 'Work'),
          [['Working', answer.running], ['Queued', answer.queued], ['Blocked', answer.blocked]].map(([title, count]) => h('p', { key: title }, `${title}: ${count ?? 'not known'}`)),
          h('h3', null, 'Stalled workers'),
          stalled.length ? h('div', { role: 'status', style: { border: '1px solid var(--warn)', padding: 10 } }, stalled.map((worker, at) => h('p', { key: at }, worker.taskId
            ? h('button', { className: 'crew-link', style: { width: '100%', textAlign: 'left' }, onClick: () => openTask(worker.taskId) }, stalledWords(worker))
            : stalledWords(worker))))
            : h('p', null, 'No workers look stalled.'),
          h('h3', null, 'Recent failed runs'),
          failures.length ? h('div', { role: 'status', 'data-k': 'failed-runs', style: { border: '1px solid var(--warn)', padding: 10 } },
            failures.slice(0, FAILED_RUNS_SHOWN).map((run, at) => h('p', { key: run.id ?? at }, run.taskId
              ? h('button', { className: 'crew-link', style: { width: '100%', textAlign: 'left' }, title: `Open ${run.taskId}`, onClick: () => openTask(run.taskId) }, failedRunWords(run, now))
              : failedRunWords(run, now))),
            failures.length > FAILED_RUNS_SHOWN ? h('p', { className: 'crew-sub' }, `And ${failures.length - FAILED_RUNS_SHOWN} more.`) : null)
            : h('p', null, `No runs failed in the ${span.last}.`),
          h('h3', null, 'Model balance'),
          balanceLines(answer.teamBalance).map((line, at) => h('p', { key: at }, line)),
          h('h3', null, 'Copies'),
          h('p', null, copyCountWords(answer.activeCopies)),
          h('h3', null, `L${span.last.slice(1)}`),
          h('p', null, dayWords(answer.workHealth?.workRatio24h, span)),
          mostlyPaperwork(answer.workHealth?.workRatio24h) ? h('p', { style: { color: 'var(--warn-text, var(--warn))' } }, `Most of the ${span.whose} sorted work only changed notes or tests.`) : null,
          h('h3', null, `L${span.last.slice(1)}, by tool`),
          !byTool ? h('p', null, `The ${span.kind} figures are not in this answer.`)
            : !tools.length ? h('p', null, `No runs in the ${span.last}.`)
            : tools.map(([tool, counts]) => h('p', { key: tool }, toolDayWords(tool, counts))),
          byTool && spent(day.costUsd) ? h('p', null, `Spent ${money(day.costUsd)} in the ${span.last}.`) : null,
          byTool && reasons ? h('p', null, `Failures in the ${span.last}: ${reasons}.`) : null,
          h('h3', null, 'State files'),
          ['board.json', 'workers.json'].map(file => h('p', { key: file }, `${file}: ${size(answer.stateFiles?.[file])}`))),
      h('h3', null, 'Recent backups'),
      h('button', { className: 'crew-btn', disabled: saving, 'aria-busy': saving, onClick: backUp }, saving ? 'Backing up…' : 'Back up board now'),
      backupError ? h('p', { className: 'crew-error', role: 'alert' }, backupError) : null,
      recent.length ? recent.map(backup => {
        const check = checks[backup.filename], busy = Boolean(check?.busy)
        return h('div', { key: backup.filename },
          h('p', null, `${backup.filename}: ${size(backup.sizeBytes)}, ${when(backup.createdAt)} `,
            h('button', { className: 'crew-btn', disabled: busy, 'aria-busy': busy, 'aria-label': `Verify ${backup.filename}`, onClick: () => verify(backup.filename) }, 'Verify')),
          resultLine(check))
      })
        : backupError ? null : h('p', { role: 'status' }, backups ? 'There are no backups yet.' : 'Looking for backups…'))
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
      h('div', { className: 'crew-keys' }, [['/', 'jump to search, on the tasks screen'], ['1 – 9', 'switch screen (the numbers in the list on the left)'], ['n', 'new task'], ['m', 'start or stop the microphone'], ['?', 'this help'], ['Esc', 'close, or leave a text box']]
        .flatMap(([key, does]) => [h('span', { key, className: 'crew-kbd' }, key), h('span', { key: `${key}-does`, className: 'crew-sub' }, does)])))
  }

  function CrewIcon({ size }) {
    return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('rect', { x: 9, y: 3, width: 6, height: 5, rx: 1 }), h('rect', { x: 3, y: 16, width: 6, height: 5, rx: 1 }), h('rect', { x: 15, y: 16, width: 6, height: 5, rx: 1 }),
      h('path', { d: 'M12 8v4M6 16v-4h12v4' }))
  }

  const VISIBLE_NOTE = [
    /^(?:Error|Fatal|Exception|Warning|Warn):/i,
    /^Traceback \(most recent call last\):$/,
    /^I (?:cannot|can't|can’t|will not|won't|won’t|am unable to)\b/i,
    /^(?:Sorry|I'm sorry|I’m sorry|I am sorry),?(?: but)? I (?:cannot|can't|can’t|will not|won't|won’t|am unable to)\b/i,
    /^Session \S+ was created under a different directory\b/,
  ]
  const isThinking = event => {
    if (event?.kind === 'thinking') return true
    if (event?.kind !== 'note') return false
    const text = String(event.text ?? '').trim()
    // Legacy notes mix reasoning with tool side output. Only confirmed, anchored messages stay out; uncertain wording folds.
    return !VISIBLE_NOTE.some(pattern => pattern.test(text))
  }
  const activityGroups = events => {
    const groups = []
    for (const [index, event] of (Array.isArray(events) ? events : []).entries()) {
      const key = String(event?.key ?? `${event?.id ?? ''}:${event?.n ?? index}`)
      if (isThinking(event)) {
        const last = groups.at(-1)
        const lastRun = last?.events?.[0]?.id
        const sameRun = lastRun == null ? event?.id == null : lastRun === event?.id
        if (last?.thinking && sameRun) last.events.push(event)
        else groups.push({ key, thinking: true, events: [event] })
      } else groups.push({ key, thinking: false, event })
    }
    return groups
  }
  const visibleActivityCount = events => (Array.isArray(events) ? events : []).reduce((count, event) => count + (isThinking(event) ? 0 : 1), 0)
  const visibleLastLine = worker => {
    if (!worker) return ''
    return isThinking({ kind: worker.lastKind ?? worker.lastLineKind, text: worker.lastLine }) ? '' : String(worker.lastLine ?? '')
  }
  const activityClip = (text, max = 200) => {
    const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
    return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
  }
  const openActivity = (event, go, runOf) => {
    const run = runOf?.(event.id)
    if (run?.taskId) go({ tab: 'tasks', task: run.taskId })
    else go({ tab: 'runs', run: event.id })
  }
  function ActivityLine({ event, feed, go, runOf }) {
    const line = event
    const words = event.kind === 'tool' ? `▸ ${feed ? activityClip(event.text) : event.text}` : feed ? activityClip(event.text) : event.text
    if (feed) return h('button', { type: 'button', className: `crew-feed-line${line.isNew ? ' new' : ''}`, 'data-k': event.kind, title: event.text, onClick: () => openActivity(event, go, runOf) },
      h('time', null, clock(event.at)), h('b', null, event.name), h('span', null, words))
    return h('div', { className: 'crew-ev', 'data-k': event.kind }, h('time', null, clock(event.at)), h('span', null, words))
  }
  const thinkingLineCount = events => events.reduce((count, event) => count + String(event.text ?? '').split('\n').length, 0)
  function ThinkingGroup({ events, feed, go, runOf }) {
    const [open, setOpen] = useState(false)
    const lines = thinkingLineCount(events)
    return h('details', { className: `crew-activity-fold crew-thinking${feed ? ' crew-feed-fold' : ''}`, 'data-k': 'thinking', open, onToggle: event => setOpen(event.currentTarget.open) },
      h('summary', null, `Thinking · ${lines} ${lines === 1 ? 'line' : 'lines'}`),
      open ? h('div', { className: 'crew-thinking-lines' }, events.map((event, index) => h(ActivityLine, { key: event.key ?? `${event.id ?? ''}:${event.n ?? index}`, event, feed, go, runOf }))) : null)
  }
  function ResultLine({ event, feed, go, runOf }) {
    usePrefs()
    const [open, setOpen] = useState(() => !simple())
    const preview = activityClip(event.text, feed ? 200 : 160) || 'No result text.'
    return h('details', { className: `crew-activity-fold crew-result-fold${feed ? ' crew-feed-fold' : ''}`, 'data-k': 'result', open, onToggle: event => setOpen(event.currentTarget.open) },
      feed ? h('summary', { className: 'crew-feed-line' }, h('time', null, clock(event.at)), h('b', null, event.name), h('span', null, `Result — ${preview}`))
        : h('summary', { className: 'crew-ev' }, h('time', null, clock(event.at)), h('span', null, `Result — ${preview}`)),
      open ? feed ? h('div', { className: 'crew-feed-result-body' }, h('pre', { className: 'crew-result-full' }, event.text),
        h('button', { type: 'button', className: 'crew-link', onClick: () => openActivity(event, go, runOf) }, runOf?.(event.id)?.taskId ? 'Open task' : 'Open run'))
        : h('pre', { className: 'crew-result-full' }, event.text) : null)
  }
  function ActivityEvents({ events, feed = false, go = () => {}, runOf }) {
    return h(React.Fragment, null, activityGroups(events).map(group => group.thinking
      ? h(ThinkingGroup, { key: group.key, events: group.events, feed, go, runOf })
      : group.event.kind === 'result' ? h(ResultLine, { key: group.key, event: group.event, feed, go, runOf })
        : h(ActivityLine, { key: group.key, event: group.event, feed, go, runOf })))
  }

  function Node({ worker, state, selected, select, depth }) {
    const kids = runsUnder(state.workers).workers.get(worker.id) ?? []
    return h('li', null,
      h('button', { className: 'crew-node', 'aria-current': selected === worker.id, onClick: () => select(worker.id) },
        h('span', { className: 'crew-line' },
          h('span', { className: 'crew-dot', 'data-s': worker.status, title: STATUS[worker.status] }),
          h('span', { className: 'crew-name' }, worker.name),
          h('span', { className: 'crew-role' }, [worker.taskId, worker.role, worker.cli, worker.model].filter(Boolean).join(' · ')),
          h('span', { className: 'crew-meta' }, worker.status === 'running' ? ago(worker.startedAt, state.now) : STATUS[worker.status])),
        worker.status === 'running' && visibleLastLine(worker) ? h('span', { className: 'crew-doing' }, visibleLastLine(worker)) : null,
        pulseOf(worker, state.now)),
      kids.length ? h('ul', { className: 'crew-kids' }, kids.map(kid => h(Node, { key: kid.id, worker: kid, state, selected, select, depth: depth + 1 }))) : null)
  }

  function SessionNode({ session, state, selected, select, titleOf, open, top }) {
    const subs = state.sessions.filter(other => other.parent === session.id)
    const workers = runsUnder(state.workers).sessions.get(session.id) ?? []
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
    useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [visibleActivityCount(data.events)])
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
        h(ActivityEvents, { events: data.events })))
  }

  const who = by => by === 'you' ? 'You' : by === 'board' ? 'Board' : String(by).startsWith('session:') ? 'Lead session' : String(by).startsWith('routine:') ? `Routine ${String(by).slice(8)}` : by
  const label = status => String(status).replace('_', ' ')
  const STATUS_WORDS = { todo: 'waiting to start', in_progress: 'being worked on', in_review: 'ready for you to check', blocked: 'stuck', done: 'done', cancelled: 'cancelled' }
  /**
   * "What now?": one plain sentence about where a task stands and who has to act, and the steps that move it on.
   * The first rule that fits is used. The steps are names from give, cancel, reopen, accept, stop, retry and reply.
   */
  const taskNext = task => {
    const next = taskNextOf(task)
    // one of several attempts is kept, never accepted, given away or started again by hand: those steps would only be refused
    return task.acceptWhy ? { ...next, steps: next.steps.filter(step => step !== 'accept' && step !== 'give' && step !== 'reopen') } : next
  }
  const taskNextOf = original => {
    const task = hiveTask(original)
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
    : task.status === 'in_review' ? 'Say what is wrong' : hiveTask(task).assignee ? `Reply to ${hiveTask(task).assignee}` : 'Reply'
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
    const named = /^(.+?)'s run failed: /.exec(task.note?.text ?? '')?.[1] ?? task.assignee
    const agent = isQueenName(named) ? undefined : named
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
    task = hiveTask(task)
    if (task?.group && ['ended', 'none_finished'].includes(task.group.state)) {
      const count = task.group.attempts?.length ?? 0
      return { head: [`${task.id} ${task.title}`, sinceWords(task.updatedAt, nowAt)].filter(Boolean).join(' · '), label: `${count} attempts to compare`,
        text: task.group.state === 'none_finished' ? 'None of the attempts finished. Nothing was put into your project. Open the starting task to see what went wrong.' : 'Compare the attempts on the starting task, then keep one or drop them all.', more: false, actions: [{ key: 'open', label: 'Open' }] }
    }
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
    task = hiveTask(task)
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
  function SendBack({ task, done, label, always, main }) {
    task = hiveTask(task)
    const [open, setOpen] = useState(Boolean(always)), [text, setText] = useState(''), [busy, setBusy] = useState(false)
    const [error, run] = useAction()
    const ask = label ?? `What is wrong? ${task.assignee ?? 'The agent'} is woken with what you write.`
    const send = () => { if (!text.trim() || busy) return; setBusy(true); run(api(`tasks/${task.id}/comments`, 'POST', { text })).then(reply => { setBusy(false); if (reply) { setText(''); if (!always) setOpen(false); done?.(reply) } }) }
    if (!open) return h('button', { className: 'crew-btn', 'aria-expanded': false, onClick: () => setOpen(true) }, 'Send back…')
    return h('div', { className: 'crew-inline', style: { flex: '1 1 100%', marginTop: 4 } },
      h(VoiceArea, { line: true, value: text, onChange: setText, 'aria-label': ask, placeholder: ask, autoFocus: !always,
        onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); send() } if (event.key === 'Escape' && !always) { event.stopPropagation(); setOpen(false) } } }),
      h('button', { className: 'crew-btn', 'data-main': main === false ? undefined : 'true', disabled: !text.trim() || busy, onClick: send }, always ? (task.assignee ? `Send to ${task.assignee}` : 'Send') : 'Send back'),
      always ? null : h('button', { className: 'crew-btn', onClick: () => setOpen(false) }, 'Cancel'),
      error ? h('span', { className: 'crew-error' }, error) : null)
  }
  /**
   * The words to check a task by, shown under "What now" (null when there is nothing to read): { label, group, text, at }.
   * Ready to check: the agent's newest message, in full. Stuck: why it stopped, else the agent's newest message.
   * Nothing while the agent is working (older words would be out of date) and nothing after a failed run (its help covers it).
   */
  const latestWords = original => {
    const task = hiveTask(original)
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
    task = hiveTask(task)
    const [error, run] = useAction()
    const card = reviewCard(task, state.now)
    if (!card) return null
    const has = key => card.actions.some(action => action.key === key)
    const open = () => go({ tab: 'tasks', task: task.id })
    // Improved: one main button per card. Where Accept or Try again is on the card, that is the one, and the button that sends your words is an ordinary button.
    const main = improved() && (has('accept') || has('try')) ? false : undefined
    return h('div', { className: 'crew-card', role: 'group', 'aria-label': `${task.id} ${task.title}` },
      h('div', { className: 'crew-rc-head' }, h('b', null, `${task.id} ${task.title}`), h('span', { className: 'crew-sub' }, card.head.split(' · ').slice(1).join(' · '))),
      card.text ? h('div', null, card.label ? h('div', { className: 'crew-sub' }, card.label) : null, h('p', { className: 'crew-rc-text' }, card.text)) : null,
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-inline' },
        has('accept') ? h('button', { className: 'crew-btn', 'data-main': 'true', title: 'Marks the task finished. It leaves the list of open work.', onClick: () => run(api(`tasks/${task.id}`, 'PATCH', { status: 'done' })).then(() => refresh?.()) }, 'Accept') : null,
        has('back') ? h(SendBack, { task, main, done: () => refresh?.() }) : null,
        has('try') ? h(TryAgain, { task, done: () => refresh?.() }) : null,
        // Improved: on a card for a group of attempts Open is all there is to do, so it is the one main button
        h('button', { className: 'crew-btn', 'data-main': improved() && card.actions.every(action => action.key === 'open') ? 'true' : undefined, onClick: open }, 'Open'),
        has('all') ? h('button', { className: 'crew-link', onClick: () => go({ tab: 'tasks', task: task.id, whole: task.id }) }, 'Show all of it') : null,
        has('reply') ? h(SendBack, { task, main, always: true, label: `Reply to ${task.assignee ?? 'the task'}. ${task.assignee ? `${task.assignee} is woken with what you write.` : ''}`.trim(), done: () => refresh?.() }) : null))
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
    useEffect(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight }, [visibleActivityCount(events)])
    return h('div', { className: 'crew-log crew-minilog', ref: box }, h(ActivityEvents, { events }))
  }

  function TaskRow({ task, selected, go }) {
    task = hiveTask(task)
    const held = heldKind(task)
    return h('button', { className: 'crew-node', 'aria-current': selected === task.id, onClick: () => go({ tab: 'tasks', task: task.id }) },
      h('span', { className: 'crew-line' },
        h('span', { className: 'crew-dot', 'data-s': task.running ? 'running' : task.status === 'done' ? 'done' : task.status === 'blocked' ? 'failed' : task.status === 'in_review' ? 'stopped' : 'idle' }),
        h('span', { className: 'crew-name' }, task.id),
        h('span', { className: 'crew-role' }, task.title),
        held ? h('span', { className: 'crew-chip', 'data-s': 'hold', title: held === 'waiting' ? String(task.waiting) : task.setAside ? 'Set aside by you' : 'With its boss' }, HELD_WORDS[held]) : null,
        h('span', { className: 'crew-meta' }, task.assignee ?? 'nobody')))
  }

  const attemptChoice = (state, target) => {
    const project = state.projects.find(entry => entry.id === target && !entry.archived)
    if (!project) return { allowed: false, why: 'Choose a project with own copy per task and a project folder to try with several agents.' }
    if (!String(project.cwd ?? '').trim()) return { allowed: false, why: 'Several agents need a project folder. Add a folder under Goals, on the project.' }
    if (!project.isolate) return { allowed: false, why: 'Several agents can try this task only when its project gives each task its own copy. You can turn that on under Goals, on the project.' }
    return { allowed: true, why: '', project }
  }
  const attemptCostWords = count => count < 2 ? 'Each extra attempt adds its own run and its own cost. Work an agent hands to its own team adds more cost.' : `This uses ${count} runs, one for each agent, so it may cost about ${count} times as much as giving it to one agent. It can be more if an agent gives work to its own team.`
  const newAttemptKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`

  // The retry keys of the Starts that got no answer yet, each with exactly what was submitted. A key belongs to its submission, not to
  // the form: the same words sent again reuse it (after an edit that was changed back, after another Start, or after leaving New task),
  // anything else gets a new one. A key is forgotten when its Start succeeds; only the newest twenty are held.
  const attemptStartKeys = new Map()
  const attemptStartKey = what => {
    if (!attemptStartKeys.has(what)) attemptStartKeys.set(what, newAttemptKey())
    for (const oldest of attemptStartKeys.keys()) { if (attemptStartKeys.size <= 20) break; attemptStartKeys.delete(oldest) }
    return attemptStartKeys.get(what)
  }

  function NewTask({ state, go, preset, presetFor }) {
    const [title, setTitle] = useState(''), [description, setDescription] = useState(''), [assignee, setAssignee] = useState(isQueenName(preset) ? '' : preset ?? ''), [target, setTarget] = useState(presetFor ?? '')
    const [error, run] = useAction(), [hard, setHard] = useState(false)
    const [several, setSeveral] = useState(false), [attempts, setAttempts] = useState([]), [choiceNote, setChoiceNote] = useState('')
    const [busy, setBusy] = useState(''), working = useRef(false)
    const choice = attemptChoice(state, target)
    const canStep = several ? attempts.some(name => agentStepBounds(state, state.team.find(entry => entry.name === name)).max > 0) : agentStepBounds(state, state.team.find(member => member.name === assignee)).max > 0
    const create = () => {
      if (working.current || !title.trim() || isQueenName(assignee) || attempts.some(isQueenName) || (several && (!choice.allowed || attempts.length < 2 || attempts.length > 4))) return
      const at = company
      working.current = true; setBusy('start')
      const body = { title, description, hard: hard && canStep ? true : undefined, goal: target.startsWith('G-') ? target : undefined, project: target.startsWith('P-') ? target : undefined }
      let what
      if (several) { body.attempts = attempts; what = JSON.stringify([state.company, body]); body.attemptKey = attemptStartKey(what) } else body.assignee = assignee || undefined
      run(api('tasks', 'POST', body, at).catch(cause => {
        const details = cause?.details
        if (!several || cause?.status !== 409 || details?.confirmation !== true || typeof details.token !== 'string' || !details.token || details.batch === undefined || details.batch === null || typeof details.words !== 'string' || !details.words) throw cause
        if (!window.confirm(details.words)) return null
        return api('tasks', 'POST', { ...body, bulkApproval: details.token }, at)
      })).then(task => { if (task) { if (several) attemptStartKeys.delete(what); setTitle(''); setDescription(''); go({ tab: 'tasks', task: task.id }) } }).finally(() => { working.current = false; setBusy('') })
    }
    const choose = () => {
      if (working.current) return
      working.current = true; setBusy('choose'); setChoiceNote('')
      run(api('attempt-agents')).then(reply => {
        if (!reply) return
        const names = (reply.agents ?? []).filter((name, at, all) => !isQueenName(name) && hiveAgents(state.team).some(member => member.name === name) && all.indexOf(name) === at).slice(0, 2)
        if (names.length === 2) { setAttempts(names); setChoiceNote(`Ticked ${names[0]} and ${names[1]}. You can change the ticks before starting.`) }
        else setChoiceNote(reply.note || 'Two ready agents could not be found.')
      }).finally(() => { working.current = false; setBusy('') })
    }
    const tick = (name, on) => {
      if (isQueenName(name)) return
      setChoiceNote('')
      setAttempts(before => on ? (before.includes(name) || before.length >= 4 ? before : [...before, name]) : before.filter(entry => entry !== name))
    }
    return h('div', { className: 'crew-form' },
      h('div', { className: 'crew-field' }, h('span', null, 'Title'), h(VoiceArea, { line: true, value: title, onChange: setTitle, 'aria-label': 'Title', placeholder: 'What needs doing' })),
      h('div', { className: 'crew-field' }, h('span', null, 'Details'), h(VoiceArea, { value: description, onChange: setDescription, 'aria-label': 'Details', placeholder: 'Goal, context, what done looks like. Type it, or press the microphone and say it.' })),
      h('div', { className: 'crew-field' }, h('span', null, 'Who should do it'),
        h('label', { className: 'crew-check' }, h('input', { type: 'radio', name: 'crew-task-attempts', checked: !several, disabled: Boolean(busy), onChange: () => setSeveral(false) }), 'One agent'),
        h('label', { className: 'crew-check' }, h('input', { type: 'radio', name: 'crew-task-attempts', checked: several, disabled: !choice.allowed || Boolean(busy), onChange: () => setSeveral(true) }), 'Try with several agents'),
        !choice.allowed ? h('small', null, choice.why) : null),
      !several ? h('label', { className: 'crew-field' }, h('span', null, 'Give it to'),
        h('select', { value: assignee, onChange: event => setAssignee(event.target.value) }, h('option', { value: '' }, 'nobody yet'), inRank(state.team).map(({ member, depth }) => h('option', { key: member.name, value: member.name }, `${rankMark(depth)}${member.name}${member.role ? ` — ${member.role}` : ''}`)))) : null,
      state.goals.length || state.projects.length ? h('label', { className: 'crew-field' }, h('span', null, 'It is for'),
        h('select', { value: target, onChange: event => { setTarget(event.target.value); if (!attemptChoice(state, event.target.value).allowed) setSeveral(false) } }, h('option', { value: '' }, 'no goal or project'),
          state.projects.filter(project => !project.archived).map(project => h('option', { key: project.id, value: project.id }, `Project: ${project.name}`)),
          state.goals.filter(goal => goal.status === 'active').map(goal => h('option', { key: goal.id, value: goal.id }, `Goal: ${goal.title}`)))) : null,
      several ? h('div', { className: 'crew-card' },
        h('h3', null, 'Choose 2 to 4 agents'),
        h('p', { className: 'crew-hint' }, 'Each agent you tick does the whole task by itself. You compare the results and keep one.'),
        hiveAgents(state.team).map(member => h('label', { key: member.name, className: 'crew-check' },
          h('input', { type: 'checkbox', checked: attempts.includes(member.name), disabled: Boolean(busy) || (!attempts.includes(member.name) && attempts.length >= 4), onChange: event => tick(member.name, event.target.checked) }),
          h('span', null, `${member.name}${member.role ? ` — ${member.role}` : ''}`))),
        h('div', { className: 'crew-inline', style: { margin: '8px 0' } }, h('button', { className: 'crew-btn', disabled: Boolean(busy), onClick: choose }, busy === 'choose' ? 'Choosing…' : 'Choose agents for me')),
        choiceNote ? h('p', { className: 'crew-sub', role: 'status' }, choiceNote) : null,
        attempts.length < 2 ? h('p', { className: 'crew-sub' }, 'Tick at least two agents.') : attempts.length === 4 ? h('p', { className: 'crew-sub' }, 'Four at most, so they fit side by side and your computer keeps up.') : null,
        h('h3', null, 'Before you start'),
        h('p', null, attemptCostWords(attempts.length)),
        h('p', null, 'Each attempt gets its own separate copy of your project. Your project stays unchanged until you keep one.'),
        h('p', null, 'Your existing budgets, the limit on agents working at once, run time limits and the going-round-in-circles stop apply separately to every attempt. Extra attempts wait their turn.')) : null,
      canStep ? h('label', { className: 'crew-inline' }, h('input', { type: 'checkbox', checked: hard, onChange: event => setHard(event.target.checked) }), h('span', null, several ? 'This is a hard one: start each agent on its strongest model' : `This is a hard one: start ${assignee} on its strongest model`)) : null,
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: Boolean(busy) || !title.trim() || (several && attempts.length < 2), onClick: create }, several ? (busy === 'start' ? 'Starting…' : attempts.length < 2 ? 'Start attempts' : `Start ${attempts.length} attempts`) : busy === 'start' ? 'Creating…' : 'Create task'),
        several ? null : h('span', { className: 'crew-muted' }, !assignee ? 'It waits until you give it to someone.' : state.team.find(member => member.name === assignee)?.paused ? `${assignee} is paused, so it will wait until you resume it.` : state.team.find(member => member.name === assignee)?.cli ? `${assignee} starts on it right away.` : `${assignee} has nothing to run on yet, so it will wait. Open ${assignee} under Agents to choose.`)))
  }

  /** The files a task changed, with the before and after of each, and the button that brings its work back. */
  function Changes({ task, onMerged, allowMerge = true }) {
    const [open, setOpen] = useState(false), [got, setGot] = useState(null)
    const [error, run] = useAction()
    const load = (at = company) => run(api(`tasks/${task.id}/changes`, 'GET', undefined, at)).then(value => { if (value) setGot(value) })
    const flip = () => { const next = !open; setOpen(next); if (next) load() }
    const merge = () => { const at = company; run(api(`tasks/${task.id}/merge`, 'POST', {}, at)).then(done => { if (done) { onMerged(); if (open) load(at) } }) }
    const line = (text, index) => h('span', { key: index, 'data-k': text.startsWith('diff --git') ? 'head' : text.startsWith('+') && !text.startsWith('+++') ? 'add' : text.startsWith('-') && !text.startsWith('---') ? 'del' : undefined }, text || ' ')
    return h('div', null,
      h('div', { className: 'crew-inline', style: { margin: '4px 0' } },
        h('button', { className: 'crew-btn', 'aria-pressed': open, onClick: flip }, open ? 'Hide what changed' : 'What changed'),
        allowMerge && task.copy && !task.copy.merged && !task.running ? h('button', { className: 'crew-btn', onClick: merge, title: 'Brings this task\'s files into the place they belong. If they clash with other work, nothing is changed and you are told which files.' }, task.parent ? `Merge into ${task.parent}` : 'Merge into the project') : null,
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
    const others = hiveAgents(state.team).filter(member => member.name !== task.assignee)
    const chosen = others.some(member => member.name === pick) ? pick : others[0]?.name ?? ''
    // Opening puts the keyboard on the safe answer, or on the list; closing puts it back on the button that opened it.
    useEffect(() => { if (shown) first.current?.focus(); else if (back) { strip.current?.querySelector(`[data-step="${back}"]`)?.focus(); setBack('') } }, [shown])
    const show = step => { setBack(step); setOpen(step) }
    const close = () => setOpen('')
    const act = { give: () => show('give'), cancel: () => show('cancel'), reopen: () => patch({ status: 'todo' }), accept, stop, reply: toReply }
    const onKeyDown = event => { if (event.key === 'Escape' && shown) { event.stopPropagation(); close() } }
    return h('div', { className: 'crew-now', 'data-s': task.status, ref: strip, onKeyDown },
      // Improved: the box says what it is, in real words on the page (the same box is used for other questions, which must not get this heading)
      improved() ? h('b', { className: 'crew-now-title' }, 'What now') : null,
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
  const attemptStateWords = attempt => attempt.kept === true ? 'kept' : attempt.kept === false ? 'not kept' : ({ waiting: 'waiting to start', working: 'still working', finished: 'finished', failed: 'failed', stopped: 'stopped', not_started: 'did not start', cancelled: 'cancelled' })[attempt.state] ?? 'waiting to start'
  const attemptMs = (attempt, nowAt) => Math.max(0, Number(attempt.ms) || 0) + (attempt.state === 'working' && attempt.startedAt ? Math.max(0, Date.parse(nowAt) - Date.parse(attempt.startedAt)) : 0)
  const keepQuestionWords = attempt => {
    const others = 'All other attempts are cancelled. Their work is saved separately and is not added to your project.'
    if (Array.isArray(attempt.files) && attempt.files.length === 0) return `${attempt.agent}'s attempt changed no files, so nothing is added to your project. ${others}`
    if (Array.isArray(attempt.files)) return `Its ${attempt.files.length} changed file${attempt.files.length === 1 ? '' : 's'} ${attempt.files.length === 1 ? 'goes' : 'go'} into your project. ${others}`
    return `Its changed files go into your project. ${others}`
  }

  function AttemptCard({ attempt, taskId, state, now, go, busy, act, ask, askKeep, closeKeep }) {
    if (isQueenName(attempt.agent)) return null
    const member = state.team.find(entry => entry.name === attempt.agent)
    const original = state.tasks.find(entry => entry.id === attempt.id)
    const task = { ...original, id: attempt.id, attemptOf: taskId, assignee: attempt.agent }
    const said = attempt.says?.text ? { id: attempt.id, status: 'in_review', assignee: attempt.agent, says: { ...attempt.says, by: attempt.agent } } : null
    const keep = () => act('keep', { attempt: attempt.id })
    return h('div', { className: 'crew-card', role: 'group', 'aria-label': `${attempt.agent}'s attempt` },
      h('div', { className: 'crew-inline' }, h('h3', null, attempt.agent), h('span', { className: 'crew-chip', 'data-s': attempt.state === 'working' ? 'running' : attempt.state === 'finished' || attempt.kept === true ? 'done' : attempt.state === 'failed' ? 'blocked' : '' }, attemptStateWords(attempt))),
      member?.role ? h('p', { className: 'crew-sub' }, member.role) : null,
      attempt.reason ? h('p', { className: 'crew-sub' }, attempt.reason) : null,
      attempt.copyLeft ? h('p', { className: 'crew-sub' }, attempt.copyLeft) : null,
      said ? h(LatestWords, { task: said, now }) : h('p', { className: 'crew-muted' }, 'No words yet.'),
      h('p', { className: 'crew-sub' }, `Running time, including work it gave its team: ${ago(0, attemptMs(attempt, now))}`),
      h('p', { className: 'crew-sub' }, `Cost so far, including work it gave its team: ${attempt.costUsd === null || attempt.costUsd === undefined ? 'not reported' : money(attempt.costUsd)}`),
      Array.isArray(attempt.files) ? h('div', null,
        h('p', { className: 'crew-sub' }, attempt.files.length ? `${attempt.files.length} file${attempt.files.length === 1 ? '' : 's'} changed` : 'No files were changed.'),
        attempt.files.map(path => h('div', { key: path, className: 'crew-sub' }, path)))
        : h('p', { className: 'crew-sub' }, attempt.filesNote || 'Changed files are not known.'),
      h('div', { className: 'crew-inline' },
        h('button', { className: 'crew-btn', onClick: () => go({ tab: 'tasks', task: attempt.id }) }, 'Open this attempt'),
        attempt.canKeep && !ask ? h('button', { className: 'crew-btn', 'data-main': 'true', disabled: Boolean(busy), onClick: askKeep }, 'Keep this one') : null),
      h(Changes, { task, allowMerge: false }),
      ask && attempt.canKeep ? h('div', { className: 'crew-now' },
        h('p', { className: 'crew-now-ask' }, `Keep ${attempt.agent}'s work?`),
        h('p', null, keepQuestionWords(attempt)),
        h('p', null, 'This cannot be undone from this page.'),
        h('div', { className: 'crew-inline' },
          h('button', { className: 'crew-btn', autoFocus: true, disabled: Boolean(busy), onClick: closeKeep }, 'No, go back'),
          h('button', { className: 'crew-btn crew-danger', 'data-main': 'true', disabled: Boolean(busy), onClick: keep }, busy ? 'Keeping…' : 'Yes, keep this one'))) : null)
  }

  function CompareAttempts({ id, state, go, changed, initial }) {
    const [data, setData] = useState(hiveAttempts(initial)), [error, run] = useAction()
    const [busy, setBusy] = useState(''), [question, setQuestion] = useState(''), [asking, setAsking] = useState(''), [, tick] = useState(0)
    const working = useRef(false), [bump, setBump] = useState(0)
    // Why the last Keep, Stop or Drop was refused. Kept apart from the refresh's own error, so no refresh wipes it: only the next action does, or the choice being made.
    const [refused, setRefused] = useState('')
    useEffect(() => {
      let live = true, timer
      const load = async () => {
        const next = await run(api(`tasks/${id}/attempts`))
        if (!live) return
        if (next) {
          setData(hiveAttempts(next))
          if (!['kept', 'dropped'].includes(next.state)) timer = setTimeout(load, 5000)
          else setRefused('') // the choice is made, here or in another tab: no button is left to clear an old refusal, so it goes now
        } else timer = setTimeout(load, 3000)
      }
      load()
      return () => { live = false; clearTimeout(timer) }
    }, [id, bump])
    useEffect(() => { setAsking(''); setQuestion('') }, [JSON.stringify(data)])
    useEffect(() => {
      if (!data?.attempts.some(attempt => attempt.state === 'working')) return undefined
      const timer = setInterval(() => tick(value => value + 1), 1000)
      return () => clearInterval(timer)
    }, [data])
    const act = async (kind, body) => {
      if (working.current) return undefined
      working.current = true; setBusy(kind); setRefused('')
      try {
        const reply = await api(`tasks/${id}/attempts/${kind}`, 'POST', body ?? {}).catch(cause => { setRefused(String(cause.message || cause)) })
        if (reply) { setData(hiveAttempts(reply)); setAsking(''); setQuestion(''); setBump(value => value + 1); changed?.(reply) }
        else { setAsking(''); setQuestion(''); setBump(value => value + 1) }
        return reply
      } finally { working.current = false; setBusy('') }
    }
    if (!data) return h('div', { className: 'crew-panel' }, h('h2', null, 'Compare attempts'), error ? h('p', { className: 'crew-error' }, error) : h('p', { className: 'crew-empty' }, 'Loading…'))
    const now = new Date().toISOString(), count = data.attempts.length
    const groupAct = kind => act(kind).then(reply => { if (reply) setQuestion('') })
    return h('div', { className: 'crew-panel', id: `attempts-${id}` },
      h('h2', null, 'Compare attempts'),
      h('p', { className: 'crew-hint' }, 'See what each agent did, then keep the one you want.'),
      h('p', null, data.words),
      refused ? h('p', { className: 'crew-error', role: 'alert' }, refused) : null,
      error ? h('p', { className: 'crew-error' }, error) : null,
      !['kept', 'dropped'].includes(data.state) ? h('div', { className: 'crew-inline' },
        data.state === 'running' ? h('button', { className: 'crew-btn crew-danger', disabled: Boolean(busy), onClick: () => { setAsking(''); setQuestion('stop') } }, 'Stop all attempts') : null,
        h('button', { className: 'crew-btn crew-danger', disabled: Boolean(busy), onClick: () => { setAsking(''); setQuestion('drop') } }, 'Drop all attempts')) : null,
      question === 'stop' ? h('div', { className: 'crew-now' },
        h('p', { className: 'crew-now-ask' }, `Stop all ${count} attempts? Any attempt still working is stopped. What they have done so far is kept so you can still look at it.`),
        h('div', { className: 'crew-inline' },
          h('button', { className: 'crew-btn', autoFocus: true, disabled: Boolean(busy), onClick: () => setQuestion('') }, 'No, let them work'),
          h('button', { className: 'crew-btn crew-danger', disabled: Boolean(busy), onClick: () => groupAct('stop') }, busy ? 'Stopping…' : 'Yes, stop them'))) : null,
      question === 'drop' ? h('div', { className: 'crew-now' },
        h('p', { className: 'crew-now-ask' }, `Drop all ${count} attempts? Anything still working will stop. Your project stays as it is. The attempts' work is saved separately but is not added to it.`),
        h('div', { className: 'crew-inline' },
          h('button', { className: 'crew-btn', autoFocus: true, disabled: Boolean(busy), onClick: () => setQuestion('') }, 'No, go back'),
          h('button', { className: 'crew-btn crew-danger', disabled: Boolean(busy), onClick: () => groupAct('drop') }, busy ? 'Dropping…' : 'Yes, drop them all'))) : null,
      h('div', { className: 'crew-steps' }, data.attempts.map(attempt => h(AttemptCard, { key: attempt.id, attempt, taskId: id, state, now, go, busy, act, ask: asking === attempt.id, askKeep: () => { setQuestion(''); setAsking(attempt.id) }, closeKeep: () => setAsking('') }))))
  }

  function TaskDetail({ id, state, go, whole }) {
    const replyBox = useRef(null)
    const [task, setTask] = useState(undefined)
    const [text, setText] = useState('')
    const [error, run] = useAction()
    const [bump, setBump] = useState(0)
    const [moving, setMoving] = useState(false), moveWorking = useRef(false)
    useEffect(() => {
      let live = true, timer
      const tick = async () => {
        try { const next = await api(`tasks/${id}`); if (live) setTask(hiveTask(next)) } catch { /* shown by the page poll */ }
        if (live) timer = setTimeout(tick, 1500)
      }
      tick()
      return () => { live = false; clearTimeout(timer) }
    }, [id, bump])
    if (!task || task.id !== id) return h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, 'Loading…'))
    const patch = change => run(api(`tasks/${id}`, 'PATCH', change)).then(() => setBump(bump + 1))
    const send = quiet => { if (text.trim()) run(api(`tasks/${id}/comments`, 'POST', { text, quiet: quiet === true })).then(done => { if (done) { setText(''); setTask(hiveTask(done)) } }) }
    const pending = state.approvals.filter(approval => approval.taskId === id && approval.status === 'pending')
    // Jump to the reply box at the bottom, ready to type; and back up again.
    const toReply = () => { const box = replyBox.current; if (!box) return; box.scrollIntoView({ block: 'end', behavior: prefs.motion === false ? 'auto' : 'smooth' }); box.querySelector('textarea, input')?.focus({ preventScroll: true }) }
    const accept = () => run(api(`tasks/${id}`, 'PATCH', { status: 'done' })).then(done => { if (done) go({ task: undefined }); else setBump(bump + 1) })
    const stop = () => run(api(`workers/${task.running}/stop`, 'POST'))
    const proposal = task.escalationProposal
    const proposalReason = String(proposal?.reason ?? '').trim(), proposalStop = /[.!?]$/.test(proposalReason) ? '' : '.'
    const move = () => {
      if (moveWorking.current || task.running || !proposal) return
      moveWorking.current = true; setMoving(true)
      run(api(`tasks/${id}/escalation`, 'POST')).then(done => {
        if (done) { setBump(value => value + 1); go({ tab: 'tasks', task: id }) }
      }).finally(() => { moveWorking.current = false; setMoving(false) })
    }
    const toTop = () => replyBox.current?.closest('.crew-scroll')?.scrollTo({ top: 0, behavior: prefs.motion === false ? 'auto' : 'smooth' })
    return h('div', { className: 'crew-scroll' },
      h('div', { className: 'crew-inline' }, h('h2', { className: 'crew-h2' }, `${task.id}  ${task.title}`),
        h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: toReply, title: 'Jump to the end of the task, to the box where you reply' }, 'Go to reply ↓'), task.running ? h('span', { className: 'crew-chip', 'data-s': 'running' }, task.status === 'done' || task.status === 'cancelled' ? `${task.assignee ?? 'The agent'} is finishing up` : `${task.assignee ?? 'The agent'} is working`) : null),
      task.group || task.settledWhy || (task.acceptWhy && task.status === 'in_review') ? null : h(WhatNow, { key: task.id, task, state, patch, accept, stop, toReply, done: value => setTask(hiveTask(value)) }),
      task.attemptOf ? h('p', { className: 'crew-hint' }, `One of ${state.tasks.find(entry => entry.id === task.attemptOf)?.group?.attempts?.length ?? 'several'} attempts at ${task.attemptOf}. `, h('button', { className: 'crew-link', onClick: () => go({ tab: 'tasks', task: task.attemptOf }) }, 'Compare attempts')) : null,
      task.acceptWhy && task.status === 'in_review' ? h('p', { className: 'crew-hint' }, task.acceptWhy) : null,
      task.settledWhy ? h('p', { className: 'crew-hint' }, task.settledWhy) : null,
      h(LatestWords, { key: `said-${task.id}-${Boolean(whole)}`, task, now: state.now, whole }),
      h('div', { className: 'crew-inline', style: { margin: '8px 0 10px' } },
        simple() || task.group || task.acceptWhy || task.settledWhy ? h('span', { className: 'crew-chip', 'data-s': task.status }, STATUS_WORDS[task.status] ?? label(task.status))
          : h('select', { value: task.status, onChange: event => patch({ status: event.target.value }), 'aria-label': 'Status' }, state.statuses.map(status => h('option', { key: status, value: status }, label(status)))),
        simple() || task.group || task.acceptWhy || task.settledWhy ? h('span', { className: 'crew-sub' }, task.assignee ? `given to ${task.assignee}` : 'given to nobody yet')
          : h('select', { value: task.assignee ?? '', onChange: event => patch({ assignee: event.target.value }), 'aria-label': 'Assigned to' }, h('option', { value: '' }, 'nobody'), inRank(state.team).map(({ member, depth }) => h('option', { key: member.name, value: member.name }, `${rankMark(depth)}${member.name}`))),
        task.parent ? h('button', { className: 'crew-btn', onClick: () => go({ tab: 'tasks', task: task.parent }) }, `Part of ${task.parent}`) : null,
        h('span', { className: 'crew-sub' }, `from ${who(task.createdBy)}, ${when(task.createdAt)}`)),
      task.project || task.goal ? h('p', { className: 'crew-sub', style: { margin: '0 0 8px' } },
        [task.project ? `Project: ${state.projects.find(project => project.id === task.project)?.name ?? task.project}` : '',
          ...(() => { const out = []; for (let at = task.goal ?? state.projects.find(project => project.id === task.project)?.goal, n = 0; at && n < 10; n++) { const goal = state.goals.find(entry => entry.id === at); if (!goal) break; out.push(`${n ? 'serves' : 'Goal'}: ${goal.title}`); at = goal.parent } return out })()].filter(Boolean).join('  ·  ')) : null,
      task.on && task.assignee ? h('p', { className: 'crew-sub' }, `${task.assignee} works on this task with ${task.on}, a step up from what it normally runs on.`) : null,
      proposal ? h('div', { className: 'crew-card', 'data-escalation-proposal': 'true' },
        h('h3', null, 'Suggested model move'),
        h('p', null, `Move ${proposal.member} from ${escalationStepWords(state, escalationOf(state).effective[proposal.from], proposal.from)} to ${escalationStepWords(state, escalationOf(state).effective[proposal.to], proposal.to)} because ${proposalReason}${proposalStop}`),
        h('p', null, 'Nothing has changed yet. If you choose this move, it will happen on the next run and may cost more.'),
        task.running ? h('p', { className: 'crew-sub' }, 'Stop the current run first. Then you can choose this move for the next run.') : null,
        h('button', { className: 'crew-btn', 'data-main': 'true', disabled: Boolean(task.running) || moving, onClick: move }, 'Move on the next run')) : null,
      h(FailedHelp, { task, go, done: value => setTask(hiveTask(value)), above: true }), // T-15: settings and the tool's own lines below What now
      error ? h('p', { className: 'crew-error' }, error) : null,
      task.description ? h('p', { className: 'crew-desc' }, task.description) : null,
      task.subtasks.length ? h('div', null, h('div', { className: 'crew-label' }, 'Subtasks'), task.subtasks.map(sub => h(TaskRow, { key: sub.id, task: sub, go }))) : null,
      task.group ? h(CompareAttempts, { key: `attempts-${task.id}`, id: task.id, state, go, changed: () => setBump(bump + 1) }) : null,
      pending.map(approval => h(Ask, { key: approval.id, approval, go: undefined })),
      task.copy || task.cwd ? h(Changes, { key: task.id, task, allowMerge: !task.attemptOf, onMerged: () => setBump(bump + 1) }) : null,
      h('div', { className: 'crew-label' }, 'Thread'),
      h('div', { className: 'crew-thread' }, task.thread.map(entry => entry.kind === 'comment' || entry.kind === 'ask' || entry.kind === 'answer'
        ? h('div', { key: entry.n, className: 'crew-msg', 'data-mine': entry.by === 'you', 'data-k': entry.kind },
          h('div', { className: 'crew-msg-head' }, h('b', null, who(entry.by)), entry.kind === 'ask' ? h('span', null, 'asks you') : null, entry.quiet ? h('span', null, 'note') : null, h('span', null, when(entry.at)), h(Listen, { text: entry.text })),
          h('div', { className: 'crew-msg-body' }, entry.text))
        : h('div', { key: entry.n, className: 'crew-event' }, `${when(entry.at)}  ${who(entry.by)} ${entry.text} `,
          entry.run ? h('button', { onClick: () => go({ tab: 'runs', run: entry.run }) }, 'see run') : null))),
      task.running ? h('div', null, h('div', { className: 'crew-label' }, `${task.assignee ?? 'The agent'} right now`), h(LiveLog, { key: task.running, id: task.running })) : null,
      h('div', { className: 'crew-form', ref: replyBox },
        h(VoiceArea, { value: text, onChange: setText, 'aria-label': 'Reply', placeholder: task.settledWhy ? 'Add a note. This choice is final, so nobody is woken.' : task.assignee ? `Reply, typed or spoken. Send wakes ${task.assignee} with what you write (Ctrl+Enter). Add a note just leaves it here.` : 'Reply',
          onKeyDown: event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) send(task.settledWhy ? true : undefined) } }),
        h('div', { className: 'crew-inline', style: { marginTop: 6 } }, task.settledWhy ? null : h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !text.trim(), onClick: () => send(false), title: task.assignee ? `${task.assignee} is woken with this${task.status === 'in_review' || task.status === 'blocked' || task.status === 'done' ? ', and the task goes back to in progress' : ''}` : undefined }, task.assignee ? `Send to ${task.assignee}` : 'Send'),
          task.assignee ? h('button', { className: 'crew-btn', disabled: !text.trim(), onClick: () => send(true), title: 'Leaves your words on the task. Nobody is woken and the task stays where it is.' }, 'Add a note') : null,
          task.status === 'in_review' && !task.group && !task.acceptWhy && !task.settledWhy ? h('button', { className: 'crew-btn', onClick: accept, title: 'Marks the task finished and closes it here. It leaves the list of open work.' }, 'Accept as done') : null,
          task.status === 'in_review' && simple() ? h('span', { className: 'crew-sub' }, 'Not right? Write what is wrong and press Send. Add a note leaves the task as it is.') : null,
          task.running ? h('button', { className: 'crew-btn crew-danger', onClick: stop }, 'Stop the run') : null,
          h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: toTop, title: 'Back to the top of the task' }, 'Top ↑'))))
  }

  const FINISHED_PAGE = 200 // finished tasks drawn at a time: a board keeps thousands, and a row for each makes the page slow
  const TASK_PILLS = [['All'], ['Working', 'in_progress'], ['Ready', 'in_review'], ['Stuck', 'blocked'], ['Done', 'done', 'cancelled']]
  function TasksTab({ state, nav, go }) {
    state = hiveState(state)
    const [closed, setClosed] = useState(false), [finishedShown, setFinishedShown] = useState(FINISHED_PAGE)
    // the pill is remembered for each collective. One pressed here counts for the collective it was pressed in; any
    // other collective shows the one it had kept, read once when the collective changes and not on every look.
    const [picked, setPicked] = useState(undefined)
    const kept = useMemo(() => keptChoice('tasks-pill', state.company, TASK_PILLS.map(([name]) => name), 'All'), [state.company])
    const pill = picked?.at === state.company ? picked.name : kept
    const setPill = name => { keepChoice('tasks-pill', state.company, name); setPicked({ at: state.company, name }) }
    // the amber filter: only what is waiting or on hold, within whatever the pill shows. The overview's link switches it
    // on once: the asking is forgotten as soon as it is taken up, so coming back to this screen later starts unfiltered.
    const [heldOnly, setHeldOnly] = useState(Boolean(nav.held)), held = heldTasks(state.tasks), listed = heldOnly ? held : state.tasks
    useEffect(() => { if (nav.held !== undefined) { setHeldOnly(Boolean(nav.held)); go({ held: undefined }) } }, [nav.held])
    const only = TASK_PILLS.find(([name]) => name === pill).slice(1) // the statuses the pill shows; none for All
    const order = only.length ? only : ['in_review', 'blocked', 'in_progress', 'todo', ...(closed ? ['done', 'cancelled'] : [])]
    const total = statuses => statuses.reduce((sum, status) => sum + (tasksByStatus(state.tasks).get(status)?.length ?? 0), 0)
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
    let room = finishedShown // rows left for finished tasks, done and cancelled together; open ones are always all drawn
    const groups = order.map(status => {
      const tasks = tasksByStatus(listed).get(status) ?? [], finished = status === 'done' || status === 'cancelled'
      const shown = finished ? tasks.slice(0, Math.max(0, room)) : tasks
      if (finished) room -= tasks.length
      return tasks.length ? h('div', { key: status }, h('div', { className: 'crew-group' }, simple() ? STATUS_WORDS[status] ?? label(status) : label(status), h('span', { className: 'crew-count' }, tasks.length)), shown.map(task => h(TaskRow, { key: task.id, task, selected: current, go }))) : null
    })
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
                h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': hit.status === 'done' ? 'done' : hit.status === 'blocked' ? 'failed' : hit.status === 'in_review' ? 'stopped' : 'idle' }), h('span', { className: 'crew-name' }, hit.id), h('span', { className: 'crew-role' }, hit.title), h('span', { className: 'crew-meta' }, hit.kind === 'goal' ? 'goal' : isQueenName(hit.assignee) ? 'nobody' : hit.assignee ?? 'nobody')),
                h('span', { className: 'crew-hit-where' }, `${upperFirst(hit.where)}${hit.at ? `, ${when(hit.at)}` : ''}${hit.more ? ` (and ${hit.more} more place${hit.more === 1 ? '' : 's'})` : ''}`),
                h('span', { className: 'crew-hit-text' }, hit.snippet)))]
              : h('p', { className: 'crew-empty' }, `Nothing found for ${quote(query.trim())}. Try fewer or different words.`)) : null,
        searching ? null : h('div', null,
        h('div', { className: 'crew-inline', style: { marginBottom: 12 } },
          h('button', { className: 'crew-btn', 'aria-pressed': !current, onClick: () => go({ tab: 'tasks', task: undefined }) }, 'New task'),
          h('label', { className: 'crew-check' }, h('input', { type: 'checkbox', checked: closed, onChange: event => { setClosed(event.target.checked); setFinishedShown(FINISHED_PAGE) } }), 'Show finished'),
          held.length || heldOnly ? h('button', { className: 'crew-btn', 'data-k': 'hold', 'aria-pressed': heldOnly, title: 'Show only the tasks that are waiting or on hold', onClick: () => setHeldOnly(!heldOnly) }, 'Waiting or on hold', h('span', { className: 'crew-pill-n' }, held.length)) : null),
        h('div', { className: 'crew-inline crew-pills', role: 'group', 'aria-label': 'Which tasks to show' }, TASK_PILLS.map(([name, ...statuses]) =>
          h('button', { key: name, className: 'crew-btn', 'aria-pressed': pill === name, onClick: () => { if (pill !== name) { setPill(name); setFinishedShown(FINISHED_PAGE) } } }, name, h('span', { className: 'crew-pill-n' }, statuses.length ? total(statuses) : state.tasks.length)))),
        groups,
        room < 0 ? h('button', { className: 'crew-btn', onClick: () => setFinishedShown(finishedShown + FINISHED_PAGE) }, 'Show more') : null,
        !state.tasks.length ? h('p', { className: 'crew-empty' }, `No ${screenName('tasks').toLowerCase()} yet.`) : heldOnly && !order.some(status => tasksByStatus(listed).get(status)?.length) ? h('p', { className: 'crew-empty' }, 'Nothing is waiting or on hold here right now.') : only.length && !total(only) ? h('p', { className: 'crew-empty' }, 'Nothing here right now.') : null)),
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

  /** What the inbox takes from the tasks. Set aside by the owner: out of the inbox and out of every count until brought back (see board.setAside). */
  const inboxTasks = once(tasks => {
    const ids = new Set(tasks.map(task => task.id)), top = task => !task.parent || !ids.has(task.parent)
    return {
      review: tasks.filter(task => !task.setAside && !task.attemptOf && ((task.status === 'in_review' && (top(task) || task.ownersToCheck) && !task.group) || (task.group && ['ended', 'none_finished'].includes(task.group.state)))),
      blocked: tasks.filter(task => !task.setAside && task.status === 'blocked' && !task.withBoss && !task.attemptOf && !task.group),
      aside: tasks.filter(task => task.setAside && (task.status === 'blocked' || task.status === 'in_review')),
      handled: tasks.filter(task => task.status === 'blocked' && task.withBoss === true && !task.attemptOf && !task.group),
    }
  })
  const failedAlone = once(workers => hiveWorkers(workers).filter(worker => !worker.taskId && (worker.status === 'failed' || worker.status === 'lost')))
  const inboxOf = state => {
    const asks = state.approvals.filter(approval => approval.status === 'pending')
    const { review, blocked, aside, handled } = inboxTasks(state.tasks)
    return {
      asks,
      review,
      blocked,
      aside,
      handled,
      needs: asks.length + review.length + blocked.length,
      paused: hiveAgents(state.agents).filter(agent => agent.paused),
      failed: failedAlone(state.workers).filter(worker => Date.parse(state.now) - Date.parse(worker.endedAt || worker.startedAt) < 86400000), // the clock moves on by itself
    }
  }
  /** One inbox card with Set aside under it, or Bring back for one already set aside. */
  function AsideCard({ task, state, go, back = false }) {
    const [error, run] = useAction()
    const [busy, setBusy] = useState(false)
    const press = () => { setBusy(true); run(api(`tasks/${task.id}/aside`, 'POST', { on: !back })).finally(() => setBusy(false)) }
    return h('div', { className: 'crew-aside-item' },
      h(ReviewCard, { task, state, go }),
      h('div', { className: 'crew-inline', style: { margin: '-4px 0 12px' } },
        h('button', { type: 'button', className: 'crew-btn', disabled: busy || Boolean(task.running), title: task.running ? 'It is working right now' : undefined, onClick: press },
          back ? `Bring ${task.id} back` : `Set ${task.id} aside until I'm ready`),
        back && task.setAside ? h('span', { className: 'crew-sub' }, `set aside ${when(task.setAside)}`) : null,
        error ? h('span', { className: 'crew-error', role: 'alert' }, error) : null))
  }
  function Inbox({ state, go }) {
    state = hiveState(state)
    const box = inboxOf(state)
    const empty = !box.asks.length && !box.review.length && !box.blocked.length && !box.paused.length && !box.failed.length && !box.aside.length
    const section = (title, hint, items) => items.length ? h('div', null, h('div', { className: 'crew-group' }, title, h('span', { className: 'crew-count' }, items.length)), hint ? h('p', { className: 'crew-hint' }, hint) : null, items) : null
    return h('div', { className: improved() ? 'crew-scroll crew-inbox' : 'crew-scroll', style: { paddingLeft: 0, maxWidth: 900 } },
      empty ? h('p', { className: 'crew-empty' }, 'Nothing needs you right now.') : null,
      section('Waiting for your answer', '', box.asks.map(approval => h(Ask, { key: approval.id, approval, go }))),
      section('Ready for you to check', 'An agent says it is finished. Read what it says, then accept it or send it back.', box.review.map(task => h(AsideCard, { key: task.id, task, state, go }))),
      section('Stuck', 'Blocked tasks. A reply from you wakes the agent again.', box.blocked.map(task => h(AsideCard, { key: task.id, task, state, go }))),
      box.aside.length ? h('details', { className: 'crew-card crew-aside' },
        h('summary', null, `Set aside until you are ready (${box.aside.length})`),
        h('p', { className: 'crew-hint' }, 'Nothing wakes these, and they are not counted, until you bring one back or comment on it.'),
        box.aside.map(task => h(AsideCard, { key: task.id, task, state, go, back: true }))) : null,
      box.handled.length ? h('details', { className: 'crew-card' },
        h('summary', null, `Being handled by their boss (${box.handled.length})`),
        box.handled.map(task => h(ReviewCard, { key: task.id, task, state, go }))) : null,
      section('Paused agents', '', box.paused.map(agent => h('button', { key: agent.name, className: 'crew-node', onClick: () => go({ tab: 'org', agent: agent.name }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'stopped' }), h('span', { className: 'crew-name' }, agent.name), h('span', { className: 'crew-role' }, agent.pausedWhy === 'budget' ? 'reached its budget for this month' : 'paused by you'))))),
      section('Workers that failed today', '', box.failed.map(worker => h('button', { key: worker.id, className: 'crew-node', onClick: () => go({ tab: 'runs', run: worker.id }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'failed' }), h('span', { className: 'crew-name' }, worker.name), h('span', { className: 'crew-role' }, visibleLastLine(worker)))))))
  }

  // What an agent may do without asking, chosen by the owner once and saved on the agent. Each tool says it in its own
  // words (runners.js ACCESS); a level a tool does not have is not offered for it.
  const ACCESS_WORDS = {
    '': ['The tool\'s own default', 'Whatever the tool does by itself. Some tools then ask before every edit, and in the hive nobody is there to answer, so that work is refused.'],
    routine: ['Routine work', 'Edits files and runs routine commands such as builds and tests in its own copy. The tool still refuses what it judges risky.'],
    full: ['Full access', 'Does everything without asking, like the DeepSeek builders. Only for agents you trust with this machine.'],
  }
  function AccessChoice({ state, cli, value, onChange, recommended, who = 'it' }) {
    const runner = (state.runners ?? []).find(entry => entry.id === cli)
    if (!cli || !runner) return null
    const levels = ['', ...(runner.access ?? [])]
    if (levels.length === 1) return h('p', { className: 'crew-sub' }, `Access: ${runner.label} decides for itself what ${who} may do; it has no setting here.${runner.note ? ` ${runner.note}` : ''}`)
    const chosen = levels.includes(value) ? value : levels.includes(recommended) && value === recommended ? recommended : ''
    return h('div', { className: 'crew-field crew-access' },
      h('span', null, `What ${who} may do without asking`),
      levels.map(level => h('label', { key: level || 'default', className: 'crew-check' },
        h('input', { type: 'radio', name: 'crew-agent-access', checked: chosen === level, onChange: () => onChange(level) }),
        h('span', null, h('b', null, ACCESS_WORDS[level][0]), level === recommended ? ' (recommended)' : '', ` — ${ACCESS_WORDS[level][1]}`))),
      h('p', { className: 'crew-sub' }, `Your choice is saved and used on every run, whichever model ${who === 'she' ? 'she runs' : 'it runs'} on, until you change it.`))
  }
  const accessLabel = member => member?.access ? ACCESS_WORDS[member.access]?.[0] : ''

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
        : waiting.length ? `No rule is in use yet. ${waiting.length} proposed ${waiting.length === 1 ? 'rule is' : 'rules are'} waiting for you below: Adopt puts one into every run of this agent, Turn down drops it. Until you choose, they do nothing.`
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

  /** The tool and model choices of an agent: the same lists in its settings and in "Switch after this run". `none` names the empty tool. */
  const runsOnFields = ({ state, value, onChange, none }) => [
    h('label', { className: 'crew-field' }, h('span', null, simple() ? 'Which tool should it use?' : 'Runs on'), h('select', { value: value.cli, onChange: event => onChange({ cli: event.target.value }) },
      h('option', { value: '' }, none), (state.runners ?? (state.clis ?? []).map(id => ({ id, label: id }))).map(runner => h('option', { key: runner.id, value: runner.id, title: runner.note ?? '' }, runner.id === 'dsh' ? 'dsh (DSH itself, on any of its models)' : runner.label)))),
    value.cli === 'dsh' && state.dsh?.models?.length
      ? h('label', { className: 'crew-field' }, h('span', null, simple() ? 'Which model? (optional)' : 'Model'), h('select', { value: value.model, onChange: event => onChange({ model: event.target.value }) },
        h('option', { value: '' }, `your DSH default${state.dsh.fallback ? ` (${state.dsh.models.find(entry => entry.value === state.dsh.fallback)?.label ?? state.dsh.fallback})` : ''}`),
        value.model && !state.dsh.models.some(entry => entry.value === value.model) ? h('option', { value: value.model }, value.model) : null,
        state.dsh.models.map(entry => h('option', { key: entry.value, value: entry.value }, entry.label))))
      : h('label', { className: 'crew-field' }, h('span', null, simple() ? 'Which model? (optional)' : 'Model'), h('input', { type: 'text', value: value.model, placeholder: simple() ? 'leave empty to use the tool\'s usual model' : value.cli === 'dsh' ? 'provider:model as DSH knows it — empty for your DSH default' : 'leave empty for the CLI\'s own default', onChange: event => onChange({ model: event.target.value }) })),
    (state.modelBook?.uses ?? []).some(use => use.order.length) ? h('label', { className: 'crew-field' }, h('span', null, 'Or pick from your ranking (see Models)'),
      h('select', { value: '', onChange: event => { const at = event.target.value.indexOf('|'); if (at > 0) onChange({ cli: event.target.value.slice(0, at), model: event.target.value.slice(at + 1) }) } },
        h('option', { value: '' }, 'choose a use and a model…'),
        state.modelBook.uses.filter(use => use.order.length).map(use => h('optgroup', { key: use.name, label: use.name }, use.order.map((key, at) => { const entry = state.modelBook.models.find(model => modelKey(model) === key); return entry ? h('option', { key, value: key }, `${at + 1}. ${modelName(entry)}${bookLine(entry) ? ` — ${bookLine(entry)}` : ''}`) : null }))))) : null
  ]
  const SWITCH_WAITS = 'It will switch after this run.'
  /** Move one agent to another tool or model without stopping it: the server waits for the run to end, and an idle agent moves now. */
  function SwitchCard({ agent, state, refresh }) {
    const [choice, setChoice] = useState({ cli: agent.cli ?? '', model: agent.model ?? '' })
    const [note, setNote] = useState('')
    const [error, run] = useAction()
    const waiting = Boolean(agent.pendingSwitch)
    useEffect(() => { if (!waiting) setNote(now => now === SWITCH_WAITS ? '' : now) }, [waiting]) // it has happened: the note is out of date
    const send = (body, words) => { setNote(''); run(api(`agents/${encodeURIComponent(agent.name)}/switch`, 'POST', body)).then(done => { if (done) setNote(words(done)); refresh() }) }
    return h('div', { className: 'crew-card' }, h('h3', null, 'Switch after this run'),
      h('p', { className: 'crew-hint' }, 'A busy agent finishes what it is doing, then moves; an idle agent moves now. Nothing that is running is stopped, and this does not spend money.'),
      h('div', { className: 'crew-form' },
        // a model belongs to its tool: another tool starts on its own default
        ...runsOnFields({ state, value: choice, onChange: next => setChoice({ ...choice, ...('cli' in next ? { model: '' } : {}), ...next }), none: 'choose a tool…' }),
        error ? h('p', { className: 'crew-error', role: 'alert' }, error) : null,
        h('div', { className: 'crew-inline' },
          h('button', { type: 'button', className: 'crew-btn', disabled: !choice.cli, onClick: () => send({ cli: choice.cli, model: choice.model.trim() }, done => done.pending ? SWITCH_WAITS : 'It has switched.') }, 'Switch after run'),
          waiting ? h('button', { type: 'button', className: 'crew-btn', onClick: () => send({ cancel: true }, done => done.cancelled ? 'The waiting switch is cancelled.' : 'There was no switch waiting.') }, 'Cancel switch') : null,
          h('span', { className: 'crew-count', role: 'status' }, note))))
  }

  /** Move several agents to one tool and model in a single request. The answer holds a result for each agent. */
  function SwitchSeveral({ state, refresh }) {
    const [choice, setChoice] = useState({ cli: '', model: '' })
    const [ticked, setTicked] = useState([])
    const [results, setResults] = useState([])
    const [busy, setBusy] = useState(false)
    const [error, run] = useAction()
    const agents = hiveAgents(state.agents), names = agents.map(agent => agent.name).filter(name => ticked.includes(name)) // an agent removed meanwhile is not sent
    const ready = Boolean(choice.cli) && names.length > 0 && !busy
    const apply = () => {
      if (!ready) return
      setBusy(true); setResults([])
      run(api('agents/switch', 'POST', { names, cli: choice.cli, model: choice.model.trim() })).then(done => { setBusy(false); if (done) setResults(done.results ?? []); refresh() })
    }
    return h('div', { className: 'crew-card' }, h('h3', null, 'Switch several agents'),
      h('p', { className: 'crew-hint' }, 'A busy agent finishes what it is doing, then moves; an idle agent moves now. Nothing that is running is stopped.'),
      h('div', { className: 'crew-form' },
        ...runsOnFields({ state, value: choice, onChange: next => setChoice({ ...choice, ...('cli' in next ? { model: '' } : {}), ...next }), none: 'choose a tool…' }),
        h('div', { className: 'crew-field', role: 'group', 'aria-label': 'Agents to switch' }, h('span', null, 'Agents to switch'),
          agents.map(agent => h('label', { key: agent.name, className: 'crew-check' },
            h('input', { type: 'checkbox', checked: ticked.includes(agent.name), onChange: event => { const on = event.target.checked; setTicked(now => on ? [...now, agent.name] : now.filter(name => name !== agent.name)) } }),
            h('span', null, [agent.name, agent.cli, agent.model].filter(Boolean).join(' · '))))),
        error ? h('p', { className: 'crew-error', role: 'alert' }, error) : null,
        h('div', { className: 'crew-inline' }, h('button', { type: 'button', className: 'crew-btn', disabled: !ready, onClick: apply }, busy ? 'Switching…' : 'Switch ticked agents')),
        h('div', { role: 'status' }, results.map((result, index) => h('p', { key: index, className: result.error ? 'crew-error' : 'crew-sub' },
          `${result.agent?.name ?? result.agent}: ${result.error ?? (result.pending ? 'will switch after the current run' : 'switched now')}`)))))
  }

  /** The counts of a bulk switch in plain words; `done` says what has happened, otherwise what Confirm would do. */
  const switchToolWords = ({ switched = [], pending = [] }, done) => {
    if (!switched.length && !pending.length) return done ? 'No agents were switched.' : 'No agents would switch.'
    const one = count => count === 1
    return done
      ? `Done: ${switched.length} switched now, ${pending.length} will switch after ${one(pending.length) ? 'its' : 'their'} current run.`
      : `${switched.length} ${one(switched.length) ? 'switches' : 'switch'} now, ${pending.length} ${one(pending.length) ? 'switches' : 'switch'} after ${one(pending.length) ? 'its' : 'their'} current run.`
  }

  /** Move every agent on one tool to another. Preview asks the server who would move; only Confirm moves them, with exactly what was previewed. */
  function SwitchTool({ state, tool, refresh }) {
    const [choice, setChoice] = useState({ from: tool.toLowerCase(), cli: '', model: '' })
    const [shown, setShown] = useState(null) // the last answer: { body, result, done }
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const lower = value => String(value ?? '').toLowerCase()
    const tools = [...new Set([choice.from, ...hiveAgents(state.agents).map(agent => lower(agent.cli)), ...(state.runners ?? []).map(runner => lower(runner.id)), ...(state.clis ?? []).map(lower)])].filter(Boolean)
    const change = next => { setShown(null); setError(''); setChoice({ ...choice, ...next }) }
    const send = (body, done) => {
      setBusy(true); setError('')
      api('agents/switch-tool', 'POST', { ...body, dryRun: !done })
        .then(result => setShown({ body, result, done }), cause => setError(String(cause.message || cause)))
        .finally(() => { setBusy(false); if (done) refresh() })
    }
    const skipped = shown?.result.skipped ?? [], moving = (shown?.result.switched?.length ?? 0) + (shown?.result.pending?.length ?? 0)
    return h('div', { className: 'crew-card' }, h('h3', null, 'Switch tool'),
      h('p', { className: 'crew-hint' }, 'Move every agent on one tool to another. A busy agent finishes what it is doing, then moves; an idle agent moves now. You see who would move before anything changes.'),
      h('div', { className: 'crew-form' },
        h('fieldset', { disabled: busy, style: { border: 0, margin: 0, padding: 0, minWidth: 0 } },
          h('label', { className: 'crew-field' }, h('span', null, 'Agents now on'), h('select', { value: choice.from, onChange: event => change({ from: event.target.value }) },
            h('option', { value: '' }, 'choose a tool…'), tools.map(id => h('option', { key: id, value: id }, id)))),
          // a model belongs to its tool: another tool starts on its own default
          ...runsOnFields({ state, value: choice, onChange: next => change('cli' in next ? { model: '', ...next } : next), none: 'choose a tool…' })),
        error ? h('p', { className: 'crew-error', role: 'alert' }, error) : null,
        h('div', { role: 'status' },
          shown ? h('p', null, switchToolWords(shown.result, shown.done)) : null,
          skipped.length ? h('p', { className: 'crew-sub' }, `${skipped.length} skipped: ${skipped.map(entry => `${entry.agent} (${entry.reason})`).join('; ')}`) : null),
        h('div', { className: 'crew-inline' },
          shown && !shown.done ? [
            moving ? h('button', { key: 'confirm', type: 'button', className: 'crew-btn', 'data-main': 'true', disabled: busy, onClick: () => send(shown.body, true) }, busy ? 'Switching…' : 'Confirm') : null,
            h('button', { key: 'cancel', type: 'button', className: 'crew-btn', disabled: busy, onClick: () => change({}) }, 'Cancel')
          ] : h('button', { type: 'button', className: 'crew-btn', disabled: busy || !choice.from || !choice.cli, onClick: () => send({ fromCli: choice.from, cli: choice.cli, model: choice.model.trim() }, false) }, busy ? 'Checking…' : 'Preview'))))
  }

  function AgentPanel({ name, state, go, refresh }) {
    const blank = { name: '', role: '', reportsTo: '', cli: '', model: '', access: '', extraArgs: '', instructions: '', budgetUsd: '', priceIn: '', priceCached: '', priceOut: '', maxRunsMonth: '', noRules: false, stepUp: [], startStep: 0, maxStep: null }
    if (!name && (state.clis ?? []).includes('dsh')) blank.cli = 'dsh' // a new agent can work straight away, on DSH's own default model, unless you choose otherwise
    const existing = hiveAgents(state.agents).find(agent => agent.name === name)
    const start = () => existing ? { ...blank, ...existing, reportsTo: isQueenName(existing.reportsTo) ? '' : existing.reportsTo ?? '', cli: existing.cli ?? '', model: existing.model ?? '', role: existing.role ?? '', instructions: existing.instructions ?? '', extraArgs: (existing.extraArgs || []).join(' '), budgetUsd: existing.budgetUsd ?? '', priceIn: existing.priceIn ?? '', priceCached: existing.priceCached ?? '', priceOut: existing.priceOut ?? '', maxRunsMonth: existing.maxRunsMonth ?? '', noRules: existing.noRules === true } : blank
    const [form, setForm] = useState(() => { const initial = start(), steps = agentStepBounds(state, initial); return { ...initial, startStep: steps.start, maxStep: steps.max } })
    // A switch can change what the agent runs on while this form is open. Unless the owner is changing that here, the form follows, so Save does not undo it.
    const flags = (existing?.extraArgs || []).join(' '), ranOn = useRef({ cli: existing?.cli ?? '', model: existing?.model ?? '' })
    useEffect(() => {
      if (!existing) return
      const was = ranOn.current, now = ranOn.current = { cli: existing.cli ?? '', model: existing.model ?? '' }
      if (was.cli !== now.cli || was.model !== now.model) setForm(form => form.cli === was.cli && form.model === was.model ? { ...form, ...now, ...(was.cli === now.cli ? {} : { extraArgs: flags }) } : form)
    }, [existing?.cli, existing?.model])
    const [note, setNote] = useState('')
    const [error, run] = useAction()
    const set = (key, value) => setForm({ ...form, [key]: value })
    const clean = member => ({ name: member.name, role: member.role, reportsTo: member.reportsTo, cli: member.cli, model: member.model, access: member.access, extraArgs: member.extraArgs, stepUp: member.stepUp, startStep: member.startStep, maxStep: member.maxStep, instructions: member.instructions, budgetUsd: member.budgetUsd, priceIn: member.priceIn, priceCached: member.priceCached, priceOut: member.priceOut, maxRunsMonth: member.maxRunsMonth, noRules: member.noRules, paused: member.paused, pausedWhy: member.pausedWhy })
    const save = () => {
      const entry = { ...clean(existing ?? {}), ...form, name: form.name.trim() || existing?.name, was: existing?.name }
      if (isQueenName(entry.name)) { setNote('Choose another name. Queen is reserved for your helper.'); return }
      if (isQueenName(entry.reportsTo)) entry.reportsTo = ''
      const steps = agentStepBounds(state, entry)
      entry.startStep = steps.start; entry.maxStep = steps.max
      // paused or not is not this form's to say: it is taken as it stands now, not as it stood when the form was opened
      const live = existing && state.team.find(member => member.name === existing.name)
      entry.paused = live?.paused; entry.pausedWhy = live?.pausedWhy
      const team = existing ? hiveAgents(state.team).map(member => member.name === existing.name ? entry : clean(member)) : [...hiveAgents(state.team).map(clean), entry]
      run(api('team', 'PUT', { team })).then(done => { if (done) { setNote('Saved.'); refresh(); if (!existing || existing.name !== entry.name) go({ tab: 'org', agent: entry.name }) } })
    }
    const [sure, setSure] = useState(false) // removing an agent asks first: one slip would lose its role, instructions and limits
    const remove = () => run(api('team', 'PUT', { team: hiveAgents(state.team).filter(member => member.name !== existing.name).map(clean) })).then(done => { if (done) { refresh(); go({ tab: 'org', agent: undefined }) } })
    const field = (key, title, placeholder, type = 'text') => h('label', { className: 'crew-field' }, h('span', null, title), h('input', { type, value: form[key], placeholder, onChange: event => set(key, event.target.value) }))
    const tasks = useMemo(() => existing ? state.tasks.filter(task => task.assignee === existing.name && task.status !== 'done' && task.status !== 'cancelled') : [], [state.tasks, existing?.name])
    const runs = useMemo(() => existing ? state.workers.filter(worker => worker.member === existing.name).slice(-8).reverse() : [], [state.workers, existing?.name])
    const escalation = escalationOf(state), stepBounds = agentStepBounds(state, form)
    return h('div', { className: 'crew-scroll' },
      h('div', { className: 'crew-inline', style: { marginBottom: 10 } },
        h('h2', { className: 'crew-h2' }, existing ? existing.name : 'New agent'),
        existing?.paused ? h('span', { className: 'crew-chip', 'data-s': 'blocked' }, existing.pausedWhy === 'budget' ? 'paused: budget reached' : 'paused') : null,
        existing ? h('span', { className: 'crew-sub' }, `${money(existing.spendUsd)} this month${existing.budgetUsd ? ` of ${money(existing.budgetUsd)}` : ''}`) : null,
        existing ? h('span', { className: 'crew-sub' }, escalationMoveWords(existing)) : null,
        existing ? h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: () => run(api(`agents/${encodeURIComponent(existing.name)}`, 'PATCH', { paused: !existing.paused })).then(refresh) }, existing.paused ? 'Resume' : 'Pause') : null),
      existing && existing.cli ? h('div', { className: 'crew-card' }, h('h3', null, `Give ${existing.name} a task`), h(NewTask, { key: existing.name, state, go, preset: existing.name })) : null,
      tasks.length ? h('div', null, h('div', { className: 'crew-label' }, 'Open tasks'), tasks.map(task => h(TaskRow, { key: task.id, task, go }))) : null,
      runs.length ? h('div', null, h('div', { className: 'crew-label' }, 'Recent runs'), runs.map(worker => h('button', { key: worker.id, className: 'crew-node', onClick: () => go({ tab: 'runs', run: worker.id }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': worker.status }), h('span', { className: 'crew-name' }, worker.taskId ?? worker.name), h('span', { className: 'crew-role' }, visibleLastLine(worker)),
          h('span', { className: 'crew-meta' }, `${worker.costUsd ? `${money(worker.costUsd)} · ` : worker.tokens ? `${Math.round(worker.tokens / 1000)}k tokens · ` : ''}${when(worker.startedAt)}`))))) : null,
      existing ? h(SwitchCard, { key: `switch ${existing.name}`, agent: existing, state, refresh }) : null,
      h('div', { className: 'crew-label' }, existing ? 'Settings' : ''),
      h('div', { className: 'crew-form' },
        field('name', existing ? 'Name (changing it keeps its tasks, costs and rules)' : 'Name', 'Reviewer'),
        field('role', simple() ? 'What is this agent for?' : 'Role', 'what this agent is for'),
        h('label', { className: 'crew-field' }, h('span', null, simple() ? 'Who does it answer to?' : 'Reports to'), h('select', { value: form.reportsTo, onChange: event => set('reportsTo', event.target.value) },
          h('option', { value: '' }, 'you'), hiveAgents(state.team).filter(member => member.name !== existing?.name).map(member => h('option', { key: member.name, value: member.name }, member.name)))),
        ...runsOnFields({ state, value: form, onChange: choice => setForm({ ...form, ...choice }), none: 'nothing — a person fills this place; tasks will NOT start by themselves' }),
        bookLine(bookEntry(state, form.cli, form.model)) ? h('p', { className: 'crew-sub' }, `Your figures for this model: ${bookLine(bookEntry(state, form.cli, form.model))}.`) : null,
        escalation.effective.length ? h('div', { className: 'crew-field' },
          h('span', null, 'Model steps for this agent'),
          h('label', { className: 'crew-field' }, h('span', null, 'Starts on'),
            h('select', { value: form.startStep, 'aria-label': 'Starts on', onChange: event => { const startStep = Number(event.target.value); setForm({ ...form, startStep, maxStep: Math.max(form.maxStep, startStep) }) } },
              escalation.effective.map((step, index) => h('option', { key: index, value: index, disabled: index > stepBounds.max }, `${index + 1}`)))),
          h('label', { className: 'crew-field' }, h('span', null, 'May go up to'),
            h('select', { value: form.maxStep, 'aria-label': 'May go up to', onChange: event => { const maxStep = Number(event.target.value); setForm({ ...form, maxStep, startStep: Math.min(form.startStep, maxStep) }) } },
              escalation.effective.map((step, index) => h('option', { key: index, value: index, disabled: index < stepBounds.start || index > stepBounds.highest }, `${index + 1}`)))),
          h('p', { className: 'crew-sub' }, `Starts on step ${form.startStep + 1} and may go up to step ${form.maxStep + 1}. Later choices usually cost more. You choose every entry.`)) : null,
        form.cli && sameAsBoss({ reportsTo: form.reportsTo, cli: form.cli, model: form.model }, state.team) ? h('p', { className: 'crew-hint' }, `This is the same model ${form.reportsTo} runs on, and ${form.reportsTo} checks this agent's work. A different model here, or there, catches more mistakes.`) : null,
        h(AccessChoice, { state, cli: form.cli, value: form.access ?? '', onChange: value => set('access', value) }),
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
    const [several, setSeveral] = useState(false)
    const [byTool, setByTool] = useState(false)
    const agents = hiveAgents(state.agents)
    const alike = agents.filter(agent => sameAsBoss(agent, agents))
    const known = name => agents.some(agent => agent.name.toLowerCase() === String(name ?? '').toLowerCase())
    // a tool filter keeps only the agents on that tool; one whose boss is filtered away moves up to the top, so it is never hidden
    const tool = String(nav.tool ?? '').trim(), shown = tool ? agents.filter(agent => String(agent.cli ?? '').toLowerCase() === tool.toLowerCase()) : agents
    const listed = name => shown.some(agent => agent.name.toLowerCase() === String(name ?? '').toLowerCase())
    const under = boss => shown.filter(agent => boss ? agent.reportsTo?.toLowerCase() === boss.toLowerCase() : !listed(agent.reportsTo))
    const box = agent => h('li', { key: agent.name },
      h('button', { className: 'crew-node', 'aria-current': nav.agent === agent.name, onClick: () => go({ tab: 'org', agent: agent.name }) },
        h('span', { className: 'crew-line' },
          h('span', { className: 'crew-dot', 'data-s': agent.paused ? 'stopped' : agent.running.length ? 'running' : 'idle' }),
          h('span', { className: 'crew-name' }, agent.name), h('span', { className: 'crew-role' }, [agent.role, agent.cli, agent.model, accessLabel(agent)].filter(Boolean).join(' · ')),
          sameAsBoss(agent, agents) ? h('span', { className: 'crew-chip', title: `${agent.name} runs on the same model as ${agent.reportsTo}, who checks its work. A different model on one of the two catches more mistakes.` }, 'same model as its boss') : null,
          h('span', { className: 'crew-sub' }, escalationMoveWords(agent)),
          pendingSwitchWords(agent) ? h('span', { className: 'crew-sub' }, pendingSwitchWords(agent)) : null,
          h('span', { className: 'crew-meta' }, agent.paused ? 'paused' : agent.running.length ? `on ${agent.running[0].taskId ?? 'a job'}` : !agent.cli ? 'will not start by itself' : agent.openTasks ? `${agent.openTasks} open` : 'idle')),
        agent.running.length && visibleLastLine(agent.running[0]) ? h('span', { className: 'crew-doing' }, visibleLastLine(agent.running[0])) : null,
        agent.running.length ? pulseOf(agent.running[0], state.now) : null),
      under(agent.name).length ? h('ul', { className: 'crew-kids' }, under(agent.name).map(box)) : null)
    const current = nav.agent === '+' || known(nav.agent) ? nav.agent : undefined
    return h('div', { className: 'crew-body' },
      h('div', { className: 'crew-pane' },
        h('div', { className: 'crew-inline', style: { marginBottom: 12 } }, h('button', { className: 'crew-btn', 'aria-pressed': current === '+', onClick: () => go({ tab: 'org', agent: '+' }) }, 'Add agent'),
          h('button', { className: 'crew-btn', 'aria-pressed': several, onClick: () => setSeveral(!several) }, 'Switch several agents...'),
          h('button', { className: 'crew-btn', 'aria-pressed': byTool, onClick: () => setByTool(!byTool) }, 'Switch tool...'),
          tool ? h('span', { className: 'crew-chip', 'data-kind': 'filter' }, `Tool: ${tool}`,
            h('button', { 'aria-label': `Clear the ${tool} filter and show every agent`, title: 'Show every agent again', onClick: () => go({ tab: 'org', agent: nav.agent, tool: undefined }) }, '×')) : null),
        several ? h(SwitchSeveral, { key: state.company, state, refresh }) : null,
        byTool ? h(SwitchTool, { key: `${state.company} ${tool}`, state, tool, refresh }) : null, // a new filter starts the choice again
        h('div', { className: 'crew-node', style: { cursor: 'default' } }, h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'done' }), h('span', { className: 'crew-name' }, 'You'), h('span', { className: 'crew-role' }, 'owner · and your DSH lead sessions'))),
        h('ul', { className: 'crew-kids' }, under(undefined).map(box)),
        alike.length ? h('p', { className: 'crew-hint' }, `${alike.length === 1 ? `${alike[0].name} runs` : `${alike.length} agents run`} on the same model as the boss who checks ${alike.length === 1 ? 'its' : 'their'} work. A model checking its own kind of work tends to miss the same mistakes it made. Where you can, give a boss and its reports different models.`) : null,
        tool && agents.length && !shown.length ? h('p', { className: 'crew-empty' }, `No agents run on ${tool}. Clear the filter to see everyone.`) : null,
        agents.length ? null : h('p', { className: 'crew-empty' }, simple() ? 'No agents yet. Add one: give it a name, say what it is for, who it answers to, and which tool it should use.' : 'No agents yet. Add one: give it a name, a role, who it reports to, and which CLI it runs on.')),
      current ? h(AgentPanel, { key: current, name: current === '+' ? undefined : current, state, go, refresh })
        : h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, 'Pick an agent to see its work, give it a task, or change it.')))
  }

  // how many agents are at work in a collective right now: the open one from its own runs, the others as the server counts them
  const workingIn = (state, entry) => entry.id === state.company ? runningOf(workersOnly(state.workers)).length : entry.working ?? 0
  // Agents in the order of the chain of command, for any list to pick one from: the top first, then each agent
  // followed by the agents under it, set in a step for every level down. Agents left out of `list` are skipped but
  // their people keep their place. An agent whose boss is not on the team counts as being at the top.
  const inRank = (list, team = list) => {
    list = hiveAgents(list); team = hiveAgents(team)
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

  function CompanyPicker({ state, change, go }) {
    const [sure, setSure] = useState(false)
    const [error, run] = useAction()
    const here = state.companies.find(entry => entry.id === state.company)
    const remove = () => run(api(`companies/${state.company}`, 'DELETE')).then(done => { setSure(false); if (done) change('main') })
    return h('span', { className: 'crew-inline' },
      h('select', { value: state.company, 'aria-label': 'Collective', onChange: event => { setSure(false); event.target.value === '+' ? go({ tab: 'builder' }) : change(event.target.value) } },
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
    const projects = useMemo(() => goal ? state.projects.filter(entry => entry.goal === goal.id && !entry.archived) : [], [state.projects, goal?.id])
    const tasks = useMemo(() => goal ? state.tasks.filter(task => task.goal === goal.id || projects.some(entry => entry.id === task.project)) : [], [state.tasks, projects, goal?.id])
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
    state = hiveState(state)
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

  function PlanCard({ state, plan, created, busy, refresh, change }) {
    const [startTasks, setStartTasks] = useState(false)
    const [creating, setCreating] = useState(false), working = useRef(false)
    const [error, run] = useAction()
    const create = () => {
      if (working.current || busy) return
      working.current = true
      const warning = startTasks ? builderStartWarning(state, plan) : ''
      if (warning && !window.confirm(warning)) { working.current = false; return }
      setCreating(true)
      run(api('builder/create', 'POST', { startTasks })).then(refresh).finally(() => { working.current = false; setCreating(false) })
    }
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
          h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: busy || creating, onClick: create }, 'Create this collective'),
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
      const at = company
      checkingNow.current = true
      setChecked(true); setChecks({})
      try {
        await checkChosenTools(runners, tools, runner => api(`tools/${encodeURIComponent(runner.id)}/check`, 'POST', undefined, at), (id, result) => {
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
    const [choice, setChoice] = useState(null), [text, setText] = useState(''), [first, setFirst] = useState('')
    const [error, run] = useAction()
    const end = useRef(null)
    const count = builder?.messages?.length ?? 0
    useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [count, builder?.busy])
    const send = () => { const words = text.trim(); if (!words || builder?.busy || builder?.off) return; setText(''); run(api('builder/message', 'POST', { text: words })).then(refresh) }
    if (!builder && !choice) return h(QueenCollectiveChoice, { state, onChoose: setChoice })
    const cli = builder?.cli ?? builder?.tool ?? builder?.runsOn ?? builder?.settings?.cli ?? builder?.queen?.settings?.cli ?? choice?.cli
    const model = builder?.model ?? builder?.settings?.model ?? builder?.queen?.settings?.model ?? choice?.model
    const using = queenChoiceLabel(state, cli, model)
    if (!builder) return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 760 } },
      h('h2', { className: 'crew-h2', style: { marginBottom: 8 } }, 'Ask the Queen for a collective'),
      h('p', { className: 'crew-sub' }, `Queen for this collective: ${using}`),
      simple() ? null : h('p', { className: 'crew-hint' }, 'The Queen asks you a few questions about what you want, then proposes a collective: its agents and who reports to whom, its goals, and anything that should repeat. Nothing is created until you press "Create this collective".'),
      h('div', { className: 'crew-form' },
        h('div', { className: 'crew-field' }, h('span', null, 'What should the collective do? (optional — the Queen asks if you leave it empty)'),
          h(VoiceArea, { value: first, onChange: setFirst, style: { minHeight: 110 }, 'aria-label': 'What the collective should do', placeholder: 'Tell the Queen in your own words, typed or spoken, or pick an example below' })),
        h('div', { className: 'crew-inline', style: { marginBottom: 10 } }, h('span', { className: 'crew-sub' }, 'Examples:'),
          BUILDER_EXAMPLES.map(([label, words]) => h('button', { key: label, className: 'crew-btn', onClick: () => setFirst(words) }, label))),
        h(Fold, { title: 'More choices: which models the agents use' }, h(RankTable, { state, refresh })),
        error ? h('p', { className: 'crew-error', role: 'alert' }, `The Queen could not start. ${error}`) : null,
        h('div', { className: 'crew-inline' },
          h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: () => run(api('builder/start', 'POST', { cli: choice.cli, model: choice.model, first }).then(() => true)).then(done => { if (done) refresh() }) }, 'Ask the Queen'),
          h('button', { className: 'crew-btn', onClick: () => setChoice(null) }, 'Choose another tool and model'))))
    return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 860 } },
      h('div', { className: 'crew-inline', style: { marginBottom: 10 } }, h('h2', { className: 'crew-h2' }, 'Queen: new collective'),
        using ? h('span', { className: 'crew-sub' }, `using ${using}`) : null,
        h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: () => run(api('builder', 'DELETE')).then(refresh) }, 'Start over with the Queen')),
      (builder.messages ?? []).map((message, index) => h('div', { key: index, style: { margin: '0 0 10px' } },
        h('div', { className: 'crew-label', style: { margin: 0 } }, message.role === 'you' ? 'You' : message.role === 'note' ? 'Note' : 'Queen'),
        h('p', { className: message.role === 'note' ? 'crew-muted' : 'crew-quote', style: { margin: '2px 0 0' } }, message.text))),
      builder.busy ? h('p', { className: 'crew-muted', role: 'status' }, 'The Queen is thinking…') : null,
      builder.off ? h('p', { className: 'crew-muted', role: 'status' }, 'The Queen is off. Start over and choose a tool and model to try again.') : null,
      builder.plan ? h(RankTable, { state, refresh }) : null,
      builder.plan ? h(PlanCard, { state, plan: builder.plan, created: builder.created, busy: builder.busy, refresh, change }) : null,
      error || builder.error ? h('p', { className: 'crew-error', role: 'alert' }, `The Queen could not answer. ${error || builder.error}`) : null,
      h('div', { className: 'crew-form' },
        h(VoiceArea, { value: text, onChange: setText, disabled: builder.off, 'aria-label': 'Your answer for the Queen', placeholder: builder.busy ? 'Wait for the Queen…' : builder.off ? 'The Queen is off' : 'Your answer for the Queen, typed or spoken (Enter to send, Shift+Enter for a new line)',
          onKeyDown: event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send() } } }),
        h('div', { className: 'crew-inline', style: { marginTop: 6 } }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: builder.busy || builder.off || !text.trim(), onClick: send }, 'Send to the Queen'))),
      h('div', { ref: end }))
  }

  /** The collective as a live picture: who reports to whom, and who is working right now. */
  /**
   * Improved only: the unseen press areas on the map, in the map's own units, one for every agent and one for every fold
   * mark that is drawn. `spots` are the agents: { x, y, fold } where `fold` is [width, height] of the fold mark, or nothing.
   * `want` is the side that would be 44 on the screen. Every area starts as what is seen (the square; the fold mark) and
   * grows one screen pixel at a time, each in its turn, until it is `want` wide and high or the next step would lie over
   * another area. So where there is room every area is thumb-sized, where agents sit close each takes what room there is
   * (neighbours meet half way), and no two areas ever lie over each other more than what is drawn already does. An
   * agent's area grows to every side; a fold mark's only up and to the right, away from its square.
   * Returns, per agent, { agent: [left, top, right, bottom], fold: the same or null }.
   */
  const mapPressAreas = (spots, want) => {
    const areas = []
    spots.forEach((spot, owner) => {
      areas.push({ owner, box: [spot.x - 26, spot.y - 26, spot.x + 26, spot.y + 26], sides: [0, 1, 2, 3] })
      if (spot.fold) areas.push({ owner, fold: true, box: [spot.x + 28, spot.y - 20 - spot.fold[1], spot.x + 28 + spot.fold[0], spot.y - 20], sides: [1, 2] })
    })
    const step = Math.max(want / 44, 0.25)
    // how far this side may still go before it meets another area: 0 left, 1 up, 2 right, 3 down
    const room = (area, side) => {
      const box = area.box, flat = side % 2 === 0
      let least = Infinity
      for (const other of areas) {
        if (other === area) continue
        const beside = flat ? Math.min(box[3], other.box[3]) - Math.max(box[1], other.box[1]) : Math.min(box[2], other.box[2]) - Math.max(box[0], other.box[0])
        if (!(beside > 0.001)) continue
        const gap = side === 0 ? box[0] - other.box[2] : side === 1 ? box[1] - other.box[3] : side === 2 ? other.box[0] - box[2] : other.box[1] - box[3]
        const through = side < 2 ? other.box[side] < box[side] : other.box[side] > box[side] // it reaches further that way than this one does
        if (through && gap < least) least = Math.max(0, gap)
      }
      return least
    }
    for (let turn = 0, moved = true; moved && turn < 400; turn++) {
      moved = false
      for (const area of areas) for (const side of area.sides) {
        const box = area.box, need = want - (side % 2 ? box[3] - box[1] : box[2] - box[0])
        if (!(need > 0.001)) continue
        // the two opposite sides share what is still needed, so an area with room all round stays centred on what is seen
        const pair = area.sides.includes((side + 2) % 4) && room(area, (side + 2) % 4) > 0.001
        const more = Math.min(step, pair && side < 2 ? need / 2 : need, room(area, side))
        if (!(more > 0.001)) continue
        box[side] += side < 2 ? -more : more; moved = true
      }
    }
    for (const area of areas) area.box = area.box.map(value => Math.round(value * 100) / 100)
    return spots.map((_, owner) => ({ agent: areas.find(area => area.owner === owner && !area.fold).box, fold: areas.find(area => area.owner === owner && area.fold)?.box ?? null }))
  }

  /** Improved only: which fold marks on the Team map are drawn. Every mark is { box, owner, ring }: its box on the screen
   *  [left, top, right, bottom], the agent it belongs to and that agent's ring (1 is next to the middle). `squares` are the
   *  agents' squares on the screen, each with its agent as a fifth entry; `covers` lie over the map (its buttons, its title).
   *  A mark under a cover is left out by itself. The others go ring by ring from the middle: on a ring where a mark would
   *  touch another agent's square or another mark, no mark is drawn, and none further out, so a map that is drawn very
   *  small shows its squares and not a heap of marks. (Closer, Open all and Fold all still work.) Returns the indexes. */
  const mapFolds = (folds, { squares = [], covers = [] } = {}) => {
    const CLEAR = 2 // screen px a mark keeps from a square or another mark
    const near = (one, other) => Math.min(one[2], other[2]) - Math.max(one[0], other[0]) > -CLEAR && Math.min(one[3], other[3]) - Math.max(one[1], other[1]) > -CLEAR
    const open = folds.map((fold, index) => ({ ...fold, index, ring: fold.ring ?? 0 })).filter(fold => !covers.some(other => near(fold.box, other)))
    const show = new Set()
    for (const ring of [...new Set(open.map(fold => fold.ring))].sort((left, right) => left - right)) {
      const here = open.filter(fold => fold.ring === ring)
      if (!here.every(fold => !squares.some(other => other[4] !== fold.owner && near(fold.box, other)) && !open.some(other => other !== fold && other.ring <= ring && near(fold.box, other.box)))) break
      here.forEach(fold => show.add(fold.index))
    }
    return show
  }

  /** Improved only: which words on the Team map are drawn. Every word is a box on the screen [left, top, right, bottom] with
   *  a rank (0 is the name, 1 what the agent is doing, 2 who is inside, 3 the run's numbers, 4 what it runs on, 5 its
   *  number in the team), the agent it belongs to (`owner`), that agent's standing (`first`, smaller is served earlier)
   *  and whether it is one of the lines stacked under the name (`stack`). `fixed` are the boxes that are always drawn: the
   *  squares and the fold marks, each with the agent it belongs to as a fifth entry. `covers` lie over the map: its buttons
   *  and its title. `room` is the visible map.
   *  - "Touching" means closer than a clear gap of about one letter (8 screen px), in every direction: beside, above,
   *    below or corner to corner. That holds for a word against another agent's words, square or fold mark, and against
   *    the lines of words of the map's title (`titles`). An agent's own lines sit under each other and under its own
   *    square as they are drawn, and only keep 3px clear to the left and right; so does a word beside the bar of buttons.
   *  - On a map that cannot be moved (`still`: the small one on Home) a name cut off by the edge is left out as well.
   *  - Names are placed first, ring by ring from the middle (`ring`, 0 is the middle) and on a ring in order of standing;
   *    a name that would touch anything already there is left out. Names go from the outside in: on a ring where fewer
   *    than half of the names in view find room, no name is drawn, and none further out either, so a full map shows its
   *    leads and not a few names picked by chance.
   *  - Then each lesser line in turn, for agents of the same standing together (the leads, say, or the working agents
   *    of one ring): the line is drawn for all of them in view or for none, so nobody reads a missing line as "nothing
   *    there". When a line is left out, so is every line stacked under it, so the stack has no gap. A lesser line
   *    under the map's buttons or cut off by the edge of the map is left out by itself.
   *  - What an agent runs on comes right after its name: it is drawn for each agent whose name is drawn and that has
   *    room for it, because the owner wants to see it on the map. An agent's number in the team is drawn for every
   *    agent in view or for none.
   *  Returns the set of indexes of the words to draw. */
  const mapWords = (words, { fixed = [], covers = [], titles = [], room, still = false } = {}) => {
    const GAP = 8, SIDE = 3 // screen px kept clear: around a word of another agent, and beside an agent's own lines
    const touch = (one, other) => Math.min(one[2], other[2]) - Math.max(one[0], other[0]) > 0 && Math.min(one[3], other[3]) - Math.max(one[1], other[1]) > 0
    const near = (one, other) => Math.min(one[2], other[2]) - Math.max(one[0], other[0]) > -GAP && Math.min(one[3], other[3]) - Math.max(one[1], other[1]) > -GAP
    const list = words.map((word, index) => ({ ...word, index, first: word.first ?? 0, wide: [word.box[0] - SIDE, word.box[1], word.box[2] + SIDE, word.box[3]] }))
    const kept = [], show = new Set(), lost = new Set()
    // does this word come too close to that box, which belongs to `owner` (nobody, when it is not said)?
    const meets = (word, box, owner) => owner !== undefined && owner === word.owner ? touch(word.wide, box) : near(word.box, box)
    // `must` (a working agent's name and what it runs on): a neighbour's square does not keep it off the map, only other words do
    const blocked = word => fixed.some(other => (!word.must || other[4] === word.owner) && meets(word, other, other[4])) || kept.some(other => meets(word, other.box, other.owner))
    const covered = word => covers.some(other => touch(word.wide, other)) || titles.some(other => near(word.box, other)) || Boolean(room && (word.rank > 0 || still) && (word.box[0] < room[0] || word.box[1] < room[1] || word.box[2] > room[2] || word.box[3] > room[3]))
    const clash = (word, among) => among.some(other => other !== word && meets(word, other.box, other.owner))
    const drop = word => { if (word.stack) lost.add(word.owner) }
    const keep = word => { kept.push(word); show.add(word.index) }
    for (const rank of [...new Set(list.map(word => word.rank))].sort((left, right) => left - right)) {
      const all = list.filter(word => word.rank === rank).sort((left, right) => left.first - right.first || left.index - right.index)
      const here = all.filter(word => !(word.stack && lost.has(word.owner)))
      if (rank === 0) {
        let full = false // a ring was reached where most names in view found no room
        for (const ring of [...new Set(here.map(word => word.ring ?? 0))].sort((left, right) => left - right)) {
          const names = here.filter(word => (word.ring ?? 0) === ring), from = kept.length
          if (full) { names.forEach(drop); continue }
          const fits = names.filter(word => { if (covered(word) || blocked(word)) return false; keep(word); return true })
          const seen = names.filter(word => !covered(word) && (!room || touch(word.box, room)))
          if (ring > 0 && fits.length * 2 < seen.length) { full = true; kept.length = from; fits.forEach(word => show.delete(word.index)); names.forEach(drop) }
          else names.filter(word => !fits.includes(word)).forEach(drop)
        }
      }
      else if (rank === 0.5) {
        // what an agent runs on: drawn for each agent whose name is drawn, one by one, wherever there is room for it
        for (const word of here) { if (!covered(word) && !blocked(word)) keep(word); else drop(word) }
      }
      else if (rank >= 4) {
        const open = all.filter(word => !covered(word))
        if (open.every(word => here.includes(word) && !blocked(word) && !clash(word, open))) open.forEach(keep)
      } else {
        for (const standing of [...new Set(here.map(word => word.first))]) {
          const peers = here.filter(word => word.first === standing).filter(word => { if (covered(word)) { drop(word); return false } return true })
          if (peers.every(word => !blocked(word) && !clash(word, peers))) peers.forEach(keep); else peers.forEach(drop)
        }
      }
    }
    return show
  }

  /** Improved only: puts one drawn map in order, from nothing but what is on the page, so it can be called after any draw
   *  (the first one too, and with movement off): by the map itself, when its size changes, and by the page after each draw.
   *  1. tells the map's styles how many map units one screen pixel is (--map-k), so words are drawn at one calm size on
   *     the screen however large or small the map is drawn (a wide screen, a phone, the small map on Home, any zoom);
   *  2. leaves out the fold marks that would touch a square or each other (see mapFolds);
   *  3. gives every agent and every fold mark that is drawn its unseen press area (see mapPressAreas);
   *  4. measures the words where they really are on the screen and leaves out those that would come too close to another
   *     word, a square, a fold mark, the map's buttons or its title (see mapWords). Who is served first: whoever is stuck,
   *     then whoever is paused (their names count as the middle ring, so they are never the ones left out for want of
   *     room on their own ring), then the top and the leads, ring by ring, working before resting.
   *  It only measures, hides and sizes what is unseen; it never changes where anything sits. */
  const MAP_RING = 190 // map units from one ring to the next
  const mapTidy = box => {
    if (!improved() || !box?.querySelectorAll || !box.getBoundingClientRect || !box.style?.setProperty || !box.getAttribute) return false
    const edge = box.getBoundingClientRect(), view = String(box.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
    if (!(edge.width > 0 && edge.height > 0 && view[2] > 0 && view[3] > 0)) return false
    const k = Math.max(view[2] / edge.width, view[3] / edge.height)
    box.style.setProperty('--map-k', k.toFixed(3))
    const boxOf = el => { const size = el.getBoundingClientRect(); return [size.left, size.top, size.right, size.bottom] }
    const groups = [...box.querySelectorAll('g.agent')]
    const spots = groups.map(group => { const found = /translate\(\s*(-?[\d.]+(?:e-?\d+)?)[\s,]+(-?[\d.]+(?:e-?\d+)?)/.exec(group.getAttribute('transform') ?? ''), state = group.getAttribute('data-s') ?? ''; const x = Number(found?.[1]) || 0, y = Number(found?.[2]) || 0, ring = Math.round(Math.hypot(x, y) / MAP_RING); return { x, y, ring, state, mark: group.querySelector('.fold') } })
    // what lies over the map: its buttons (the whole bar), and its title (each line of words, not the empty room beside them)
    const bars = [...(box.parentNode?.querySelectorAll?.('.crew-zoom') ?? [])].map(boxOf)
    const lines = [...(box.parentNode?.querySelectorAll?.('.crew-live-head') ?? [])].flatMap(head => { try { const range = head.ownerDocument.createRange(); range.selectNodeContents(head); return [...range.getClientRects()].filter(size => size.width > 0 && size.height > 0).map(size => [size.left, size.top, size.right, size.bottom]) } catch { return [boxOf(head)] } })
    const covers = [...bars, ...lines]
    const squares = [...[...box.querySelectorAll('.you > .disc')].map(el => [...boxOf(el), -1]), ...groups.flatMap((group, owner) => [...group.querySelectorAll('.disc')].map(el => [...boxOf(el), owner]))]
    // the fold marks
    const folds = spots.flatMap((spot, owner) => { const rect = spot.mark?.querySelector('rect'); return rect ? [{ box: boxOf(rect), owner, ring: spot.ring, mark: spot.mark }] : [] })
    // every fold mark is drawn: the owner must always be able to open any part of the hive (mapFolds is kept for a later, gentler rule)
    const drawn = new Set(folds.map((_, index) => index))
    folds.forEach((fold, index) => { if (drawn.has(index)) fold.mark.removeAttribute('data-quiet'); else fold.mark.setAttribute('data-quiet', 'true') })
    const marks = folds.filter((_, index) => drawn.has(index))
    // the press areas
    const areas = mapPressAreas(spots.map((spot, owner) => { const fold = marks.find(one => one.owner === owner); return { x: spot.x, y: spot.y, fold: fold ? [(fold.box[2] - fold.box[0]) * k, (fold.box[3] - fold.box[1]) * k] : null } }), 44 * k)
    groups.forEach((group, owner) => {
      const { x, y, mark } = spots[owner], area = areas[owner], own = [...group.querySelectorAll('.hit')].find(hit => hit.parentNode === group), inFold = mark?.querySelector('.hit')
      if (own?.style?.setProperty) for (const [name, value] of [['--press-x', area.agent[0] - x + 24], ['--press-y', area.agent[1] - y + 26], ['--press-w', area.agent[2] - area.agent[0]], ['--press-h', area.agent[3] - area.agent[1]]]) own.style.setProperty(name, value.toFixed(2))
      if (inFold?.style?.setProperty && area.fold) for (const [name, value] of [['--press-w', area.fold[2] - area.fold[0]], ['--press-h', area.fold[3] - area.fold[1]]]) inFold.style.setProperty(name, value.toFixed(2))
    })
    // the words
    const RANK = { name: 0, model: 0.5, doing: 1, sub: 1, within: 2, stat: 3, 'stat switch': 3.5 }
    const fixed = [...squares, ...marks.map(fold => [...fold.box, fold.owner])]
    const texts = [], words = []
    const add = (text, word) => { if (!text.textContent) return; texts.push(text); words.push({ box: boxOf(text), ...word }) }
    for (const text of box.querySelectorAll('.you > text')) add(text, { rank: RANK[text.getAttribute('class')] ?? 1, first: 2, ring: 0, owner: -1, stack: true })
    groups.forEach((group, owner) => {
      // a working agent is served with the stuck and the paused: the owner wants to read who is working, and on what model
      const { ring: far, state } = spots[owner], urgent = { stuck: 0, paused: 1, running: 2 }[state]
      const first = urgent ?? 3 + far * 10 + ['running', 'idle', 'off'].indexOf(state), ring = urgent === undefined ? far : 0
      for (const text of group.querySelectorAll('.words > text')) { const rank = RANK[text.getAttribute('class')] ?? 4; add(text, { rank, first, ring, owner, stack: true, must: state === 'running' && rank < 1 }) }
      for (const text of group.querySelectorAll('text')) if (text.parentNode === group) add(text, { rank: /\bmore\b/.test(text.getAttribute('class') ?? '') ? 1.5 : 5, first, owner, stack: false })
    })
    const show = mapWords(words, { fixed, covers: bars, titles: lines, room: [edge.left, edge.top, edge.right, edge.bottom], still: !box.getAttribute('data-held') })
    texts.forEach((text, index) => { if (show.has(index)) text.removeAttribute('data-quiet'); else text.setAttribute('data-quiet', 'true') })
    return true
  }
  /** Layout went back to Today: everything mapTidy put on a map is taken off again. */
  const mapUntidy = box => {
    if (!box?.querySelectorAll) return
    for (const el of box.querySelectorAll('[data-quiet]')) el.removeAttribute('data-quiet')
    for (const hit of box.querySelectorAll('.hit')) for (const name of ['--press-x', '--press-y', '--press-w', '--press-h']) hit.style?.removeProperty?.(name)
    box.style?.removeProperty?.('--map-k')
  }

  // Improved only: the map measures its words after a draw and before the screen shows it, so a word that must go is never seen
  const mapDrawn = React.useLayoutEffect ?? useEffect

  /**
   * Where everyone sits on the Team map. It is given names, who reports to whom, and the folds, and nothing else, so it
   * holds for as long as those do. Agents are { name, reportsTo, index }; index is their place in the team's own list.
   */
  const mapLayout = (agents, folds) => {
    const known = name => agents.some(agent => agent.name.toLowerCase() === String(name ?? '').toLowerCase())
    const under = boss => agents.filter(agent => boss ? agent.reportsTo?.toLowerCase() === boss.toLowerCase() : !known(agent.reportsTo))
    // A big team opens folded: the top, its leads, and a count on each lead of who is inside. A press opens a branch.
    const big = agents.length > 24, tops = under(undefined)
    const isFolded = agent => under(agent.name).length > 0 && !tops.includes(agent) && (folds[agent.name] ?? big) // the top is never folded away
    const kidsOf = agent => isFolded(agent) ? [] : under(agent.name)
    const inside = agent => { const found = [], walk = (boss, trail) => { for (const kid of under(boss.name)) if (!trail.includes(kid.name)) { found.push(kid); walk(kid, [...trail, kid.name]) } }; walk(agent, [agent.name]); return found }
    const seen = new Set()
    const leaves = agent => { if (seen.has(agent.name)) return 0; seen.add(agent.name); const kids = kidsOf(agent); const total = kids.reduce((sum, kid) => sum + leaves(kid), 0); seen.delete(agent.name); return Math.max(1, total) }
    const GAP = 190
    const ringCounts = new Map()
    const countRings = (list, depth, trail) => {
      for (const agent of list) {
        if (trail.includes(agent.name)) continue
        ringCounts.set(depth, (ringCounts.get(depth) ?? 0) + 1)
        countRings(kidsOf(agent), depth + 1, [...trail, agent.name])
      }
    }
    const top = tops
    // One agent at the top sits in the middle; otherwise you do, with your direct reports around you.
    const centre = top.length === 1 ? { agent: top[0], x: 0, y: 0 } : { you: true, x: 0, y: 0 }
    if (centre.agent) countRings(kidsOf(top[0]), 1, [top[0].name])
    else countRings(top, 1, [])
    const ringRadii = new Map([[0, 0]])
    for (let d = 1, maxD = Math.max(1, ...ringCounts.keys()); d <= maxD; d++) {
      const prev = ringRadii.get(d - 1) ?? 0
      const need = (ringCounts.get(d) ?? 0) * 165 / (2 * Math.PI)
      ringRadii.set(d, Math.max(prev + GAP, Math.round(need)))
    }
    const nodes = [], links = []
    let deepest = 0
    // Each agent gets a slice of the circle as wide as the team under it, one ring further out than its boss.
    const place = (list, from, to, depth, parent, trail) => {
      const total = list.reduce((sum, agent) => sum + leaves(agent), 0)
      const r = ringRadii.get(depth) ?? (GAP * depth)
      let at = from
      for (const agent of list) {
        if (trail.includes(agent.name)) continue
        const span = (to - from) * leaves(agent) / total
        const angle = at + span / 2
        const node = { agent, x: Math.cos(angle) * r, y: Math.sin(angle) * r, ring: depth }
        nodes.push(node); deepest = Math.max(deepest, depth)
        if (parent) links.push({ from: parent, to: node })
        place(kidsOf(agent), at, at + span, depth + 1, node, [...trail, agent.name])
        at += span
      }
    }
    if (centre.agent) { nodes.push({ ...centre, ring: 0 }); place(kidsOf(top[0]), -Math.PI / 2, Math.PI * 1.5, 1, centre, [top[0].name]) }
    else place(top, -Math.PI / 2, Math.PI * 1.5, 1, centre, [])
    const spots = [centre, ...nodes], xs = spots.map(spot => spot.x), ys = spots.map(spot => spot.y)
    return {
      nodes, links, centre, deepest, ringRadii, maxRadius: ringRadii.get(Math.max(1, deepest)),
      bounds: { left: Math.min(...xs), right: Math.max(...xs), upper: Math.min(...ys), lower: Math.max(...ys) },
      tops: new Set(tops.map(agent => agent.index)), folded: new Set(agents.filter(isFolded).map(agent => agent.index)),
      foldable: agents.filter(agent => under(agent.name).length > 0 && !tops.includes(agent)),
      inside: agents.map(agent => under(agent.name).length ? inside(agent).map(kid => kid.index) : []),
    }
  }

  function LiveTab({ state, go, mini }) {
    state = hiveState(state)
    const agents = state.agents
    // Everything the running agents report, as it happens, in one stream.
    const runningNow = runningOf(state.workers)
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
    const written = writtenBy(state.workers)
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
    useEffect(() => { const el = listBox.current; if (el) el.scrollTop = el.scrollHeight }, [visibleActivityCount(feed)])
    const runOf = id => workerById(state.workers).get(id)
    const span = from => { const total = Math.max(0, Math.round((Date.parse(state.now) - Date.parse(from)) / 1000)); return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}` }
    const count = tokens => !tokens ? '' : tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k tok` : `${tokens} tok`
    const recent = lastEnded(state.workers)
    // Where everyone sits is worked out again only when the shape of the team or a fold changes, not at every look.
    const shape = JSON.stringify([agents.map(({ name, reportsTo }) => [name, reportsTo]), folds])
    const layout = useMemo(() => mapLayout(agents.map(({ name, reportsTo }, index) => ({ name, reportsTo, index })), folds), [shape])
    const { links, centre, deepest, ringRadii, maxRadius, bounds, foldable } = layout
    const nodes = layout.nodes.map(node => ({ ...node, agent: agents[node.agent.index] }))
    const stuckNames = stuckAgents(state.tasks), holdNames = holdAgents(state.tasks)
    const stateOf = agent => agent.paused ? 'paused' : agent.running.length ? 'running' : stuckNames.has(agent.name) ? 'stuck' : holdNames.has(agent.name) ? 'hold' : !agent.cli ? 'off' : 'idle'
    const busy = agents.filter(agent => agent.running.length)
    const others = runningNow.filter(worker => !worker.member)
    const reach = maxRadius + 160
    const left = bounds.left - 150, right = bounds.right + 150, upper = bounds.upper - (mini ? 90 : 130), lower = bounds.lower + 148
    // Never zoom in so far that a team of two fills the screen.
    const wide = Math.max(right - left, mini ? 520 : 640), tall = Math.max(lower - upper, mini ? 360 : 460)
    // what is shown of it: the whole map at zoom 1, less of it when zoomed in, moved by dragging
    const zoom = mini ? 1 : view.zoom, across = wide / zoom, down = tall / zoom
    const frame = `${(left + right) / 2 + (mini ? 0 : view.x) - across / 2} ${(upper + lower) / 2 + (mini ? 0 : view.y) - down / 2} ${across} ${down}`
    // Improved only: after every draw, and whenever the map changes size, the map is put in order before the screen shows
    // it: the words at one calm size and never touching, the fold marks and the unseen press areas (see mapTidy). It
    // measures the drawing; it never changes where anything sits.
    const tidied = useRef(false)
    mapDrawn(() => {
      const box = svgBox.current
      if (!improved()) { if (tidied.current) { tidied.current = false; mapUntidy(box) } return }
      tidied.current = mapTidy(box) || tidied.current
    })
    mapDrawn(() => {
      const box = svgBox.current
      if (!improved() || !box?.getBoundingClientRect || typeof ResizeObserver === 'undefined') return undefined
      const watcher = new ResizeObserver(() => mapTidy(box))
      watcher.observe(box)
      return () => watcher.disconnect()
    }, [improved(), agents.length > 0])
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
    const setAll = folded => setFolds(Object.fromEntries(foldable.map(agent => [agent.name, folded])))
    const clip = (text, max) => { const flat = String(text ?? '').replace(/\s+/g, ' ').trim(); return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat }
    // What an agent runs on, in a few words: its model when one is set, otherwise the default of its tool.
    const modelOf = agent => {
      if (!agent.cli) return 'no model set'
      const label = value => { const parts = String(state.dsh?.models?.find(entry => entry.value === value)?.label ?? String(value).split(':').pop()).split(' · '); return parts.every(part => part === parts[0]) ? parts[0] : parts.join(' · ') }
      if (agent.model) return agent.cli === 'dsh' ? label(agent.model) : `${agent.model} · ${agent.cli}`
      return agent.cli === 'dsh' ? (state.dsh?.fallback ? label(state.dsh.fallback) : 'DSH default') : `${agent.cli} default`
    }
    if (!agents.length) return h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, `No agents yet. Add some on the ${screenName('org')} page, or ask the Queen to make a collective, and they show here.`))
    return h('div', { className: `crew-live${busy.length ? ' busy' : ''}` },
      mini ? null : h('div', { className: 'crew-live-head' }, `The ${state.companies?.find(entry => entry.id === state.company)?.name ?? ''} Collective`.replace(/\s+/g, ' '), h('small', null, `${agents.length} linked · ${busy.length + others.length} active`),
        runningNow.some(worker => worker.usage) ? h('b', { className: 'crew-pace', title: 'Tokens written per second by all working agents together, averaged over the last twenty seconds. Only agents that run through an API report their counts while they work; agents on a command-line tool (CLI) are not counted, so this is a lower bound.' }, `${speed.toLocaleString()} tok/s`, h('small', { style: { fontWeight: 'normal', opacity: 0.7 } }, ' (api measured only, not cli)')) : null),
      h('svg', { ref: svgBox, viewBox: frame, role: 'img', 'aria-label': `${busy.length} of ${agents.length} agents working`, 'data-held': mini ? undefined : 'true', onPointerDown: grab, onPointerMove: pull, onPointerUp: drop, onPointerLeave: drop },
        h('defs', null, h('pattern', { id: 'crew-grid', width: 40, height: 40, patternUnits: 'userSpaceOnUse' }, h('path', { className: 'grid', d: 'M40 0H0V40' }))),
        h('rect', { x: -reach * 3, y: -reach * 3, width: reach * 6, height: reach * 6, fill: 'url(#crew-grid)' }),
        Array.from({ length: Math.max(1, deepest) }, (_, index) => h('circle', { key: index, className: 'ring', r: ringRadii.get(index + 1) })),
        h('circle', { className: 'ticks spin', r: maxRadius + 118 }),
        links.map(({ from, to }) => h('line', { key: to.agent.name, className: `link${agents[to.agent.index].running.length ? ' on' : ''}`, x1: from.x, y1: from.y, x2: to.x, y2: to.y })),
        centre.you ? h('g', { key: 'you', className: improved() ? 'you' : undefined }, h('rect', { className: 'disc', x: -30, y: -30, width: 60, height: 60 }), h('text', { className: improved() ? 'name' : undefined, y: improved() ? 14 : 5 }, 'You'), h('text', { className: 'sub', y: improved() ? 29 : 50 }, busy.length ? `${busy.length} of ${agents.length} working` : 'all quiet')) : null,
        // New layout: working agents are drawn last, so their name and model lie over a neighbour's square, not under it
        (improved() ? [...nodes].sort((left, right) => Number(left.agent.running.length > 0) - Number(right.agent.running.length > 0)) : nodes).map(({ agent, x, y }) => {
          const run = agent.running[0]
          const seat = agents.indexOf(agent), folded = layout.folded.has(seat), within = layout.inside[seat].map(index => agents[index])
          const atWork = folded ? within.filter(one => one.running.length).length : 0, stuckIn = folded ? within.filter(one => stateOf(one) === 'stuck').length : 0
          // What the Layout choice changes on the map: the mark inside each square, a class on the name, and the lines under the
          // name in the order they matter (what it is doing, who is inside, the run's numbers, what it runs on), one under the
          // other with no gap. Where the squares sit, and folding, zooming and dragging, are the same.
          const next = improved(), mark = next ? stateOf(agent) : '', pausedIn = next && folded ? within.filter(one => one.paused).length : 0
          const quiet = !run && !agent.paused && stateOf(agent) !== 'stuck' && stateOf(agent) !== 'hold' && agent.cli && !agent.openTasks && agents.length > 8 // nothing to say on the line under the name
          const switching = pendingSwitchWords(agent)
          const rows = next ? ['model', quiet ? '' : 'doing', folded && (atWork || stuckIn || pausedIn) ? 'within' : '', run && runOf(run.id) ? 'stat' : '', switching ? 'switch' : ''].filter(Boolean) : [] // what it runs on comes right under the name (the owner's word, 2026-12-08)
          const at = next ? { name: 14, ...Object.fromEntries(rows.map((row, index) => [row, 30 + index * 15])) } : { name: 68, model: 86, doing: 104, stat: 122, within: 122 }
          const nameText = h('text', { className: next ? 'name' : undefined, y: at.name }, clip(agent.name, 20))
          const withinText = folded && (atWork || stuckIn || pausedIn) ? h('text', { className: 'within', y: at.within }, [atWork ? `${atWork} working inside` : '', stuckIn ? `${stuckIn} stuck inside` : '', pausedIn ? `${pausedIn} paused inside` : ''].filter(Boolean).join(' · ')) : null
          const modelText = h('text', { className: 'model', y: at.model }, clip(modelOf(agent), 26))
          const statText = run && runOf(run.id) ? h('text', { className: 'stat', y: at.stat }, [span(runOf(run.id).startedAt), count(runOf(run.id).tokens), runOf(run.id).costUsd ? money(runOf(run.id).costUsd) : '', run.taskId].filter(Boolean).join(' · ')) : null
          // only the New layout has room for this line, and leaves it out where it would touch another; the hover text always has it
          const switchText = next && switching ? h('text', { className: 'stat switch', y: at.switch }, switching) : null
          const doingText = run ? h('text', { className: 'doing', y: at.doing }, clip(visibleLastLine(run) || (run.taskId ? `on ${run.taskId}` : 'starting'), 30))
            : h('text', { className: 'sub', y: at.doing }, agent.paused ? 'paused' : stateOf(agent) === 'stuck' ? 'stuck: needs a look' : stateOf(agent) === 'hold' ? 'on hold: waiting' : !agent.cli ? 'not linked' : agent.openTasks ? `${agent.openTasks} open` : agents.length > 8 ? '' : clip(agent.role, 24) || 'dormant')
          return h('g', { key: agent.name, className: 'agent', 'data-s': stateOf(agent), 'data-in': stuckIn ? 'stuck' : atWork ? 'running' : undefined, 'aria-label': switching ? `${agent.name} · ${switching}` : undefined, transform: `translate(${x} ${y})`, onClick: pressed(() => go({ tab: 'org', agent: agent.name })) },
            h('title', null, [agent.name, agent.role, agent.cli ? `runs on ${modelOf(agent)}` : 'nothing under Runs on, so it will not start by itself', switching, escalationMoveWords(agent)].filter(Boolean).join(' · ')),
            // Improved: an unseen press area, which the map's styles make thumb-sized on a small drawing
            next ? h('path', { className: 'hit', d: 'M-24-26h52v52h-52z' }) : null,
            h('rect', { className: 'halo', x: -46, y: -46, width: 92, height: 92 }),
            h('rect', { className: 'arc spin', x: -34, y: -34, width: 68, height: 68 }),
            h('rect', { className: 'arc b spin', x: -40, y: -40, width: 80, height: 80, strokeDasharray: '20 12' }),
            h('rect', { className: 'disc', x: -26, y: -26, width: 52, height: 52 }),
            // Improved: each state has its own mark inside the square, so it is told apart without colour: working is a
            // larger lit square, paused is two bars, stuck is a cross, not linked is a slash. Today keeps the one small square.
            mark === 'paused' ? h('g', { className: 'mark bars' }, h('rect', { x: -8, y: -10, width: 5, height: 20 }), h('rect', { x: 3, y: -10, width: 5, height: 20 }))
              : mark === 'stuck' ? h('path', { className: 'mark', d: 'M-9-9L9 9M9-9L-9 9' })
              : mark === 'off' ? h('path', { className: 'mark', d: 'M-10 10L10-10' })
              : mark === 'running' ? h('rect', { className: 'core', x: -8, y: -8, width: 16, height: 16 })
              : h('rect', { className: 'core', x: -6, y: -6, width: 12, height: 12 }),
            run && runOf(run.id)?.lastAt ? h('rect', { key: runOf(run.id).lastAt, className: 'ping', x: -30, y: -30, width: 60, height: 60 }) : null,
            h('text', { className: 'sub', y: next ? -7 : -52 }, `${seat + 1} of ${agents.length}`),
            next ? null : nameText,
            // a lead with people under it: a mark to fold its branch away or open it, with how many are inside
            within.length && !mini && !layout.tops.has(seat) ? h('g', { className: 'fold', role: 'button', tabIndex: 0, 'aria-label': folded ? `Open ${agent.name}'s branch: ${within.length} inside` : `Fold ${agent.name}'s branch away`,
              onClick: pressed(event => { event.stopPropagation(); setFolds(now => ({ ...now, [agent.name]: !folded })) }),
              onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setFolds(now => ({ ...now, [agent.name]: !folded })) } } },
              next ? h('path', { className: 'hit', d: 'M22-48h22v22h-22z' }) : null, next ? h('rect', { x: 22, y: -46, width: folded ? 22 + 8 * String(within.length).length : 20, height: 20 }) : h('rect', { x: 22, y: -48, width: folded ? 46 : 22, height: 22 }),
              next ? h('text', { x: folded ? 33 + 4 * String(within.length).length : 32, y: -31.5 }, folded ? `+${within.length}` : '−') : h('text', { x: folded ? 45 : 33, y: -32 }, folded ? `+${within.length}` : '−')) : within.length && folded ? h('text', { className: next ? 'sub more' : 'sub', x: next ? 0 : 40, y: next ? 4 : -32 }, `+${within.length}`) : null,
            next ? null : withinText, next ? null : modelText, next ? null : statText, next ? null : doingText,
            // Improved: the words under the square are one group, so the map's styles can draw them at one size on the screen
            next ? h('g', { className: 'words' }, nameText, doingText, withinText, statText, modelText, switchText) : null)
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
            h('time', null, when(worker.endedAt)), h('b', null, worker.member || worker.name), h('span', null, `${STATUS[worker.status] ?? worker.status}${worker.taskId ? ` ${worker.taskId}` : ''}${visibleLastLine(worker) ? ` — ${clip(visibleLastLine(worker), 80)}` : ''}`))),
          h(ActivityEvents, { events: feed, feed: true, go, runOf }))))
  }

  function RunsTab({ state, nav, go, ctx }) {
    const sent = state.workers ?? []
    state = hiveState(state)
    const [runningOnly, setRunningOnly] = useState(false)
    const titleOf = id => { if (id === 'board') return 'Task board'; try { return ctx.get('sessions')?.list.getSnapshot().byId?.[id]?.title || id } catch { return id } }
    const open = id => { try { if (id !== 'board') ctx.get('uiWorkspace')?.openSession(id) } catch { /* the session is no longer listed */ } }
    const runs = runsView(state.workers)[runningOnly ? 'running' : 'all']
    const shown = { ...state, workers: runs.workers }
    const leads = runs.leads.map(root => state.sessions.find(session => session.id === root) ?? { id: root, status: root === 'board' ? 'idle' : 'closed' })
    const board = { ...shown, workers: runs.board }
    // The state lists only the newest ended runs, so an older one reached from a task still opens: Detail asks for it by
    // its id. A run the state does list but this page leaves out stays closed.
    const current = nav.run && (state.workers.some(worker => worker.id === nav.run) || !sent.some(worker => worker.id === nav.run)) ? nav.run : undefined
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
    state = hiveState(state)
    usePrefs()
    // the getting-started card: there from the first look while no models are listed, and it stays until it is closed
    const [setup, setSetup] = useState(() => !(state.modelBook?.models?.length) && prefs.hints?.setup !== false)
    const [error, run] = useAction()
    const box = inboxOf(state)
    const firm = state.companies.find(entry => entry.id === state.company)?.name ?? ''
    const hasTeam = state.agents.length > 0, hasWork = state.tasks.length > 0
    const lead = topAgent(state)
    const needs = box.needs
    const working = runningOf(state.workers)
    const finished = (tasksByStatus(state.tasks).get('done') ?? []).slice(0, 5)
    const held = heldTasks(state.tasks)
    const item = (key, row, ...buttons) => h('div', { key, className: 'crew-item' }, row, h('span', { className: 'crew-rowbtns' }, buttons))
    const step = (number, title, words, on, done, ...buttons) => h('div', { className: 'crew-step', 'data-on': on ? 'true' : undefined, 'data-done': done ? 'true' : undefined },
      h('i', null, done ? `Step ${number} · done` : `Step ${number}`), h('b', null, title), h('p', null, words), on ? h('div', { className: 'crew-inline' }, buttons) : null)
    // The two panels the Layout choice moves. Today: tools near the top, Needs you after the order box. Improved: Needs you
    // comes first while something waits for the owner (the order box right under it), and the tools panel goes to the end.
    const next = improved()
    const needsPanel = hasTeam ? h('div', { key: 'needs', className: 'crew-panel', 'data-k': needs ? 'alert' : undefined },
        h('h2', null, 'Needs you', h('span', { className: 'crew-count' }, needs || ''), needs ? h('button', { className: 'crew-link', onClick: () => go({ tab: 'inbox' }) }, 'open all') : null),
        needs || box.paused.length ? null : h('p', { className: 'crew-muted', style: { margin: 0 } }, 'Nothing needs you. The collective is in order.'),
        box.asks.map(approval => h(Ask, { key: approval.id, approval, go })),
        box.review.map(task => h(ReviewCard, { key: task.id, task, state, go, refresh })),
        box.blocked.map(task => h(ReviewCard, { key: task.id, task, state, go, refresh })),
        box.paused.map(agent => item(agent.name, h('span', { className: 'crew-node', style: { cursor: 'default' } }, h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'stopped' }), h('span', { className: 'crew-name' }, agent.name), h('span', { className: 'crew-role' }, agent.pausedWhy === 'budget' ? `paused: reached its ${money(agent.budgetUsd)} budget` : 'paused by you'))),
          h('button', { key: 'go', className: 'crew-btn', onClick: () => run(api(`agents/${encodeURIComponent(agent.name)}`, 'PATCH', { paused: false })).then(refresh) }, 'Resume')))) : null
    const toolsPanel = prefs.mode !== '' && !setup ? h('div', { className: 'crew-panel' },
        h('button', { className: 'crew-btn', onClick: () => setSetup(true) }, 'Set up or check my tools'),
        h('p', { className: 'crew-sub', style: { margin: '8px 0 0' } }, 'Choose the tools and models you want to use, or check them again. Nothing starts until you give an agent a task.')) : null
    return h('div', { className: 'crew-home' },
      h(QueenMorning, { queen: state.queen, refresh, go, change, company: state.company }),
      h('div', { className: 'crew-home-col' },
        next && needs ? needsPanel : null,
        h('h2', { className: 'crew-hello' }, hasTeam ? `What should ${firm || 'the collective'} do?` : 'Welcome to the Collective',
          h('small', null, hasTeam ? `Say it or type it. ${lead ? `It goes to ${lead.name}, who hands the work down the team.` : ''}` : 'A team of AI agents that works for you. You give the orders; they split the work between them and report back.')),
        prefs.mode === '' ? h('div', { className: 'crew-panel' }, h('h2', null, 'First, how much do you want to see?'),
          h('div', { className: 'crew-inline' },
            h('button', { className: 'crew-btn crew-big', 'aria-pressed': true, onClick: () => setPrefs({ mode: 'simple' }) }, 'Keep it simple'),
            h('button', { className: 'crew-btn crew-big', onClick: () => setPrefs({ mode: 'full' }) }, 'Show me everything'),
            h('span', { className: 'crew-sub' }, 'You can change this any time under Settings.'))) : null,
        prefs.mode !== '' && setup ? h(SetupCard, { state, refresh, go, close: () => setSetup(false) }) : null,
        next ? null : toolsPanel,
        hasTeam ? h(Briefing, { state, go }) : null,
        hasTeam ? h('div', { className: 'crew-panel' }, h(CommandBar, { state, actions, big: true, focusRef, micRef }), h(HandsFree, { state, actions })) : null,
        h(QueenBox, { state }),
        !hasTeam || !hasWork ? h('div', { className: 'crew-steps' },
          step(1, 'Make a team', 'Describe the team you want and the Queen helps you set it up. Or add agents one at a time.', !hasTeam, hasTeam,
            h('button', { key: 'b', className: 'crew-btn', 'aria-pressed': true, onClick: () => go({ tab: 'builder' }) }, 'Build a collective'),
            h('button', { key: 'a', className: 'crew-btn', onClick: () => go({ tab: 'org', agent: '+' }) }, 'Add one agent')),
          step(2, 'Give it a job', 'Say or type what you want in the big box on this screen and press Enter. The top agent splits the job and hands the parts out.', hasTeam && !hasWork, hasWork),
          step(3, 'Answer when it asks', 'Questions and finished work show up here under "Needs you". The rest of the time you can leave them to it.', false, false)) : null,
        error ? h('p', { className: 'crew-error' }, error) : null,
        next && needs ? null : needsPanel,
        hasTeam ? h('div', { className: 'crew-panel' },
          h('h2', null, 'Working now', h('span', { className: 'crew-count' }, working.length || ''), working.length > 1 ? h('button', { className: 'crew-link', onClick: () => run(actions.run({ kind: 'stopall' })) }, 'stop everything') : null),
          working.length ? null : h('p', { className: 'crew-muted', style: { margin: 0 } }, 'All quiet. Nobody is working right now.'),
          working.map(worker => item(worker.id,
            h('button', { className: 'crew-node', onClick: () => worker.taskId ? go({ tab: 'tasks', task: worker.taskId }) : go({ tab: 'runs', run: worker.id }) },
              h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'running' }), h('span', { className: 'crew-name' }, worker.member || worker.name), h('span', { className: 'crew-role' }, worker.taskId ?? worker.role ?? ''), h('span', { className: 'crew-meta' }, ago(worker.startedAt, state.now))),
              visibleLastLine(worker) ? h('span', { className: 'crew-doing' }, visibleLastLine(worker)) : null,
              pulseOf(worker, state.now)),
            h('button', { key: 'stop', className: 'crew-btn crew-danger', onClick: () => run(api(`workers/${worker.id}/stop`, 'POST')) }, 'Stop')))) : null,
        held.length ? h('div', { className: 'crew-panel' },
          h('h2', null, 'Waiting or on hold', h('span', { className: 'crew-chip', 'data-s': 'hold', style: { marginLeft: 8 } }, held.length), h('button', { className: 'crew-link', onClick: () => go({ tab: 'tasks', task: undefined, held: true }) }, 'show all')),
          held.slice(0, 5).map(task => h(TaskRow, { key: task.id, task, go }))) : null,
        finished.length ? h('div', { className: 'crew-panel' }, h('h2', null, 'Just finished'), finished.map(task => h(TaskRow, { key: task.id, task, go }))) : null,
        next ? toolsPanel : null),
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

  // ---- Layout: Improved, the movement. Small pieces laid over the finished page after each draw (their styles are in
  // the marked block, under "round two's movement"). With Layout on Today none of this does anything at all: every
  // entry point returns on its first line, so Today's page gets no mark, no attribute and no extra element.
  // The page is already right before any of this runs: the numbers, the words and the 'new' mark never wait for movement.
  const reducedMotion = () => { try { return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) } catch { return false } }
  /** Movement only with Layout on Improved, the owner's Movement switch on, the page frame not saying still, and the computer not asking for less. */
  const moveOn = crew => improved() && prefs.motion !== false && crew?.getAttribute?.('data-still') !== 'true' && !reducedMotion()
  const MOVE_MS = { count: 300, flash: 960, scan: 400, trace: 480, spark: 480, ring: 400, land: 320, fresh: 5 * 60 * 1000 }
  const NUMBER = /^(\D*)(\d+(?:\.\d+)?)(\D*)$/
  /** What a changing number shows part of the way (k from 0 to 1) from one text to the next: "03" to "07", "$1.20" to "$2.00".
      Anything it cannot count, or that would be drawn wider than the new text, is shown as the new text at once. */
  const countText = (from, to, k) => {
    const a = NUMBER.exec(String(from)), b = NUMBER.exec(String(to))
    if (!a || !b || !(k < 1) || a[1] !== b[1] || a[3] !== b[3] || a[2] === b[2] || String(from).length > String(to).length) return String(to)
    const [whole, part = ''] = b[2].split('.')
    const width = /^0\d/.test(a[2]) || /^0\d/.test(b[2]) ? Math.max(whole.length, a[2].split('.')[0].length) : 0
    const value = Number(a[2]) + (Number(b[2]) - Number(a[2])) * (1 - (1 - Math.max(0, k)) ** 3)
    const [units, rest] = value.toFixed(part.length).split('.')
    return `${b[1]}${units.padStart(width, '0')}${rest ? `.${rest}` : ''}${b[3]}`
  }
  const counting = new WeakMap()
  /** Runs a number from its old text to the new one in 300 ms. The element itself always holds the new text; the running
      one is the data-count attribute, drawn over it by the styles. With movement off there is no attribute at all. */
  const countTo = (el, from, to, crew, tools = {}) => {
    if (!improved()) return false
    const frame = tools.frame ?? (step => window.requestAnimationFrame(step)), clockNow = tools.now ?? (() => performance.now()), wait = tools.wait ?? ((fn, time) => setTimeout(fn, time))
    const turn = (counting.get(el) ?? 0) + 1
    counting.set(el, turn)
    if (!moveOn(crew) || countText(from, to, 0) === String(to)) { el.removeAttribute('data-count'); return false }
    const began = clockNow()
    const step = () => {
      if (counting.get(el) !== turn) return
      const k = (clockNow() - began) / MOVE_MS.count
      if (!(k < 1) || !moveOn(crew)) { el.removeAttribute('data-count'); return }
      el.setAttribute('data-count', countText(from, to, k)); frame(step)
    }
    el.setAttribute('data-count', countText(from, to, 0)); frame(step)
    // a page in the background draws no frames: the true number is never left covered for longer than the count takes
    wait(() => { if (counting.get(el) === turn) { counting.set(el, turn + 1); el.removeAttribute('data-count') } }, MOVE_MS.count + 100)
    return true
  }
  /** One short-lived piece of movement inside a host; it takes itself off the page again. Adds nothing when movement is off. */
  const moveTemp = (crew, host, name, ms, { kind, parts = 0, svg, wait = (fn, time) => setTimeout(fn, time) } = {}) => {
    if (!improved() || !host || !moveOn(crew)) return null
    const doc = host.ownerDocument
    const make = tag => svg ? doc.createElementNS('http://www.w3.org/2000/svg', tag) : doc.createElement(tag)
    const piece = make(svg ? 'rect' : 'i')
    piece.setAttribute('class', `${name} crew-move`); piece.setAttribute('aria-hidden', 'true')
    if (kind) piece.setAttribute('data-k', kind)
    for (let index = 0; index < parts; index++) piece.appendChild(make(name === 'crew-trace' ? 'b' : 'i'))
    host.appendChild(piece)
    wait(() => piece.remove(), ms)
    return piece
  }
  /** The light that runs along a map line when work is handed down: from the lead's end of the line to the agent's. */
  const sparkOn = (crew, line, tools) => {
    const piece = moveTemp(crew, line?.parentNode, 'crew-spark', MOVE_MS.spark, { svg: true, ...tools })
    if (!piece) return null
    for (const [key, value] of [['x', -7], ['y', -7], ['width', 14], ['height', 14]]) piece.setAttribute(key, value)
    for (const [key, from] of [['--x0', 'x1'], ['--y0', 'y1'], ['--x1', 'x2'], ['--y1', 'y2']]) piece.style.setProperty(key, `${Number(line.getAttribute(from)) || 0}px`)
    return piece
  }
  /** The ring that opens once from an agent's square on the map: it started ('' , after the light has landed), finished ('good') or got stuck ('bad'). */
  const ringOn = (crew, agent, kind, after, tools) => {
    const piece = moveTemp(crew, agent, 'crew-ring', MOVE_MS.ring + after, { svg: true, kind, ...tools })
    if (!piece) return null
    for (const [key, value] of [['x', -26], ['y', -26], ['width', 52], ['height', 52]]) piece.setAttribute(key, value)
    if (after) piece.style.setProperty('--move-wait', `${after}ms`)
    return piece
  }
  /** Takes every moving piece off the page at once; the true numbers show. The 'new' marks stay: they are words, not movement. */
  const moveStop = crew => {
    if (!crew?.querySelectorAll) return
    for (const piece of crew.querySelectorAll('.crew-move')) piece.remove()
    for (const el of crew.querySelectorAll('[data-count]')) { counting.set(el, (counting.get(el) ?? 0) + 1); el.removeAttribute('data-count') }
  }
  const moveMemo = new WeakMap()
  /** Layout went back to Today: everything this part ever put on the page is taken off again, the 'new' marks too. */
  const moveClear = crew => {
    if (!crew?.querySelectorAll) return
    moveStop(crew)
    for (const mark of crew.querySelectorAll('.crew-new')) mark.remove()
    moveMemo.delete(crew)
  }
  const numberIn = words => Number(NUMBER.exec(String(words ?? ''))?.[2] ?? 0)
  // what can arrive on a screen while you look at it: questions, finished and stuck work under Needs you, agents that
  // start working, tasks that were just finished or accepted
  const ARRIVES = {
    home: '.crew-home-col > .crew-panel > .crew-card, .crew-home-col > .crew-panel > .crew-item, .crew-home-col > .crew-panel > .crew-node',
    inbox: '.crew-inbox > div > .crew-card, .crew-inbox > div > .crew-node',
  }
  /** Tells one arrived thing from another by what it says, not by its element, so a panel that is drawn afresh is not taken for news. */
  const arrivalKey = el => {
    const words = query => el.querySelector(query)?.textContent ?? ''
    return el.getAttribute('aria-label') || [el.querySelector('h3')?.firstChild?.textContent ?? '', words('.crew-quote').slice(0, 120), words('.crew-name'), words('.crew-role')].join('|')
  }
  /** Called after every draw of the page. Compares it with the draw before and lays the movement over what is different.
      `screen` names the collective and the screen, so a change of screen is never taken for something that arrived.
      `facts.stuck` holds the numbers of the tasks that are stuck, so a stuck card can say so in its mark. */
  const moveAfterDraw = (crew, screen, facts = {}, tools = {}) => {
    if (!improved() || !crew?.querySelectorAll) return
    const memo = moveMemo.get(crew) ?? { screen: '', numbers: new WeakMap(), links: new WeakMap(), agents: new WeakMap(), keys: new Set(), fresh: new Map(), needs: undefined }
    moveMemo.set(crew, memo)
    // every map on the page is put in order first (the small one on Home too), whether or not movement is on
    for (const map of crew.querySelectorAll('.crew-live svg')) mapTidy(map)
    const on = moveOn(crew), tech = crew.getAttribute('data-deco') === 'tech'
    const same = Boolean(screen) && memo.screen === screen, cameFrom = memo.screen
    memo.screen = screen
    if (!on) moveStop(crew)
    // numbers count to their new value
    for (const el of crew.querySelectorAll('.crew-stat b, .crew-panel > h2 .crew-count, .crew-group .crew-count')) {
      const now = el.textContent, before = memo.numbers.get(el)
      memo.numbers.set(el, now)
      if (before !== undefined && before !== now) countTo(el, before, now, crew, tools)
    }
    // Needs you went up: three flashes on the number at the top and on the mark beside the screen's name
    const alert = crew.querySelector(".crew-stat[data-alert='true']")
    const needs = alert ? numberIn(alert.querySelector('b')?.textContent) : 0
    if (memo.needs !== undefined && needs > memo.needs) for (const host of [alert, crew.querySelector(".crew-nav em[data-k='alert']")]) if (host && !host.querySelector('.crew-flash')) moveTemp(crew, host, 'crew-flash', MOVE_MS.flash, tools)
    memo.needs = screen ? needs : undefined
    // something arrived on the screen you are looking at: it keeps a 'new' mark for a few minutes, and a line or a wash passes over it once
    const tab = String(screen).split('/').pop(), at = (tools.clock ?? Date.now)()
    if (!same) { for (const mark of crew.querySelectorAll('.crew-new')) mark.remove(); memo.fresh.clear() }
    const here = new Map()
    for (const el of ARRIVES[tab] ? crew.querySelectorAll(ARRIVES[tab]) : []) { const key = arrivalKey(el); if (key && !here.has(key)) here.set(key, el) }
    for (const [key, el] of here) {
      if (!same || memo.keys.has(key)) continue
      const card = /(^| )crew-card( |$)/.test(el.getAttribute('class') ?? ''), dot = el.querySelector('.crew-dot')?.getAttribute('data-s')
      const stuck = card && Boolean(facts.stuck?.has?.(String(el.getAttribute('aria-label') ?? '').split(' ')[0]))
      const kind = stuck || dot === 'failed' || dot === 'lost' ? 'bad' : card || dot === 'stopped' ? 'warn' : dot === 'done' ? 'good' : ''
      memo.fresh.set(key, { at, kind, words: stuck ? 'new · stuck' : 'new' })
      moveTemp(crew, el, 'crew-scan', MOVE_MS.scan, { kind, parts: 1, ...tools })
    }
    memo.keys = new Set(here.keys())
    for (const [key, { at: since, kind, words }] of memo.fresh) {
      const el = here.get(key), mark = el?.querySelector('.crew-new')
      if (!el || at - since > MOVE_MS.fresh) { mark?.remove(); memo.fresh.delete(key); continue }
      if (mark) continue
      const made = el.ownerDocument.createElement('span')
      made.setAttribute('class', 'crew-new'); if (kind) made.setAttribute('data-k', kind)
      made.textContent = words
      const slot = el.querySelector('h3, .crew-rc-head, .crew-line') ?? el, meta = slot.querySelector('.crew-meta')
      if (meta && meta.parentNode === slot) slot.insertBefore(made, meta); else slot.appendChild(made)
      // the page is only drawn again when something changes, so the mark also takes itself off when its time is up
      ;(tools.wait ?? ((fn, time) => setTimeout(fn, time)))(() => { made.remove(); if (memo.fresh.get(key)?.at === since) memo.fresh.delete(key) }, MOVE_MS.fresh - (at - since))
    }
    // another screen, in a machine look: the outlines of its panels draw themselves, 20 ms apart, ten at most. Not when the page first opens.
    if (!same && cameFrom && screen && tech) [...crew.querySelectorAll('.crew-view .crew-panel, .crew-view .crew-card, .crew-view > .crew-live')].slice(0, 10).forEach((el, index) => moveTemp(crew, el, 'crew-trace', MOVE_MS.trace + index * 20, { parts: 4, ...tools })?.style.setProperty('--move-at', index))
    // the map: a line whose agent has just started working carries one light down to it ...
    for (const line of crew.querySelectorAll('.crew-live .link')) {
      const lit = / on( |$)/.test(` ${line.getAttribute('class') ?? ''}`), before = memo.links.get(line)
      memo.links.set(line, lit)
      if (before === false && lit) sparkOn(crew, line, tools)
    }
    // ... and a ring opens once from the square of an agent that started, finished or got stuck. A folded lead shows it
    // for the agents inside it. An agent that only just came into view (a branch was opened) is not news.
    for (const agent of crew.querySelectorAll('.crew-live .agent')) {
      const now = { own: agent.getAttribute('data-s') ?? '', inside: agent.getAttribute('data-in') ?? '' }, before = memo.agents.get(agent)
      memo.agents.set(agent, now)
      if (!before) continue
      const kind = now.own !== before.own ? (now.own === 'stuck' ? 'bad' : now.own === 'running' ? '' : before.own === 'running' && now.own === 'idle' ? 'good' : undefined)
        : now.inside !== before.inside ? (now.inside === 'stuck' ? 'bad' : now.inside === 'running' ? '' : before.inside === 'running' ? 'good' : undefined) : undefined
      if (kind !== undefined) ringOn(crew, agent, kind, kind === '' && now.own === 'running' ? MOVE_MS.land : 0, tools)
    }
  }
  // the page calls moveAfterDraw after each draw and before it is shown, so nothing is seen jumping back
  const afterDraw = React.useLayoutEffect ?? useEffect
  // handed out for the tests as apply.movement, further down
  const movement = { moveOn, countText, countTo, moveTemp, sparkOn, ringOn, moveStop, moveClear, moveAfterDraw, MOVE_MS }

  /** How long to wait before the next try once the link to the server has dropped: 1s, 2s, 4s, 8s, then 15s at most. `attempt` counts the tries that already failed, from 0. */
  const reconnectDelay = attempt => Math.min(15000, 1000 * 2 ** Math.min(4, Math.max(0, Math.floor(Number(attempt) || 0))))

  function Page({ ctx }) {
    usePrefs()
    const [state, setState] = useState(undefined)
    const [error, setError] = useState('')
    const [update, setUpdate] = useState(() => (pageFirst ? { first: pageFirst } : {})) // the version this page started with outlives a redraw
    const [nav, setNav] = useState({ tab: undefined })
    const [bump, setBump] = useState(0)
    const [pop, setPop] = useState('')
    const [reconnecting, setReconnecting] = useState(false)
    const link = useRef({ tag: '', skipped: 0 }) // the last state received: kept across a refresh, new for another collective
    const root = useRef(null), focusRef = useRef(null), micRef = useRef(null), seen = useRef(null), live = useRef({}), toSearch = useRef(false)
    useEffect(() => {
      let alive = true, timer, asking = false
      const last = link.current
      const tick = async fresh => {
        let wait
        asking = true
        // nothing changed since last time: the server says so in a few bytes, and the page is left as it is
        try {
          const next = await api(last.tag && last.skipped < 20 ? `state?since=${last.tag}` : 'state')
          if (!alive) return
          if (next.same && last.drops) { // "unchanged" proves nothing after a drop: everything is asked for at once, one time
            last.tag = ''; last.skipped = 0
            if (!fresh) return tick(true)
            wait = reconnectDelay(last.drops++)
          } else if (next.same) { last.skipped++; setError('') }
          else { last.tag = next.tag ?? ''; last.skipped = 0; last.loaded = true; last.drops = 0; setReconnecting(false); if (next.company && next.company !== company) setCompany(next.company); voiceInfo = next.voice ?? { installed: false }; setUpdate(before => { const now = pageNotice(before, next.pageVersion); pageFirst ??= now.first; return now }); setState(before => keepSame(before, hiveState(next))); setError('') }
        } catch (cause) {
          if (!alive) return
          setError(String(cause.message || cause))
          // the link dropped after the page had loaded: say so, wait longer before each try, and ask for everything on the way back
          if (last.loaded) { last.tag = ''; last.skipped = 0; last.drops = (last.drops ?? 0) + 1; wait = reconnectDelay(last.drops - 1); setReconnecting(true) }
        }
        asking = false
        timer = setTimeout(() => tick(), wait ?? (document.hidden ? 6000 : 1500))
      }
      const online = () => { if (alive && last.drops && !asking) { clearTimeout(timer); tick() } } // the network is back: no need to sit out the wait
      const hears = typeof window !== 'undefined' && typeof window.addEventListener === 'function'
      if (hears) window.addEventListener('online', online)
      tick()
      return () => { alive = false; clearTimeout(timer); if (hears) window.removeEventListener?.('online', online) }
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
    const change = id => { link.current = { tag: '', skipped: 0 }; setCompany(id); setState(undefined); setNav({ tab: undefined }); setBump(value => value + 1) }
    const shown = SCREENS.filter(entry => !simple() || entry[3] || entry[0] === (nav.tab ?? 'home'))
    live.current = { shown, go, pop, setPop }
    const focusSearch = () => { const field = root.current?.querySelector('input[aria-label="Search past work"]'); field?.focus(); return Boolean(field) }
    useEffect(() => { if (toSearch.current) { toSearch.current = false; focusSearch() } }, [nav]) // "/" from another screen: the field is there once Tasks is drawn
    useEffect(() => {
      const onKey = event => {
        const page = root.current
        if (!page || !page.offsetParent || event.ctrlKey || event.metaKey || event.altKey) return
        const { shown, go, pop, setPop } = live.current
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? '') || event.target?.isContentEditable
        if (event.key === 'Escape') { if (typing) { if (page.contains(event.target)) event.target.blur() } else if (pop) setPop(''); return }
        if (typing) return
        if (event.key === '/') { event.preventDefault(); if (!focusSearch()) { toSearch.current = true; go({ tab: 'tasks' }) } }
        else if (event.key === '?') setPop(pop === 'help' ? '' : 'help')
        else if (event.key === 'n') go({ tab: 'tasks', task: undefined })
        else if (event.key === 'm') micRef.current?.toggle()
        else if (/^[1-9]$/.test(event.key) && shown[Number(event.key) - 1]) go({ tab: shown[Number(event.key) - 1][0] })
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [])
    // Layout on Improved only: movement is laid over the page after each draw. With Today this returns at once and nothing
    // is added. When the Layout is switched back to Today, the draw that follows takes off whatever was still there.
    afterDraw(() => {
      if (!improved()) return undefined
      const crew = root.current
      moveAfterDraw(crew, state ? `${state.company}/${nav.tab ?? 'home'}` : '', { stuck: stuckIds(state?.tasks) })
      return () => { if (!improved()) moveClear(crew) }
    })
    const frame = { ref: root, className: 'crew', 'data-look': lookOf(prefs.look)[0], 'data-layout': improved() ? 'next' : undefined, 'data-deco': lookOf(prefs.look)[3] ? 'tech' : undefined, 'data-still': prefs.motion === false ? 'true' : undefined, 'data-mode': simple() ? 'simple' : 'full' }
    if (!state) return h('div', frame, h('style', null, CSS), h('p', { className: error ? 'crew-error' : 'crew-empty', style: { padding: 24 } }, error || 'Linking to the collective…'))
    const refresh = () => setBump(value => value + 1)
    if (state.setupRequired === true || state.queen?.setupRequired === true) return h('div', frame, h('style', null, CSS), h(QueenSetup, { state, refresh }))
    const actions = { run: async meaning => {
      if (meaning.kind === 'nav') go(meaning.nav)
      else if (meaning.kind === 'task') {
        if (isQueenName(meaning.assignee)) { go({ tab: 'home' }); return true }
        const title = titleFrom(meaning.words); const made = await api('tasks', 'POST', { title, description: meaning.words.length > title.length ? meaning.words : '', assignee: meaning.assignee }); go({ tab: 'tasks', task: made.id })
      }
      else if (meaning.kind === 'accept') { await api(`tasks/${meaning.id}`, 'PATCH', { status: 'done' }); go({ tab: 'tasks', task: meaning.id }) }
      else if (meaning.kind === 'retry') { await tryAgain(meaning.id); go({ tab: 'tasks', task: meaning.id }) }
      else if (meaning.kind === 'stopall') return (await api('stop-everything', 'POST')).words
      else if (meaning.kind === 'resume') { const result = await api('resume', 'POST', meaning.yes === undefined ? undefined : { yes: meaning.yes }); return result.confirming === true ? result : result.words }
      else if (meaning.kind === 'company') change(meaning.id)
      else if (meaning.kind === 'mode') setPrefs({ mode: meaning.mode })
      else if (meaning.kind === 'help') setPop('help')
      else if (meaning.kind === 'search') go({ tab: 'tasks', find: meaning.query })
      return true
    } }
    const box = inboxOf(state)
    const needs = box.needs
    const tab = nav.tab ?? 'home'
    const running = runningOf(state.workers).length
    const tools = toolLine(state.workers)
    const limited = toolLimitWords(state.toolLimits)
    const unwell = healthWarning(state.workHealth)
    const busy = state.agents.filter(agent => agent.running.length).length
    const open = openCount(state.tasks)
    const badge = { inbox: needs, live: busy, runs: running, tasks: simple() ? open : 0 }
    const stat = (title, value, target, flags = {}) => h('button', { className: 'crew-stat', 'data-on': flags.on ? 'true' : undefined, 'data-alert': flags.alert ? 'true' : undefined, onClick: () => go({ tab: target }) }, h('small', null, title), h('b', null, value))
    return h('div', frame,
      h('style', null, CSS),
      h('div', { className: 'crew-top' },
        h('div', { className: 'crew-brand' },
          h('span', { className: 'crew-cube', 'data-busy': running ? 'true' : undefined, 'data-alert': improved() && needs ? 'true' : undefined, 'aria-hidden': true }, h('i', null, h('b'), h('b'), h('b'), h('b'), h('b'), h('b'))),
          h('h1', { className: 'crew-title' }, 'The Collective', h('small', null, busy ? `${busy} of ${state.agents.length} working` : running ? `${running} working` : state.agents.length ? `${state.agents.length} linked · all quiet` : 'no agents yet'))),
        reconnecting ? h('span', { className: 'crew-reconnect', role: 'status', title: 'The link to the collective dropped. Trying again by itself.' }, 'Reconnecting…') : null,
        tools ? h('span', { className: 'crew-tools', title: 'Working now, by tool' }, tools) : null,
        h(CompanyPicker, { state, change, go }),
        h('div', { className: 'crew-stats' },
          stat('Working', String(running).padStart(2, '0'), 'live', { on: running > 0 }),
          stat('Open tasks', String(open).padStart(2, '0'), 'tasks'),
          stat('Needs you', String(needs).padStart(2, '0'), 'inbox', { alert: needs > 0 }),
          stat('This month', money(state.spendUsd), simple() ? 'live' : 'org')),
        h('button', { className: 'crew-btn', 'aria-pressed': pop === 'help', title: 'What you can say, and the shortcuts', onClick: () => setPop(pop === 'help' ? '' : 'help') }, 'Help'),
        h('button', { className: 'crew-btn', 'aria-pressed': pop === 'health', 'aria-label': unwell ? `Health: ${unwell}` : undefined, title: unwell ? `Health: ${unwell}` : 'How the collective is doing', onClick: () => setPop(pop === 'health' ? '' : 'health') }, 'Health',
          unwell ? h('span', { className: 'crew-dot', 'data-s': 'stopped', 'aria-hidden': true, style: { display: 'inline-block', marginLeft: 6 } }) : null),
        h('button', { className: 'crew-btn', 'aria-pressed': pop === 'settings', onClick: () => setPop(pop === 'settings' ? '' : 'settings') }, 'Settings')),
      pop === 'settings' ? h(SettingsPop, { key: state?.company, close: () => setPop(''), state, refresh, change, openCopies: () => setPop('copies'), openHealth: () => setPop('health') }) : pop === 'copies' ? h(CopiesPop, { key: state.company, close: () => setPop(''), state }) : pop === 'health' ? h(HealthPop, { key: state.company, close: () => setPop(''), go, workers: state.workers, now: state.now }) : pop === 'help' ? h(HelpPop, { close: () => setPop('') }) : null,
      (state?.disk ?? []).map((place, index) => h('div', { key: place.what, className: 'crew-update', role: 'status', 'data-kind': 'disk' }, h('p', null, place.words),
        index ? null : h('button', { className: 'crew-btn', onClick: () => setPop('copies') }, 'Copies & disk'))),
      limited ? h('div', { className: 'crew-update', role: 'status', 'data-kind': 'limit' }, h('p', null, limited),
        h('div', { className: 'crew-inline' }, toolLimitHits(state.toolLimits).map(({ cli, count }) => h('button', { key: cli, className: 'crew-btn', title: `Open the Team view with only the agents that run on ${cli}`, onClick: () => go({ tab: 'org', tool: cli }) }, `Show ${cli} agents · ${count} ${count === 1 ? 'hit' : 'hits'}`)))) : null,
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
            : tab === 'builder' ? h(BuilderTab, { state, go, refresh, change: id => { link.current = { tag: '', skipped: 0 }; setCompany(id); setState(undefined); setNav({ tab: 'home' }); setBump(value => value + 1) } })
            : tab === 'routines' ? h(RoutinesTab, { state, go, refresh })
            : tab === 'live' ? h(LiveTab, { state, go })
            : tab === 'org' ? h(OrgTab, { state, nav, go, refresh })
            : h(RunsTab, { state, nav, go, ctx }))))
  }

  const inject = ['slots']
  function apply(ctx) {
    // The page also hosts one session-scoped conversation: the Queen's box. Its slot props carry what can show a session.
    ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, inject: () => ({}), children: { 'crew.queen.conversation': { kind: 'single', scope: 'session' } } },
      props => { if (props?.SessionProvider && props?.renderSlot) desk.slot = { SessionProvider: props.SessionProvider, renderSlot: props.renderSlot }; return h(Page, { ctx }) }))
    if (typeof ctx.inject === 'function') ctx.inject(['sessions'], scope => {
      desk.sessions = scope.sessions
      scope.slots.inject('crew.queen.conversation', () => scope.slots.register({ name: 'crew.queen.conversation' }, QueenConversation))
    })
    if (typeof ctx.inject === 'function') ctx.inject(['workspaces'], scope => { desk.workspaces = scope.workspaces }) // DSH 0.3 only
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 11, label: () => 'The Collective' }, CrewIcon))
  }
  apply.movement = movement // the movement under Layout: Improved, for the tests
  // `interpret` is handed out as well so the command line can be tested without a browser; `taskNext` and `stepWords` for the "What now?" strip;
  // `improved` (the Layout choice) so the movement can ask the same question as everything that is drawn.
  return { inRank, apply, inject, interpret, mapPressAreas, mapFolds, mapWords, mapTidy, mapLayout, attemptOrder, setPrefs, improved, hearSpoken, asked, taskNext, stepWords, WhatNow, tryAgain, failedHelp, reviewCard, TRY_AGAIN, TryAgain, FailedHelp, ReviewCard, toolCheckWords, toolCheckSummary, checkChosenTools, pageNotice, dismissPageNotice, PAGE_UPDATED, SetupCard, latestWords, foldWords, LatestWords, inboxOf, collectiveLabel, Inbox, CompanyPicker, Home, AgentPanel, OrgTab, TasksTab, LiveTab, screenName, attemptChoice, attemptCostWords, attemptStateWords, attemptMs, keepQuestionWords, NewTask, Changes, AttemptCard, CompareAttempts, TaskDetail, CommandBar, Page, reconnectDelay, queenEntryText, queenEntryFrom, queenMorningView, queenInstructionsOf, queenHasInstructions, QueenToolModelFields, QueenSetup, QueenCollectiveChoice, QueenChat, QueenSettings, escalationOf, agentStepBounds, escalationStepWords, escalationStartWarning, builderStartWarning, escalationMoveWords, SettingsPop, CopiesPop, HealthPop, healthSummaryText, keptChoice, keepChoice, ModelLadderFields, EscalationSettings, QueenMorning, BuilderTab, isThinking, activityGroups, visibleActivityCount, visibleLastLine, thinkingLineCount, ActivityEvents, ThinkingGroup, ResultLine, RunsTab, Detail }
} })
