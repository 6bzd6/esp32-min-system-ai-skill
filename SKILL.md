---
name: esp32-min-system-board
description: 用嘉立创EDA专业版 + Run API Gateway 自动生成嵌入式最小系统开发板（原理图、网表校验、PCB 布局布线、DRC 与 3D 预览）。已内置 3 个板型用例：ESP32-WROOM-32E 最小系统板、NE555 呼吸灯板、ESP32 光敏传感器扩展板。当用户要求“画 ESP32 最小系统板 / 生成 ESP32 开发板 / 画 NE555 呼吸灯板 / 生成光敏传感器板 / 自动画板 / 生成原理图和 PCB”时使用。
---

# ESP32 最小系统板 AI 生成 Skill

## 何时使用

用户出现以下意图时触发：

- “用 ESP32-WROOM-32E 做一个最小系统板 / 开发板”
- “Type-C 供电 + CH340 串口下载 + EN/BOOT 按键 + 电源灯”
- “自动画原理图并布 PCB / 生成后看 3D 效果”
- “用嘉立创EDA 生成一块 ESP32 板子”
- “用 NE555 做一个 Type-C 供电的 LED 呼吸灯板”
- “做一个 ESP32 光敏传感器扩展板，光敏电阻分压进 IO34”

## 工具依赖

- 嘉立创EDA专业版 V4.1.140（桌面端）或 V4.1.148（浏览器版，个人工作区）；两种环境均端到端实测通过
- Run API Gateway 扩展已开启桥接（顶部菜单 `Run API Gateway → 开启桥接...`，保持面板打开）
- `easyeda-gateway` CLI：`bridge.mjs`（本仓库脚本默认路径 `D:\嘉立创EDA\ai插件\easyeda-gateway\bridge.mjs`，可用 `EASYEDA_BRIDGE` 覆盖）
- Node.js ≥ 20

## 输入约定

已有 `cases/*.json` 三个板型用例可直接使用；读取格式以 `cases/esp32_min_system.json` 为例：

- `prompt`：自然语言需求
- `components[]`：`designator`、`lcsc`、`schematicX/Y`、`pcbX/Y`、`pins[{pin, name, net}]`
- `nets`：`"设计位号|引脚号" → 网络名`
- `outline`：板框（主案例 2500×1800 mil；NE555 板 1800×1200；光敏板 2200×1500）
- `expected`：器件数、网络数、引脚数及各网络引脚数
- 新增板型时，优先复制最接近的用例改器件/网络/坐标/expected；`cases/ne555_breathing_led.json` 与 `cases/esp32_light_sensor_board.json` 是后两块的实测模板。

## 工作流（必须按顺序执行并逐步校验）

1. **确认连接**
   - 运行 `node bridge.mjs status` 或让脚本自动识别 `runtime-…` 窗口。
   - 无窗口时停止，提示用户在嘉立创EDA中打开 Run API Gateway 面板并开启桥接。
2. **创建设计用例**
   - 解析用户需求，匹配已有 `cases/*.json`；若需求不匹配，先复用 ESP32 模板并明确告知用户做了哪些假设，不臆造器件编号。
3. **创建工程并放置器件**
   - `eda_project create_project` → `get_status` 取 `pages` 与 `board`。
   - `open_page` 打开原理图页；按 `components` 顺序逐个 `eda_library search_devices(lcsc)` → `eda_schematic place_component`（严格按给定坐标，保持位号顺序一致）。
4. **画引脚短线 + 网络标签**
   - `get_snapshot` 取每个引脚真实坐标。
   - 方向规则（关键）：`|pin.x - comp.x| >= 8` 时水平出线 `sign(dx)*20`；否则竖直出线 `sign(dy)*20`。**禁止**按 `|dy|>|dx|` 判断，否则 U1-1/2/3、U1-38/39、USBC1 顶部 4 脚等相邻引脚短线会合并成同一 WIRE 组导致串网。
   - `add_wires` 批量提交 `{net, points:[[x1,y1],[x2,y2]]}`；随后对每个端点 `add_net_label`。
5. **网表校验（必须）**
   - 等待 2–3 秒，`eda_check get_netlist`。
   - 与 `expected.netPinCounts` 比对网络名与引脚数；数量或名称任何不一致立即停止并报告，不允许继续布线。
6. **PCB 实现**
   - 保存原理图 → `open_page` PCB 页 → `eda_pcb import_changes(schematicUuid, pcbUuid)`。
   - `set_outline`（rect），`move_components` 按 `pcbX/pcbY` 布局，`start_auto_route {optimization:1, clearFirst:true}`。
7. **检查与保存**
   - `eda_check get_unrouted` 必须为 0。
   - `eda_check run_drc target=pcb`；有短路/开路类错误必须修复；纯间距类提示需在结果中逐条说明。
   - `save_document` 分别保存原理图与 PCB。
8. **输出预览**
   - `eda_view take_screenshot` / `take_screenshot_3d`（桌面版会弹保存对话框，确认后文件在 `Downloads\take_screenshot*.png`），复制到项目目录。
9. **交付**
   - 报告：工程名、器件数、网络/引脚数、走线/过孔数、未布线数、DRC 结论、截图路径。

## 快速命令

```powershell
# 仅校验设计用例
node scripts/generate.mjs --case cases/esp32_min_system.json --dry-run

# 端到端生成（需已连接 EDA）
node scripts/generate.mjs --case cases/esp32_min_system.json
```

## 安全与诚实约束

- 不要在没有读取 `get_netlist` 结果的情况下声称“网表正确”。
- DRC 若未通过，必须如实写出错误数量与类型，不能只说“检查通过”。
- 未实际运行的测试案例不得写成通过；本仓库 `results/` 是本次实测证据。
- 不编造 LCSC 编号、封装或器件参数；新器件先查 `eda_library`。