import http from 'node:http';

const proxy = { host: '127.0.0.1', port: 3000 };
const landing = { host: '127.0.0.1', port: 3300 };
const results = [];

function request(target, path, host) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: target.host,
        port: target.port,
        path,
        method: 'GET',
        headers: host ? { host } : undefined,
      },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0, location: res.headers.location ?? '' });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function check(name, actual, expected) {
  const pass = typeof expected === 'function' ? expected(actual) : actual === expected;
  results.push({ name, pass, actual });
}

const imagePath = '/_next/image?url=%2Flanding%2Fpos.webp&w=64&q=75';
check('image web', (await request(proxy, imagePath, 'kopisore.localhost:3000')).status, 404);
check('image admin', (await request(proxy, imagePath, 'admin.localhost:3000')).status, 404);
check('image landing', (await request(landing, imagePath, 'localhost:3300')).status, 404);
const main = await request(proxy, '/', 'localhost:3000');
check('main redirect', main.status, 307);
check('main location', main.location, (value) => value === 'http://localhost:3300/');
check('landing direct', (await request(landing, '/', 'localhost:3300')).status, 200);
check('landing IP literal', (await request(landing, '/', '127.0.0.1:3300')).status, 404);
check('landing trailing dot', (await request(landing, '/', 'localhost.:3300')).status, 404);
check('tenant trailing dot', (await request(proxy, '/login', 'kopisore.localhost.:3000')).status, 404);
check('admin trailing dot', (await request(proxy, '/', 'admin.localhost.:3000')).status, 404);
const tenant = await request(proxy, '/', 'kopisore.localhost:3000');
check('tenant redirect', tenant.status, 307);
check('tenant login', (await request(proxy, '/login', 'kopisore.localhost:3000')).status, 200);
check('tenant unknown', (await request(proxy, '/', 'tidaktahu.localhost:3000')).status, 404);
check('tenant suspended', (await request(proxy, '/', 'bakmi-aceng.localhost:3000')).status, 403);
check('setup owner', (await request(proxy, '/setup-owner?token=x', 'kopisore.localhost:3000')).status, 200);

for (const result of results) {
  process.stdout.write(`${result.pass ? 'PASS' : 'FAIL'} ${result.name}: ${JSON.stringify(result.actual)}\n`);
}
if (results.some((result) => !result.pass)) process.exit(1);
