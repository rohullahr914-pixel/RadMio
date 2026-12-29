import { test } from 'node:test';
import assert from 'node:assert/strict';
import {hash,verify,rank} from '../lib/security';
test('passwords use random salts and verify safely',async()=>{const a=await hash('long-test-password');assert.notEqual(a,await hash('long-test-password'));assert(await verify('long-test-password',a));assert(!await verify('wrong',a));assert(!await verify('anything','bad'));});
test('retrieval returns only relevant supplied sources',()=>{const docs=[{id:'a',title:'Growth pricing',body:'Growth is $299 monthly.'},{id:'b',title:'Shipping',body:'Delivery in three days.'}];assert.deepEqual(rank('Growth pricing',docs).map(d=>d.id),['a']);assert.deepEqual(rank('quantum',docs),[]);});
