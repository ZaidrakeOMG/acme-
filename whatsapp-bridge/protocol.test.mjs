import test from 'node:test';
import assert from 'node:assert/strict';
import { authorized, validMessage, result } from './protocol.mjs';
test('requires a strong bearer secret', () => {
  const secret = 'a'.repeat(40);
  assert.equal(authorized('Bearer ' + secret, secret), true);
  assert.equal(authorized('Bearer ' + 'b'.repeat(40), secret), false);
  assert.equal(authorized(undefined, secret), false);
  assert.equal(authorized('Bearer x', 'x'), false);
});
test('validates single individual E.164 and nonempty bounded message', () => {
  assert.ok(validMessage({telefono:'+528711234567',texto:'ACMA'}));
  for (const telefono of ['123', '+52@ g.us', '+123;456', '+012345678']) assert.ok(!validMessage({telefono,texto:'ACMA'}));
  assert.ok(!validMessage({telefono:'+528711234567',texto:' '.repeat(20)}));
  assert.ok(!validMessage({telefono:'+528711234567',texto:'x'.repeat(4097)}));
});
test('accepted is not delivered', () => assert.deepEqual(result('enviado','','abc'), {estado:'enviado',codigo_error:'',mensaje_id:'abc'}));
