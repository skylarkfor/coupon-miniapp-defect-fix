# 参考解说明

参考解由工程师编写（2026-12-28），授权 AI 模型训练与
评测并允许改写加工，来源与授权全文见 `SOURCE.md`。

参考解与初始工程同构，仅修改三个业务服务文件，页面与模拟后端未动。
逐缺陷根因与修法：

## 1. 重复下单（services/orderService.js）

根因：防重复的 `submitting` 标志在异步库存校验之后才置位，
双击的两次调用都通过了检查；且请求不带幂等键，服务端无从去重。

修法：按「购买意图」去重而非全局一把锁——
- 在途表以 intentId（或未传时的 payload 指纹）为键，同步登记，
 同一意图并发提交共享同一个 Promise，只发一次请求；
- 不同意图并发各自建单，不互相吞单；
- 幂等键按购买意图生成（intentId 派生 / 随机），同一意图内稳定、
 不同意图必不同，因此买完再买同款不会被服务端误判重复；
 不用 user+sku+amount 拼字段（那会让同款复购被误判）；
- 失败后在途登记清除，同一意图可重试；成功意图短期缓存，
 迟到的重复点击直接返回原订单。缓存上限 100 条、超限淘汰最旧：
 淘汰后同一 intentId 迟到重提会生成新键新单（页面成功后即换新
 intentId 并跳走，UI 上不可达该场景；有界缓存为防长会话内存增长
 的工程取舍）。
- 说明：初始版 submit 前的客户端库存预校验（api.getProduct）
 在参考解中移除，库存与金额校验统一由后端 createOrder 执行
 （错误文案一致、端到端行为保留），避免预检与建单之间的竞态窗口。

## 2. 弱网列表错乱（services/catalogStore.js）

根因：refresh 谁后返回谁生效，旧响应覆盖新结果，旧错误覆盖新状态，
loading 也被旧请求提前关掉。

修法：请求序号令牌——每次 refresh 领取递增序号，
响应回来时序号不是最新就整份丢弃（成功与错误都丢弃），
loading 只由最新请求收尾；最新请求失败保留旧列表并设置 error。

## 3. 核销码刷新失效（services/redeemService.js）

根因：start 每次都新建定时器并覆盖句柄（onLoad 预热 + onShow 启动
必然双开），stop 只能清掉最后一个，先前的定时器泄漏；
getCode 不看过期时间；刷新失败清空旧码；在途响应在 stop 后仍回写。

修法：
- start 幂等：已在运行时直接返回，不再建定时器；
- stop 幂等并自增代次号，作废在途响应，停后不再发请求、不回写；
- getCode 到达过期时刻（含等于 expiresAt）返回 null；
- 刷新失败保留未过期旧码，start 首次失败不抛错、靠定时重试恢复。

## 验证

```sh
sh verifier/run.sh # Windows: verifier\run.cmd
```

初始 workspace 应 FAIL 并复现缺陷（69 项中 34 项 FAIL），参考解
69/69 PASS；43 个残缺/规避实现 mutant（A–AQ：全局锁、确定性键、IPC/raw-fd 伪造、
运行时改写禁改区、计时器劫持、页面 onHide 删除、onUpdate 缺参/失败推 null、
catalog 按 query 缓存、完成缓存不隔离用户、getState 缺字段、submit 同步抛等）
应被 verifier 检出 FAIL，1 套结构不同的正确实现（alt-correct）
应全 PASS。verifier 由父进程判定、候选代码在隔离子进程运行，
结果报文须带一次性挑战 token 并与子进程 stdout 计数交叉复核，
禁改区在子进程退出后再复核哈希；覆盖 process.exit、提前退出、
伪造输出或运行时改写禁改区不能改变判定（残余边界见 verifier/THREAT-MODEL.md）。
