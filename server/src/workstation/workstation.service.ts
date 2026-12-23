import {
  Injectable,
  ConflictException,
  BadRequestException,
  PayloadTooLargeException,
  UnprocessableEntityException,
  Inject,
} from '@nestjs/common';
import { DbService } from '../db/db.service';
import { SANDBOX_PROVIDER, FileNode, EnvironmentRef } from '../sandbox/sandbox.types';
import type { SandboxProvider } from '../sandbox/sandbox.types';
import { VerificationService } from '../verification/verification.service';
import { JwtStudentPayload } from '../sessions/sessions.service';
import { findProblemByIssueRef, findProblemByKey, type ProblemDefinition } from '../sandbox/problem-catalog';

interface EnvRow {
  envId: string;
  envStatus: string;
  sessionStatus: string;
  scenarioVariantId: string;
  effectiveTeamId: string;
  problem: ProblemDefinition;
}

@Injectable()
export class WorkstationService {
  constructor(
    private readonly db: DbService,
    @Inject(SANDBOX_PROVIDER) private readonly sandbox: SandboxProvider,
    private readonly verificationService: VerificationService,
  ) {}

  private async seedDefaultFiles(
    envRef: EnvironmentRef,
    scenarioVariantId?: string,
    department?: string,
    problem?: ProblemDefinition,
  ) {
    try {
      const resolved =
        problem ||
        (department === 'frontend' ||
        scenarioVariantId?.includes('frontend') ||
        scenarioVariantId?.includes('storefront')
          ? findProblemByKey('storefront-cart')!
          : findProblemByKey('inventory-underflow')!);

      await Promise.all(
        Object.entries(resolved.files).map(([filePath, content]) =>
          this.sandbox.writeFile(envRef, filePath, content),
        ),
      );
    } catch (e) {
      console.warn('[WorkstationService] Error seeding default files:', e);
    }
  }

  private async resolveSessionProblem(scenarioVariantId?: string | null): Promise<ProblemDefinition> {
    if (!scenarioVariantId) {
      return findProblemByKey('inventory-underflow')!;
    }
    try {
      const variant = await this.db
        .selectFrom('scenario_variants')
        .select(['issue_repo_ref'])
        .where('id', '=', scenarioVariantId)
        .executeTakeFirst();
      return findProblemByIssueRef(variant?.issue_repo_ref);
    } catch {
      return findProblemByKey('inventory-underflow')!;
    }
  }

  private async getEnvironment(teamId: string, department: string = 'backend'): Promise<EnvRow> {
    let effectiveTeamId = teamId;
    let targetVariantId: string | undefined;

    // Peek at the team's session problem first so teacher-assigned custom problems take precedence on both floors
    const baseInfo = await this.db
      .selectFrom('teams as t')
      .innerJoin('sessions as s', 's.id', 't.session_id')
      .select(['t.session_id', 's.scenario_variant_id as sessionVariantId'])
      .where('t.id', '=', teamId)
      .executeTakeFirst();

    const sessionProblem = await this.resolveSessionProblem(baseInfo?.sessionVariantId);
    const hasCustomSessionProblem = sessionProblem.key !== 'inventory-underflow';

    if (department === 'frontend' && !hasCustomSessionProblem && baseInfo?.session_id) {
      const feDept = await this.db
        .selectFrom('departments')
        .select('id')
        .where('code', '=', 'frontend')
        .executeTakeFirst();

      if (feDept) {
        let feTeam = await this.db
          .selectFrom('teams')
          .select('id')
          .where('session_id', '=', baseInfo.session_id)
          .where('department_id', '=', feDept.id)
          .executeTakeFirst();

        if (!feTeam) {
          feTeam = await this.db
            .insertInto('teams')
            .values({
              session_id: baseInfo.session_id,
              department_id: feDept.id,
              label: 'frontend Team',
              outcome_state: 'in_progress',
            })
            .returning('id')
            .executeTakeFirstOrThrow();
        }
        effectiveTeamId = feTeam.id;
        targetVariantId = 'fe000000-0000-0000-0000-000000000002';
      }
    }

    const activeProblem =
      department === 'frontend' && !hasCustomSessionProblem
        ? findProblemByKey('storefront-cart')!
        : sessionProblem;

    let row = await this.db
      .selectFrom('environment_instances as ei')
      .innerJoin('teams as t', 't.id', 'ei.team_id')
      .innerJoin('sessions as s', 's.id', 't.session_id')
      .select([
        'ei.provider_ref as envId',
        'ei.status as envStatus',
        's.status as sessionStatus',
        's.scenario_variant_id as scenarioVariantId',
      ])
      .where('ei.team_id', '=', effectiveTeamId)
      .executeTakeFirst();

    if (!row) {
      const team = await this.db
        .selectFrom('teams as t')
        .innerJoin('sessions as s', 's.id', 't.session_id')
        .select(['t.id as teamId', 's.status as sessionStatus', 's.scenario_variant_id as scenarioVariantId'])
        .where('t.id', '=', effectiveTeamId)
        .executeTakeFirst();

      if (!team || team.sessionStatus !== 'active') {
        throw new ConflictException('ENVIRONMENT_NOT_READY');
      }

      const variant = { image: 'node:22-alpine' as const };
      const limits = { cpuCores: 1, memoryMb: 512, wallClockTimeoutMs: 3600000 };
      const envRef = await this.sandbox.provision(effectiveTeamId, variant, limits);

      await this.db
        .insertInto('environment_instances')
        .values({
          team_id: effectiveTeamId,
          provider_ref: envRef.id,
          sandbox_provider: 'gvisor',
          status: 'ready',
          resource_limits: JSON.stringify(limits),
        })
        .execute();

      const variantIdToSeed = targetVariantId || team.scenarioVariantId;
      await this.seedDefaultFiles(envRef, variantIdToSeed, department, activeProblem);

      return {
        envId: envRef.id,
        envStatus: 'ready',
        sessionStatus: team.sessionStatus,
        scenarioVariantId: targetVariantId || team.scenarioVariantId,
        effectiveTeamId,
        problem: activeProblem,
      };
    }

    if (row.sessionStatus !== 'active') {
      throw new ConflictException('ENVIRONMENT_NOT_READY');
    }

    return {
      ...row,
      scenarioVariantId: targetVariantId || row.scenarioVariantId,
      effectiveTeamId,
      problem: activeProblem,
    };
  }

  async getProblem(teamId: string, department: string = 'backend') {
    const row = await this.getEnvironment(teamId, department);
    const p = row.problem;
    return {
      key: p.key,
      title: p.title,
      department: p.department,
      difficulty: p.difficulty,
      category: p.category,
      targetFile: p.targetFile,
      serviceLabel: p.serviceLabel,
      briefing: p.briefing,
      goal: p.goal,
      checks: p.checks,
      files: p.files,
    };
  }

  private validatePath(path: string): void {
    const p = String(path || '');
    if (!p || p.includes('..') || p.startsWith('/')) {
      throw new BadRequestException('Invalid path: Directory traversal and leading slashes are not allowed');
    }
  }

  async listFiles(teamId: string, department: string = 'backend'): Promise<{ files: FileNode[] }> {
    const row = await this.getEnvironment(teamId, department);
    try {
      const files = await this.sandbox.listFiles({ id: row.envId });
      return { files };
    } catch (err) {
      // Self-heal if the container was recycled / missing
      const variant = { image: 'node:22-alpine' as const };
      const limits = { cpuCores: 1, memoryMb: 512, wallClockTimeoutMs: 3600000 };
      const newEnv = await this.sandbox.provision(row.effectiveTeamId, variant, limits);
      await this.db
        .updateTable('environment_instances')
        .set({ provider_ref: newEnv.id, status: 'ready' })
        .where('team_id', '=', row.effectiveTeamId)
        .execute();
      await this.seedDefaultFiles(newEnv, row.scenarioVariantId, department, row.problem);
      const files = await this.sandbox.listFiles(newEnv);
      return { files };
    }
  }

  async readFile(teamId: string, path: string, department: string = 'backend'): Promise<{ path: string; content: string }> {
    this.validatePath(path);
    const row = await this.getEnvironment(teamId, department);
    const content = await this.sandbox.readFile({ id: row.envId }, path);
    return { path, content };
  }

  async writeFile(
    teamId: string,
    path: string,
    content: string,
    user: { id: string; sessionId: string },
    department: string = 'backend',
  ): Promise<{ saved: boolean; savedAt: string }> {
    this.validatePath(path);
    // 1MB limit check
    if (Buffer.byteLength(content, 'utf8') > 1024 * 1024) {
      throw new PayloadTooLargeException('File content exceeds 1MB limit');
    }

    const row = await this.getEnvironment(teamId, department);
    await this.sandbox.writeFile({ id: row.envId }, path, content);

    await this.db
      .insertInto('contribution_events')
      .values({
        session_id: user.sessionId,
        team_id: row.effectiveTeamId,
        roster_entry_id: user.id,
        event_type: 'code_edit_saved',
        metadata: JSON.stringify({ path }),
      })
      .execute();

    return { saved: true, savedAt: new Date().toISOString() };
  }

  async runCheck(teamId: string, user: { id: string; sessionId: string }, department: string = 'backend'): Promise<any> {
    const row = await this.getEnvironment(teamId, department);

    await this.db
      .insertInto('contribution_events')
      .values({
        session_id: user.sessionId,
        team_id: row.effectiveTeamId,
        roster_entry_id: user.id,
        event_type: 'check_run_triggered',
        metadata: JSON.stringify({}),
      })
      .execute();

    const result = await this.sandbox.runCheck({ id: row.envId });

    if (result.timedOut) {
      throw new UnprocessableEntityException('RESOURCE_LIMIT_EXCEEDED');
    }

    return {
      result: result.exitCode === 0 ? 'pass' : 'fail',
      output: result.stdout || result.stderr || '',
    };
  }

  async submitVerification(teamId: string, user: { id: string }, department: string = 'backend'): Promise<any> {
    const row = await this.getEnvironment(teamId, department);

    const env: EnvironmentRef = { id: row.envId };
    const runs = await this.verificationService.submitVerification(
      env,
      row.effectiveTeamId,
      row.scenarioVariantId,
      user.id,
    );

    const checkIds = runs.map(r => r.verificationCheckId);
    const [teamRow, checks] = await Promise.all([
      this.db
        .selectFrom('teams')
        .select('outcome_state')
        .where('id', '=', row.effectiveTeamId)
        .executeTakeFirstOrThrow(),
      checkIds.length > 0
        ? this.db
            .selectFrom('verification_checks')
            .select(['id', 'check_type'])
            .where('id', 'in', checkIds)
            .execute()
        : Promise.resolve([]),
    ]);

    const checkTypesMap = new Map<string, string>();
    for (const c of checks) {
      checkTypesMap.set(c.id, c.check_type);
    }

    const mappedRuns = runs.map((r) => {
      let diag = {};
      if (r.diagnosticDetails) {
        if (typeof r.diagnosticDetails === 'string') {
          try {
            diag = JSON.parse(r.diagnosticDetails);
          } catch {
            diag = { raw: r.diagnosticDetails };
          }
        } else {
          diag = r.diagnosticDetails;
        }
      }
      return {
        checkId: r.verificationCheckId,
        checkType: checkTypesMap.get(r.verificationCheckId) || 'diagnostic',
        result: r.result,
        diagnosticDetails: diag,
      };
    });

    return {
      runs: mappedRuns,
      outcomeState: teamRow.outcome_state,
    };
  }
}
