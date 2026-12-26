const { test } = require('node:test');
const assert = require('node:assert/strict');
const RagEngine = require('../rag-engine.js');
const { handler } = require('../netlify/functions/aimm.js');

const index = new RagEngine.RagIndex(RagEngine.chunkDocument(
  RagEngine.DATASETS.portfolio, 280, 40, 'portfolio',
));

test('hashed vector similarity alone is not grounded evidence', () => {
  const query = 'What is the capital of Neptune?';
  const results = index.search(query, 5).topK;
  assert.ok(results[0].score >= 0.30, 'fixture should reproduce a hash collision');
  assert.equal(results.every(hit => hit.matchedTerms.length === 0), true);
  const generated = RagEngine.GroundedGenerator.generate(query, results);
  assert.equal(generated.abstain, true);
  assert.deepEqual(generated.citations, []);
});

test('lexically supported answer retains citations and relevant sentences', () => {
  const query = 'What does AuthForge do?';
  const generated = RagEngine.GroundedGenerator.generate(query, index.search(query, 5).topK);
  assert.equal(generated.abstain, false);
  assert.match(generated.llmAnswer, /AuthForge/);
  assert.ok(generated.citations.length);
  assert.ok(generated.evidence.every(e => e.matchCount > 0));
});

test('API rejects message objects and arrays rather than coercing them', async () => {
  for (const message of [{ arbitrary: 'text' }, ['AuthForge'], 42, null]) {
    const result = await handler({ httpMethod: 'POST', body: JSON.stringify({ message }) });
    assert.equal(result.statusCode, 400);
  }
});

test('API abstains without calling Gemini when there is no matching evidence', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected external call'); });
  const original = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-placeholder';
  t.after(() => original === undefined ? delete process.env.GEMINI_API_KEY : process.env.GEMINI_API_KEY = original);
  const result = await handler({
    httpMethod: 'POST', body: JSON.stringify({ message: 'What is the capital of Neptune?' }),
  });
  assert.equal(result.statusCode, 200);
  const data = JSON.parse(result.body);
  assert.equal(data.ragGrounded, false);
  assert.deepEqual(data.sources, []);
  assert.equal(globalThis.fetch.mock.callCount(), 0);
});
