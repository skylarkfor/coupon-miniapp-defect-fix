# 微信小程序缺陷修复：重复下单 / 弱网列表错乱 / 核销码刷新失效

## 背景

「券集市」是一个优惠券商城微信小程序：首页浏览/搜索优惠券，确认订单页下单，
我的订单页查看订单，核销码页到店出示短时核销码。工程在 `workspace/`，
页面（`pages/`）通过 services 层（`services/`）访问接口：
`backend.js` 是内存模拟后端（商品/库存/用户/订单/核销码数据、延迟与失败注入、
服务端幂等），`orderService.js` / `catalogStore.js` / `redeemService.js`
是三个业务服务，`index.js` 负责装配单例。

最近用户反馈三类缺陷，需要在保留既有功能与模块接口的前提下修复。
修复范围是业务服务层；页面行为、模拟后端（相当于服务端）与验收
verifier 不在修复范围内，不要改动它们来「绕过」问题。

## 缺陷现象（用户反馈）

1. **重复下单**：确认订单页快速双击「提交订单」，会生成两笔相同订单、
   扣两次库存。弱网时更容易触发。期望：同一次购买意图无论点多少次，
   只建一单；但用户买完再买同款、或同时买两件不同的券，都应正常建单；
   下单失败后点重试应能成功。
2. **弱网列表错乱**：首页连续搜索或快速切换分类时，列表偶尔显示的是
   上一次搜索的结果；偶尔明明搜到了却弹错误提示；加载转圈也会提前消失。
   期望：列表永远只认最后一次请求的结果。
3. **核销码刷新失效**：核销码页进出几次后，退出页面后台还在刷码
   （流量与电量异常）；码过期后页面仍展示旧码，店员扫码失败；
   网络抖动时码会突然变空。期望：离开页面彻底停刷，过期码不展示，
   刷新失败时保留未过期的旧码。

## 保留接口约束（不要改签名）

- `createOrderService(api)` → `{ submit(payload), getOrders(), isSubmitting() }`
  - `payload`：`{ userId, skuId, qty, amountCents, intentId }`。
    `intentId` 标识一次购买意图：页面进入时生成、下单成功后换新、
    失败重试沿用。未传 `intentId` 时，相同 payload 的并发提交视为
    同一意图；失败（含响应丢失）后相同 payload 顺序重试仍属同一
    意图、沿用同一幂等键，成功后相同 payload 顺序再提交是新意图。
    意图按用户隔离：不同 userId 即使 intentId 相同也是不同意图。
  - `submit` 返回 Promise<order>；同一意图并发提交只产生一笔订单，
    所有调用方拿到同一结果；不同意图并发互不吞单；意图完成后
    同款复购建新单；失败不留残状态，可重试。意图完成后同一
    intentId 的迟到重复提交，可返回缓存原单，也可沿用同一幂等键
    重调 createOrder 由服务端幂等返回原单；两种写法都须保证后端
    只有一单、调用方拿到同一 orderId、isSubmitting 归零。
    本地 `getOrders()` 不得重复列同一订单：同一 orderId 在本地
    订单列表中至多出现一次（迟到重提沿用幂等键重调 createOrder
    时，须按 orderId 去重后再入列）。
  - 传给后端的 `idempotencyKey` 必须按购买意图生成并在同一意图内稳定，
    不能用 userId/skuId/amount 等业务字段拼凑（否则同款复购会被
    服务端误判为重复请求）。
  - `isSubmitting()` 在提交在途期间（含刚调用 `submit` 的瞬间）为 true，
    全部完成或失败后为 false（重复提交不泄漏计数）。
  - `api` 方法同步抛错与异步 reject 同等按失败处理：`submit` 始终
    返回 Promise，失败不留残状态。对非法 payload（null、缺 skuId）
    同样须返回 Promise 并异步 reject，不得在调用瞬间同步抛错。
    重试须重新调用 `createOrder` 并沿用同一幂等键（不以查单代替重提）。
- `createCatalogStore(api)` → `{ refresh(query), getState() }`
  - `getState()`：`{ items, loading, error, query }`。
  - 只接受最新一次 `refresh` 的结果：旧请求的成功不覆盖新列表，
    旧请求的错误不覆盖新状态；`loading` 只由最新请求决定，
    旧请求先完成不能把 loading 提前关掉。每次 `refresh` 都必须
    实际调用 `fetchItems` 发起请求，不得按 query 缓存成功结果
    跳过请求（下拉刷新须反映服务端最新列表/库存）。
  - 最新请求失败时保留上一份列表并设置 `error`；之后刷新成功清除 error。
    同一 query 重叠刷新同样只认最后一次；`getState().query` 始终为
    最新一次 refresh 的 query；`fetchItems` 同步抛错按失败处理。
- `createRedeem(api, { intervalMs, onUpdate })` →
  `{ start(), stop(), getCode(now), getState(), setOnUpdate(fn) }`
  - `start()` 幂等：页面 onLoad 预热与 onShow 都会调用，重复/并发
    调用只保留一个定时器并共享同一次首刷结果；首次拉取失败（含
    同步抛错、挂死）不抛错，定时器继续重试。
  - `stop()` 幂等：重复调用、未启动时调用都不报错；停后不再发请求，
    且停之前已在途的响应回来不回写状态（stop 后重新 start 亦然）。
    stop 后保留未过期旧码供展示，从未启动时返回 `null`。
  - `getCode(now)`：未过期返回码；到达过期时刻（含等于 `expiresAt`）
    起返回 `null`；从未启动时返回 `null`。`getState()` 返回
    `{ code, expiresAt, running }`，code 同样过滤过期；`running`
    在 start 后为 true、stop 后为 false，`expiresAt` 为当前码的
    过期时间戳。
  - 单次刷新失败保留未过期的旧码，不清空展示；`onUpdate(code,
    expiresAt)` 在成功与失败时都回调，code 统一过滤过期（过期
    回调 null 清页面，永不推送已过期码）。第二参 `expiresAt` 为
    该码的过期时间戳（失败保留旧码时传旧码的 `expiresAt`），页面
    据此渲染倒计时。`code` 为 `null` 时（过期回调）第二参不参与
    页面渲染，可传旧码的 `expiresAt` 或 `0`，两种写法均可。
    重叠刷新只认最新一次。
- `api` 接口（模拟后端已实现，修复时不要改后端语义）：
  `fetchItems(query)`、`getProduct(skuId)`、`createOrder(payload)`、
  `listOrders(userId)`、`fetchCode(userId)`。服务端按
  `userId + idempotencyKey` 幂等建单、扣库存，并校验金额与
  商品价格一致。

## 环境与复现

Node.js >= 18，无第三方依赖，不需要微信开发者工具。

```sh
cd workspace
node tools/demo.js        # 一键复现三个缺陷（页面级，带 Page/wx 替身）
```

也可以把 `workspace/` 导入微信开发者工具手动体验：先登录开发者工具，
导入时点「测试号」打开（原始 touristappid 不能直接打开；测试号改写
`project.config.json` 的 appid 与工具设置不影响 verifier 判定）。
首页搜「饮品」后立刻搜「美食」、确认订单页双击提交、核销码页进出几次。

## 验收方式

```sh
node verifier/verify.js workspace   # 修复你的 workspace，应全部 PASS
# Windows 一键自验：verifier\run.cmd（Linux/macOS: sh verifier/run.sh）
```

verifier 为独立行为检查（随机化 payload、注入假接口与页面联动），
覆盖功能、回归与边界；不完整实现与规避测试不通过，
满足上述接口约定的不同正确实现均可通过。
交付时请附每个缺陷的根因与修法说明。
