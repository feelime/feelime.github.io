const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const html = require('node:fs').readFileSync(__dirname + '/../index.html', 'utf8');
const source = html.slice(html.indexOf('const gitee ='), html.indexOf('// 部署缓存标记'));
const base = 'https://gitee.com/feelime/distribution/releases';
const release = tag => {
  const name = 'feelime-' + tag + '-thin.apk';
  return {tag_name: tag, assets: [{name, browser_download_url: base + '/download/' + tag + '/' + name}]};
};
const tick = () => new Promise(resolve => setImmediate(resolve));

async function run(first, releases, saveData = false, whole = false) {
  const gitee = {href: html.match(/data-gitee-thin href="([^"]+)"/)[1],
    setAttribute(key, value) { this[key] = value; }};
  const direct = {dataset: {releaseAsset: 'thin'}};
  const mirror = {};
  const requests = {}, samples = [];
  const buttons = [direct, mirror, gitee];
  direct.parentElement = {querySelectorAll: () => buttons};
  for (const button of buttons) button.classList = {toggle(key, value) { button[key] = value; }};
  const document = {
    querySelector: key => key.includes('gitee') ? gitee : key.includes('mirror') ? mirror : direct,
    querySelectorAll: key => key === '[data-release-asset]' ? [direct] : [],
  };
  const fetch = (url, opts) => {
    if (opts?.headers?.Range) {
      samples.push(url);
      if (whole && url.startsWith(base)) {
        const value = new Uint8Array(128 * 1024);
        value.set([80, 75, 3, 4]);
        return Promise.resolve({status: 200, headers: {get: () => '61284802'},
          body: {getReader: () => ({read: async () => ({value})})}});
      }
      return Promise.resolve({status: 404});
    }
    return new Promise(resolve => { requests[new URL(url).hostname] = resolve; });
  };
  vm.runInNewContext(source, {document, fetch, navigator: {connection: {saveData}},
    URL, AbortController, performance, setTimeout, clearTimeout});
  const github = () => requests['api.github.com']({ok: true, json: () => ({
    tag_name: 'v1.7.0', assets: [{name: 'feelime-v1.7.0-thin.apk', browser_download_url: 'https://github.com/latest.apk'}],
  })});
  const china = () => requests['gitee.com']({ok: !!releases, json: () => releases});
  const order = first === 'github' ? [github, china] : [china, github];
  for (const reply of order) { reply(); await tick(); }
  assert.equal(direct.href, 'https://github.com/latest.apk');
  return {gitee, samples: samples.filter(url => url.startsWith(base))};
}

for (const first of ['github', 'gitee']) {
  test(first + ' first, unpublished thin attachment', async () => {
    const old = release('v1.6.2');
    const {gitee, samples} = await run(first, [release('v1.6.1'), {tag_name: 'v1.7.0', assets: []}, old]);
    assert.equal(gitee.href, old.assets[0].browser_download_url);
    assert.match(gitee.textContent, /v1\.6\.2/);
    assert.deepEqual(samples, []);
  });
  test(first + ' first, matching versions', async () => {
    const latest = release('v1.7.0');
    const {samples} = await run(first, [latest]);
    assert.deepEqual(samples, [latest.assets[0].browser_download_url]);
  });
}
test('Gitee unavailable or missing APK', async () => {
  for (const releases of [null, [], [{tag_name: 'v1.7.0', assets: []}]]) {
    const {gitee, samples} = await run('github', releases);
    assert.equal(gitee.href, base);
    assert.deepEqual(samples, []);
  }
});
test('data saver still shows the available version', async () => {
  const {gitee, samples} = await run('github', [release('v1.6.2')], true);
  assert.match(gitee.textContent, /v1\.6\.2/);
  assert.deepEqual(samples, []);
});

test('matching Gitee APK can win when the server ignores Range', async () => {
  const {gitee} = await run('github', [release('v1.7.0')], false, true);
  assert.equal(gitee.recommended, true);
});
