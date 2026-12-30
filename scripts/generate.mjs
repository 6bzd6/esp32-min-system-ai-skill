#!/usr/bin/env node
/**
 * ESP32 最小系统板 AI 生成器（基于嘉立创EDA Run API Gateway CLI）
 *
 * 用法：
 *   node scripts/generate.mjs --case cases/esp32_min_system.json --window <EDA运行窗口ID> [--dry-run]
 * 环境变量：
 *   EASYEDA_BRIDGE   bridge.mjs 路径，默认 D:\嘉立创EDA\ai插件\easyeda-gateway\bridge.mjs
 * 说明：
 *   --window 可省略，脚本会从 `node bridge.mjs status` 输出中自动识别已连接的 EDA 运行窗口。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (name, def = null) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};
const has = (name) => argv.includes(`--${name}`);

const BRIDGE = arg('bridge', process.env.EASYEDA_BRIDGE || 'D:\\嘉立创EDA\\ai插件\\easyeda-gateway\\bridge.mjs');
const casePath = path.resolve(ROOT, arg('case', 'cases/esp32_min_system.json'));
const dryRun = has('dry-run');
const STUB = 20; // 引脚短线长度（mil）

let WINDOW = arg('window', process.env.EDA_WINDOW || '');

function sh(args) {
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0 && !r.stdout) throw new Error((r.stderr || r.stdout || 'bridge 调用失败').slice(0, 800));
  return (r.stdout || '').trim();
}

function detectWindow() {
  if (WINDOW) return WINDOW;
  let out = '';
  try { out = sh([BRIDGE, 'status']); } catch { /* ignore */ }
  const ids = [...out.matchAll(/runtime-[a-z0-9-]+/gi)].map((m) => m[0]);
  WINDOW = ids[0] || '';
  return WINDOW;
}

function call(tool, obj, timeoutMs = 120000) {
  if (dryRun) throw new Error('dry-run 模式不应调用 bridge');
  const tmp = path.join(os.tmpdir(), `esp32-ai-skill-${process.pid}.json`);
  fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
  const out = sh([BRIDGE, 'call', tool, '--args-file', tmp, '--window', WINDOW, '--timeout', String(timeoutMs)]);
  let parsed;
  try { parsed = JSON.parse(out); } catch { throw new Error(`${tool} 返回非 JSON：${out.slice(0, 400)}`); }
  if (parsed && parsed.ok === false) {
    const err = new Error(`${tool} 失败：${JSON.stringify(parsed.error || parsed.warnings || parsed).slice(0, 600)}`);
    err.response = parsed;
    throw err;
  }
  if (parsed && parsed.status === 'error') throw new Error(`${tool} 失败：${JSON.stringify(parsed.error).slice(0, 600)}`);
  return parsed;
}

/* ---------------- 1. 按自然语言需求加载设计用例 ---------------- */
const spec = JSON.parse(fs.readFileSync(casePath, 'utf8'));
console.log(`▶ 需求：${spec.prompt}`);
console.log(`▶ 用例：${spec.name}（${spec.components.length} 器件 / ${Object.keys(spec.nets).length} 引脚连接）`);

if (dryRun) {
  const nets = {};
  for (const c of spec.components) for (const p of c.pins) nets[p.net] = (nets[p.net] || 0) + 1;
  console.log('dry-run：设计用例与预期结果');
  console.log(JSON.stringify({ components: spec.components.map((c) => c.designator), nets, expected: spec.expected }, null, 2));
  process.exit(0);
}

if (!detectWindow()) {
  console.error('未找到已连接的嘉立创EDA 运行窗口。请先在 EDA 中打开 Run API Gateway 面板并开启桥接，或通过 --window 指定。');
  process.exit(2);
}
console.log(`▶ 已连接 EDA 窗口：${WINDOW}`);

/* ---------------- 2. 创建工程 ---------------- */
const projectName = `${spec.projectName}-${new Date().toISOString().slice(5, 19).replace(/[-:T]/g, '')}`;
const created = call('eda_project', { action: 'create_project', name: projectName }, 60000);
const status = call('eda_project', { action: 'get_status' }, 30000);
const schPage = status.pages.find((p) => p.type === 'sch');
const pcbPage = status.pages.find((p) => p.type === 'pcb');
const board = status.board;
console.log(`▶ 工程已创建：${status.project?.friendlyName || projectName}（sch=${schPage.uuid} pcb=${pcbPage.uuid}）`);

/* ---------------- 3. 放置器件 ---------------- */
call('eda_project', { action: 'open_page', uuid: schPage.uuid }, 30000);
const deviceCache = new Map();
const placed = [];
for (const c of spec.components) {
  if (!deviceCache.has(c.lcsc)) {
    const res = call('eda_library', { action: 'search_devices', scope: 'system', lcsc: c.lcsc, limit: 1 }, 30000);
    deviceCache.set(c.lcsc, res.devices?.[0]);
  }
  const dev = deviceCache.get(c.lcsc);
  if (!dev) throw new Error(`未找到器件 ${c.lcsc}（${c.designator}）`);
  const r = call('eda_schematic', {
    action: 'place_component', libraryUuid: spec.libraryUuid, deviceUuid: dev.uuid,
    x: c.schematicX, y: c.schematicY,
  }, 60000);
  placed.push({ ...c, primitiveId: r.result?.primitiveId, gotDesignator: r.result?.designator });
  console.log(`  放置 ${c.designator} (${c.lcsc}) → ${r.result?.designator}`);
}

/* ---------------- 4. 为每个引脚画短线 + 网络标签 ---------------- */
await new Promise((r) => setTimeout(r, 1500)); // 等待 EDA 快照刷新
const snap = call('eda_schematic', { action: 'get_snapshot' }, 60000);
const snapByDes = new Map(snap.components.map((c) => [c.designator, c]));
const wires = [];
const labels = [];
for (const c of spec.components) {
  const sc = snapByDes.get(c.designator);
  if (!sc) throw new Error(`原理图快照缺少 ${c.designator}`);
  for (const p of c.pins) {
    const sp = sc.pins.find((x) => String(x.pinNumber) === String(p.pin));
    if (!sp) throw new Error(`器件 ${c.designator} 找不到引脚 ${p.pin}`);
    const px = +sp.x, py = +sp.y, dx = px - +sc.x, dy = py - +sc.y;
    // 关键规则：左右侧引脚一律水平出线，只有正上/正下方引脚才竖直出线，
    // 避免相邻引脚（如 U1-1/2/3）的短线首尾重叠被 EDA 合并为同一 WIRE 组而串网。
    const horizontal = Math.abs(dx) >= 8;
    const ex = horizontal ? px + Math.sign(dx) * STUB : px;
    const ey = horizontal ? py : py + Math.sign(dy) * STUB;
    wires.push({ net: p.net, points: [[px, py], [ex, ey]] });
    labels.push({ net: p.net, x: ex, y: ey });
  }
}
const wr = call('eda_schematic', { action: 'add_wires', wires }, 120000);
console.log(`▶ 已添加 ${wr.created?.length ?? wires.length} 条引脚短线，开始写网络标签…`);
let labelOk = 0;
for (const l of labels) {
  const r = call('eda_schematic', { action: 'add_net_label', x: l.x, y: l.y, net: l.net }, 30000);
  if (r.created) labelOk++;
}
console.log(`▶ 网络标签：${labelOk}/${labels.length}`);
await new Promise((r) => setTimeout(r, 2500));

/* ---------------- 5. 网表校验 ---------------- */
const netRes = call('eda_check', { action: 'get_netlist' }, 60000);
const netText = netRes.netlist || '';
const parsedNets = {};
for (const m of netText.matchAll(/\(\r?\n([^\r\n]+)\s*\r?\n((?:[^\r\n]+\r?\n)+?)\)/g)) {
  parsedNets[m[1].trim()] = m[2].split(/\r?\n/).filter((x) => x.trim()).length;
}
const exp = spec.expected.netPinCounts;
const mismatches = Object.keys(exp).filter((n) => (parsedNets[n] || 0) !== exp[n]);
if (Object.keys(parsedNets).length !== spec.expected.netCount || mismatches.length) {
  throw new Error(`网表校验失败：nets=${JSON.stringify(parsedNets)} 期望=${JSON.stringify(exp)}`);
}
console.log(`▶ 网表校验通过：${Object.keys(parsedNets).length} 个网络 / ${Object.values(parsedNets).reduce((a, b) => a + b, 0)} 个引脚`);
call('eda_project', { action: 'save_document' }, 60000);

/* ---------------- 6. 导入 PCB、布局、自动布线 ---------------- */
call('eda_project', { action: 'open_page', uuid: pcbPage.uuid }, 30000);
await new Promise((r) => setTimeout(r, 800));
const imp = call('eda_pcb', { action: 'import_changes', schematicUuid: board.schematicUuid, pcbUuid: board.pcbUuid }, 120000);
console.log(`▶ 原理图变更已导入 PCB：${imp.componentCount} 个器件`);
call('eda_pcb', { action: 'set_outline', shape: 'rect', rect: spec.outline.rect, replaceExisting: true }, 60000);
for (let i = 0; i < spec.components.length; i += 10) {
  const chunk = spec.components.slice(i, i + 10).map((c) => ({ designator: c.designator, x: c.pcbX, y: c.pcbY }));
  call('eda_pcb', { action: 'move_components', items: chunk }, 90000);
}
console.log('▶ 器件已按信号流向布局');
const route = call('eda_pcb', { action: 'start_auto_route', optimization: 1, clearFirst: true }, 600000);
console.log(`▶ 自动布线：tracks=${route.trackCount} vias=${route.viaCount} completed=${route.completed}`);

/* ---------------- 7. 检查与保存 ---------------- */
const unrouted = call('eda_check', { action: 'get_unrouted' }, 60000);
const drc = call('eda_check', { action: 'run_drc', target: 'pcb' }, 180000);
call('eda_project', { action: 'save_document' }, 60000);
console.log(`▶ 未布线：${unrouted.unroutedCount}`);
console.log(`▶ DRC：passed=${drc.passed} errors=${drc.errorCount} total=${drc.total}`);
for (const v of (drc.violations || []).slice(0, 5)) console.log(`   - [${v.type}] ${v.code} @(${v.position?.x},${v.position?.y})`);
console.log(`✔ 完成。工程：${status.project?.friendlyName || projectName}`);