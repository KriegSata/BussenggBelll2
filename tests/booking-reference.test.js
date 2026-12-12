const {test}=require('node:test');
const assert=require('node:assert/strict');
const {bookingReference}=require('../src/booking-reference');

test('booking references are short and retry a collision without changing existing records',async()=>{
  const existing=new Set(['TB-A1B2C3D4','TB-OLD-UUID-REFERENCE']);
  const choices=['a1b2c3d4','1234abcd'];
  const db={prepare(sql){assert.match(sql,/^SELECT/);return {get:async ref=>existing.has(ref)?{exists:1}:undefined};}};
  assert.equal(await bookingReference(db,()=>Buffer.from(choices.shift(),'hex')),'TB-1234ABCD');
  assert.equal(existing.size,2);
});

test('repeated reference collisions return a retryable error',async()=>{
  let attempts=0;
  const db={prepare(){return {get:async()=>{attempts++;return {exists:1};}};}};
  await assert.rejects(bookingReference(db),{status:409});
  assert.equal(attempts,10);
});
