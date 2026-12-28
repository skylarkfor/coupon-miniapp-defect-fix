# B5 缺陷修复 · 微信小程序 · 中等（券集市）

一道完整的缺陷修复题：优惠券商城小程序三处缺陷
（重复下单、弱网列表竞态、核销码定时器），页面与接口真实联动。

来源：工程师构建（2026-12-28），授权 AI 模型训练与评测
并允许改写加工；业务数据全部虚构，未使用第三方代码或素材。
详见 `SOURCE.md`。

## 目录

- `TASK.md` 任务说明（背景、缺陷现象、保留接口约束、验收方式）
- `workspace/` 初始工程（含缺陷）：4 个页面（首页/确认订单/我的订单/核销码，
 js/wxml/wxss/json 齐全）+ services 层（内存模拟后端、三个业务服务）
 + `tools/` Node 复现替身与演示脚本
- `solution/` 参考解（与 workspace 同构，仅三个业务服务已修复）
- `verifier/` 独立验收：`verify.js` 父进程判定 + `runner.js` 隔离子进程行为检查（候选覆盖 process.exit 不能改变判定）、`mutation-check.js`
 残缺实现检出检查（含 43 个 mutant 样本与 1 套结构不同的正确实现 alt-correct）、`run.sh` / `run.cmd` 一键自验（Linux/macOS / Windows）
- `verifier/THREAT-MODEL.md` verifier 威胁模型边界（规避判定口径）
- `SOURCE.md` 来源与授权说明
- `SOLUTION.md` 参考解根因与修法说明

## 运行（Node >= 18，无第三方依赖）

```sh
# 复现缺陷（初始版应看到三处异常，参考解应全部正常）
node workspace/tools/demo.js
node solution/tools/demo.js

# 验收：初始版 FAIL 复现缺陷，参考解全 PASS，残缺实现被检出
sh verifier/run.sh
# Windows（cmd / PowerShell）：
verifier\run.cmd
# 或单独跑某一候选工程
node verifier/verify.js workspace
node verifier/verify.js solution
node verifier/mutation-check.js
```

把 `workspace/` 或 `solution/` 导入微信开发者工具也可直接运行
小程序本体：需先登录开发者工具，导入时点「测试号」打开
（原始 `project.config.json` 的 touristappid 不能直接打开）。
测试号导入会改写 `project.config.json` 的 appid 并补写工具设置，
verifier 对该文件只做语义校验（compileType/libVersion 等稳定字段），
不会因此误判；模拟后端在 `services/backend.js`，
含虚构商品/库存/用户/订单数据、延迟与失败注入、服务端幂等。
