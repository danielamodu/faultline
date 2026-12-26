import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeToolArguments, stripValuePlaceholder } from './toolArgs.ts';

test('stripValuePlaceholder removes TensorPass <value#...> prefixes', () => {
  assert.equal(stripValuePlaceholder('<value#ae34f533>\ncheckout-service'), 'checkout-service');
  assert.equal(stripValuePlaceholder('  <value#ae34f533>\n<value#1234abcd>\nERROR '), 'ERROR');
  assert.equal(stripValuePlaceholder('ERROR'), 'ERROR');
});

test('normalizeToolArguments cleans display values and coerces numeric fields', () => {
  assert.deepEqual(
    normalizeToolArguments({
      service: '<value#ae34f533>\ncheckout-service',
      pid: '<value#5ebdf729>\n4821',
      maxConnections: '<value#5ebdf729>\n200',
      query: '<value#5ebdf729>\npool leak',
    }),
    {
      service: 'checkout-service',
      pid: 4821,
      maxConnections: 200,
      query: 'pool leak',
    },
  );
});
