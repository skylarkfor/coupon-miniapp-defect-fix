// 轻量 id 生成：时间 + 自增序号 + 随机段。演示环境够用，
// 生产环境应由服务端签发或用带设备熵的方案。
let counter = 0;

function randomId(prefix) {
  counter = (counter + 1) % 1000000;
  const rand = Math.random().toString(36).slice(2, 10);
  return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + counter.toString(36) + '-' + rand;
}

module.exports = { randomId };
