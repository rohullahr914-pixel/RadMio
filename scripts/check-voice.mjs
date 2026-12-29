import assert from 'node:assert/strict';
const base = process.env.TEST_URL || 'http://127.0.0.1:3013';
const response = await fetch(new URL('/api/voice',base), {method:'POST'});
assert.equal(response.status,403);
assert.match((await response.json()).error,/report narration/);
console.log('Conversational voice disabled. Verify report synthesis separately.');
