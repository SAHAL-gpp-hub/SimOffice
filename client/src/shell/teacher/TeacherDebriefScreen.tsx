import { useEffect, useState } from 'react';
import {
  formatDepartmentLabel,
  formatSolveDuration,
  type DashboardTeam,
  type DebriefData,
  type TeamDebriefSummary,
} from './types';
import {
  IconAward,
  IconFileText,
  IconExit,
  IconCheck,
  IconKey,
  IconShield,
  IconZap,
} from './icons';

interface Props {
  sessionId: string;
  joinCode?: string;
  sessionStatus?: string;
  startedAt?: string | null;
  token: string;
  liveTeams: DashboardTeam[];
  onReturnToDashboard?: () => void;
  onNotify?: (message: string, type: 'success' | 'error' | 'info') => void;
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export function TeacherDebriefScreen({
  sessionId,
  joinCode,
  sessionStatus = 'active',
  startedAt,
  token,
  liveTeams,
  onReturnToDashboard,
  onNotify,
}: Props) {
  const [data, setData] = useState<DebriefData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealingTeamId, setRevealingTeamId] = useState<string | null>(null);

  const isEnded =
    sessionStatus === 'ended' ||
    sessionStatus === 'torn_down' ||
    sessionStatus === 'debriefed';

  const fetchDebrief = async () => {
    if (!isEnded) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/debrief`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || res.statusText);
      }
      const json = await res.json();
      setData(json);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load debrief analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isEnded) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    fetchDebrief();
    const intervalId = setInterval(fetchDebrief, 6000);
    return () => clearInterval(intervalId);
  }, [sessionId, token, isEnded]);

  const revealFix = async (teamId: string) => {
    setRevealingTeamId(teamId);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/teams/${teamId}/reveal-fix`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `HTTP ${res.status}`);
      }
      onNotify?.('Reference solution revealed to team debrief.', 'success');
      if (isEnded) await fetchDebrief();
    } catch (err: any) {
      onNotify?.(`Failed to reveal solution: ${err?.message || 'Unknown error'}`, 'error');
    } finally {
      setRevealingTeamId(null);
    }
  };

  // While the session is active, render REAL live teams directly (zero fake rows & zero 400 errors)
  const teams: TeamDebriefSummary[] = isEnded
    ? data?.teams || []
    : liveTeams.map((t) => ({
        team_id: t.teamId,
        label: formatDepartmentLabel(t.departmentCode),
        department_name: formatDepartmentLabel(t.departmentCode),
        outcome_state: t.outcomeState,
        full_fix_checks_passed: t.fullFixChecksPassed || 0,
        full_fix_checks_total: Math.max(1, t.fullFixChecksTotal || 1),
        diagnostic_checks_passed: t.diagnosticChecksPassed || 0,
        diagnostic_checks_total: Math.max(1, t.diagnosticChecksTotal || 1),
        first_pass_at: t.firstPassAt || null,
        fix_revealed_at: null,
      }));

  const displayCode = joinCode || sessionId;

  const handleExportCsv = () => {
    if (teams.length === 0) return;

    const headers = [
      'Team ID',
      'Department Name',
      'Outcome State',
      'Full Fix Checks Passed',
      'Full Fix Checks Total',
      'Diagnostic Checks Passed',
      'Diagnostic Checks Total',
      'First Resolved At',
      'Solve Duration',
      'Solution Revealed At',
    ];

    const rows = teams.map((t) => [
      escapeCsvCell(t.team_id),
      escapeCsvCell(t.label || t.department_name || t.team_id),
      escapeCsvCell(t.outcome_state),
      t.full_fix_checks_passed,
      t.full_fix_checks_total,
      t.diagnostic_checks_passed,
      t.diagnostic_checks_total,
      escapeCsvCell(t.first_pass_at ? new Date(t.first_pass_at).toISOString() : ''),
      escapeCsvCell(formatSolveDuration(startedAt, t.first_pass_at) || ''),
      escapeCsvCell(t.fix_revealed_at ? new Date(t.fix_revealed_at).toISOString() : ''),
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `SimOffice_Debrief_${displayCode}_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify?.(`Exported CSV standings for ${displayCode}`, 'success');
  };

  if (loading && isEnded && teams.length === 0) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          gap: '14px',
        }}
      >
        <span className="tc-pulse-beacon" style={{ width: '14px', height: '14px' }} />
        <span style={{ color: 'var(--tc-cyan)', fontSize: '14px', fontWeight: 700 }}>
          Compiling classroom debrief analytics…
        </span>
      </div>
    );
  }

  const resolvedTeams = teams.filter((t) => t.outcome_state === 'resolved');
  const fastestTeam = [...resolvedTeams].sort((a, b) => {
    if (!a.first_pass_at) return 1;
    if (!b.first_pass_at) return -1;
    return new Date(a.first_pass_at).getTime() - new Date(b.first_pass_at).getTime();
  })[0];
  const fastestDuration = fastestTeam
    ? formatSolveDuration(startedAt, fastestTeam.first_pass_at)
    : null;

  return (
    <div className="tc-debrief-screen" role="main" aria-label="Classroom Session Debrief">
      {!isEnded && (
        <div className="tc-debrief-notice">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <IconShield size={20} color="var(--tc-cyan)" style={{ flexShrink: 0 }} />
            <div>
              <strong style={{ color: 'var(--tc-navy)', fontSize: '13.5px' }}>
                Live Standings Preview · Mission In Progress
              </strong>
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--tc-text-secondary)' }}>
                Showing live progress for room <code>{displayCode}</code>. Conclude the lab from Active Lab when ready to transition students to debrief mode.
              </p>
            </div>
          </div>
          {onReturnToDashboard && (
            <button
              type="button"
              className="tc-btn tc-btn--primary"
              onClick={onReturnToDashboard}
              style={{ whiteSpace: 'nowrap' }}
            >
              Return to Active Lab
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="tc-inline-error" role="alert">
          <span>Failed to load debrief summary: {error}</span>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div className="tc-debrief-icon">
            <IconAward size={22} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: 'var(--tc-navy)' }}>
              Classroom Incident Debrief & Standings
            </h2>
            <div
              style={{
                fontSize: '12px',
                color: 'var(--tc-text-muted)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginTop: '3px',
              }}
            >
              <span>
                Room: <strong style={{ color: 'var(--tc-cyan)', fontFamily: 'var(--tc-font-mono)' }}>{displayCode}</strong>
              </span>
              <span>·</span>
              <span>
                Status: <strong style={{ color: isEnded ? 'var(--tc-mint)' : 'var(--tc-amber)' }}>{isEnded ? 'Concluded' : 'Live Standings'}</strong>
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            type="button"
            className="tc-btn"
            onClick={handleExportCsv}
            disabled={teams.length === 0}
            title="Download CSV report for LMS / Gradebook"
          >
            <IconFileText size={13} />
            <span>Export CSV</span>
          </button>
          {onReturnToDashboard && !isEnded && (
            <button
              type="button"
              className="tc-btn tc-btn--primary"
              onClick={onReturnToDashboard}
            >
              <IconExit size={13} />
              <span>Active Lab</span>
            </button>
          )}
        </div>
      </div>

      {fastestTeam && (
        <div className="tc-debrief-fastest">
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <IconZap size={24} color="var(--tc-mint)" />
            <div>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  letterSpacing: '1px',
                  textTransform: 'uppercase',
                  color: 'var(--tc-mint)',
                }}
              >
                First Responder
              </span>
              <h4 style={{ margin: '2px 0 0', fontSize: '15px', color: 'var(--tc-navy)' }}>
                {fastestTeam.label || fastestTeam.department_name || fastestTeam.team_id}
              </h4>
            </div>
          </div>
          <span className="tc-status-badge tc-status-badge--resolved">
            {fastestDuration ? `Solved in ${fastestDuration}` : 'Verified'}
          </span>
        </div>
      )}

      <div className="tc-roster-table-container">
        <table className="tc-table">
          <thead>
            <tr>
              <th>Team Sector</th>
              <th>Outcome</th>
              <th>Full Fix Checks</th>
              <th>Diagnostics</th>
              <th>Solve Time</th>
              <th style={{ textAlign: 'right' }}>Solution</th>
            </tr>
          </thead>
          <tbody>
            {teams.length > 0 ? (
              teams.map((t) => {
                const isSolved = t.outcome_state === 'resolved';
                const dur = isSolved
                  ? formatSolveDuration(startedAt, t.first_pass_at)
                  : null;
                return (
                  <tr key={t.team_id}>
                    <td>
                      <span style={{ fontWeight: 700, color: 'var(--tc-navy)' }}>
                        {t.label || t.department_name || formatDepartmentLabel(t.team_id)}
                      </span>
                      <span
                        style={{
                          display: 'block',
                          fontSize: '11px',
                          color: 'var(--tc-text-muted)',
                          fontFamily: 'var(--tc-font-mono)',
                        }}
                      >
                        Team #{t.team_id.slice(0, 8)}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`tc-status-badge ${
                          isSolved ? 'tc-status-badge--resolved' : 'tc-status-badge--progress'
                        }`}
                      >
                        {isSolved ? (
                          <>
                            <IconCheck size={11} strokeWidth={2.5} />
                            <span>RESOLVED</span>
                          </>
                        ) : (
                          <span>{t.outcome_state.replace('_', ' ').toUpperCase()}</span>
                        )}
                      </span>
                    </td>
                    <td>
                      <span
                        style={{
                          fontFamily: 'var(--tc-font-mono)',
                          color: isSolved ? 'var(--tc-mint)' : 'var(--tc-amber)',
                        }}
                      >
                        {t.full_fix_checks_passed} / {t.full_fix_checks_total}
                      </span>
                    </td>
                    <td>
                      <span
                        style={{
                          fontFamily: 'var(--tc-font-mono)',
                          color: 'var(--tc-cyan)',
                        }}
                      >
                        {t.diagnostic_checks_passed} / {t.diagnostic_checks_total}
                      </span>
                    </td>
                    <td>
                      <span style={{ fontFamily: 'var(--tc-font-mono)', color: 'var(--tc-text-secondary)' }}>
                        {dur || '—'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="tc-btn tc-btn--hint"
                        style={{ padding: '4px 10px', fontSize: '11px' }}
                        onClick={() => revealFix(t.team_id)}
                        disabled={
                          !isEnded ||
                          revealingTeamId === t.team_id ||
                          !!t.fix_revealed_at
                        }
                        title={
                          !isEnded
                            ? 'Conclude the lab first to reveal the reference solution'
                            : 'Reveal reference diff to this team'
                        }
                      >
                        <IconKey size={11} />
                        <span>
                          {t.fix_revealed_at
                            ? 'Revealed'
                            : revealingTeamId === t.team_id
                            ? 'Revealing…'
                            : 'Reveal Fix'}
                        </span>
                      </button>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  colSpan={6}
                  style={{ textAlign: 'center', padding: '36px', color: 'var(--tc-text-muted)' }}
                >
                  No team records found for this session.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
