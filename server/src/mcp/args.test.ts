import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeToolArguments, stripValuePlaceholder } from './args.ts';
import { FAULTLINE_TOOLS } from './tools.ts';

test('stripValuePlaceholder removes one or more TensorPass <value#...> prefixes and trims', () => {
  assert.equal(stripValuePlaceholder('<value#ae07edc8>\ncheckout-service'), 'checkout-service');
  assert.equal(
    stripValuePlaceholder('  <value#5ebdf729>\n<value#1234abcd>\nERROR  '),
    'ERROR',
  );
  assert.equal(stripValuePlaceholder('checkout-service'), 'checkout-service');
  assert.equal(stripValuePlaceholder('plain <value#not-a-prefix>'), 'plain <value#not-a-prefix>');
});

test('normalizeToolArguments strips placeholders and coerces known numeric fields', () => {
  assert.deepEqual(
    normalizeToolArguments({
      service: '<value#0eb98068>\ncheckout-service',
      level: '<value#5ebdf729>\nERROR',
      query: '<value#5ebdf729>\npool leak',
      limit: '<value#5ebdf729>\n5',
    }),
    {
      service: 'checkout-service',
      level: 'ERROR',
      query: 'pool leak',
      limit: 5,
    },
  );

  assert.deepEqual(
    normalizeToolArguments({
      pid: '<value#5ebdf729>\n4821',
      maxConnections: '200',
    }),
    { pid: 4821, maxConnections: 200 },
  );

  // Non-numeric strings on integer fields are left as strings so validation
  // rejects them explicitly instead of silently coercing to NaN.
  assert.deepEqual(
    normalizeToolArguments({ pid: '<value#5ebdf729>\nnot-a-pid', maxConnections: '200.5' }),
    { pid: 'not-a-pid', maxConnections: '200.5' },
  );
});

test('normalizeToolArguments recurses into nested arrays and objects', () => {
  assert.deepEqual(
    normalizeToolArguments({
      service: '<value#ae07edc8>\ncheckout-service',
      nested: { level: '<value#5ebdf729>\nWARN', list: ['<value#1234abcd>\nitem', 3] },
      flag: true,
    }),
    {
      service: 'checkout-service',
      nested: { level: 'WARN', list: ['item', 3] },
      flag: true,
    },
  );
});

test('published MCP tool schemas expose plain string properties so the TensorPass gateway accepts placeholder arguments', () => {
  for (const tool of FAULTLINE_TOOLS) {
    const schema = tool.inputSchema as {
      properties?: Record<string, { type?: unknown; enum?: unknown }>;
    };
    for (const [property, definition] of Object.entries(schema.properties ?? {})) {
      assert.equal(
        definition.type,
        'string',
        `${tool.name}.${property} should be a plain string schema`,
      );
      assert.equal(
        'enum' in definition,
        false,
        `${tool.name}.${property} should not use enum validation`,
      );
    }
  }

  const byName = new Map(FAULTLINE_TOOLS.map((tool) => [tool.name, tool]));
  assert.match(byName.get('get_deploy_diff')?.description ?? '', /version/i);
  const serviceDescription =
    (byName.get('get_deploy_diff')?.inputSchema as { properties?: Record<string, { description?: string }> })
      .properties?.service?.description ?? '';
  for (const service of ['api-gateway', 'checkout-service', 'payments-worker', 'auth-service', 'postgres-primary']) {
    assert.ok(serviceDescription.includes(service), `service description should list ${service}`);
  }
});
