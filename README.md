# ESP32最小系统板AI生成Skill

![ESP32 最小系统板 3D 预览](results/pcb_3d.png)

> 一句话生成一块可用的嵌入式最小系统开发板 —— 基于嘉立创EDA专业版与 Run API Gateway 的 AI Agent Skill。

**参赛话题：`#嘉立创EDA AI生态热身赛`** ｜ **赛道：AI Agent 赛道（Agent / Skill / Workflow）**

## 1. 这是什么

学生和初级工程师在做 ESP32 等最小系统板时，通常要在嘉立创EDA里手工完成：查器件、放符号、画连线、贴网络标签、绑封装、布局、布线、查 DRC……步骤多、重复度高，还容易把 UART 的 TX/RX 接反、漏掉 EN/BOOT 按键或 Type-C 的 CC 下拉电阻。

本项目把整套流程封装成一个 **Agent Skill**：AI 读取自然语言需求 → 生成结构化设计用例（器件、连接、布局、板框）→ 通过 `easyeda-gateway` 调用嘉立创EDA 的库、原理图、PCB、检查与视图工具 → 自动完成原理图、PCB 布局布线与检查，并输出可核验的网表、截图与测试结果。

**已实测的 3 种板型**：

| 板型 | 器件/网络/引脚 | PCB 自动布线 | 未布线 | DRC |
|---|---|---|---|---|
| ESP32-WROOM-32E 最小系统板（主案例） | 24 / 16 / 82 | 267 走线、22 过孔 | 0 | 3 条间距提示 |
| NE555 呼吸灯板（新增） | 11 / 9 / 36 | 112 走线、4 过孔 | 0 | 5 条间距提示 |
| ESP32-WROOM-32E 光敏传感器扩展板（新增） | 14 / 8 / 43 | 131 走线、11 过孔 | 0 | 9 条间距提示 |

三块板均完成“原理图生成 → 网表校验 → 导入 PCB → 布局 → 自动布线 → 未布线/DRC 检查 → 2D/3D 截图”，工程已保存到嘉立创EDA个人工作区。

![原理图](results/schematic.png)

![PCB 2D](results/pcb_2d.png)

## 2. 功能清单

- **需求 → 设计用例**：把自然语言描述（`cases/*.json` 中的 `prompt`）映射为可核验的器件/网络/布局 JSON。
- **器件选型**：按立创商城编号（LCSC）在系统库检索并放置器件；3 个用例共用 ESP32、NE555、AMS1117、Type-C、光敏电阻等 20+ 种库器件。
- **原理图自动生成**：按器件引脚方向自动生成 20 mil 引脚短线 + 网络标签；左右侧引脚一律水平出线，避免相邻引脚短线合并串网。
- **网表校验**：自动读取 EDA 网表，比对网络数、引脚总数及各网络引脚数，不一致立即报错停止。
- **PCB 自动实现**：导入原理图变更 → 设置板框 → 按信号流向布局 → 自动布线 → 未布线/DRC 检查 → 保存文档。
- **视觉预览**：输出原理图渲染图、PCB 2D 截图、3D 预览截图。
- **回归测试**：`scripts/verify.mjs` 含 5 个可运行测试案例、20 项断言，基于仓库内实测数据离线运行，全部 PASS。

## 3. 目录结构

```
esp32-min-system-ai-skill/
├─ README.md                     # 本文件
├─ SKILL.md                      # Agent Skill 正本（供 AI Agent 加载）
├─ LICENSE                       # MIT
├─ cases/
│  ├─ esp32_min_system.json      # 板型1：ESP32 最小系统板（24 器件 / 82 引脚）
│  ├─ ne555_breathing_led.json   # 板型2：NE555 呼吸灯板（11 器件 / 36 引脚）
│  └─ esp32_light_sensor_board.json # 板型3：ESP32 光敏传感器扩展板（14 器件 / 43 引脚）
├─ scripts/
│  ├─ generate.mjs               # 端到端生成脚本（调用 easyeda-gateway CLI）
│  └─ verify.mjs                 # 5 个可运行测试案例（离线回归测试）
├─ results/
│  ├─ schematic.png / pcb_2d.png / pcb_3d.png   # ESP32 最小系统板截图
│  ├─ ne555/                     # NE555 呼吸灯板：截图、网表、快照、DRC、未布线
│  └─ light_sensor/              # ESP32 光敏扩展板：截图、网表、快照、DRC、未布线
└─ docs/
   ├─ 立项信息.md
   ├─ 实测记录.md
   ├─ 演示视频脚本.md
   └─ 提交材料清单.md
```

## 4. 环境与安装

### 4.1 前置条件

1. **嘉立创EDA专业版**（桌面版 V4.1.140 或浏览器版 V4.1.148 均可，本项目两种环境都实测通过）。
2. **Run API Gateway 扩展**：在嘉立创EDA内安装并打开 `Run API Gateway` 面板、开启桥接（官方主页：<https://github.com/easyeda/eext-run-api-gateway/>）。
3. **Node.js ≥ 20**（本项目用 Node 22 验证）。
4. **easyeda-gateway 本地服务包**：从 Run API Gateway 扩展中「导出服务包」后解压到任意目录，得到 `bridge.mjs`。

### 4.2 安装本 Skill 到 AI Agent

将本仓库复制或软链接到你的 Agent 技能目录，并把 `SKILL.md` 作为技能入口；确保环境变量 `EASYEDA_BRIDGE` 指向 `bridge.mjs`（或使用默认路径 `D:\嘉立创EDA\ai插件\easyeda-gateway\bridge.mjs`）。

```powershell
# 示例：Windows 目录联接
mklink /J "$env:USERPROFILE\Doubao\skills\esp32-min-system-board" "<本仓库路径>"
```

### 4.3 打开桥接

在嘉立创EDA中打开任意工程 → 顶部菜单 `Run API Gateway` → `开启桥接...`，保持面板打开。确认连接：

```powershell
node "D:\嘉立创EDA\ai插件\easyeda-gateway\bridge.mjs" status
```

## 5. 使用方法

### 5.1 一键生成（需要已连接 EDA）

```powershell
# 默认板型：ESP32 最小系统板
node scripts/generate.mjs --case cases/esp32_min_system.json --window <EDA运行窗口ID>

# 新增板型：NE555 呼吸灯板
node scripts/generate.mjs --case cases/ne555_breathing_led.json --window <EDA运行窗口ID>

# 新增板型：ESP32 光敏传感器扩展板
node scripts/generate.mjs --case cases/esp32_light_sensor_board.json --window <EDA运行窗口ID>
```

- `--window` 可省略，脚本会自动从 `bridge.mjs status` 的输出中识别首个 `runtime-…` 窗口。
- 单个板型全流程约 2–3 分钟（器件放置约 40 秒、自动布线约 40 秒），浏览器版与桌面版均可用。
- 只检查设计用例、不连 EDA：把上面命令的 `--window ...` 换成 `--dry-run`。
- 若布局局部过密导致自动布线留下少量未布网络，可在 EDA 中微调冲突器件坐标后 `start_auto_route {optimization:1, clearFirst:true}` 重布（仓库内 `cases/*.json` 已写入实测通过后的最终坐标）。

实际实测结果见 [docs/实测记录.md](docs/实测记录.md) 与 `results/`。

### 5.2 让 AI Agent 使用

把 `SKILL.md` 加载给任意支持 Skill/MCP 的 Agent（本项目用豆包 Agent + `easyeda-gateway` 验证），然后说：

> 用 ESP32-WROOM-32E 做一个最小系统开发板，Type-C 供电，CH340C 串口自动下载，带 EN/BOOT 按键和电源指示灯

或：

> 用 NE555 做一个 Type-C 供电的 LED 呼吸灯板；再用 ESP32-WROOM-32E 做一个光敏电阻分压进 IO34 的光敏传感器扩展板

Agent 会按 `SKILL.md` 的工作流生成设计用例、调用脚本或 EDA 工具、校验并报告。

## 6. 五个可运行测试案例与预期结果

运行：

```powershell
node scripts/verify.mjs
```

无需打开 EDA；脚本读取 `cases/*.json` 和 `results/` 中的实测数据。

| 案例 | 验证内容 | 预期结果 | 本次实测 |
|---|---|---|---|
| 案例 1：ESP32 最小系统板网表正确性 | 解析 `results/esp32_netlist.txt`，核对网络数、引脚数、各网络引脚数、26 个关键引脚 | 16 个网络、82 个引脚全部一致 | PASS（3/3 项） |
| 案例 2：相邻引脚短线防短接 | 用 `schematic_snapshot.json` 复算 82 条引线，验证端点唯一且相邻引脚短线不共线重叠 | 82 条短线 82 个唯一端点，无重叠 | PASS（2/2 项） |
| 案例 3：ESP32 最小系统板 PCB 布线结果 | 核对 24 器件/1 板框、走线/过孔数、未布线 0、DRC 无短路/开路 | 走线 ≥200；过孔 ≥10；未布线 0；仅 ≤3 条间距提示 | PASS（5/5 项；267 走线、22 过孔） |
| 案例 4：NE555 呼吸灯板 | 核对 9 网络/36 引脚、8 个关键引脚、11 器件/1 板框、走线/过孔、未布线、DRC | 网表一致；走线 ≥80；过孔 ≥3；未布线 0；间距提示 ≤10 | PASS（6/6 项；112 走线、4 过孔、5 条间距提示） |
| 案例 5：ESP32 光敏传感器扩展板 | 核对 8 网络/43 引脚、8 个关键引脚、14 器件/1 板框、走线/过孔、未布线、DRC | 网表一致；走线 ≥100；过孔 ≥5；未布线 0；间距提示 ≤12 | PASS（6/6 项；131 走线、11 过孔、9 条间距提示） |

实测输出：

```text
PASS  案例1-网表规模  nets=16 (期望16), pins=82 (期望82)
PASS  案例1-各网络引脚数  16 个网络全部一致
PASS  案例1-关键网络逐引脚  核对 26 个关键引脚通过
PASS  案例2-82条引脚短线端点唯一  82 条短线 82 个唯一端点
PASS  案例2-相邻引脚短线不重叠  U1/USBC1 相邻 9 个引脚全部通过
PASS  案例3-器件与板框  components=24, outline=1
PASS  案例3-自动布线完成  tracks=267, vias=22
PASS  案例3-无未布线网络  unrouted=0
PASS  案例3-DRC 无短路/无开路  0 条短路/开路类错误
PASS  案例3-DRC 剩余提示受控  total=3, otherClearance=3
PASS  案例4-NE555呼吸灯板-网表规模  nets=9(期望9), pins=36(期望36), 网络引脚数全部一致
PASS  案例4-NE555呼吸灯板-关键网络逐引脚  核对 8 个关键引脚通过
PASS  案例4-NE555呼吸灯板-PCB 器件与板框  components=11(期望11), outline=1
PASS  案例4-NE555呼吸灯板-自动布线完成  tracks=112, vias=4, unrouted=0
PASS  案例4-NE555呼吸灯板-DRC 无短路/无开路  total=5, 非间距类=0
PASS  案例5-ESP32光敏传感器扩展板-网表规模  nets=8(期望8), pins=43(期望43), 网络引脚数全部一致
PASS  案例5-ESP32光敏传感器扩展板-关键网络逐引脚  核对 8 个关键引脚通过
PASS  案例5-ESP32光敏传感器扩展板-PCB 器件与板框  components=14(期望14), outline=1
PASS  案例5-ESP32光敏传感器扩展板-自动布线完成  tracks=131, vias=11, unrouted=0
PASS  案例5-ESP32光敏传感器扩展板-DRC 无短路/无开路  total=9, 非间距类=0

共 20 项，通过 20 项，失败 0 项
```

## 7. 设计说明与已知问题

- **引脚短线方向规则**（踩过的坑）：最初按 `|dy|>|dx|` 判断出线方向，导致相邻引脚短线首尾相接被合并串网。修复为「左右侧引脚一律水平出线（`|dx| ≥ 8`），只有正上/正下方引脚才竖直出线」，网表一次通过。`scripts/verify.mjs` 的案例 2 是该问题的回归测试。
- **新增板型踩过的坑**：
  - NE555 板最初把 R5 放在 (750,520)，其右侧短线与 U1 第 3 脚 OUT 的左侧短线在 x=780..790 重叠，导致 `OUT` 与 `LED_A` 串网；把 R5 移到 (650,650) 后网表通过。
  - NE555 板 100uF 电解电容 C1 原放在 (900,-500)，3D 预览可见其压住 NE555 芯片；移到 (1350,-750) 并重布后布局正常，DRC 从 10 条降到 5 条。
  - 光敏板最初把 R1/R2 放在 USB 焊盘行附近 (300/430,-350)，与 Type-C 的 CC1/CC2/VBUS 焊盘重叠，自动布线留下 3 条未布线；调整到 (140,-620)/(340,-620) 后未布线 0。
- **DRC 剩余间距提示**：三块板 DRC 均无短路/开路类错误，剩余均为 `otherClearance` 间距提示（主案例 3 条、NE555 板 5 条、光敏板 9 条），多由紧凑布局中相邻 0805/0603 器件焊盘间距略小于默认 0.4 mm 规则造成，不是电气短路；若需投产，可在嘉立创EDA中拉开相邻器件或把安全间距规则改为 0.39 mm 后复检。
- **器件范围**：主案例聚焦 ESP32 最小系统；NE555 板是纯硬件呼吸灯（无 MCU）；光敏板在 ESP32 最小系统精简为“USB 供电 + AMS1117 + EN 上拉 + 光敏分压 + 电源灯”，用于演示传感器扩展板型。三者都属 Demo 范围，打样前建议补保险丝/TVS 等保护器件。
- **EDA 版本**：主案例在桌面版 V4.1.140 实测；新增两块板在浏览器版 V4.1.148（个人工作区）端到端实测，截图与结果已保存到 `results/`。

## 8. 后续可扩展方向

- 继续增加更多 `cases/*.json` 板型模板（如温湿度传感器板、继电器控制板、电机驱动板），让同一 Skill 覆盖更多嵌入式最小系统。
- 把「需求 → 设计用例」的步骤改为由大模型直接生成 JSON（当前为内嵌用例 + 规则规划），并接入多个模型厂商做兼容性验证。
- 自动导出 BOM、Gerber、坐标文件并做封装/库存/价格检查。
- 针对 `otherClearance` 增加自动微调闭环（根据 DRC 坐标自动挪动器件并重试）。

## 9. 开源协议

MIT License，详见 [LICENSE](LICENSE)。

---

**话题**：`#嘉立创EDA AI生态热身赛` ｜ 活动主页：<https://oshwhub.com/activities/ai-hardware-tool-ecosystem>