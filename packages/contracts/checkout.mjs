const text = (maxLength) => ({ type: 'string', minLength: 1, maxLength });
const items = {
  type: 'object',
  required: ['sku', 'quantity'],
  properties: {
    sku: text(80),
    quantity: { type: 'integer', minimum: 1, maximum: 999 },
  },
};

export const quoteBody = {
  type: 'object',
  required: ['postcode', 'territory', 'delivery', 'provider', 'lines'],
  properties: {
    postcode: text(24),
    territory: text(64),
    delivery: text(40),
    provider: text(40),
    lines: { type: 'array', minItems: 1, maxItems: 100, items },
  },
};

export const orderBody = {
  type: 'object',
  required: [
    ...quoteBody.required,
    'name',
    'email',
    'address',
    'expectedTotalPence',
    'idempotencyKey',
    'quoteToken',
  ],
  properties: {
    ...quoteBody.properties,
    name: text(160),
    email: text(254),
    address: text(350),
    expectedTotalPence: { type: 'integer', minimum: 0 },
    quoteToken: text(100),
    idempotencyKey: { type: 'string', minLength: 16, maxLength: 120 },
  },
};
