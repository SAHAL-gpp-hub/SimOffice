export interface ProblemCheckMeta {
  checkType: 'diagnostic' | 'full_fix';
  checkKey: string;
  description: string;
}

export interface ProblemClue {
  level: number;
  badge: string;
  title: string;
  text: string;
}

export interface ProblemSummary {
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
  fileCount: number;
}

export interface TeacherClassItem {
  id: string;
  name: string;
  termLabel?: string | null;
}

export interface TeacherSessionListItem {
  id: string;
  joinCode: string;
  status: string;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  timeLimitMinutes: number;
  classId: string;
  className: string;
  teamCount: number;
  problemKey: string;
  problemTitle: string;
  department: 'backend' | 'frontend';
}

export interface DashboardRosterEntry {
  rosterEntryId: string;
  displayName: string;
  connected: boolean;
  seated: boolean;
  deskId?: string;
}

export interface DashboardTeam {
  teamId: string;
  departmentCode: string;
  outcomeState: 'in_progress' | 'resolved' | 'unresolved';
  fullFixChecksPassed: number;
  fullFixChecksTotal: number;
  diagnosticChecksPassed: number;
  diagnosticChecksTotal?: number;
  firstPassAt?: string | null;
  problem?: ProblemSummary;
  roster: DashboardRosterEntry[];
}

export interface DashboardData {
  sessionId?: string;
  joinCode?: string;
  sessionStatus?: 'created' | 'provisioning' | 'active' | 'ended' | 'debriefed' | 'torn_down' | string;
  startedAt?: string | null;
  timeLimitMinutes?: number;
  problem?: ProblemSummary;
  teams: DashboardTeam[];
}

export interface TeamDebriefSummary {
  team_id: string;
  label?: string;
  department_name?: string;
  outcome_state: 'resolved' | 'unresolved' | 'in_progress';
  full_fix_checks_passed: number;
  full_fix_checks_total: number;
  diagnostic_checks_passed: number;
  diagnostic_checks_total: number;
  first_pass_at?: string | null;
  fix_revealed_at?: string | null;
}

export interface DebriefData {
  sessionStatus: string;
  teams: TeamDebriefSummary[];
}

export type TeamFilterMode = 'all' | 'in_progress' | 'resolved';

export interface HintPreset {
  id: string;
  category: string;
  label: string;
  text: string;
}

export function formatSolveDuration(startedAt?: string | null, firstPassAt?: string | null): string | null {
  if (!startedAt || !firstPassAt) return null;
  const startMs = Date.parse(startedAt);
  const endMs = Date.parse(firstPassAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null;
  const totalSec = Math.round((endMs - startMs) / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function formatDepartmentLabel(code?: string): string {
  const key = (code || '').toLowerCase();
  const labels: Record<string, string> = {
    frontend: 'Frontend Studio',
    backend: 'Backend Engine Room',
    devops: 'DevOps Control Room',
    qa: 'QA Testing Lab',
  };
  return labels[key] || (key ? `${key.toUpperCase()} Team` : 'Squad');
}

export const DEFAULT_HINT_PRESETS: HintPreset[] = [
  {
    id: 'syntax-log',
    category: 'Diagnostics',
    label: 'Inspect Logs',
    text: 'Inspect your workstation terminal outputs and check the exact assertion message from Run Check.',
  },
  {
    id: 'boundary-check',
    category: 'Logic',
    label: 'Check Boundaries',
    text: 'Test edge cases (zero, negative, expired, or overflow inputs) before mutating state or returning 200.',
  },
  {
    id: 'input-trust',
    category: 'Security',
    label: 'Untrusted Input',
    text: 'Verify whether your code trusts client-supplied headers, prices, or raw HTML strings directly.',
  },
  {
    id: 'test-suite',
    category: 'Verification',
    label: 'Submit Verify',
    text: 'Once Run Check turns green, click Submit for Verification so the team status updates on the dashboard.',
  },
];

export const DEFAULT_BROADCAST_PRESETS = [
  '[TIME CHECK] 10 minutes remaining in the incident simulation window.',
  '[FINAL NOTICE] 5 minutes remaining: Complete your edits and submit for verification.',
  '[DIAGNOSTIC ADVISORY] Run the informal check first to read the exact assertion output.',
  '[FACULTY NOTICE] Instructor is reviewing team progress — request a clue if blocked.',
];
