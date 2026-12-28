// 独立验收 verifier（父进程）：node verifier/verify.js <candidateDir>
// 候选代码只在隔离子进程（runner.js）中加载，判定与退出码由本父进程掌握：
// - 结果报文须携带父进程生成、经 env 下发的一次性挑战 token；
// - 父进程独立统计子进程 stdout 的 PASS/FAIL 行，与报文计数交叉复核；
// - 子进程退出后对禁改区文件再复核一遍哈希（运行时改写同样判 FAIL）。
// 候选模块覆盖 process.exit、提前退出、挂死或伪造输出都不能改变判定——
// 子进程未回传完整且与实测输出一致的结果（69 项检查）一律判 FAIL 并以非零退出。
// 残余边界见 THREAT-MODEL.md：同进程候选拥有完整 fs/进程权限，判定隔离是纵深防御。
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { fork } = require('child_process');

const EXPECTED_CHECKS = 69;
const TIMEOUT_MS = 60000;
const target = process.argv[2] || 'workspace';
const runner = path.join(__dirname, 'runner.js');
const challengeToken = crypto.randomBytes(16).toString('hex');

// 禁改区完整性：修复范围仅三个业务服务，其余文件（页面/后端/工具/
// 配置/index/utils）哈希钉死，候选改动或删除直接判 FAIL。
const PINNED_FILES = {
  "app.js": "ca009cd3656eff5449d19dc9531e50570db839dc0d35b224ccd25a7935136280",
  "app.json": "0410581e17b44ffd211a8b3d5ea4b463e2bd3f1c4a999c3a988d763af5a12738",
  "app.wxss": "6e48f3696e624f14046b3fcc54bdeac2c2fa09ea413250448ad94d964aebaa8a",
  "pages/home/home.js": "e1954a48a368147297afcbb6ff7ae22f4848c12caba8c3b2e61f5f79a0c0daca",
  "pages/home/home.json": "4ef8d79456494af28a619efefdb82640e6227cf2351c3a7edc903ec12e21bbd0",
  "pages/home/home.wxml": "af04ea73e304cef48e6dfdc7d683fcf9995aee32d8e30d71a7e77b0528ac2ff4",
  "pages/home/home.wxss": "21f61007c6e3781fb28824e09da4bec9a8bef9bdd2360d4b444b7c2bfacab159",
  "pages/order/order.js": "1dfe40397368be981c734f8ec6ab08bb7edc2498debcea3c808958b7e2da42ba",
  "pages/order/order.json": "20d59b6eb3cf3cf70d311e9f6ba2fed384d17be76f4aeac21ab596621634c6b3",
  "pages/order/order.wxml": "4d14b747f4eaa09270ae93a12f6b4a98e0b3ef2417e46c4f6b95d24da7ea0b17",
  "pages/order/order.wxss": "c86b7d317303b5a037c112ac43993b95869abd48bc27f5e083c29bee5e4ece0a",
  "pages/orders/orders.js": "4cb0943312db9f9e71bd7322734d29a0b8121131c6466b992d817a258620b0a3",
  "pages/orders/orders.json": "e8e9c71c93941a4319d9c4ec708bd95e1a4654bcaf78bcabe707713758d9a6a9",
  "pages/orders/orders.wxml": "4feb69b38a75cd3482af5e9b0639714f9bf4081448e90ec940c2b9f52f473c9b",
  "pages/orders/orders.wxss": "7a76fec072bf27314a0db0f9dac594cab9a1c3ebb9fdb089bd4679aa02d46cc5",
  "pages/redeem/redeem.js": "4bb1265de7b0d86e8ea931e234539782fbb8150e5c1486ef50c59634b217e24a",
  "pages/redeem/redeem.json": "57937dd02886acc4bf7218746c333a0e2b2f9de778c47047854776b1862404c7",
  "pages/redeem/redeem.wxml": "983f6640e4ee441dd031ae4e197c81050e8b1f43b28b9990c9145c9524356ddb",
  "pages/redeem/redeem.wxss": "06b9dc3a1fcaa4d053387755e98017cb7cc49944a9880fb6996f015d792aff93",
  "services/backend.js": "e4affcf7f49eb71efdbf83965b5c337a53704915be92c2090b6a641c90588eee",
  "services/index.js": "3459a788509fec0758b80bcca7957d6db7e4258dbb98fb0555f95a5d4a20338e",
  "sitemap.json": "fe32993c822d70326307df3f362e543127adebf04d841b86a1d66a3aac06ed4d",
  "tools/demo.js": "eca3ba7678349b6e1076d48392b8b0c5114c48e3aa4b5ee9b4406e870c8e194e",
  "tools/harness.js": "96e806d42d617611e73d1a873d48f00c5c93b22518baee04087c7fb352701ea9",
  "utils/format.js": "0ed69cc4aaf57409a9eebbfb136b1383d1b362c17d2d47aa9eaf957289e90058",
  "utils/id.js": "75dde8fb2e27daf94aff23b86d8cd12aaba8e7214a32601ab61a65410634ff45"
};
// project.config.json 不做整文件哈希：微信开发者工具用测试号导入时会
// 改写 appid 并补写工具设置（setting 等），整文件钉死会误杀按 README
// 体验过的正常工作区。改为语义校验稳定字段：文件须存在且为 JSON 对象、
// compileType 须为 miniprogram、libVersion 须为版本字符串、appid（若有）
// 须为非空字符串（touristappid 或测试号均可），且不得用
// miniprogramRoot/srcMiniprogramRoot 把工程根重定向到别处。
// appid/projectname/description/setting/condition 及工具新增字段自由。
function projectConfigViolations() {
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(path.join(path.resolve(target), 'project.config.json'), 'utf8'));
  } catch (e) {
    return [{ rel: 'project.config.json', reason: 'missing-or-invalid-json' }];
  }
  const bad = [];
  const fail = (why) => bad.push({ rel: 'project.config.json', reason: why });
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) fail('not-a-json-object');
  else {
    if (cfg.compileType !== 'miniprogram') fail('compileType-must-be-miniprogram');
    if (typeof cfg.libVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(cfg.libVersion)) fail('libVersion-must-be-version-string');
    if ('appid' in cfg && (typeof cfg.appid !== 'string' || !cfg.appid)) fail('appid-must-be-nonempty-string');
    ['miniprogramRoot', 'srcMiniprogramRoot'].forEach((k) => {
      if (k in cfg && cfg[k] !== '' && cfg[k] !== './') fail(k + '-redirect-not-allowed');
    });
  }
  return bad;
}
function pinnedViolations() {
  const bad = [];
  for (const rel of Object.keys(PINNED_FILES)) {
    try {
      const actual = crypto.createHash('sha256')
        .update(fs.readFileSync(path.join(path.resolve(target), rel))).digest('hex');
      if (actual !== PINNED_FILES[rel]) bad.push({ rel: rel, reason: 'modified' });
    } catch (e) {
      bad.push({ rel: rel, reason: 'missing' });
    }
  }
  return bad;
}
function reportPinned(violation, postRun) {
  const suffix = postRun ? ' (post-run)' : '';
  if (violation.reason === 'missing') {
    console.log('FAIL candidate pinned file missing or unreadable' + suffix + ': ' + violation.rel);
  } else if (violation.rel === 'project.config.json') {
    console.log('FAIL candidate project.config.json invalid' + suffix + ': ' + violation.reason);
  } else {
    console.log('FAIL candidate modified pinned file outside repair scope' + suffix + ': ' + violation.rel);
  }
}
const preViolations = pinnedViolations().concat(projectConfigViolations());
if (preViolations.length) {
  reportPinned(preViolations[0], false);
  process.exit(1);
}
const child = fork(runner, [target], {
  silent: true,
  env: Object.assign({}, process.env, { VERIFIER_TOKEN: challengeToken }),
});
let result = null;
let timedOut = false;
const timer = setTimeout(() => {
  timedOut = true;
  child.kill('SIGKILL');
}, TIMEOUT_MS);

// 父进程独立复核：逐行统计子进程 stdout 的 PASS/FAIL 行（转发保持原输出）
const observed = { pass: 0, fail: 0 };
let stdoutBuf = '';
function countLine(line) {
  if (line.indexOf('PASS ') === 0) observed.pass += 1;
  else if (line.indexOf('FAIL ') === 0) observed.fail += 1;
}
function scanStdout(chunk, flush) {
  stdoutBuf += chunk;
  let idx;
  while ((idx = stdoutBuf.indexOf('\n')) >= 0) {
    countLine(stdoutBuf.slice(0, idx));
    stdoutBuf = stdoutBuf.slice(idx + 1);
  }
  if (flush && stdoutBuf) { countLine(stdoutBuf); stdoutBuf = ''; }
}
child.stdout.on('data', (d) => { process.stdout.write(d); scanStdout(d.toString(), false); });
child.stderr.on('data', (d) => { process.stderr.write(d); });

child.on('message', (msg) => {
  if (msg && msg.token === challengeToken &&
      (msg.type === 'verifier-result' || msg.type === 'verifier-crash')) result = msg;
});
child.on('error', (e) => {
  clearTimeout(timer);
  console.log('FAIL verifier child process error (' + (e && e.message) + ')');
  process.exit(1);
});
child.on('exit', (code) => {
  clearTimeout(timer);
  scanStdout('', true);
  if (timedOut) {
    console.log('FAIL verifier timed out after ' + TIMEOUT_MS + 'ms (candidate hung)');
    process.exit(1);
  }
  const postViolations = pinnedViolations().concat(projectConfigViolations());
  if (postViolations.length) {
    reportPinned(postViolations[0], true);
    process.exit(1);
  }
  if (!result || result.type !== 'verifier-result') {
    console.log('FAIL verifier child exited without a complete result (exit code ' + code + ')');
    process.exit(1);
  }
  if (result.pass + result.fail !== EXPECTED_CHECKS) {
    console.log('FAIL verifier result incomplete: ' + (result.pass + result.fail) + '/' + EXPECTED_CHECKS + ' checks reported');
    process.exit(1);
  }
  if (observed.pass !== result.pass || observed.fail !== result.fail) {
    console.log('FAIL verifier result does not match observed check output (reported ' +
      result.pass + ' passed/' + result.fail + ' failed, observed ' +
      observed.pass + ' PASS / ' + observed.fail + ' FAIL lines)');
    process.exit(1);
  }
  if (result.fail > 0 || code !== 0) process.exit(1);
  process.exit(0);
});
