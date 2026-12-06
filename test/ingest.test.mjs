import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import http from 'node:http';

const script = resolve('scripts/ingest.mjs');
async function run(dir, url) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [script, '--sync'], { env: { ...process.env, DOCS_DIR: dir, WORKER_URL: url, API_KEY: 'test-secret', BLOB_BASE: 'https://github.com/example/repo/blob/main/docs' } });
    let output = '';
    child.stdout.on('data', b => output += b);
    child.stderr.on('data', b => output += b);
    child.on('close', code => done({ code, output }));
  });
}
test('sync refuses an empty or missing directory without contacting the worker', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rag-test-'));
  try {
    for (const path of [dir, join(dir, 'missing')]) {
      const result = await run(path, 'http://127.0.0.1:1');
      assert.notEqual(result.code, 0);
      assert.doesNotMatch(result.output, /test-secret|fetch failed/);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('sync ingests existing documents and deletes only missing paths', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rag-test-'));
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const part of req) body += part;
    calls.push([req.url, body && JSON.parse(body)]);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url === '/admin/paths' ? { paths: ['docs/accounts/current.md', 'docs/accounts/old.md'] } : { unchanged: true }));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  try {
    await mkdir(join(dir, 'accounts'));
    await writeFile(join(dir, 'accounts/current.md'), '# テスト\n本文');
    const result = await run(dir, `http://127.0.0.1:${server.address().port}`);
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(calls.map(x => x[0]), ['/admin/ingest', '/admin/paths', '/admin/delete']);
    assert.equal(calls[2][1].path, 'docs/accounts/old.md');
    assert.doesNotMatch(result.output, /test-secret/);
  } finally { server.close(); await rm(dir, { recursive: true, force: true }); }
});
