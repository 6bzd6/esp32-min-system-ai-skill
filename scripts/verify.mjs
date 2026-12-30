#!/usr/bin/env node
/**
 * 回归测试：验证 ESP32 最小系统板 AI 生成结果
 * 用法：node scripts/verify.mjs
 * 读取 cases/esp32_min_system.json 与 results/ 下的实测数据，
 * 运行 3 个可核验的测试案例（不依赖嘉立创EDA在线连接）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const readJson = (p) => JSON.parse(read(p));

const spec = readJson('cases/esp32_min_system.json');
const results = [];
let failed = 0;

function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail });
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${detail ?? ''}`);
}

/* ---------------- 测试案例 1：原理图网表正确性 ---------------- */
function parseProtelNetlist(text) {
  const nets = {};
  const lines = text.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    if (lines[i].trim() === '(') {
      const net = lines[i + 1]?.trim();
      const pins = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim() !== ')') {
        const m = lines[j].trim().match(/^([A-Za-z0-9_]+)-([A-Za-z0-9_]+)\s+/);
        if (m) pins.push(`${m[1]}|${m[2]}`);
        j++;
      }
      if (net) nets[net] = pins;
      i = j;
    }
    i++;
  }
  return nets;
}

const netText = read('results/esp32_netlist.txt');
const actualNets = parseProtelNetlist(netText);
const actualPinCount = Object.values(actualNets).reduce((a, b) => a + b.length, 0);
check(
  '案例1-网表规模',
  Object.keys(actualNets).length === spec.expected.netCount &&
    actualPinCount === spec.expected.pinCount,
  `nets=${Object.keys(actualNets).length} (期望${spec.expected.netCount}), pins=${actualPinCount} (期望${spec.expected.pinCount})`
);

let netMismatch = [];
for (const [net, count] of Object.entries(spec.expected.netPinCounts)) {
  const got = actualNets[net]?.length ?? -1;
  if (got !== count) netMismatch.push(`${net}:${got}≠${count}`);
}
check('案例1-各网络引脚数', netMismatch.length === 0, netMismatch.length ? netMismatch.join(', ') : '16 个网络全部一致');

// 关键功能网络逐引脚核对：UART 交叉、USB 差分、Type-C CC 5.1k、自动下载电路
const pin2net = {};
for (const [net, pins] of Object.entries(actualNets)) for (const p of pins) pin2net[p] = net;
const keyPairs = [
  ['U1|34', 'UART_TX'], ['U2|2', 'UART_TX'], ['U1|35', 'UART_RX'], ['U2|3', 'UART_RX'],
  ['U2|5', 'USB_DP'], ['USBC1|A6', 'USB_DP'], ['USBC1|B6', 'USB_DP'],
  ['U2|6', 'USB_DM'], ['USBC1|A7', 'USB_DM'], ['USBC1|B7', 'USB_DM'],
  ['USBC1|A5', 'CC1'], ['R5|1', 'CC1'], ['USBC1|B5', 'CC2'], ['R6|1', 'CC2'],
  ['U2|13', 'DTR'], ['Q2|2', 'DTR'], ['R3|1', 'DTR'], ['U2|14', 'RTS'], ['Q1|2', 'RTS'], ['R4|1', 'RTS'],
  ['Q1|3', 'EN'], ['Q2|3', 'IO0'], ['U1|3', 'EN'], ['U1|25', 'IO0'], ['U1|2', '3V3'], ['U3|3', '5V'],
];
const pairBad = keyPairs.filter(([pin, net]) => pin2net[pin] !== net);
check('案例1-关键网络逐引脚', pairBad.length === 0, pairBad.length ? JSON.stringify(pairBad) : `核对 ${keyPairs.length} 个关键引脚通过`);

/* ---------------- 测试案例 2：引脚短线防短接算法 ---------------- */
// 历史故障：引脚短线若按 |dy|>|dx| 选方向，U1 左侧相邻引脚 1/2/3 的竖直短线首尾相接，
// 会被 EDA 合并成同一个 WIRE 组导致串网。这里验证修复后的方向规则与端点唯一性。
const STUB = 20;
const stubEnds = new Map();
const wireOverlap = [];
const snap = readJson('results/schematic_snapshot.json');
const snapPins = new Map();
for (const c of snap.components) {
  for (const p of c.pins) snapPins.set(`${c.designator}|${p.pinNumber}`, { x: +p.x, y: +p.y, cx: +c.x, cy: +c.y });
}
const specPins = [];
for (const c of spec.components) for (const p of c.pins) specPins.push({ key: `${c.designator}|${p.pin}`, net: p.net });
for (const { key } of specPins) {
  const s = snapPins.get(key);
  if (!s) continue;
  const dx = s.x - s.cx, dy = s.y - s.cy;
  let ex, ey;
  if (Math.abs(dx) >= 8) { ex = s.x + Math.sign(dx) * STUB; ey = s.y; }
  else { ex = s.x; ey = s.y + Math.sign(dy) * STUB; }
  const k = `${ex},${ey}`;
  if (stubEnds.has(k)) wireOverlap.push(`${key} 与 ${stubEnds.get(k)} 端点重合`);
  stubEnds.set(k, key);
}
check('案例2-82条引脚短线端点唯一', specPins.length === 82 && stubEnds.size === 82 && wireOverlap.length === 0,
  wireOverlap.length ? wireOverlap.slice(0, 3).join('; ') : `82 条短线 82 个唯一端点`);

// 检查相邻引脚（U1 的 1/2/3 与 38/39，USBC1 的 1/2/3/4）的短线互不共线重叠
const adjGroups = [['U1|1', 'U1|2', 'U1|3'], ['U1|38', 'U1|39'], ['USBC1|1', 'USBC1|2', 'USBC1|3', 'USBC1|4']];
function stubOf(key) {
  const s = snapPins.get(key); const dx = s.x - s.cx, dy = s.y - s.cy;
  if (Math.abs(dx) >= 8) return { x1: s.x, y1: s.y, x2: s.x + Math.sign(dx) * STUB, y2: s.y };
  return { x1: s.x, y1: s.y, x2: s.x, y2: s.y + Math.sign(dy) * STUB };
}
function collinearOverlap(a, b) {
  const aH = a.y1 === a.y2, bH = b.y1 === b.y2;
  if (aH !== bH) return false;
  if (aH) return a.y1 === b.y1 && Math.max(Math.min(a.x1, a.x2), Math.min(b.x1, b.x2)) <= Math.min(Math.max(a.x1, a.x2), Math.max(b.x1, b.x2));
  return a.x1 === b.x1 && Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2)) <= Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2));
}
const overlapBad = [];
for (const g of adjGroups) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
  if (collinearOverlap(stubOf(g[i]), stubOf(g[j]))) overlapBad.push(`${g[i]}×${g[j]}`);
}
check('案例2-相邻引脚短线不重叠', overlapBad.length === 0, overlapBad.length ? overlapBad.join(',') : 'U1/USBC1 相邻 9 个引脚全部通过');

/* ---------------- 测试案例 3：PCB 布线结果 ---------------- */
const pcb = readJson('results/pcb_snapshot.json');
const unrouted = readJson('results/unrouted.json');
const drc = readJson('results/drc.json');
check('案例3-器件与板框', pcb.components.length === 24 && pcb.outlineCount === 1,
  `components=${pcb.components.length}, outline=${pcb.outlineCount}`);
check('案例3-自动布线完成', (pcb.counts?.tracks ?? 0) >= 200 && (pcb.counts?.vias ?? 0) >= 10,
  `tracks=${pcb.counts?.tracks}, vias=${pcb.counts?.vias}`);
check('案例3-无未布线网络', unrouted.unroutedCount === 0, `unrouted=${unrouted.unroutedCount}`);
const badViolations = (drc.violations || []).filter((v) => !/Spacing|clearance|copperThickness/i.test(`${v.type} ${v.code}`));
const otherSpacing = (drc.violations || []).filter((v) => v.code === 'otherClearance');
check('案例3-DRC 无短路/无开路', badViolations.length === 0, badViolations.length ? JSON.stringify(badViolations[0]) : '0 条短路/开路类错误');
check('案例3-DRC 剩余提示受控', otherSpacing.length <= 3 && (drc.violations || []).length <= 3,
  `total=${drc.errorCount}, otherClearance=${otherSpacing.length}（封装/间距提示，已在 README 说明）`);

/* ---------------- 测试案例 4–7：NE555 呼吸灯板 / ESP32 光敏传感器扩展板 ---------------- */
function verifyBoard(label, caseFile, netFile, resDir, keyPairs, limits) {
  const sp = readJson(caseFile);
  const nets = parseProtelNetlist(read(netFile));
  const pinCount = Object.values(nets).reduce((a, b) => a + b.length, 0);
  const netCountOk = Object.keys(nets).length === sp.expected.netCount && pinCount === sp.expected.pinCount;
  const netMismatches = [];
  for (const [net, count] of Object.entries(sp.expected.netPinCounts)) {
    const got = nets[net]?.length ?? -1;
    if (got !== count) netMismatches.push(`${net}:${got}≠${count}`);
  }
  check(`${label}-网表规模`, netCountOk && netMismatches.length === 0,
    `nets=${Object.keys(nets).length}(期望${sp.expected.netCount}), pins=${pinCount}(期望${sp.expected.pinCount}), 网络引脚数${netMismatches.length ? '不符:' + netMismatches.join(',') : '全部一致'}`);

  const pinMap = {};
  for (const [net, pins] of Object.entries(nets)) for (const p of pins) pinMap[p] = net;
  const bad = keyPairs.filter(([pin, net]) => pinMap[pin] !== net);
  check(`${label}-关键网络逐引脚`, bad.length === 0, bad.length ? JSON.stringify(bad) : `核对 ${keyPairs.length} 个关键引脚通过`);

  const pcbData = readJson(`${resDir}/pcb_snapshot.json`);
  const unr = readJson(`${resDir}/unrouted.json`);
  const drcData = readJson(`${resDir}/drc.json`);
  check(`${label}-PCB 器件与板框`, pcbData.components.length === limits.components && pcbData.outlineCount === 1,
    `components=${pcbData.components.length}(期望${limits.components}), outline=${pcbData.outlineCount}`);
  const tracks = pcbData.counts?.tracks ?? 0, vias = pcbData.counts?.vias ?? 0;
  check(`${label}-自动布线完成`, tracks >= limits.minTracks && vias >= limits.minVias && unr.unroutedCount === 0,
    `tracks=${tracks}, vias=${vias}, unrouted=${unr.unroutedCount}`);
  const badViol = (drcData.violations || []).filter((v) => !/Spacing|clearance|copperThickness/i.test(`${v.type} ${v.code}`));
  check(`${label}-DRC 无短路/无开路`, badViol.length === 0 && (drcData.violations || []).length <= limits.maxSpacing,
    `total=${drcData.errorCount}, 非间距类=${badViol.length}（间距类提示受控 ≤${limits.maxSpacing}）`);
}

verifyBoard(
  '案例4-NE555呼吸灯板', 'cases/ne555_breathing_led.json', 'results/ne555/ne555_netlist.txt', 'results/ne555',
  [['U1|2', 'TH'], ['U1|3', 'OUT'], ['U1|7', 'DISCH'], ['R5|1', 'OUT'], ['R5|2', 'LED_A'], ['LED1|1', 'LED_A'], ['USBC1|A5', 'CC1'], ['R1|1', 'CC1']],
  { components: 11, minTracks: 80, minVias: 3, maxSpacing: 10 }
);
verifyBoard(
  '案例5-ESP32光敏传感器扩展板', 'cases/esp32_light_sensor_board.json', 'results/light_sensor/esp32_light_sensor_netlist.txt', 'results/light_sensor',
  [['U2|2', '3V3'], ['U2|3', 'EN'], ['U2|6', 'SENSE'], ['R5|2', 'SENSE'], ['R6|1', 'SENSE'], ['U1|3', '5V'], ['R3|2', 'EN'], ['LED1|1', 'LED_A']],
  { components: 14, minTracks: 100, minVias: 5, maxSpacing: 12 }
);

console.log(`\n共 ${results.length} 项，通过 ${results.length - failed} 项，失败 ${failed} 项`);
process.exit(failed ? 1 : 0);