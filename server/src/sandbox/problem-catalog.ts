export interface ProblemClue {
  level: number;
  badge: string;
  title: string;
  text: string;
}

export interface ProblemCheckMeta {
  checkType: 'diagnostic' | 'full_fix';
  checkKey: string;
  description: string;
}

export interface ProblemDefinition {
  key: string;
  title: string;
  department: 'backend' | 'frontend';
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  category: 'logic_bug' | 'security_vulnerability' | 'misconfiguration';
  targetFile: string;
  serviceLabel: string;
  briefing: string;
  goal: string;
  issueRepoRef: string;
  checks: ProblemCheckMeta[];
  clues: ProblemClue[];
  solutionDiff: string[];
  files: Record<string, string>;
}

export const PROBLEM_CATALOG: ProblemDefinition[] = [
  {
    key: 'inventory-underflow',
    title: 'OmniCart Inventory Underflow',
    department: 'backend',
    difficulty: 'beginner',
    category: 'logic_bug',
    targetFile: 'src/index.js',
    serviceLabel: 'omnicart-inventory-api (:3000)',
    briefing:
      'P1 Incident #8492: High-traffic checkout bursts allow SKU inventory counts to drop below zero in src/index.js.',
    goal: 'Replace the flawed stock guard so checkout checks item.stock >= quantity before decrementing.',
    issueRepoRef: 'omnicart-inventory-api/variants/underflow-bug',
    checks: [
      {
        checkType: 'diagnostic',
        checkKey: 'diagnostic_inventory_guard',
        description: 'Rejects insufficient stock surge orders (stock=2, qty=5) with HTTP 400',
      },
      {
        checkType: 'full_fix',
        checkKey: 'full_fix_inventory_underflow',
        description: 'Preserves non-negative stock across sequential checkout allocations',
      },
    ],
    clues: [
      {
        level: 1,
        badge: 'CLUE 1 · NUDGE',
        title: 'Inspect Checkout Route',
        text: 'Open src/index.js and inspect the POST /checkout handler just before item.stock is decremented.',
      },
      {
        level: 2,
        badge: 'CLUE 2 · TARGET LINE',
        title: 'Replace Always-True Guard',
        text: 'Look for `if (true)` in POST /checkout — it bypasses the insufficient-stock branch completely.',
      },
      {
        level: 3,
        badge: 'CLUE 3 · DIRECT FIX',
        title: 'Check Available Stock',
        text: 'Change `if (true)` to `if (item.stock >= quantity)` so over-allocation returns HTTP 400.',
      },
    ],
    solutionDiff: [
      '-  if (true) {',
      '+  if (item.stock >= quantity) {',
      '     item.stock -= quantity;',
      '     return res.json({ success: true, remainingStock: item.stock });',
      '   }',
      '   return res.status(400).json({ error: "Insufficient stock for requested item" });',
    ],
    files: {
      'package.json': JSON.stringify(
        {
          name: 'omnicart-inventory-api',
          version: '1.0.0',
          main: 'src/index.js',
          scripts: {
            start: 'node src/index.js',
            check: 'node verification/check.js',
            test: 'node verification/check.js',
          },
        },
        null,
        2,
      ),
      'src/index.js': `const express = require('express');
const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;

const initialInventory = {
  "ITEM-001": { id: "ITEM-001", name: "Wireless Ergonomic Mouse", stock: 5 },
  "ITEM-002": { id: "ITEM-002", name: "Mechanical Gaming Keyboard", stock: 2 }
};

let inventory = JSON.parse(JSON.stringify(initialInventory));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/inventory/:itemId', (req, res) => {
  const item = inventory[req.params.itemId];
  if (!item) return res.status(404).json({ error: 'Item not found' });
  res.json(item);
});

app.post('/checkout', (req, res) => {
  const { itemId, quantity } = req.body;

  if (!itemId || typeof quantity !== 'number' || quantity <= 0) {
    return res.status(400).json({ error: 'Invalid checkout payload' });
  }

  const item = inventory[itemId];
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }

  // BUG: Flawed inventory check allows negative stock underflow
  if (true) { // TODO: Replace with item.stock >= quantity
    item.stock -= quantity;
    return res.json({
      success: true,
      message: 'Checkout processed',
      remainingStock: item.stock
    });
  }

  return res.status(400).json({ error: 'Insufficient stock for requested item' });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(\`OmniCart inventory API running on port \${PORT}\`));
}

module.exports = app;
`,
      'verification/check.js': `const assert = require('assert');
console.log('Run Check executes the server-side OmniCart Inventory regression suite.');
assert.strictEqual(typeof require('../src/index.js'), 'function');
`,
    },
  },
  {
    key: 'storefront-cart',
    title: 'OmniCart Storefront Cart & Rounding',
    department: 'frontend',
    difficulty: 'beginner',
    category: 'logic_bug',
    targetFile: 'src/stores/cartStore.js',
    serviceLabel: 'omnicart-storefront-ui',
    briefing:
      'P1 Incident #8493: Cart items mutate in-place (breaking UI reactivity) and coupon discounts leak IEEE-754 float errors.',
    goal: 'Clone items immutably with spread syntax in cartStore.js and round applyCoupon() to 2 decimal places in pricing.js.',
    issueRepoRef: 'omnicart-storefront-ui/variants/render-bug-01',
    checks: [
      {
        checkType: 'diagnostic',
        checkKey: 'diagnostic_cart_immutability',
        description: 'CartStore.addItem() produces a new immutable items array reference',
      },
      {
        checkType: 'full_fix',
        checkKey: 'full_fix_storefront_cart',
        description: 'applyCoupon(29.99, 15) returns exact 2-decimal total (25.49)',
      },
    ],
    clues: [
      {
        level: 1,
        badge: 'CLUE 1 · NUDGE',
        title: 'Inspect State & Pricing Files',
        text: 'Check src/stores/cartStore.js for in-place mutations and src/utils/pricing.js for decimal precision.',
      },
      {
        level: 2,
        badge: 'CLUE 2 · TARGET LINE',
        title: 'Avoid Array.push()',
        text: 'React/Zustand selectors check reference equality (`!==`). Mutating `this.items.push(...)` keeps the same reference.',
      },
      {
        level: 3,
        badge: 'CLUE 3 · DIRECT FIX',
        title: 'Immutable Spread & Cent Rounding',
        text: 'Use `this.items = [...this.items, { ...newItem, quantity: newItem.quantity || 1 }];` and `Math.round(total * 100) / 100`.',
      },
    ],
    solutionDiff: [
      '-  this.items.push({ ...newItem, quantity: newItem.quantity || 1 });',
      '+  this.items = [...this.items, { ...newItem, quantity: newItem.quantity || 1 }];',
      '',
      '-  return subtotal - (subtotal * (validPercent / 100));',
      '+  return Math.round((subtotal - (subtotal * (validPercent / 100))) * 100) / 100;',
    ],
    files: {
      'package.json': JSON.stringify(
        {
          name: 'omnicart-storefront-ui',
          version: '1.0.0',
          scripts: {
            start: 'node src/index.js',
            check: 'node verification/check.js',
            test: 'node verification/check.js',
          },
        },
        null,
        2,
      ),
      'src/stores/cartStore.js': `class CartStore {
  constructor(initialItems = []) {
    this.items = [...initialItems];
    this.coupon = null;
    this.listeners = new Set();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    for (const listener of this.listeners) {
      listener(this.getState());
    }
  }

  getState() {
    return { items: this.items, coupon: this.coupon };
  }

  addItem(newItem) {
    if (!newItem || !newItem.id) return;
    const existingIndex = this.items.findIndex((i) => i.id === newItem.id);
    if (existingIndex >= 0) {
      this.items = this.items.map((item, idx) =>
        idx === existingIndex
          ? { ...item, quantity: (item.quantity || 1) + (newItem.quantity || 1) }
          : item
      );
    } else {
      // BUG: Direct array mutation keeps same reference!
      this.items.push({ ...newItem, quantity: newItem.quantity || 1 });
    }
    this.notify();
  }

  setCoupon(coupon) {
    this.coupon = coupon;
    this.notify();
  }
}

module.exports = {
  CartStore,
  createCartStore: (initialItems) => new CartStore(initialItems),
};
`,
      'src/utils/pricing.js': `function calculateSubtotal(items) {
  if (!Array.isArray(items)) return 0;
  return items.reduce((acc, item) => acc + (item.price || 0) * (item.quantity || 1), 0);
}

function applyCoupon(subtotal, discountPercent) {
  if (typeof subtotal !== 'number' || isNaN(subtotal) || subtotal < 0) return 0;
  if (!discountPercent || discountPercent <= 0) return subtotal;
  const validPercent = Math.min(100, Math.max(0, discountPercent));
  // BUG: Missing 2-decimal rounding (29.99 * 0.85 = 25.491499999999997)
  return subtotal - (subtotal * (validPercent / 100));
}

module.exports = { calculateSubtotal, applyCoupon };
`,
      'src/components/CartDrawer.js': `const { calculateSubtotal, applyCoupon } = require('../utils/pricing');

class CartDrawerController {
  constructor(cartStore) {
    this.cartStore = cartStore;
    this.cachedTotal = 0;
  }

  computeTotal() {
    const state = this.cartStore.getState();
    const subtotal = calculateSubtotal(state.items);
    const discount = state.coupon ? (state.coupon.discountPercent || 0) : 0;
    this.cachedTotal = applyCoupon(subtotal, discount);
    return this.cachedTotal;
  }

  isCheckoutEnabled() {
    const total = this.computeTotal();
    return typeof total === 'number' && !isNaN(total) && total > 0;
  }
}

module.exports = { CartDrawerController };
`,
      'src/index.js': `const { createCartStore } = require('./stores/cartStore');
const { CartDrawerController } = require('./components/CartDrawer');
const { calculateSubtotal, applyCoupon } = require('./utils/pricing');
module.exports = { createCartStore, CartDrawerController, calculateSubtotal, applyCoupon };
`,
    },
  },
  {
    key: 'auth-token-bypass',
    title: 'Auth Token Expiry & Role Bypass',
    department: 'backend',
    difficulty: 'intermediate',
    category: 'security_vulnerability',
    targetFile: 'src/auth.js',
    serviceLabel: 'identity-gateway (:3001)',
    briefing:
      'P1 Security Incident #9104: Expired tokens still pass authorization and clients can escalate privileges via the x-role HTTP header.',
    goal: 'Reject expired tokens (token.exp <= nowMs) with 401 and verify role exclusively from token.role (never req.headers["x-role"]).',
    issueRepoRef: 'identity-gateway/variants/role-bypass',
    checks: [
      {
        checkType: 'diagnostic',
        checkKey: 'diagnostic_token_expiry',
        description: 'Rejects expired session tokens with status 401 TOKEN_EXPIRED',
      },
      {
        checkType: 'full_fix',
        checkKey: 'full_fix_role_enforcement',
        description: 'Ignores forged x-role header and enforces token.role === requiredRole (403 otherwise)',
      },
    ],
    clues: [
      {
        level: 1,
        badge: 'CLUE 1 · NUDGE',
        title: 'Never Trust Client Headers',
        text: 'Inspect verifyAccess() in src/auth.js. Which field determines the caller role — the signed token or the request header?',
      },
      {
        level: 2,
        badge: 'CLUE 2 · TARGET LINE',
        title: 'Missing Expiry Check',
        text: 'Check whether `token.exp` is ever compared against `nowMs`. Expired tokens must fail with status 401.',
      },
      {
        level: 3,
        badge: 'CLUE 3 · DIRECT FIX',
        title: 'Enforce Signed Claims Only',
        text: 'Add `if (!token.exp || token.exp <= nowMs) return { allowed: false, status: 401, error: "TOKEN_EXPIRED" };` and read `const role = token.role;` directly.',
      },
    ],
    solutionDiff: [
      '+  if (typeof token.exp !== "number" || token.exp <= nowMs) {',
      '+    return { allowed: false, status: 401, error: "TOKEN_EXPIRED" };',
      '+  }',
      '-  const role = (headers && headers["x-role"]) || token.role;',
      '+  const role = token.role;',
      '   if (role !== requiredRole) {',
      '     return { allowed: false, status: 403, error: "FORBIDDEN" };',
      '   }',
    ],
    files: {
      'package.json': JSON.stringify(
        {
          name: 'identity-gateway',
          version: '1.0.0',
          main: 'src/auth.js',
          scripts: {
            check: 'node verification/check.js',
            test: 'node verification/check.js',
          },
        },
        null,
        2,
      ),
      'src/auth.js': `/**
 * Identity Gateway access control middleware.
 * Validates a decoded JWT token payload before granting access to protected endpoints.
 */
function verifyAccess(token, requiredRole, headers = {}, nowMs = Date.now()) {
  if (!token || typeof token !== 'object') {
    return { allowed: false, status: 401, error: 'MISSING_TOKEN' };
  }

  // BUG 1: Token expiration (token.exp) is never checked!

  // BUG 2: Trusts attacker-controlled x-role header over verified token.role!
  const role = (headers && headers['x-role']) || token.role;

  if (role !== requiredRole) {
    return { allowed: false, status: 403, error: 'FORBIDDEN' };
  }

  return { allowed: true, status: 200, role };
}

module.exports = { verifyAccess };
`,
      'src/index.js': `const { verifyAccess } = require('./auth');
module.exports = { verifyAccess };
`,
    },
  },
  {
    key: 'rate-limiter-bypass',
    title: 'Rate-Limiter Off-By-One & Burst Bypass',
    department: 'backend',
    difficulty: 'intermediate',
    category: 'misconfiguration',
    targetFile: 'src/rateLimit.js',
    serviceLabel: 'edge-throttle (:8081)',
    briefing:
      'P2 Incident #9210: API callers exceed quota limits by 1 request per window and can reset their counter using negative request costs.',
    goal: 'Reject non-positive/NaN costs with 400 and block requests whenever bucket.count + cost > limit (no off-by-one overflow).',
    issueRepoRef: 'edge-throttle/variants/off-by-one',
    checks: [
      {
        checkType: 'diagnostic',
        checkKey: 'diagnostic_invalid_cost',
        description: 'Rejects negative, zero, or NaN request costs with HTTP 400',
      },
      {
        checkType: 'full_fix',
        checkKey: 'full_fix_quota_boundary',
        description: 'Strictly enforces bucket.count + cost <= limit with HTTP 429 when exceeded',
      },
    ],
    clues: [
      {
        level: 1,
        badge: 'CLUE 1 · NUDGE',
        title: 'Test Cost Validation',
        text: 'What happens in consumeQuota() when a client passes `cost = -5` or `cost = 0`?',
      },
      {
        level: 2,
        badge: 'CLUE 2 · TARGET LINE',
        title: 'Fix Off-By-One Comparison',
        text: 'Look at `if (bucket.count <= limit)`. When `bucket.count === limit`, one extra request still slips through!',
      },
      {
        level: 3,
        badge: 'CLUE 3 · DIRECT FIX',
        title: 'Check Input & Exact Quota',
        text: 'Reject `typeof cost !== "number" || !Number.isFinite(cost) || cost <= 0` with 400, and check `if (bucket.count + cost > limit)` to return 429.',
      },
    ],
    solutionDiff: [
      '+  if (typeof cost !== "number" || !Number.isFinite(cost) || cost <= 0) {',
      '+    return { allowed: false, status: 400, remaining: Math.max(0, limit - bucket.count) };',
      '+  }',
      '-  if (bucket.count <= limit) {',
      '+  if (bucket.count + cost <= limit) {',
      '     bucket.count += cost;',
      '     return { allowed: true, status: 200, remaining: limit - bucket.count };',
      '   }',
    ],
    files: {
      'package.json': JSON.stringify(
        {
          name: 'edge-throttle',
          version: '1.0.0',
          main: 'src/rateLimit.js',
          scripts: {
            check: 'node verification/check.js',
            test: 'node verification/check.js',
          },
        },
        null,
        2,
      ),
      'src/rateLimit.js': `/**
 * Sliding-window token bucket rate limiter helper.
 */
function consumeQuota(bucket, limit, cost = 1) {
  if (!bucket || typeof bucket.count !== 'number') {
    return { allowed: false, status: 500, remaining: 0 };
  }

  // BUG 1: Missing validation allows negative/zero/NaN costs to decrement the counter!

  // BUG 2: Off-by-one allows bucket.count === limit (and ignores cost > remaining)!
  if (bucket.count <= limit) {
    bucket.count += cost;
    return { allowed: true, status: 200, remaining: Math.max(0, limit - bucket.count) };
  }

  return { allowed: false, status: 429, remaining: 0 };
}

module.exports = { consumeQuota };
`,
      'src/index.js': `const { consumeQuota } = require('./rateLimit');
module.exports = { consumeQuota };
`,
    },
  },
  {
    key: 'checkout-tampering',
    title: 'Checkout Price Tampering & XSS Guard',
    department: 'frontend',
    difficulty: 'advanced',
    category: 'security_vulnerability',
    targetFile: 'src/checkout.js',
    serviceLabel: 'omnicart-checkout-web',
    briefing:
      'P1 Security Incident #9408: Order summaries render raw HTML from promo codes (XSS) and trust client-submitted unitPrice values.',
    goal: 'Escape HTML special characters (& < > " \') in formatPromoLabel() and always look up authoritative prices from catalog in calculateOrderTotal().',
    issueRepoRef: 'omnicart-checkout-web/variants/xss-price-tamper',
    checks: [
      {
        checkType: 'diagnostic',
        checkKey: 'diagnostic_xss_escape',
        description: 'Escapes <script>, quotes, and ampersands in promo label output',
      },
      {
        checkType: 'full_fix',
        checkKey: 'full_fix_price_integrity',
        description: 'Ignores tampered client unitPrice, rejects invalid quantities, and computes exact catalog total',
      },
    ],
    clues: [
      {
        level: 1,
        badge: 'CLUE 1 · NUDGE',
        title: 'Two Separate Trust Violations',
        text: 'Open src/checkout.js. Both formatPromoLabel() and calculateOrderTotal() blindly trust user-supplied input.',
      },
      {
        level: 2,
        badge: 'CLUE 2 · TARGET LINE',
        title: 'Escape Output & Ignore unitPrice',
        text: 'Replace `& < > " \'` with HTML entities in formatPromoLabel(), and remove `item.unitPrice` fallback in calculateOrderTotal().',
      },
      {
        level: 3,
        badge: 'CLUE 3 · DIRECT FIX',
        title: 'Validate Quantity & Catalog Lookup',
        text: 'Require `Number.isInteger(item.quantity) && item.quantity > 0` and compute `Math.round(catalog[item.sku] * item.quantity * 100) / 100`.',
      },
    ],
    solutionDiff: [
      '-  return `<span>Promo: ${rawCode}</span>`;',
      '+  const safe = String(rawCode).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\'/g, "&#39;");',
      '+  return `<span>Promo: ${safe}</span>`;',
      '',
      '-  const price = item.unitPrice ?? catalog[item.sku] ?? 0;',
      '+  const price = catalog[item.sku];',
      '+  if (typeof price !== "number" || !Number.isInteger(item.quantity) || item.quantity <= 0) throw new Error("INVALID_ITEM");',
    ],
    files: {
      'package.json': JSON.stringify(
        {
          name: 'omnicart-checkout-web',
          version: '1.0.0',
          main: 'src/checkout.js',
          scripts: {
            check: 'node verification/check.js',
            test: 'node verification/check.js',
          },
        },
        null,
        2,
      ),
      'src/checkout.js': `/**
 * Checkout promo rendering & order pricing helpers.
 */
function formatPromoLabel(rawCode) {
  // BUG 1: Raw HTML interpolation enables reflected XSS!
  return \`<span>Promo: \${rawCode}</span>\`;
}

function calculateOrderTotal(catalog, items) {
  if (!Array.isArray(items)) return 0;
  let total = 0;
  for (const item of items) {
    // BUG 2: Trusts client-supplied unitPrice and does not validate positive integer quantity!
    const price = item.unitPrice !== undefined ? item.unitPrice : catalog[item.sku];
    total += price * item.quantity;
  }
  return Math.round(total * 100) / 100;
}

module.exports = { formatPromoLabel, calculateOrderTotal };
`,
      'src/index.js': `const { formatPromoLabel, calculateOrderTotal } = require('./checkout');
module.exports = { formatPromoLabel, calculateOrderTotal };
`,
    },
  },
];

export function findProblemByKey(key: string): ProblemDefinition | undefined {
  return PROBLEM_CATALOG.find((p) => p.key === key);
}

export function findProblemByIssueRef(issueRepoRef?: string | null): ProblemDefinition {
  if (issueRepoRef) {
    const exact = PROBLEM_CATALOG.find((p) => p.issueRepoRef === issueRepoRef);
    if (exact) return exact;
    if (issueRepoRef.includes('render-bug')) return PROBLEM_CATALOG[1];
  }
  return PROBLEM_CATALOG[0];
}
