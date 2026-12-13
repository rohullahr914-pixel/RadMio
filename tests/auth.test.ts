import { test } from 'node:test';
import assert from 'node:assert/strict';
import {credentials,authFailure} from '../lib/auth';
test('registration validation explains password rules and normalizes email',()=>{
 const short=credentials.safeParse({action:'register',email:'a@example.com',password:'short'});
 assert(!short.success);assert.match(short.error.issues[0].message,/at least 12/);
 const valid=credentials.parse({action:'register',email:'  Owner@Example.com ',password:'long-enough-password',company:'  My Co  '});
 assert.equal(valid.email,'owner@example.com');assert.equal(valid.company,'My Co');
 assert(!credentials.safeParse({action:'register',email:'invalid',password:'long-enough-password'}).success);
});
test('auth errors distinguish duplicate accounts from storage failure without exposing details',()=>{
 assert.equal(authFailure({code:'P2002'}).status,409);
 const failure=authFailure(new Error('private database URL and credentials'));
 assert.equal(failure.status,503);assert(!failure.error.includes('credentials'));
});
