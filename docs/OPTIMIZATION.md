# SubQ Synth 优化方向（综合 5 份审核意见）

> 输入：《改进文档 1–5》，审计日期 2026-12-12，基线为 69 个测试全部通过时的代码快照。
> 本文只做判断与排序，不重复各文档的证据；具体行号请回看原文。
> 目标：先决定「接下来做什么、不做什么」，再开工。

---

## 进度（本次更新）

已落地：本地 API guard（token/Origin/Host/Content-Type）、工具密钥策略与 symlink/大小上限/原子写、addendum 只推进已发送、重新合成归档对话、失败轮次不进历史、存储不再删除旧消息、停止/取消（上游 abort）、tokens/hash 预计算与 memo、git 仓库 + LICENSE、开屏可跳过、工具轮次完整重放、scope 声明、planner 尊重 drop、`.gitignore` 解析、docx、虚拟列表、⌘K、模型连接测试、统一 Escape 层级、按模型的窗口与价格、成本估算、写前审批 + checkpoint + 撤销、对话 SSE 流式、checkpoint 目录移出用户仓库并在失败时拒绝写入、审批绑定提案根目录、`/api/version` 守卫、test-model SSRF 策略、基础安全响应头、`stale` 改为哈希判定、磁盘扫描合并而非替换、收起区域 `inert`、归档对话禁止分支、流式自动滚动、前缀指纹覆盖 system + priming。

额外完成：IndexedDB 分片存储（meta / files / context / conversations，按引用增量写入）、ESLint + 非 nonce CSP、可点击引用、文件树、多标签检测、wire 窗口、AA 对比度、provider 400 自动降级。

仍未完成：真实 Key 的缓存命中探针（需要 Key）、合成/规划的流式、`prompt_cache_key`、请求级缓存指纹与命中原因、wire 的 token 预算与摘要压缩、逐文件/逐 hunk 审批与 allowlist、shell/git 工具、引用可点击 + 语法高亮、文件树、工作区导出导入、多标签页锁、完整 CSP 与 ESLint、移动端与对比度/字号治理、SUBMISSION 占位符与 demo 视频。

## 0. 一句话判断

**问题不是功能少，而是 Harness 的三条底线——安全、不丢数据、可验证——还没有被当成第一优先级。**

五份文档在这一点上完全一致：整仓常驻 + 前缀缓存纪律是真实且少见的资产，必须保留；但当前版本的本地 API 信任边界是坏的，长请求没有任何生命周期管理，写操作没有护栏，并且存在三处会静默丢用户数据的缺陷。在这些问题修好之前，继续加功能只会放大风险。

---

## 1. 五份文档的共识清单

### P0（发布阻断）

| # | 问题 | 出处（全部 5 份） | 一句话后果 |
|---|---|---|---|
| 1 | **本地 API 无鉴权、无来源校验**，`permission` / `rootPath` / `baseUrl` 由请求体决定 | 1 §4, 2 §3, 3 §1, 4 §5, 5 §3 | 任意网页或本机进程可驱动��机读写文件、外泄内容、做 SSRF |
| 2 | **没有流式、取消、超时、进度** | 全部 | 4M 请求是分钟级，用户只能等或刷新 |
| 3 | **写操作无审批、无 diff、无 checkpoint、无撤销** | 全部 | 一次幻觉覆盖源码，不可恢复 |
| 4 | **数据丢失**：重新合成删除全部对话；addendum baseline 吞掉未发送的改动；`edit_file` 解释 `$&`/`$$`；100 条消息静默截断 | 全部 | 用户以为还在的内容已经没了 |
| 5 | **工具轮次不进历史** | 1, 2, 3, 4, 5 | 模型失忆；「前缀只增不改」的承诺在第一次工具调用后失效 |
| 6 | **交付阻断**：没有 git 仓库、没有 LICENSE、SUBMISSION 占位符未填、真实 Key 的缓存命中探针从未验证 | 全部 | 比赛材料本身不成立 |

### P1（日常可用性）

7. **两套真相**：上下文是浏览器快照，工具改的是磁盘；`stale` 只用字节数判断。
8. **缓存契约不完整**：未发 `prompt_cache_key`；前缀指纹不覆盖 system/priming；`tools`、`effort`、`rootPath` 都可能改变请求前缀；planner 的 drop 被 `fill` 覆盖。
9. **性能**��渲染期重算 token/重复文件、`appendFiles` O(n²)、每次变更整包 autosave、消息未 memo、列表未虚拟化。
10. **模型可移植性**：4M 窗口硬编码、预设过时、能力靠手勾、没有连接测试。
11. **成本不可见**：原计划书明确要求 UsageBar 显示预估成本，至今只有 token。
12. **Scope 不诚实**：system prompt 说「entire repository」，planner 却可能只选 10%，UI 不声明范围。
13. **可访问性与可读性**：无 aria-live、无焦点陷阱、对比度不足、9–12px 字号过多。
14. **信息架构**：三栏常驻、主 CTA 在长列表底部、破坏性操作确认强度倒挂。
15. **测试缺口**：没有 HTTP 级、安全、工具循环、并发/会话归属、流式、性能回归测试。

---

## 2. 与既有产品偏好的冲突（我的取舍）

审核者只看到代码，没看到你的明确要求。以下几点我建议「保留你的选择，但修正实现」：

| 审核建议 | 你的要求 | 我的建议 |
|---|---|---|
| 删掉主题 / 开屏动画 | 要主题切换、要开屏动画 | 保留，但开屏只在冷启动展示、可跳过，并缩短到 ≤1s；主题保留三套，对比度与字号必须达标 |
| 恢复圆角或统一圆角 | 要直角方形 UI | 保持方形，但删掉 83 处失效的 `rounded-*` 类，让代码说真话，而不是靠 `!important` |
| 不要再加功能 | 想要完整 Harness | 功能继续加，但顺序改为「安全 → 不丢数据 → 请求生命周期 → 能力扩展」 |

---

## 3. 建议的执行顺序

### 阶段 0 · 72 小时（提交前，只做「安全 + 不丢数据 + 演示不卡」）

1. **API guard**：每次启动生成随机 token，注入页面；所有 `/api/*` 校验 token、`Host`、`Origin`、`Sec-Fetch-Site`，写请求强制 `Content-Type: application/json`。
2. **服务端策略**：`permission` / `rootPath` 只从服务端工作区记录读取，请求体不得单方面提权；自定义 `baseUrl` 只能来自设置里已保存的模型；`full` 每次会话显式确认且刷新即复位。
3. **工具安全**：统一 secret deny-list（含内容扫描），`search_files` 也做 realpath containment，`read_file` 先 `stat` 限大小，写操作原子替换 + checkpoint。
4. **数据完整性**：addendum 只推进已发送文件的 baseline；`edit_file` 改字面替换；重新合成改为归档旧对话而不是删除；100 条截断改成显式摘要/标记。
5. **取消与超时**：客户端 `AbortController` + Stop 按钮 + 已用时长；服务端把 `request.signal` 传给上游。能上 SSE 更好，不行也要先止血。
6. **性能速赢**：预计算 `tokens`/`hash`、`useMemo`、`memo(MessageBubble)`、`appendFiles` 用 running total。
7. **提交材料**：`git init` + 首次提交、LICENSE、填 SUBMISSION 占位符、用真实 Key 跑一次「第二轮 cached_tokens > 0」并截图进 README。

### 阶段 1 · v0.2（1–2 周，成为可信的日常 Harness）

- SSE 流式（reasoning/content/tool/usage）+ 停止 + 断线恢复 + 后台 job；
- 写审批：diff → 批准/拒绝 → 应用 → 撤销；`apply_patch` 多 hunk；
- 工具轨迹完整落库并重放（真正的「前缀只增不改」）；
- 单一真相源（推荐磁盘唯一：服务端索引工作区目录，UI 只是视图）；
- 模型 profile（窗口/能力/价格）+ 预算总账 + 成本显示；
- scope banner、引用可点击、planner 决策可见可改；
- 测试：HTTP 级、安全回归、工具循环、并发归属、性能基准。

### 阶段 2 · v1.0（6–8 周，可推荐的 Harness）

后台任务与子代理、shell/test runner、MCP、结构化 findings 与导出、缓存账本、评测套件、桌面壳（Tauri）评估。

---

## 4. Phase 0 任务表（可直接排期）

| ID | 任务 | 验收 |
|---|---|---|
| A1 | API session token + Origin/Host/Content-Type guard | 跨源 POST → 403；无 token → 401；`text/plain` → 415 |
| A2 | `permission`/`rootPath` 服务端化；`baseUrl` 仅允许已保存模型 | 请求体带 `full` 或任意 `baseUrl` 无法提权 |
| A3 | 工具 secret 策略 + `search_files` realpath + `read_file` 大小门槛 | `.env`/私钥默认拒绝；symlink 逃逸测试通过；1GB 文件不 OOM |
| A4 | addendum delivered-only baseline | 8 个变更、预算只够 5 个：二次 merge 仍返回 3 |
| A5 | `edit_file` 字面替换 + 原子写 | `$&`/`$$`/`$'`/`$1` 均按字面写入 |
| A6 | 重新合成归档旧对话 + 确认 | 旧对话仍可打开、可导出 |
| A7 | 截断改摘要并显式标记 | 第 101 条有「已摘要/已省略」提示 |
| A8 | Stop + 取消 + 已用时长 | 1s 内回到可输入状态，上游被中止 |
| A9 | 性能速赢 | 2 万文件下筛选输入 <100ms |
| A10 | `git init` + LICENSE + SUBMISSION 占位符 | `git status` 正常，清单可勾 |
| A11 | 真实 Key 缓存探针 | 第二轮 `cached_tokens > 0`，截图进 README |
| A12 | 开屏可跳过、冷启动才展示 | 热启动首屏可交互 <1s |

---

## 5. 需要你拍板的四件事

1. **真相源**：选「磁盘唯一」（工具与上下文操作同一棵树，推荐）还是「浏览器唯一」（删掉写工具，只读镜像）？
2. **流式**：Phase 0 是否就做 SSE，还是先只做取消 + 心跳？
3. **工具审批**：逐次确认 / 会话内 allowlist / 两者都要？
4. **提交**：现在就 `git init` 并准备公开仓库吗？（5 份文档都把它列为阻断项）

---

## 6. 不要改坏的资产

- 确定性序列化（排序、规则块、信封）；
- synth/chat 前缀同一性测试；
- 工具路径的 realpath containment；
- 导入阶段的可见拒绝理由；
- 多工作区 + IndexedDB 本地优先；
- 双语词典完整性与 strict TypeScript；
- 缓存指纹与 `cached_tokens` 归因（应继续放大成 Cache Ledger）。
