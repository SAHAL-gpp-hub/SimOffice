import { useState, useMemo } from 'react';
import { formatDepartmentLabel, type DashboardTeam } from './types';
import { IconSearch, IconLightbulb } from './icons';

interface Props {
  teams: DashboardTeam[];
  onSendHint: (teamId: string, contextLabel?: string) => void;
}

type SortField = 'status' | 'name' | 'department' | 'desk';
const PAGE_SIZE = 40;

export function TeacherRosterView({ teams, onSendHint }: Props) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'seated'>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [sortField, setSortField] = useState<SortField>('status');
  const [sortAsc, setSortAsc] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const departments = useMemo(() => {
    const set = new Set<string>();
    teams.forEach((t) => set.add((t.departmentCode || 'team').toLowerCase()));
    return Array.from(set).sort();
  }, [teams]);

  const allStudents = useMemo(() => {
    const list: Array<{
      rosterEntryId: string;
      displayName: string;
      connected: boolean;
      seated: boolean;
      deskId?: string;
      departmentCode: string;
      teamId: string;
    }> = [];

    teams.forEach((team) => {
      team.roster?.forEach((student) => {
        list.push({
          ...student,
          departmentCode: (team.departmentCode || team.teamId).toLowerCase(),
          teamId: team.teamId,
        });
      });
    });

    return list;
  }, [teams]);

  const filteredAndSorted = useMemo(() => {
    const filtered = allStudents.filter((student) => {
      if (statusFilter === 'online' && !student.connected) return false;
      if (statusFilter === 'seated' && !student.seated) return false;
      if (deptFilter !== 'all' && student.departmentCode !== deptFilter) return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          student.displayName.toLowerCase().includes(q) ||
          student.departmentCode.toLowerCase().includes(q) ||
          (student.deskId && student.deskId.toLowerCase().includes(q))
        );
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'status') {
        const sa = a.connected ? (a.seated ? 2 : 1) : 0;
        const sb = b.connected ? (b.seated ? 2 : 1) : 0;
        cmp = sa - sb;
        if (cmp === 0) cmp = (a.displayName || '').localeCompare(b.displayName || '');
      } else if (sortField === 'name') {
        cmp = (a.displayName || '').localeCompare(b.displayName || '');
      } else if (sortField === 'department') {
        cmp = a.departmentCode.localeCompare(b.departmentCode);
      } else if (sortField === 'desk') {
        cmp = (a.deskId || 'zzz').localeCompare(b.deskId || 'zzz');
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [allStudents, statusFilter, deptFilter, searchTerm, sortField, sortAsc]);

  const displayedStudents = filteredAndSorted.slice(0, visibleLimit);

  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of allStudents) {
      const k = (s.displayName || '').trim().toLowerCase();
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return counts;
  }, [allStudents]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(field !== 'status');
    }
  };

  const sortIndicator = (field: SortField) =>
    sortField === field ? (sortAsc ? '↑' : '↓') : '↕';

  const emptyMessage = searchTerm.trim()
    ? `No students match "${searchTerm.trim()}".`
    : statusFilter === 'seated'
    ? 'No students are currently seated at a workstation desk.'
    : statusFilter === 'online'
    ? 'No students are currently connected to this room.'
    : 'No students enrolled in this session yet.';

  return (
    <div className="tc-roster-view" role="region" aria-label="Class Roster Directory">
      <div className="tc-stage-toolbar tc-stage-toolbar--wrap">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div className="tc-filter-pillbox">
            <button
              type="button"
              className={`tc-filter-pill ${statusFilter === 'all' ? 'tc-filter-pill--active' : ''}`}
              onClick={() => { setStatusFilter('all'); setVisibleLimit(PAGE_SIZE); }}
            >
              All ({allStudents.length})
            </button>
            <button
              type="button"
              className={`tc-filter-pill ${statusFilter === 'online' ? 'tc-filter-pill--active' : ''}`}
              onClick={() => { setStatusFilter('online'); setVisibleLimit(PAGE_SIZE); }}
            >
              Online ({allStudents.filter((s) => s.connected).length})
            </button>
            <button
              type="button"
              className={`tc-filter-pill ${statusFilter === 'seated' ? 'tc-filter-pill--active' : ''}`}
              onClick={() => { setStatusFilter('seated'); setVisibleLimit(PAGE_SIZE); }}
            >
              Seated ({allStudents.filter((s) => s.seated).length})
            </button>
          </div>

          {departments.length > 1 && (
            <select
              className="tc-select"
              value={deptFilter}
              onChange={(e) => { setDeptFilter(e.target.value); setVisibleLimit(PAGE_SIZE); }}
              aria-label="Filter by department"
            >
              <option value="all">All Sectors</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {formatDepartmentLabel(d)}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="tc-search-wrap">
          <span className="tc-search-icon-svg" aria-hidden="true">
            <IconSearch size={14} />
          </span>
          <input
            type="search"
            className="tc-search-input-field"
            placeholder="Search student or desk…"
            value={searchTerm}
            onChange={(e) => { setSearchTerm(e.target.value); setVisibleLimit(PAGE_SIZE); }}
          />
        </div>
      </div>

      <div className="tc-roster-table-container tc-roster-table-scroll">
        <table className="tc-table">
          <thead>
            <tr>
              <th>
                <button type="button" className="tc-sort-th-btn" onClick={() => toggleSort('name')}>
                  Student{sortIndicator('name')}
                </button>
              </th>
              <th>
                <button type="button" className="tc-sort-th-btn" onClick={() => toggleSort('status')}>
                  Status{sortIndicator('status')}
                </button>
              </th>
              <th>
                <button type="button" className="tc-sort-th-btn" onClick={() => toggleSort('department')}>
                  Sector{sortIndicator('department')}
                </button>
              </th>
              <th>
                <button type="button" className="tc-sort-th-btn" onClick={() => toggleSort('desk')}>
                  Desk{sortIndicator('desk')}
                </button>
              </th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {displayedStudents.length > 0 ? (
              displayedStudents.map((student) => {
                const initials = student.displayName
                  ? student.displayName
                      .split(/\s+/)
                      .filter(Boolean)
                      .map((n) => n[0])
                      .join('')
                      .toUpperCase()
                      .slice(0, 2)
                  : 'ST';

                return (
                  <tr key={`${student.teamId}-${student.rosterEntryId}`}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          className="tc-roster-avatar"
                          style={{
                            background: student.connected
                              ? 'var(--tc-navy)'
                              : 'var(--tc-surface-muted)',
                            borderColor: student.connected
                              ? 'var(--tc-navy)'
                              : 'var(--tc-border)',
                            color: student.connected
                              ? '#ffffff'
                              : 'var(--tc-text-secondary)',
                          }}
                        >
                          {initials}
                        </div>
                        <div>
                          <span style={{ color: 'var(--tc-navy)', fontWeight: 700 }}>
                            {(duplicateNames.get((student.displayName || '').trim().toLowerCase()) || 0) > 1
                              ? `${student.displayName} #${student.rosterEntryId.slice(0, 4)}`
                              : student.displayName}
                          </span>
                          <span
                            style={{
                              display: 'block',
                              fontSize: '11px',
                              color: 'var(--tc-text-muted)',
                              fontFamily: 'var(--tc-font-mono)',
                            }}
                          >
                            ID: {student.rosterEntryId.slice(0, 8)}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span
                        className="tc-status-badge"
                        style={{
                          fontSize: '11px',
                          padding: '2px 8px',
                          whiteSpace: 'nowrap',
                          color: student.connected
                            ? student.seated
                              ? 'var(--tc-mint)'
                              : 'var(--tc-navy-light)'
                            : 'var(--tc-text-muted)',
                          background: student.connected
                            ? student.seated
                              ? 'var(--tc-mint-tint)'
                              : 'var(--tc-navy-tint)'
                            : 'var(--tc-surface-muted)',
                          border: `1px solid ${
                            student.connected
                              ? student.seated
                                ? 'var(--tc-mint-border)'
                                : 'var(--tc-navy-border)'
                              : 'var(--tc-border-subtle)'
                          }`,
                        }}
                      >
                        <span
                          className="tc-pulse-beacon"
                          style={{
                            background: student.connected
                              ? student.seated
                                ? '#10b981'
                                : 'var(--tc-navy-light)'
                              : '#94a3b8',
                            animation: student.connected ? undefined : 'none',
                          }}
                        />
                        <span>
                          {student.connected
                            ? student.seated
                              ? 'SEATED'
                              : 'ONLINE'
                            : 'OFFLINE'}
                        </span>
                      </span>
                    </td>
                    <td>
                      <span className={`tc-chip tc-chip--${student.departmentCode}`}>
                        {student.departmentCode.toUpperCase()}
                      </span>
                    </td>
                    <td>
                      <span
                        style={{
                          fontFamily: 'var(--tc-font-mono)',
                          fontSize: '12px',
                          color: student.seated ? 'var(--tc-navy)' : 'var(--tc-text-muted)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {student.seated
                          ? student.deskId || 'Seated'
                          : student.connected
                          ? 'Floor'
                          : '—'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="tc-btn tc-btn--hint"
                        style={{ padding: '4px 10px', fontSize: '11px', whiteSpace: 'nowrap' }}
                        onClick={() => onSendHint(student.teamId, student.displayName)}
                        title={`Send clue to ${formatDepartmentLabel(student.departmentCode)}`}
                      >
                        <IconLightbulb size={11} />
                        <span>Send Clue</span>
                      </button>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  colSpan={5}
                  style={{ textAlign: 'center', padding: '40px', color: 'var(--tc-text-muted)' }}
                >
                  {emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        {filteredAndSorted.length > visibleLimit && (
          <div className="tc-roster-load-more">
            <span>
              Showing {displayedStudents.length} of {filteredAndSorted.length} enrolled students
            </span>
            <button
              type="button"
              className="tc-btn tc-btn--secondary"
              onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
            >
              Load More ({filteredAndSorted.length - visibleLimit} remaining)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
