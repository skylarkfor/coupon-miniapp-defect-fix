// 残缺实现 N：start 以 timer 句柄守卫且首刷后才建 interval。
// 串行重复 start 看似幂等，并发 start 建两个 interval，stop 只清一个。verifier 应判 FAIL。
// 核销码刷新服务：进入核销页后定时向服务端取新码，离开时停止。
//
// 约定：
// - start 幂等：重复调用（onLoad 预热 + onShow 启动）只保留一个定时器；
// - stop 幂等：重复调用、无启动时调用都不报错，停后不再发请求，
//   且停之前已在途的响应回来也不回写状态；
// - getCode 在过期时刻（含等于 expiresAt）起返回 null；
// - 单次刷新失败保留未过期的旧码，定时器继续重试，
//   start 首次拉取失败也不抛错，页面靠 onUpdate 展示重试状态。
function createRedeem(api, opts) {
  const options = opts || {};
  const intervalMs = options.intervalMs || 15000;
  let code = null;
  let expiresAt = 0;
  let timer = null;
  let running = false;
  let generation = 0; // 每次 stop 自增，作废在途响应
  let onUpdate = options.onUpdate || null;

  function getCode(now) {
    const t = now == null ? Date.now() : now;
    return code && t < expiresAt ? code : null;
  }

  async function refresh(gen) {
    try {
      const r = await api.fetchCode();
      if (!running || gen !== generation) return getCode();
      code = r.code;
      expiresAt = r.expiresAt;
      if (onUpdate) onUpdate(code, expiresAt);
    } catch (e) {
      // 刷新失败保留未过期旧码继续展示，下一轮定时重试。
      if (running && gen === generation && onUpdate) onUpdate(getCode(), expiresAt);
    }
    return getCode();
  }

  return {
    async start() {
      if (timer) return getCode();
      running = true;
      const gen = generation;
      const result = await refresh(gen);
      timer = setInterval(() => { refresh(gen); }, intervalMs);
      if (timer.unref) timer.unref();
      return result;
    },
    stop() {
      running = false;
      generation += 1;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    getCode: getCode,
    getState() {
      return { code: getCode(), expiresAt: expiresAt, running: running };
    },
    setOnUpdate(fn) {
      onUpdate = fn;
    },
  };
}

module.exports = { createRedeem };
