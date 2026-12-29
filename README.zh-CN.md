# Tokmeter for T3 Code

[English](README.md) · v0.1.0-beta.2

**适用于 T3 Code 桌面端的非官方自定义前端补丁。** 本项目独立开发，与 T3 Tools, Inc. 无隶属关系，未经其背书，也不由其维护。

每轮结束后，耗时旁和右侧 Context 区域会显示综合输出速度。鼠标悬停或用 Tab 聚焦数字，可查看模型、用量、时间和误差提示。界面跟随应用语言，中文环境显示简体中文，其余显示英文。

![Tokmeter 在 T3 Code 对话时间线和侧边栏中的效果](docs/tokmeter.gif)

*演示使用 T3 Code 测试环境，聊天内容和测速数据均为模拟样例。*

## 为什么工具多跑 7 秒，速度却没变？

![模拟对话，工具从 3 秒延长到 10 秒，综合速度保持 100 tok/s](docs/turn-zh.gif)

左边是模拟时间线，右边是用同一份数据渲染的真实组件。整轮先等 1 秒才进入服务商计时，所以右侧的整轮耗时比图中长 1 秒。

**700 个输出 token ÷（10 秒服务商用时 − 3 秒工具）≈ 100 tok/s。** 推理用了 2 秒，正文用了 5 秒。700 已含 200 个推理 token，不能再加一次。工具延长到 10 秒后，分母仍是 17 − 10 = 7 秒。直接拿服务商全程去除，读数就会从 70.0 降到 41.2。

### 哪些误差能消除？

| 把同一轮对话改一点 | 读数 | 原因 |
| --- | ---: | --- |
| 工具执行 3、10、30 或 60 秒 | 100.0 tok/s | 已记录的独占暂停都能扣除 |
| 另有 1 秒未记录的等待 | 87.5 tok/s | 700 ÷ 8 |
| 另有 3 秒未记录的等待 | 70.0 tok/s | 700 ÷ 10 |

这是可复算的模拟实验。运行 `npm test` 会验证上述 4 × 3 种组合。实际使用中，前端看不到的排队、处理输入和网络耗时没法可靠拆掉。首字前也可能一直在推理，直接扣掉等到首字的时间反而会算高。

**实测覆盖范围。** 开发时用 33 条历史 CLI 记录重建输入，包含 Codex 17 条、Claude 8 条、DeepSeek 8 条。其中 2 条能合并推理和正文区间，31 条借用 CLI 事件时间估算。复算验证了算式，无法验证服务端真实解码速度。原始会话不随包提供。

[查看计算代码](src/tokenSpeed.ts) · [测试样例](tests/speed.test.mjs) · [T3 用量定义](https://github.com/pingdotgg/t3code/blob/f639fc460d0caf1ef154575f172d4320dced6e48/packages/contracts/src/providerRuntime.ts#L56-L85) · [NVIDIA AIPerf 流式测速定义](https://docs.nvidia.com/aiperf/reference/ai-perf-metrics-reference)

## 本地试用

适配 [0.1.19-nightly.20261228.6952](https://github.com/pingdotgg/t3code/tree/f639fc460d0caf1ef154575f172d4320dced6e48)。其他桌面版本可能不兼容。自定义前端能访问会话并调用桌面功能，加载前请先检查源码和脚本。

已在 macOS 使用 Node 24.23.0 和 npm 测试。上游可能提示推荐 Node 26.15.1。需要 Bash、Git、curl、tar 和 rsync。首次构建会联网下载固定版本的上游源码和依赖，请预留几 GB 空间。

```sh
npm ci --ignore-scripts
npm test
npm run build
npm run smoke  # 可选，需要 Google Chrome
```

1. 在桌面端选择 **View → Use Custom Frontend…**，选中包含 index.html 的 **dist 文件夹**。使用期间请保留这个目录。
2. 在 **设置 → 外观 → 综合速度（TPS）** 开关显示。右侧栏还需开启 Context。
3. 要恢复原版，先选 **View → Restore Bundled Frontend**，再删除目录。重新构建已选目录可能触发界面刷新。桌面端升级不会自动更新补丁。

## 怎么看读数

- **≈ tok/s** 表示主智能体上报的总输出量（可能包含工具调用参数）除以估算的生成秒数。已上报的推理 token 只计一次，中英文使用同一公式。新一轮执行时，侧栏可能仍显示上一轮。
- OpenCode 无工具调用且推理和正文时间完整时，重叠部分只计一次。其他情况下可从服务商上报的时长中扣除已知工具及等待区间，保留观测到的同时输出。提示词处理、未上报的停顿、批量返回和工具并行都会影响估算。等到首字的时间单独列出。
- **只有 tok** 表示有用量但时间不足以测速。可尝试展开工作摘要加载记录。缺少用量时可能没有读数。建议在同一服务商、同一计时方式下比较。

## 维护与隐私

构建后安装 Chrome 和 FFmpeg，运行 `TOKMETER_DEMO=1 npm run smoke` 可重新生成两张动图。

Tokmeter 不增加遥测或模型请求。它读取已有用量和事件，在内存中保留有限的时间样本，在本地保存显示偏好。上游应用原有网络行为仍然存在。测试使用模拟数据，反馈问题时请勿附上真实会话或私人日志。

升级时独立核对上游源码和校验值，更新 scripts/upstream.env 与 patches/integration.patch，再跑完整验证。构建会替换 .work/t3。校验失败会停止，请检查来源再清理旧缓存。安装 zip 和 shasum 后运行 `npm run bundle`，即可在 artifacts/ 生成源码压缩包和校验文件。CI 仅验证和归档源码。

[MIT 许可](LICENSE) · [上游许可](NOTICE) · [商标政策](https://github.com/pingdotgg/t3code/blob/f639fc460d0caf1ef154575f172d4320dced6e48/TRADEMARK.md)。保留上游品牌的构建产物仅供本地使用。源码包不含上游完整应用、标志或编译后的前端。
