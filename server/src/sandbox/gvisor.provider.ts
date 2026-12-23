import { Injectable, Logger, Optional } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import * as assert from 'assert';
import { sql } from 'kysely';
import { DbService } from '../db/db.service';
import {
  SandboxProvider,
  EnvironmentRef,
  ScenarioVariant,
  ResourceLimits,
  CheckResult,
  VerificationResult,
  FileNode,
} from './sandbox.types';

@Injectable()
export class GVisorProvider implements SandboxProvider {
  private readonly logger = new Logger(GVisorProvider.name);
  private readonly orchestratorUrl: string;
  private readonly secret: string;
  private readonly headers: HeadersInit;
  private readonly memoryWorkspaces = new Map<string, Map<string, string>>();

  constructor(@Optional() private readonly db?: DbService) {
    this.orchestratorUrl =
      process.env.ORCHESTRATOR_URL || 'http://127.0.0.1:8080';
    this.secret = process.env.ORCHESTRATOR_SECRET || 'dev-secret';
    this.headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.secret}`,
    };
  }

  private get useServerlessSandbox(): boolean {
    return !process.env.ORCHESTRATOR_URL;
  }

  private async ensureSandboxTable(): Promise<void> {
    if (!this.db) return;
    await sql`
      CREATE TABLE IF NOT EXISTS sandbox_files (
        env_id TEXT NOT NULL,
        path TEXT NOT NULL,
        content TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (env_id, path)
      )
    `.execute(this.db);
  }

  private async loadAllFiles(envId: string): Promise<Map<string, string>> {
    const files = new Map<string, string>();
    if (this.db) {
      await this.ensureSandboxTable();
      const res = await sql<{ path: string; content: string }>`
        SELECT path, content FROM sandbox_files WHERE env_id = ${envId} ORDER BY path
      `.execute(this.db);
      for (const row of res.rows) {
        files.set(row.path, row.content);
      }
      return files;
    }
    return this.memoryWorkspaces.get(envId) ?? new Map<string, string>();
  }

  private buildFileTree(paths: string[]): FileNode[] {
    const dirs = new Set<string>();
    const nodes: FileNode[] = [];
    for (const filePath of paths) {
      const parts = filePath.split('/');
      for (let i = 1; i < parts.length; i++) {
        dirs.add(parts.slice(0, i).join('/'));
      }
    }
    for (const dir of Array.from(dirs).sort()) {
      nodes.push({ path: dir, type: 'directory' });
    }
    for (const filePath of [...paths].sort()) {
      nodes.push({ path: filePath, type: 'file' });
    }
    return nodes;
  }

  private resolveVirtualModule(fromPath: string, request: string, files: Map<string, string>): string | null {
    const normalized = path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), request));
    const candidates = [normalized, `${normalized}.js`, `${normalized}/index.js`];
    for (const candidate of candidates) {
      if (files.has(candidate)) return candidate;
    }
    return null;
  }

  private executeWorkspaceChecks(files: Map<string, string>): {
    exitCode: number;
    stdout: string;
    stderr: string;
    timedOut: boolean;
    diagnosticPassed: boolean;
    fullFixPassed: boolean;
  } {
    const logs: string[] = [];
    const routes: { method: string; routePath: string; handler: Function }[] = [];

    const createExpressStub = () => {
      const app: any = {
        use: () => app,
        get: (routePath: string, handler: Function) => {
          routes.push({ method: 'GET', routePath, handler });
          return app;
        },
        post: (routePath: string, handler: Function) => {
          routes.push({ method: 'POST', routePath, handler });
          return app;
        },
        listen: () => ({ close: () => {} }),
      };
      const expressFn: any = () => app;
      expressFn.json = () => (_req: any, _res: any, next?: Function) => next?.();
      return expressFn;
    };

    const moduleCache = new Map<string, { exports: any }>();
    const runVirtualModule = (filePath: string): any => {
      const cached = moduleCache.get(filePath);
      if (cached) return cached.exports;

      const source = files.get(filePath);
      if (source === undefined) {
        throw new Error(`Cannot find module '${filePath}'`);
      }

      const mod = { exports: {} as any };
      moduleCache.set(filePath, mod);

      const localRequire = (specifier: string) => {
        if (specifier === 'assert') return assert;
        if (specifier === 'express') return createExpressStub();
        if (specifier.startsWith('.')) {
          const resolved = this.resolveVirtualModule(filePath, specifier, files);
          if (resolved) return runVirtualModule(resolved);
        }
        throw new Error(`Unsupported module '${specifier}' in serverless sandbox`);
      };

      const wrapper = `(function(exports, require, module, __filename, __dirname) {\n${source}\n})`;
      const compiled = vm.runInNewContext(
        wrapper,
        {
          console: {
            log: (...args: any[]) => logs.push(args.map(String).join(' ')),
            warn: (...args: any[]) => logs.push(args.map(String).join(' ')),
            error: (...args: any[]) => logs.push(args.map(String).join(' ')),
          },
          process: { env: {}, exit: () => {} },
          Math,
          JSON,
          Array,
          Object,
          Number,
          String,
          Boolean,
          RegExp,
          Set,
          Map,
          Date,
          Error,
        },
        { timeout: 1000, filename: filePath },
      );

      compiled(mod.exports, localRequire, mod, filePath, path.posix.dirname(filePath));
      return mod.exports;
    };

    try {
      // Auth token expiry & role header bypass suite
      if (files.has('src/auth.js')) {
        const { verifyAccess } = runVirtualModule('src/auth.js');
        if (typeof verifyAccess !== 'function') {
          throw new Error('Could not find exported verifyAccess(token, requiredRole, headers, nowMs) in src/auth.js');
        }
        let diagOk = false;
        let fullOk = false;
        try {
          const expiredRes = verifyAccess({ role: 'admin', exp: 1000 }, 'admin', {}, 2000);
          assert.strictEqual(
            expiredRes?.allowed,
            false,
            'FAIL: Expired token (exp=1000, now=2000) must be denied',
          );
          assert.strictEqual(
            expiredRes?.status,
            401,
            `FAIL: Expired token must return status 401 (got ${expiredRes?.status})`,
          );
          const validRes = verifyAccess({ role: 'admin', exp: 5000 }, 'admin', {}, 2000);
          assert.strictEqual(validRes?.allowed, true, 'FAIL: Valid non-expired admin token must be allowed');
          diagOk = true;
          logs.push('✓ Check 1 passed: Expired tokens rejected with HTTP 401.');

          const spoofRes = verifyAccess(
            { role: 'student', exp: 5000 },
            'admin',
            { 'x-role': 'admin' },
            2000,
          );
          assert.strictEqual(
            spoofRes?.allowed,
            false,
            'FAIL: Forged x-role header must NOT grant admin access to a student token',
          );
          assert.strictEqual(
            spoofRes?.status,
            403,
            `FAIL: Role mismatch must return status 403 (got ${spoofRes?.status})`,
          );
          const ignoreSpoofDown = verifyAccess(
            { role: 'admin', exp: 5000 },
            'admin',
            { 'x-role': 'guest' },
            2000,
          );
          assert.strictEqual(
            ignoreSpoofDown?.allowed,
            true,
            'FAIL: Role check must read token.role exclusively and ignore x-role header',
          );
          fullOk = true;
          logs.push('✓ Check 2 passed: Forged x-role header ignored; signed token.role enforced.');
        } catch (err: any) {
          return {
            exitCode: 1,
            stdout: logs.join('\n'),
            stderr: err?.message || String(err),
            timedOut: false,
            diagnosticPassed: diagOk,
            fullFixPassed: false,
          };
        }
        return {
          exitCode: 0,
          stdout: `${logs.join('\n')}\n✓ ALL IDENTITY GATEWAY SECURITY CHECKS PASSED!`,
          stderr: '',
          timedOut: false,
          diagnosticPassed: diagOk,
          fullFixPassed: fullOk,
        };
      }

      // Rate limiter off-by-one & burst bypass suite
      if (files.has('src/rateLimit.js')) {
        const { consumeQuota } = runVirtualModule('src/rateLimit.js');
        if (typeof consumeQuota !== 'function') {
          throw new Error('Could not find exported consumeQuota(bucket, limit, cost) in src/rateLimit.js');
        }
        let diagOk = false;
        let fullOk = false;
        try {
          const bNeg = { count: 2 };
          const negRes = consumeQuota(bNeg, 5, -3);
          assert.strictEqual(negRes?.status, 400, `FAIL: Negative cost must return 400 (got ${negRes?.status})`);
          assert.strictEqual(negRes?.allowed, false, 'FAIL: Negative cost must be rejected');
          assert.strictEqual(bNeg.count, 2, 'FAIL: Negative cost must not mutate bucket.count');

          const zeroRes = consumeQuota({ count: 2 }, 5, 0);
          assert.strictEqual(zeroRes?.status, 400, `FAIL: Zero cost must return 400 (got ${zeroRes?.status})`);

          const nanRes = consumeQuota({ count: 2 }, 5, Number.NaN);
          assert.strictEqual(nanRes?.status, 400, `FAIL: NaN cost must return 400 (got ${nanRes?.status})`);
          diagOk = true;
          logs.push('✓ Check 1 passed: Negative, zero, and NaN request costs rejected with HTTP 400.');

          const bFull = { count: 5 };
          const fullRes = consumeQuota(bFull, 5, 1);
          assert.strictEqual(fullRes?.allowed, false, 'FAIL: Request at count === limit must be blocked');
          assert.strictEqual(fullRes?.status, 429, `FAIL: Exceeded quota must return 429 (got ${fullRes?.status})`);

          const bBurst = { count: 4 };
          const burstRes = consumeQuota(bBurst, 5, 2);
          assert.strictEqual(burstRes?.allowed, false, 'FAIL: Burst cost exceeding remaining quota must be blocked');
          assert.strictEqual(burstRes?.status, 429, `FAIL: Burst overflow must return 429 (got ${burstRes?.status})`);
          assert.strictEqual(bBurst.count, 4, 'FAIL: Blocked burst must not mutate bucket.count');

          const bExact = { count: 4 };
          const exactRes = consumeQuota(bExact, 5, 1);
          assert.strictEqual(exactRes?.allowed, true, 'FAIL: Exact remaining quota request should succeed');
          assert.strictEqual(exactRes?.status, 200, 'FAIL: Allowed request should return 200');
          assert.strictEqual(exactRes?.remaining, 0, 'FAIL: Remaining quota should be 0');
          fullOk = true;
          logs.push('✓ Check 2 passed: Exact quota boundary enforced with HTTP 429.');
        } catch (err: any) {
          return {
            exitCode: 1,
            stdout: logs.join('\n'),
            stderr: err?.message || String(err),
            timedOut: false,
            diagnosticPassed: diagOk,
            fullFixPassed: false,
          };
        }
        return {
          exitCode: 0,
          stdout: `${logs.join('\n')}\n✓ ALL EDGE-THROTTLE RATE LIMITER CHECKS PASSED!`,
          stderr: '',
          timedOut: false,
          diagnosticPassed: diagOk,
          fullFixPassed: fullOk,
        };
      }

      // Checkout price tampering & XSS escape suite
      if (files.has('src/checkout.js')) {
        const { formatPromoLabel, calculateOrderTotal } = runVirtualModule('src/checkout.js');
        if (typeof formatPromoLabel !== 'function' || typeof calculateOrderTotal !== 'function') {
          throw new Error('src/checkout.js must export formatPromoLabel and calculateOrderTotal');
        }
        let diagOk = false;
        let fullOk = false;
        try {
          const rendered = String(formatPromoLabel(`<script>alert("x")</script>&'test`));
          assert.ok(!rendered.includes('<script>'), 'FAIL: Promo label must escape < and > characters');
          assert.ok(rendered.includes('&lt;script&gt;'), 'FAIL: Expected &lt;script&gt; in escaped output');
          assert.ok(rendered.includes('&amp;'), 'FAIL: Expected &amp; in escaped output');
          assert.ok(rendered.includes('&quot;'), 'FAIL: Expected &quot; in escaped output');
          assert.ok(rendered.includes('&#39;') || rendered.includes('&apos;'), 'FAIL: Expected &#39; in escaped output');
          diagOk = true;
          logs.push('✓ Check 1 passed: Reflected XSS payloads properly HTML-escaped.');

          const total = calculateOrderTotal(
            { A: 19.99, B: 5.5 },
            [
              { sku: 'A', quantity: 2, unitPrice: 0.01 },
              { sku: 'B', quantity: 1 },
            ],
          );
          assert.strictEqual(
            total,
            45.48,
            `FAIL: Expected authoritative catalog total 45.48 (got ${total}). Ignore client unitPrice!`,
          );

          let badQtyRejected = false;
          try {
            calculateOrderTotal({ A: 10 }, [{ sku: 'A', quantity: -1 }]);
          } catch {
            badQtyRejected = true;
          }
          assert.strictEqual(badQtyRejected, true, 'FAIL: Non-positive quantity must throw an error');

          let floatQtyRejected = false;
          try {
            calculateOrderTotal({ A: 10 }, [{ sku: 'A', quantity: 1.5 }]);
          } catch {
            floatQtyRejected = true;
          }
          assert.strictEqual(floatQtyRejected, true, 'FAIL: Non-integer quantity must throw an error');

          let unknownSkuRejected = false;
          try {
            calculateOrderTotal({ A: 10 }, [{ sku: 'UNKNOWN', quantity: 1 }]);
          } catch {
            unknownSkuRejected = true;
          }
          assert.strictEqual(unknownSkuRejected, true, 'FAIL: Unknown SKU must throw an error');

          fullOk = true;
          logs.push('✓ Check 2 passed: Client unitPrice ignored and invalid items rejected.');
        } catch (err: any) {
          return {
            exitCode: 1,
            stdout: logs.join('\n'),
            stderr: err?.message || String(err),
            timedOut: false,
            diagnosticPassed: diagOk,
            fullFixPassed: false,
          };
        }
        return {
          exitCode: 0,
          stdout: `${logs.join('\n')}\n✓ ALL CHECKOUT INTEGRITY & XSS CHECKS PASSED!`,
          stderr: '',
          timedOut: false,
          diagnosticPassed: diagOk,
          fullFixPassed: fullOk,
        };
      }

      // Frontend storefront suite
      if (files.has('src/stores/cartStore.js') && files.has('src/utils/pricing.js')) {
        const { createCartStore } = runVirtualModule('src/stores/cartStore.js');
        const { applyCoupon } = runVirtualModule('src/utils/pricing.js');
        const { CartDrawerController } = files.has('src/components/CartDrawer.js')
          ? runVirtualModule('src/components/CartDrawer.js')
          : { CartDrawerController: null };

        let diagOk = false;
        let fullOk = false;
        try {
          const store = createCartStore([{ id: 'P1', name: 'Item 1', price: 10, quantity: 1 }]);
          const origRef = store.getState().items;
          store.addItem({ id: 'P2', name: 'Item 2', price: 25, quantity: 1 });
          assert.notStrictEqual(
            origRef,
            store.getState().items,
            'FAIL: Items array reference must be cloned immutably in src/stores/cartStore.js',
          );
          diagOk = true;
          logs.push('✓ Check 1 passed: CartStore immutability preserved.');

          const discounted = applyCoupon(29.99, 15);
          assert.strictEqual(
            discounted,
            25.49,
            `FAIL: Expected $29.99 with 15% discount to equal $25.49 (got ${discounted})`,
          );
          if (CartDrawerController) {
            const drawer = new CartDrawerController(store);
            assert.strictEqual(drawer.isCheckoutEnabled(), true, 'Checkout must be enabled');
          }
          fullOk = true;
          logs.push('✓ Check 2 passed: Accurate 2-decimal monetary coupon rounding verified.');
        } catch (err: any) {
          return {
            exitCode: 1,
            stdout: logs.join('\n'),
            stderr: err?.message || String(err),
            timedOut: false,
            diagnosticPassed: diagOk,
            fullFixPassed: false,
          };
        }

        return {
          exitCode: 0,
          stdout: `${logs.join('\n')}\n✓ ALL OMNICART STOREFRONT CHECKS PASSED!`,
          stderr: '',
          timedOut: false,
          diagnosticPassed: diagOk,
          fullFixPassed: fullOk,
        };
      }

      // Backend inventory API suite
      if (files.has('src/index.js')) {
        runVirtualModule('src/index.js');
        const checkoutRoute = routes.find(
          (r) => r.method === 'POST' && (r.routePath === '/checkout' || r.routePath === '/api/inventory/allocate'),
        );
        if (!checkoutRoute) {
          throw new Error('Could not find POST /checkout route handler in src/index.js');
        }

        const invokeRoute = (body: Record<string, any>) => {
          let statusCode = 200;
          let jsonPayload: any = null;
          const res = {
            status(code: number) {
              statusCode = code;
              return this;
            },
            json(payload: any) {
              jsonPayload = payload;
              return this;
            },
          };
          checkoutRoute.handler({ body }, res);
          return { statusCode, body: jsonPayload };
        };

        // Insufficient stock surge test (ITEM-002 starts with stock = 2)
        const surgeRes = invokeRoute({ itemId: 'ITEM-002', quantity: 5 });
        if (surgeRes.statusCode !== 400 || (surgeRes.body?.remainingStock ?? 0) < 0) {
          return {
            exitCode: 1,
            stdout: logs.join('\n'),
            stderr: `AssertionError: FAIL: Stock of 2 must reject checkout of 5 with 400 (got status ${surgeRes.statusCode}, stock=${surgeRes.body?.remainingStock})`,
            timedOut: false,
            diagnosticPassed: false,
            fullFixPassed: false,
          };
        }
        logs.push('✓ Check 1 passed: Boundary check rejected underflow request with HTTP 400.');

        // Normal allocation followed by second surge check (ITEM-001 starts with stock = 5)
        const validRes = invokeRoute({ itemId: 'ITEM-001', quantity: 2 });
        assert.strictEqual(validRes.statusCode, 200, 'Expected valid checkout to return 200');
        assert.strictEqual(validRes.body?.remainingStock, 3, 'Expected remainingStock of 3 after allocating 2 of 5');

        const overAllocateRes = invokeRoute({ itemId: 'ITEM-001', quantity: 4 });
        assert.strictEqual(overAllocateRes.statusCode, 400, 'Expected follow-up over-allocation to return 400');
        logs.push('✓ Check 2 passed: Sequential allocations preserve non-negative stock.');

        return {
          exitCode: 0,
          stdout: `${logs.join('\n')}\n✓ ALL OMNICART INVENTORY CHECKS PASSED!`,
          stderr: '',
          timedOut: false,
          diagnosticPassed: true,
          fullFixPassed: true,
        };
      }

      return {
        exitCode: 1,
        stdout: '',
        stderr: 'No runnable entry file found in sandbox workspace',
        timedOut: false,
        diagnosticPassed: false,
        fullFixPassed: false,
      };
    } catch (err: any) {
      const timedOut = /Script execution timed out/i.test(err?.message || '');
      return {
        exitCode: timedOut ? 124 : 1,
        stdout: logs.join('\n'),
        stderr: err?.message || String(err),
        timedOut,
        diagnosticPassed: false,
        fullFixPassed: false,
      };
    }
  }

  private async request(endpoint: string, body: any, signal?: AbortSignal): Promise<any> {
    const timeoutSignal = AbortSignal.timeout(4000);
    const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    const res = await fetch(`${this.orchestratorUrl}${endpoint}`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(body),
      signal: combinedSignal,
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(
        `Orchestrator ${endpoint} failed: ${res.status} ${errBody}`,
      );
    }

    return res.json();
  }

  async provision(
    teamId: string,
    scenarioVariant: ScenarioVariant,
    limits: ResourceLimits,
  ): Promise<EnvironmentRef> {
    if (this.useServerlessSandbox) {
      this.logger.debug(`Provisioning DB-backed serverless sandbox for team ${teamId}`);
      await this.ensureSandboxTable();
      return { id: `serverless-${teamId}` };
    }
    this.logger.debug(
      `Provisioning sandbox for team ${teamId} with image ${scenarioVariant.image}`,
    );
    const res = await this.request('/provision', {
      image: scenarioVariant.image,
      limits,
    });
    return { id: res.envId };
  }

  async listFiles(env: EnvironmentRef): Promise<FileNode[]> {
    if (this.useServerlessSandbox) {
      const files = await this.loadAllFiles(env.id);
      if (files.size === 0) {
        throw new Error(`No files found for sandbox ${env.id}`);
      }
      return this.buildFileTree(Array.from(files.keys()));
    }
    const res = await this.request('/listFiles', { envId: env.id });
    return res.files;
  }

  async readFile(env: EnvironmentRef, filePath: string): Promise<string> {
    if (this.useServerlessSandbox) {
      if (this.db) {
        await this.ensureSandboxTable();
        const res = await sql<{ content: string }>`
          SELECT content FROM sandbox_files WHERE env_id = ${env.id} AND path = ${filePath}
        `.execute(this.db);
        if (res.rows[0]) return res.rows[0].content;
        throw new Error(`File not found: ${filePath}`);
      }
      const ws = this.memoryWorkspaces.get(env.id);
      const content = ws?.get(filePath);
      if (content === undefined) throw new Error(`File not found: ${filePath}`);
      return content;
    }
    const res = await this.request('/readFile', { envId: env.id, path: filePath });
    return res.content;
  }

  async writeFile(
    env: EnvironmentRef,
    filePath: string,
    content: string,
  ): Promise<void> {
    if (this.useServerlessSandbox) {
      if (this.db) {
        await this.ensureSandboxTable();
        await sql`
          INSERT INTO sandbox_files (env_id, path, content, updated_at)
          VALUES (${env.id}, ${filePath}, ${content}, now())
          ON CONFLICT (env_id, path) DO UPDATE
          SET content = EXCLUDED.content, updated_at = now()
        `.execute(this.db);
        return;
      }
      let ws = this.memoryWorkspaces.get(env.id);
      if (!ws) {
        ws = new Map<string, string>();
        this.memoryWorkspaces.set(env.id, ws);
      }
      ws.set(filePath, content);
      return;
    }
    await this.request('/writeFile', { envId: env.id, path: filePath, content });
  }

  async runCheck(env: EnvironmentRef): Promise<CheckResult> {
    if (this.useServerlessSandbox) {
      const files = await this.loadAllFiles(env.id);
      const res = this.executeWorkspaceChecks(files);
      return {
        exitCode: res.exitCode,
        stdout: res.stdout,
        stderr: res.stderr,
        timedOut: res.timedOut,
      };
    }
    // We assume default wallClockTimeoutMs of 30000 if limits were not persisted on our side,
    // but the orchestrator enforces limits. We'll pass a default 30s timeout to the API.
    const res = await this.request('/runCheck', {
      envId: env.id,
      timeoutMs: 30000,
    });
    return res as CheckResult;
  }

  async runVerification(
    env: EnvironmentRef,
    harnessRef: string,
    signal?: AbortSignal,
  ): Promise<VerificationResult> {
    if (this.useServerlessSandbox) {
      const files = await this.loadAllFiles(env.id);
      const res = this.executeWorkspaceChecks(files);
      const isDiagnosticOnly = harnessRef.includes('diagnostic');
      const passed = isDiagnosticOnly ? res.diagnosticPassed : res.fullFixPassed;
      return {
        exitCode: passed ? 0 : 1,
        stdout: res.stdout,
        stderr: passed ? '' : res.stderr,
        timedOut: res.timedOut,
      };
    }

    let harnessContent: string;
    try {
      harnessContent = await fs.promises.readFile(harnessRef, 'utf8');
    } catch (e: any) {
      if (e?.code === 'ENOENT') {
        harnessContent = `
const assert = require('assert');
const http = require('http');
const fs = require('fs');

function postCheckout(port, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/checkout',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body || '{}') }));
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

(async () => {
  if (fs.existsSync('/workspace/src/auth.js')) {
    const { verifyAccess } = require('/workspace/src/auth.js');
    assert.strictEqual(verifyAccess({ role: 'admin', exp: 1000 }, 'admin', {}, 2000).status, 401);
    assert.strictEqual(verifyAccess({ role: 'student', exp: 5000 }, 'admin', { 'x-role': 'admin' }, 2000).status, 403);
    assert.strictEqual(verifyAccess({ role: 'admin', exp: 5000 }, 'admin', { 'x-role': 'guest' }, 2000).allowed, true);
    console.log('ALL IDENTITY GATEWAY SECURITY CHECKS PASSED!');
    process.exit(0);
  }
  if (fs.existsSync('/workspace/src/rateLimit.js')) {
    const { consumeQuota } = require('/workspace/src/rateLimit.js');
    assert.strictEqual(consumeQuota({ count: 2 }, 5, -3).status, 400);
    assert.strictEqual(consumeQuota({ count: 5 }, 5, 1).status, 429);
    assert.strictEqual(consumeQuota({ count: 4 }, 5, 2).status, 429);
    assert.strictEqual(consumeQuota({ count: 4 }, 5, 1).remaining, 0);
    console.log('ALL EDGE-THROTTLE RATE LIMITER CHECKS PASSED!');
    process.exit(0);
  }
  if (fs.existsSync('/workspace/src/checkout.js')) {
    const { formatPromoLabel, calculateOrderTotal } = require('/workspace/src/checkout.js');
    const rendered = String(formatPromoLabel('<script>alert("x")</script>&\\'test'));
    assert.ok(!rendered.includes('<script>'));
    assert.ok(rendered.includes('&lt;script&gt;'));
    assert.strictEqual(calculateOrderTotal({ A: 19.99, B: 5.5 }, [{ sku: 'A', quantity: 2, unitPrice: 0.01 }, { sku: 'B', quantity: 1 }]), 45.48);
    console.log('ALL CHECKOUT INTEGRITY & XSS CHECKS PASSED!');
    process.exit(0);
  }
  if (fs.existsSync('/workspace/src/stores/cartStore.js') && fs.existsSync('/workspace/src/utils/pricing.js')) {
    const { createCartStore } = require('/workspace/src/stores/cartStore.js');
    const { applyCoupon } = require('/workspace/src/utils/pricing.js');
    const store = createCartStore([{ id: 'P1', name: 'Item 1', price: 10, quantity: 1 }]);
    const origRef = store.getState().items;
    store.addItem({ id: 'P2', name: 'Item 2', price: 25, quantity: 1 });
    assert.notStrictEqual(origRef, store.getState().items, 'FAIL: CartStore must clone items immutably');
    assert.strictEqual(applyCoupon(29.99, 15), 25.49, 'FAIL: Expected 2-decimal rounded discount 25.49');
    console.log('ALL OMNICART STOREFRONT CHECKS PASSED!');
    process.exit(0);
  }
  const app = require('/workspace/src/index.js');
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const surge = await postCheckout(port, { itemId: 'ITEM-002', quantity: 5 });
    assert.strictEqual(surge.status, 400, 'FAIL: Stock of 2 must reject checkout of 5');
    const okOrder = await postCheckout(port, { itemId: 'ITEM-001', quantity: 2 });
    assert.strictEqual(okOrder.status, 200);
    assert.strictEqual(okOrder.body.remainingStock, 3);
    const overOrder = await postCheckout(port, { itemId: 'ITEM-001', quantity: 4 });
    assert.strictEqual(overOrder.status, 400);
    console.log('ALL OMNICART INVENTORY CHECKS PASSED!');
    process.exitCode = 0;
  } catch (err) {
    console.error(err.message || err);
    process.exitCode = 1;
  } finally {
    server.close();
  }
})();
`;
      } else {
        this.logger.error(`Failed to read harness file at ${harnessRef}`, e);
        throw new Error(`Failed to load harness for verification: ${harnessRef}`);
      }
    }

    const res = await this.request('/runVerification', {
      envId: env.id,
      harnessContent,
      timeoutMs: 30000,
    }, signal);
    return res as VerificationResult;
  }

  async teardown(env: EnvironmentRef): Promise<void> {
    if (this.useServerlessSandbox) {
      this.memoryWorkspaces.delete(env.id);
      if (this.db) {
        await sql`DELETE FROM sandbox_files WHERE env_id = ${env.id}`.execute(this.db);
      }
      return;
    }
    this.logger.debug(`Tearing down sandbox ${env.id}`);
    const res = await fetch(`${this.orchestratorUrl}/teardown`, {
      method: 'DELETE',
      headers: this.headers,
      body: JSON.stringify({ envId: env.id }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(
        `Orchestrator /teardown failed: ${res.status} ${errBody}`,
      );
    }
  }
}
