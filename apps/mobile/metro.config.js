const fs = require('node:fs');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

/**
 * Windows caps a Node process at ~8k open files. With the Dynamic SDK the graph is ~11k
 * modules and Metro reads its cache with an unbounded Promise.all, which fails with EMFILE.
 * Cap concurrent fs.promises reads/writes and retry EMFILE so large graphs bundle reliably.
 */
(function limitFsConcurrency(max = 256) {
  if (fs.promises.__sidequestLimited) return;
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= max || queue.length === 0) return;
    active++;
    const { run, resolve, reject } = queue.shift();
    run()
      .then(resolve, reject)
      .finally(() => {
        active--;
        next();
      });
  };
  const withRetry = (fn) => async (...args) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn(...args);
      } catch (err) {
        if (err && err.code === 'EMFILE' && attempt < 10) {
          await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
  };
  for (const name of ['readFile', 'writeFile', 'open']) {
    const original = fs.promises[name].bind(fs.promises);
    const retrying = withRetry(original);
    fs.promises[name] = (...args) =>
      new Promise((resolve, reject) => {
        queue.push({ run: () => retrying(...args), resolve, reject });
        next();
      });
  }
  fs.promises.__sidequestLimited = true;
})();

const config = getDefaultConfig(__dirname);

module.exports = withNativeWind(config, { input: './src/global.css' });
