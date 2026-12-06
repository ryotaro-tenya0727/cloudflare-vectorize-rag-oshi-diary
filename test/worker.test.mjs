import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import worker from '../src/index.js';

test('search returns content and ask supplies user-facing and evidence rules to the model', async () => {
  const prompts = [];
  const row = { id: 'a', path: 'docs/accounts/account-deletion.md', category: 'accounts', heading: 'アカウント削除 > 利用者から見た振る舞い', content: '日記と推しメンが削除されます。', source_url: 'https://github.com/example/repo' };
  const env = {
    API_KEY: 'test', API_LIMITER: { limit: async () => ({ success: true }) },
    AI: { run: async (model, input) => {
      if (input.text) return { data: [Array(1024).fill(0)] };
      prompts.push(input.messages); return { choices: [{ message: { content: '日記と推しメンが削除されます。[資料1]' } }] };
    } },
    VECTORIZE: { query: async () => ({ matches: [{ id: 'a', score: 1 }] }) },
    DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [row] }) }) }) },
  };
  const call = async route => (await worker.fetch(new Request(`https://example.com/${route}`, { method: 'POST', headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' }, body: JSON.stringify({ question: 'アカウントを削除すると日記や推しメンのデータはどうなる？', category: 'accounts' }) }), env)).json();
  assert.equal((await call('search')).results[0].content, row.content);
  assert.match((await call('ask')).answer, /\[資料1\]/);
  assert.match(prompts[0][0].content, /実装詳細/);
  assert.match(prompts[0][0].content, /未確認/);
});

test('user-facing documents contain no representative internal identifiers', async () => {
  async function walk(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    return (await Promise.all(entries.map(e => e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.md') ? [`${dir}/${e.name}`] : []))).flat();
  }
  const files = await walk('source-docs/docs');
  assert.ok(files.length);
  for (const file of files) assert.doesNotMatch(await readFile(file, 'utf8'), /recommended_members|\bdiaries\b|\busers\b|dependent:\s*destroy|current_user\.destroy|ActiveRecord/i, file);
});
