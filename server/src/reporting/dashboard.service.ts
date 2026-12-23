import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { DbService } from '../db/db.service';
import { matchMaker } from '@colyseus/core';
import type { TeamRoom } from '../rooms/TeamRoom';
import { sql } from 'kysely';
import {
  PROBLEM_CATALOG,
  findProblemByKey,
  findProblemByIssueRef,
  type ProblemDefinition,
} from '../sandbox/problem-catalog';

export function toProblemSummary(p: ProblemDefinition) {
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
    issueRepoRef: p.issueRepoRef,
    checks: p.checks,
    clues: p.clues,
    solutionDiff: p.solutionDiff,
    fileCount: Object.keys(p.files).length,
  };
}

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(private readonly db: DbService) {}

  private async ensureSandboxTable(): Promise<void> {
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

  private async generateUniqueJoinCode(): Promise<string> {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 15; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += alphabet[Math.floor(Math.random() * alphabet.length)];
      }
      const existing = await this.db
        .selectFrom('sessions')
        .select('id')
        .where(sql<boolean>`REPLACE(UPPER(join_code), 'O', '0') = ${code}`)
        .where('status', '!=', 'ended')
        .executeTakeFirst();
      if (!existing) return code;
    }
    return `RM${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  private async checkTeacherOwnership(sessionIdOrCode: string, teacherId: string) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionIdOrCode);

    let query = this.db
      .selectFrom('sessions')
      .innerJoin('classes', 'classes.id', 'sessions.class_id')
      .leftJoin('scenario_variants', 'scenario_variants.id', 'sessions.scenario_variant_id')
      .select([
        'sessions.id',
        'sessions.join_code as joinCode',
        'sessions.status',
        'sessions.started_at as startedAt',
        'sessions.time_limit_minutes as timeLimitMinutes',
        'sessions.scenario_variant_id as scenarioVariantId',
        'scenario_variants.issue_repo_ref as issueRepoRef',
        'classes.teacher_account_id',
      ]);

    if (isUuid) {
      query = query.where('sessions.id', '=', sessionIdOrCode);
    } else {
      const clean = sessionIdOrCode.trim().toUpperCase().replace(/O/g, '0');
      query = query.where(sql<boolean>`REPLACE(UPPER(sessions.join_code), 'O', '0') = ${clean}`);
    }

    const session = await query.executeTakeFirst();

    if (!session) {
      throw new NotFoundException('Session not found');
    }
    if (session.teacher_account_id !== teacherId) {
      throw new ForbiddenException('Not authorized to access this session');
    }
    return session;
  }

  private async ensureProblemVariant(problem: ProblemDefinition): Promise<{ variantId: string; departmentId: string }> {
    const dept = await this.db
      .selectFrom('departments')
      .select(['id', 'code'])
      .where('code', '=', problem.department)
      .executeTakeFirst();

    if (!dept) {
      throw new BadRequestException(`Department '${problem.department}' not found in database`);
    }

    let variant = await this.db
      .selectFrom('scenario_variants')
      .select(['id', 'scenario_id'])
      .where('issue_repo_ref', '=', problem.issueRepoRef)
      .executeTakeFirst();

    if (!variant) {
      let scenario = await this.db
        .selectFrom('scenarios')
        .select(['id'])
        .where('fix_baseline_repo_ref', '=', problem.key)
        .executeTakeFirst();

      if (!scenario) {
        scenario = await this.db
          .insertInto('scenarios')
          .values({
            title: problem.title,
            domain: 'web_development',
            departmental_shape: 'specialist',
            fix_baseline_repo_ref: problem.key,
          })
          .returning(['id'])
          .executeTakeFirstOrThrow();
      }

      await this.db
        .insertInto('scenario_departments')
        .values({ scenario_id: scenario.id, department_id: dept.id })
        .onConflict((oc) => oc.doNothing())
        .execute();

      variant = await this.db
        .insertInto('scenario_variants')
        .values({
          scenario_id: scenario.id,
          difficulty: problem.difficulty,
          category: problem.category,
          issue_repo_ref: problem.issueRepoRef,
          briefing_text: problem.briefing,
        })
        .returning(['id', 'scenario_id'])
        .executeTakeFirstOrThrow();
    } else {
      await this.db
        .insertInto('scenario_departments')
        .values({ scenario_id: variant.scenario_id, department_id: dept.id })
        .onConflict((oc) => oc.doNothing())
        .execute();
    }

    for (let i = 0; i < problem.checks.length; i++) {
      const check = problem.checks[i];
      await this.db
        .insertInto('verification_checks')
        .values({
          scenario_variant_id: variant.id,
          check_key: check.checkKey,
          check_type: check.checkType,
          description: check.description,
          harness_ref: `${check.checkType}:${problem.key}`,
          sort_order: i + 1,
        })
        .onConflict((oc) => oc.columns(['scenario_variant_id', 'check_key']).doNothing())
        .execute();
    }

    return { variantId: variant.id, departmentId: dept.id };
  }

  private async seedSandboxFilesForEnv(envId: string, files: Record<string, string>): Promise<void> {
    await this.ensureSandboxTable();
    await sql`DELETE FROM sandbox_files WHERE env_id = ${envId}`.execute(this.db);
    for (const [filePath, content] of Object.entries(files)) {
      await sql`
        INSERT INTO sandbox_files (env_id, path, content, updated_at)
        VALUES (${envId}, ${filePath}, ${content}, now())
        ON CONFLICT (env_id, path) DO UPDATE
        SET content = EXCLUDED.content, updated_at = now()
      `.execute(this.db);
    }
  }

  listProblems() {
    return {
      problems: PROBLEM_CATALOG.map(toProblemSummary),
    };
  }

  async listTeacherSessions(teacherId: string) {
    const classes = await this.db
      .selectFrom('classes')
      .select(['id', 'name', 'term_label as termLabel'])
      .where('teacher_account_id', '=', teacherId)
      .where('archived_at', 'is', null)
      .orderBy('created_at', 'asc')
      .execute();

    const rows = await this.db
      .selectFrom('sessions')
      .innerJoin('classes', 'classes.id', 'sessions.class_id')
      .leftJoin('scenario_variants', 'scenario_variants.id', 'sessions.scenario_variant_id')
      .select([
        'sessions.id',
        'sessions.join_code as joinCode',
        'sessions.status',
        'sessions.created_at as createdAt',
        'sessions.started_at as startedAt',
        'sessions.ended_at as endedAt',
        'sessions.time_limit_minutes as timeLimitMinutes',
        'sessions.class_id as classId',
        'classes.name as className',
        'scenario_variants.issue_repo_ref as issueRepoRef',
      ])
      .where('classes.teacher_account_id', '=', teacherId)
      .orderBy(sql`CASE WHEN sessions.status = 'active' THEN 0 WHEN sessions.status = 'created' THEN 1 ELSE 2 END`)
      .orderBy('sessions.created_at', 'desc')
      .limit(30)
      .execute();

    const sessionIds = rows.map((r) => r.id);
    const teamCounts = new Map<string, number>();
    if (sessionIds.length > 0) {
      const counts = await this.db
        .selectFrom('teams')
        .select(['session_id as sessionId', sql<number>`count(*)::int`.as('cnt')])
        .where('session_id', 'in', sessionIds)
        .groupBy('session_id')
        .execute();
      for (const c of counts) {
        teamCounts.set(c.sessionId, Number(c.cnt));
      }
    }

    return {
      classes,
      sessions: rows.map((r) => {
        const problem = findProblemByIssueRef(r.issueRepoRef);
        return {
          id: r.id,
          joinCode: r.joinCode,
          status: r.status,
          createdAt: r.createdAt,
          startedAt: r.startedAt,
          endedAt: r.endedAt,
          timeLimitMinutes: r.timeLimitMinutes,
          classId: r.classId,
          className: r.className,
          teamCount: teamCounts.get(r.id) ?? 0,
          problemKey: problem.key,
          problemTitle: problem.title,
          department: problem.department,
        };
      }),
    };
  }

  async createTeacherSession(
    teacherId: string,
    payload: { problemKey: string; classId?: string; timeLimitMinutes?: number },
  ) {
    const problem = findProblemByKey(payload.problemKey);
    if (!problem) {
      throw new NotFoundException(`Unknown problem key '${payload.problemKey}'`);
    }

    let cls: { id: string; name: string } | undefined;
    if (payload.classId) {
      cls = await this.db
        .selectFrom('classes')
        .select(['id', 'name'])
        .where('id', '=', payload.classId)
        .where('teacher_account_id', '=', teacherId)
        .executeTakeFirst();
      if (!cls) throw new ForbiddenException('Class not found or not owned by this teacher');
    } else {
      cls = await this.db
        .selectFrom('classes')
        .select(['id', 'name'])
        .where('teacher_account_id', '=', teacherId)
        .where('archived_at', 'is', null)
        .orderBy('created_at', 'asc')
        .executeTakeFirst();
      if (!cls) throw new BadRequestException('No active class exists for this teacher account');
    }

    const { variantId, departmentId } = await this.ensureProblemVariant(problem);
    const joinCode = await this.generateUniqueJoinCode();
    const timeLimitMinutes = payload.timeLimitMinutes ?? 45;
    const now = new Date();

    const session = await this.db
      .insertInto('sessions')
      .values({
        class_id: cls.id,
        scenario_variant_id: variantId,
        department_mode: 'single_department',
        time_limit_minutes: timeLimitMinutes,
        max_roster_size: null,
        join_code: joinCode,
        status: 'active',
        started_at: now,
      })
      .returning(['id', 'join_code as joinCode', 'status', 'started_at as startedAt'])
      .executeTakeFirstOrThrow();

    const team = await this.db
      .insertInto('teams')
      .values({
        session_id: session.id,
        department_id: departmentId,
        label: problem.department === 'frontend' ? 'Frontend Studio' : 'Backend Engine Room',
        outcome_state: 'in_progress',
      })
      .returning(['id'])
      .executeTakeFirstOrThrow();

    const envId = `serverless-${team.id}`;
    await this.db
      .insertInto('environment_instances')
      .values({
        team_id: team.id,
        sandbox_provider: 'gvisor',
        provider_ref: envId,
        status: 'ready',
        resource_limits: JSON.stringify({ cpuCores: 1, memoryMb: 512, wallClockTimeoutMs: 3600000 }),
      })
      .execute();

    await this.seedSandboxFilesForEnv(envId, problem.files);

    return {
      sessionId: session.id,
      joinCode: session.joinCode,
      status: session.status,
      startedAt: session.startedAt,
      teamId: team.id,
      className: cls.name,
      problem: toProblemSummary(problem),
    };
  }

  async switchSessionProblem(sessionIdOrCode: string, teacherId: string, problemKey: string) {
    const session = await this.checkTeacherOwnership(sessionIdOrCode, teacherId);
    if (session.status === 'ended' || session.status === 'torn_down' || session.status === 'debriefed') {
      throw new BadRequestException(
        'Cannot reassign problem on a concluded session. Launch a new room instead.',
      );
    }
    const problem = findProblemByKey(problemKey);
    if (!problem) {
      throw new NotFoundException(`Unknown problem key '${problemKey}'`);
    }

    const { variantId, departmentId } = await this.ensureProblemVariant(problem);
    const now = new Date();

    await this.db
      .updateTable('sessions')
      .set({
        scenario_variant_id: variantId,
        status: session.status === 'created' ? 'active' : session.status,
        started_at: now,
        ended_at: null,
        end_reason: null,
      })
      .where('id', '=', session.id)
      .execute();

    // Ensure at least one team exists for the problem's target department
    let teams = await this.db
      .selectFrom('teams')
      .select(['id', 'department_id as departmentId'])
      .where('session_id', '=', session.id)
      .execute();

    if (!teams.some((t) => t.departmentId === departmentId)) {
      const created = await this.db
        .insertInto('teams')
        .values({
          session_id: session.id,
          department_id: departmentId,
          label: problem.department === 'frontend' ? 'Frontend Studio' : 'Backend Engine Room',
          outcome_state: 'in_progress',
        })
        .returning(['id', 'department_id as departmentId'])
        .executeTakeFirstOrThrow();
      teams = [...teams, created];
    }

    const teamIds = teams.map((t) => t.id);

    // Reset team progress & clear stale verification runs
    await this.db
      .updateTable('teams')
      .set({
        outcome_state: 'in_progress',
        fix_revealed_at: null,
      })
      .where('id', 'in', teamIds)
      .execute();

    await this.db
      .deleteFrom('verification_runs')
      .where('team_id', 'in', teamIds)
      .execute();

    // Replace sandbox files across all teams in the session so both floors reflect the new mission
    for (const t of teams) {
      let env = await this.db
        .selectFrom('environment_instances')
        .select(['provider_ref as envId'])
        .where('team_id', '=', t.id)
        .executeTakeFirst();

      if (!env) {
        const envId = `serverless-${t.id}`;
        await this.db
          .insertInto('environment_instances')
          .values({
            team_id: t.id,
            sandbox_provider: 'gvisor',
            provider_ref: envId,
            status: 'ready',
            resource_limits: JSON.stringify({ cpuCores: 1, memoryMb: 512, wallClockTimeoutMs: 3600000 }),
          })
          .execute();
        env = { envId };
      } else {
        await this.db
          .updateTable('environment_instances')
          .set({ status: 'ready', torn_down_at: null })
          .where('team_id', '=', t.id)
          .execute();
      }

      await this.seedSandboxFilesForEnv(env.envId, problem.files);
    }

    // Broadcast live mission switch to connected Colyseus rooms
    const teamIdSet = new Set(teamIds);
    try {
      const rooms = await matchMaker.query({ name: 'team_room' });
      for (const r of rooms) {
        if (r.metadata?.teamId && teamIdSet.has(r.metadata.teamId)) {
          await matchMaker.remoteRoomCall(r.roomId, 'broadcast', [
            'problemChanged',
            {
              problemKey: problem.key,
              title: problem.title,
              department: problem.department,
              targetFile: problem.targetFile,
              briefing: problem.briefing,
              goal: problem.goal,
              timestamp: Date.now(),
            },
          ]);
          await matchMaker.remoteRoomCall(r.roomId, 'broadcast', [
            'teacherAnnouncement',
            {
              message: `[NEW MISSION] ${problem.title} — ${problem.briefing}`,
              timestamp: Date.now(),
            },
          ]);
        }
      }
    } catch (e: any) {
      this.logger.warn(`Could not broadcast problemChanged for session ${session.id}: ${e?.message}`);
    }

    return {
      sessionId: session.id,
      joinCode: session.joinCode,
      problem: toProblemSummary(problem),
      teamsReset: teams.length,
    };
  }

  async getSessionDashboard(sessionIdOrCode: string, teacherId: string) {
    const session = await this.checkTeacherOwnership(sessionIdOrCode, teacherId);
    const sessionId = session.id;
    const activeProblem = findProblemByIssueRef(session.issueRepoRef);

    // Get all teams for the session and their debrief summary
    const teamsData = await this.db
      .selectFrom('teams')
      .innerJoin('departments', 'departments.id', 'teams.department_id')
      .leftJoin('team_debrief_summary', 'team_debrief_summary.team_id', 'teams.id')
      .select([
        'teams.id as teamId',
        'departments.code as departmentCode',
        'teams.outcome_state as outcomeState',
        'team_debrief_summary.full_fix_checks_passed as fullFixChecksPassed',
        'team_debrief_summary.full_fix_checks_total as fullFixChecksTotal',
        'team_debrief_summary.diagnostic_checks_passed as diagnosticChecksPassed',
        'team_debrief_summary.diagnostic_checks_total as diagnosticChecksTotal',
        'team_debrief_summary.first_pass_at as firstPassAt',
      ])
      .where('teams.session_id', '=', sessionId)
      .execute();

    const rooms = await matchMaker.query({ name: 'team_room' });
    const roomByTeamId = new Map<string, any>();
    for (const r of rooms) {
      if (r.metadata?.teamId) roomByTeamId.set(r.metadata.teamId, r);
    }

    const teamRosters = new Map<string, any[]>();
    const emptyTeamIds: string[] = [];

    for (const t of teamsData) {
      const teamRoomMeta = roomByTeamId.get(t.teamId);
      const roster: any[] = [];

      if (teamRoomMeta) {
        try {
          const room = matchMaker.getRoomById(teamRoomMeta.roomId) as TeamRoom;
          if (room && room.state) {
            room.state.players.forEach((p) => {
              roster.push({
                rosterEntryId: p.rosterEntryId,
                displayName: p.displayName,
                connected: p.connected,
                seated: p.animState === 'sit' || p.animState === 'sitDown',
                deskId: p.deskId || '',
              });
            });
          }
        } catch (e: any) {
          this.logger.warn(`Failed to get Room instance for team ${t.teamId}: ${e.message}`);
        }
      }

      teamRosters.set(t.teamId, roster);
      if (roster.length === 0) {
        emptyTeamIds.push(t.teamId);
      }
    }

    // Batched DB fallback for all teams without active room players (eliminates N+1 queries)
    if (emptyTeamIds.length > 0) {
      const dbRosterRows = await this.db
        .selectFrom('team_memberships')
        .innerJoin('roster_entries', 'roster_entries.id', 'team_memberships.roster_entry_id')
        .select([
          'team_memberships.team_id as teamId',
          'roster_entries.id as rosterEntryId',
          'roster_entries.display_name as displayName',
        ])
        .where('team_memberships.team_id', 'in', emptyTeamIds)
        .execute();

      for (const entry of dbRosterRows) {
        const targetRoster = teamRosters.get(entry.teamId);
        if (targetRoster) {
          targetRoster.push({
            rosterEntryId: entry.rosterEntryId,
            displayName: entry.displayName,
            connected: false,
            seated: false,
            deskId: '',
          });
        }
      }
    }

    const hasCustomSessionProblem = activeProblem.key !== 'inventory-underflow';
    const frontendDefaultProblem = findProblemByKey('storefront-cart') || activeProblem;

    const resultTeams = teamsData.map((t) => {
      const teamProblem =
        t.departmentCode === 'frontend' && !hasCustomSessionProblem
          ? frontendDefaultProblem
          : activeProblem;
      const expectedFullTotal =
        teamProblem.checks.filter((c) => c.checkType === 'full_fix').length || 1;
      const expectedDiagTotal =
        teamProblem.checks.filter((c) => c.checkType === 'diagnostic').length || 1;

      return {
        teamId: t.teamId,
        departmentCode: t.departmentCode,
        outcomeState: t.outcomeState,
        fullFixChecksPassed: t.fullFixChecksPassed ? Number(t.fullFixChecksPassed) : 0,
        fullFixChecksTotal:
          teamProblem.key === activeProblem.key && t.fullFixChecksTotal
            ? Number(t.fullFixChecksTotal)
            : expectedFullTotal,
        diagnosticChecksPassed: t.diagnosticChecksPassed ? Number(t.diagnosticChecksPassed) : 0,
        diagnosticChecksTotal:
          teamProblem.key === activeProblem.key && t.diagnosticChecksTotal
            ? Number(t.diagnosticChecksTotal)
            : expectedDiagTotal,
        firstPassAt: t.firstPassAt ? new Date(t.firstPassAt).toISOString() : null,
        problem: toProblemSummary(teamProblem),
        roster: teamRosters.get(t.teamId) || [],
      };
    });

    return {
      sessionId,
      joinCode: session.joinCode,
      sessionStatus: session.status,
      startedAt: session.startedAt ? new Date(session.startedAt).toISOString() : null,
      timeLimitMinutes: session.timeLimitMinutes,
      problem: toProblemSummary(activeProblem),
      teams: resultTeams,
    };
  }

  async sendHint(sessionIdOrCode: string, teamId: string, teacherId: string, message: string) {
    const session = await this.checkTeacherOwnership(sessionIdOrCode, teacherId);
    const sessionId = session.id;

    // Verify team belongs to session
    const team = await this.db
      .selectFrom('teams')
      .select('id')
      .where('id', '=', teamId)
      .where('session_id', '=', sessionId)
      .executeTakeFirst();

    if (!team) {
      throw new NotFoundException('Team not found in this session');
    }

    this.logger.log(`[TeacherHint] Session ${sessionId}, Team ${teamId}: ${message}`);

    const rooms = await matchMaker.query({ name: 'team_room' });
    const teamRoomMeta = rooms.find((r) => r.metadata?.teamId === teamId);

    if (teamRoomMeta) {
      try {
        const room = matchMaker.getRoomById(teamRoomMeta.roomId) as TeamRoom;
        if (room && typeof room.broadcastHint === 'function') {
          room.broadcastHint(message);
        }
      } catch (e: any) {
        this.logger.warn(`Failed to broadcast hint to team ${teamId}: ${e.message}`);
      }
    }
  }
}
