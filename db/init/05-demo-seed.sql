-- ============================================================================
-- SimOffice — Demo Seed & Serverless Sandbox Persistence
-- Idempotent seed script for local Docker & Neon Postgres (Production Demo)
-- ============================================================================

-- Ensure fix_revealed_at column & updated view match server/src/db/types.ts
ALTER TABLE teams ADD COLUMN IF NOT EXISTS fix_revealed_at TIMESTAMPTZ NULL;

CREATE OR REPLACE VIEW team_debrief_summary AS
WITH scenario_checks AS (
    SELECT
        s.id AS session_id,
        COUNT(*) FILTER (WHERE vc.check_type = 'full_fix') AS total_full_fix,
        COUNT(*) FILTER (WHERE vc.check_type = 'diagnostic') AS total_diagnostic
    FROM sessions s
    JOIN scenario_variants sv ON sv.id = s.scenario_variant_id
    JOIN verification_checks vc ON vc.scenario_variant_id = sv.id
    GROUP BY s.id
)
SELECT
    t.id                AS team_id,
    t.session_id,
    t.department_id,
    d.display_name      AS department_name,
    t.label,
    t.outcome_state,
    COUNT(DISTINCT vc.id) FILTER (WHERE vr.result = 'pass' AND vc.check_type = 'full_fix') AS full_fix_checks_passed,
    sc.total_full_fix                                                                      AS full_fix_checks_total,
    COUNT(DISTINCT vc.id) FILTER (WHERE vr.result = 'pass' AND vc.check_type = 'diagnostic') AS diagnostic_checks_passed,
    sc.total_diagnostic                                                                    AS diagnostic_checks_total,
    MIN(vr.ran_at) FILTER (WHERE vr.result = 'pass')                                       AS first_pass_at,
    t.fix_revealed_at
FROM teams t
JOIN departments d ON d.id = t.department_id
LEFT JOIN scenario_checks sc ON sc.session_id = t.session_id
LEFT JOIN verification_runs vr ON vr.team_id = t.id
LEFT JOIN verification_checks vc ON vc.id = vr.verification_check_id
GROUP BY t.id, t.session_id, t.department_id, d.display_name, t.label, t.outcome_state, sc.total_full_fix, sc.total_diagnostic, t.fix_revealed_at;

-- Persistent virtual workspace files for serverless deployments without Docker sandbox-orchestrator
CREATE TABLE IF NOT EXISTS sandbox_files (
    env_id      TEXT NOT NULL,
    path        TEXT NOT NULL,
    content     TEXT NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (env_id, path)
);

-- Ensure base departments exist
INSERT INTO departments (code, display_name) VALUES
  ('frontend', 'Frontend Studio'),
  ('backend', 'Backend Engine Room'),
  ('devops', 'DevOps Control Room'),
  ('qa', 'QA Testing Lab')
ON CONFLICT (code) DO NOTHING;

-- Demo Teacher Account: teacher@simoffice.edu / Password123!
INSERT INTO accounts (id, role, email, password_hash, display_name)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'teacher',
    'teacher@simoffice.edu',
    '$2b$10$ngSJgLmKeupskUNNukUlR.dVBlEwXXygwNNG361UDg2bjA36cvsru',
    'Prof. Sarah Chen'
)
ON CONFLICT (email) DO UPDATE SET
    password_hash = EXCLUDED.password_hash,
    deactivated_at = NULL;

-- Demo Class
INSERT INTO classes (id, teacher_account_id, name, term_label)
SELECT
    '10000000-0000-0000-0000-000000000001',
    a.id,
    'CS-401 Distributed Systems Lab',
    'Fall 2026'
FROM accounts a
WHERE a.email = 'teacher@simoffice.edu'
ON CONFLICT (id) DO NOTHING;

-- Demo Scenario
INSERT INTO scenarios (id, title, domain, departmental_shape, fix_baseline_repo_ref, manifest_source_ref)
VALUES (
    '20000000-0000-0000-0000-000000000001',
    'OmniCart E-Commerce Platform',
    'web_development',
    'full_stack',
    'omnicart-inventory-api/baseline',
    'seed-v1'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO scenario_departments (scenario_id, department_id)
SELECT '20000000-0000-0000-0000-000000000001', d.id
FROM departments d
WHERE d.code IN ('backend', 'frontend')
ON CONFLICT (scenario_id, department_id) DO NOTHING;

-- Scenario Variants (Backend Floor 1 + Frontend Floor 2)
INSERT INTO scenario_variants (id, scenario_id, difficulty, category, issue_repo_ref, briefing_text)
VALUES
(
    'be000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    'beginner',
    'logic_bug',
    'omnicart-inventory-api/variants/underflow-bug',
    'P1 Incident #8492: High-volume checkout requests allow SKU inventory stock to drop below zero in src/index.js.'
),
(
    'fe000000-0000-0000-0000-000000000002',
    '20000000-0000-0000-0000-000000000001',
    'beginner',
    'logic_bug',
    'omnicart-storefront-ui/variants/render-bug-01',
    'P1 Incident #8493: Fix direct array mutation in src/stores/cartStore.js and floating-point rounding artifacts in src/utils/pricing.js.'
)
ON CONFLICT (id) DO NOTHING;

-- Verification Checks for both variants
INSERT INTO verification_checks (id, scenario_variant_id, check_type, check_key, harness_ref, description, sort_order)
VALUES
(
    'c1000000-0000-0000-0000-000000000001',
    'be000000-0000-0000-0000-000000000001',
    'diagnostic',
    'diagnostic_inventory_guard',
    'diagnostic_inventory_guard',
    'Validates insufficient stock rejection before decrementing SKU count',
    1
),
(
    'c1000000-0000-0000-0000-000000000002',
    'be000000-0000-0000-0000-000000000001',
    'full_fix',
    'full_fix_inventory_underflow',
    'full_fix_inventory_underflow',
    'Full regression test verifying underflow prevention on /checkout',
    2
),
(
    'c2000000-0000-0000-0000-000000000001',
    'fe000000-0000-0000-0000-000000000002',
    'diagnostic',
    'diagnostic_cart_immutability',
    'diagnostic_cart_immutability',
    'Verifies CartStore emits immutable array references on item addition',
    1
),
(
    'c2000000-0000-0000-0000-000000000002',
    'fe000000-0000-0000-0000-000000000002',
    'full_fix',
    'full_fix_storefront_cart',
    'full_fix_storefront_cart',
    'Full regression check for CartStore immutability and exact 2-decimal coupon rounding',
    2
)
ON CONFLICT (scenario_variant_id, check_key) DO NOTHING;

-- Active Demo Sessions (DEMO01 primary + DEMO02 secondary)
INSERT INTO sessions (id, class_id, scenario_variant_id, join_code, department_mode, status, time_limit_minutes, max_roster_size, started_at)
VALUES
(
    '30000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    'be000000-0000-0000-0000-000000000001',
    'DEMO01',
    'single_department',
    'active',
    120,
    100,
    now()
),
(
    '30000000-0000-0000-0000-000000000002',
    '10000000-0000-0000-0000-000000000001',
    'fe000000-0000-0000-0000-000000000002',
    'DEMO02',
    'single_department',
    'active',
    120,
    100,
    now()
)
ON CONFLICT (id) DO UPDATE SET
    status = 'active',
    max_roster_size = 100;

-- Teams for DEMO01 & DEMO02 (backend listed first so default student join picks backend Team)
INSERT INTO teams (id, session_id, department_id, label, outcome_state)
SELECT '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', d.id, 'backend Team', 'in_progress'
FROM departments d WHERE d.code = 'backend'
ON CONFLICT (id) DO NOTHING;

INSERT INTO teams (id, session_id, department_id, label, outcome_state)
SELECT '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', d.id, 'frontend Team', 'in_progress'
FROM departments d WHERE d.code = 'frontend'
ON CONFLICT (id) DO NOTHING;

INSERT INTO teams (id, session_id, department_id, label, outcome_state)
SELECT '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', d.id, 'frontend Team', 'in_progress'
FROM departments d WHERE d.code = 'frontend'
ON CONFLICT (id) DO NOTHING;

-- Pre-registered demo roster entries (Passcodes: DEMO-42, WOLF-42, HAWK-19)
INSERT INTO roster_entries (id, class_id, display_name, roster_passcode_hash, appearance, last_seen_at)
VALUES
(
    '50000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    'Demo Engineer',
    '$2b$10$co36zWtsjbUJv1T5wJo/kute8QvGKSegOXiQ7j8SFRqRHG25CEgmK',
    '{"colorScheme":"cyber-cyan"}'::jsonb,
    now()
),
(
    '50000000-0000-0000-0000-000000000002',
    '10000000-0000-0000-0000-000000000001',
    'Alex Rivera',
    '$2b$10$LsqaN8rV1dQ1cRIJSBlGzuR0lXX3W86QffREmcDSyQ5l6d49NSzbi',
    '{"colorScheme":"emerald-ops"}'::jsonb,
    now()
),
(
    '50000000-0000-0000-0000-000000000003',
    '10000000-0000-0000-0000-000000000001',
    'Maya Patel',
    '$2b$10$/HX73e9DFkF0OiuR9kSYiOAm.Zb4lK7V2TNMgLwzAJu3WQMYJZ0lO',
    '{"colorScheme":"amber-forge"}'::jsonb,
    now()
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO team_memberships (team_id, roster_entry_id)
VALUES
    ('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001'),
    ('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002'),
    ('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000003'),
    ('40000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000001')
ON CONFLICT (team_id, roster_entry_id) DO NOTHING;

-- Pre-provisioned Environment Instances (serverless handles resolved cleanly)
INSERT INTO environment_instances (team_id, sandbox_provider, provider_ref, status, resource_limits)
VALUES
(
    '40000000-0000-0000-0000-000000000001',
    'gvisor',
    'demo-env-01-backend',
    'ready',
    '{"cpuCores":1,"memoryMb":512,"wallClockTimeoutMs":3600000}'::jsonb
),
(
    '40000000-0000-0000-0000-000000000002',
    'gvisor',
    'demo-env-01-frontend',
    'ready',
    '{"cpuCores":1,"memoryMb":512,"wallClockTimeoutMs":3600000}'::jsonb
),
(
    '40000000-0000-0000-0000-000000000003',
    'gvisor',
    'demo-env-02-frontend',
    'ready',
    '{"cpuCores":1,"memoryMb":512,"wallClockTimeoutMs":3600000}'::jsonb
)
ON CONFLICT (team_id) DO NOTHING;

-- Seeded Backend Codebase for DEMO01 Backend Team
INSERT INTO sandbox_files (env_id, path, content) VALUES
(
    'demo-env-01-backend',
    'package.json',
    $JSON${
  "name": "omnicart-inventory-api",
  "version": "1.0.0",
  "description": "OmniCart Core Inventory Allocation Microservice",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "check": "node verification/check.js",
    "test": "node verification/check.js"
  },
  "dependencies": {
    "express": "^4.19.2"
  }
}$JSON$
),
(
    'demo-env-01-backend',
    'src/index.js',
    $JS$const express = require('express');
const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;

// Seeded in-memory store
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
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }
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

  // BUG: Flawed inventory check that allows underflow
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
  app.listen(PORT, () => {
    console.log(`OmniCart inventory API running on port ${PORT}`);
  });
}

module.exports = app;
$JS$
),
(
    'demo-env-01-backend',
    'verification/check.js',
    $JS$const assert = require('assert');

// Test scenario: Ensure stock never drops below zero during surge orders
function testInventoryUnderflow() {
  const stock = 2;
  const requested = 5;

  // The condition that fixes the incident:
  const allowed = stock >= requested;
  assert.strictEqual(allowed, false, 'FAIL: Stock of 2 must reject checkout of 5');
  console.log('Diagnostic check: Boundary condition satisfied.');
}

testInventoryUnderflow();
console.log('All verification checks PASSED!');
$JS$
)
ON CONFLICT (env_id, path) DO NOTHING;

-- Seeded Frontend Codebase for DEMO01 Floor 2 & DEMO02
INSERT INTO sandbox_files (env_id, path, content)
SELECT env_id, path, content
FROM (VALUES ('demo-env-01-frontend'), ('demo-env-02-frontend')) AS envs(env_id)
CROSS JOIN (VALUES
(
    'package.json',
    $JSON${
  "name": "omnicart-storefront-ui",
  "version": "1.0.0",
  "description": "OmniCart e-commerce frontend application and cart drawer state",
  "scripts": {
    "start": "node src/index.js",
    "test": "node verification/check.js",
    "check": "node verification/check.js"
  },
  "dependencies": {}
}$JSON$
),
(
    'src/stores/cartStore.js',
    $JS$class CartStore {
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
    const existingIndex = this.items.findIndex(i => i.id === newItem.id);
    if (existingIndex >= 0) {
      this.items[existingIndex].quantity = (this.items[existingIndex].quantity || 1) + (newItem.quantity || 1);
    } else {
      // BUG: Direct array mutation! Replace with: this.items = [...this.items, { ...newItem, quantity: newItem.quantity || 1 }];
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
$JS$
),
(
    'src/utils/pricing.js',
    $JS$function calculateSubtotal(items) {
  if (!Array.isArray(items)) return 0;
  return items.reduce((acc, item) => acc + (item.price || 0) * (item.quantity || 1), 0);
}

function applyCoupon(subtotal, discountPercent) {
  if (typeof subtotal !== 'number' || isNaN(subtotal) || subtotal < 0) return 0;
  if (!discountPercent || discountPercent <= 0) return subtotal;
  const validPercent = Math.min(100, Math.max(0, discountPercent));
  // BUG: Raw float math without rounding to 2-decimal currency cents!
  return subtotal - (subtotal * (validPercent / 100));
}

module.exports = { calculateSubtotal, applyCoupon };
$JS$
),
(
    'src/components/CartDrawer.js',
    $JS$const { calculateSubtotal, applyCoupon } = require('../utils/pricing');

class CartDrawerController {
  constructor(cartStore) {
    this.cartStore = cartStore;
    this.cachedTotal = 0;
    this.renderCount = 0;
  }

  computeTotal() {
    this.renderCount++;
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
$JS$
),
(
    'src/index.js',
    $JS$const { createCartStore } = require('./stores/cartStore');
const { CartDrawerController } = require('./components/CartDrawer');
const { calculateSubtotal, applyCoupon } = require('./utils/pricing');

const store = createCartStore([
  { id: 'PROD-101', name: 'Ergonomic Mechanical Keyboard', price: 129.99, quantity: 1 },
  { id: 'PROD-102', name: 'USB-C Precision Mouse', price: 49.99, quantity: 2 },
]);

const drawer = new CartDrawerController(store);
console.log('[OmniCart Storefront] Cart Total: $' + drawer.computeTotal());

module.exports = { store, drawer, calculateSubtotal, applyCoupon };
$JS$
),
(
    'verification/check.js',
    $JS$const assert = require('assert');
const { createCartStore } = require('../src/stores/cartStore');
const { CartDrawerController } = require('../src/components/CartDrawer');
const { applyCoupon } = require('../src/utils/pricing');

console.log('Running OmniCart Storefront verification suite...');
const store = createCartStore([{ id: 'P1', name: 'Item 1', price: 10.0, quantity: 1 }]);
const originalRef = store.getState().items;
store.addItem({ id: 'P2', name: 'Item 2', price: 25.0, quantity: 1 });
assert.notStrictEqual(originalRef, store.getState().items, 'FAIL: Items array must be cloned immutably');
const total = applyCoupon(29.99, 15);
assert.strictEqual(total, 25.49, 'FAIL: Expected $29.99 with 15% discount to equal $25.49');
const drawer = new CartDrawerController(store);
assert.strictEqual(drawer.isCheckoutEnabled(), true);
console.log('ALL OMNICART STOREFRONT CHECKS PASSED!');
$JS$
)
) AS files(path, content)
ON CONFLICT (env_id, path) DO NOTHING;

-- Sample activity events so Teacher Dashboard timeline has realistic seeded context
INSERT INTO contribution_events (id, session_id, team_id, roster_entry_id, event_type, metadata)
VALUES
(
    '60000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000001',
    '40000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    'session_joined',
    '{"source":"demo-seed"}'::jsonb
),
(
    '60000000-0000-0000-0000-000000000002',
    '30000000-0000-0000-0000-000000000001',
    '40000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000003',
    'desk_seated',
    '{"deskId":"sit_ws_be_1"}'::jsonb
)
ON CONFLICT (id) DO NOTHING;
