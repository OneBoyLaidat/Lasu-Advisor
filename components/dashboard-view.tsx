import type { KpiCard, Profile, Role } from '@/lib/types';
import { BrandLogoMark } from './brand';
import { Icon } from './icons';

const ROLE_TITLES: Record<Role, string> = {
  student: 'Student dashboard',
  lecturer: 'Level advisor dashboard',
  hod: 'Departmental dashboard',
  dean: 'Faculty dashboard',
  admin: 'Administrator dashboard',
};

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function DashboardView({
  profile,
  kpis,
}: {
  profile: Profile;
  kpis: KpiCard[];
}) {
  const identifierLabel =
    profile.role === 'student'
      ? profile.matric_no || 'Matric pending'
      : profile.staff_id || profile.email || 'Staff ID';

  return (
    <main className="page">
      <header className="dash-header">
        <div className="dash-header-brand">
          <BrandLogoMark size={52} className="dash-header-mark" />
          <div className="dash-title-group">
            <span className="eyebrow">
              <Icon name="layers" size={13} />
              <span>{profile.role.toUpperCase()} · OVERVIEW</span>
            </span>
            <h1 className="dash-title">{ROLE_TITLES[profile.role]}</h1>
            <p className="dash-subtitle">
              {profile.full_name} ·{' '}
              {profile.department || profile.faculty || 'Lagos State University'}
            </p>
          </div>
        </div>

        <div className="profile-chip">
          <div className="profile-avatar" aria-hidden="true">
            {getInitials(profile.full_name) || 'LA'}
          </div>
          <div className="profile-chip-meta">
            <strong>{profile.full_name}</strong>
            <span className="mono">{identifierLabel}</span>
          </div>
        </div>
      </header>

      <section className="kpi-only-grid" aria-label="Role key performance indicators">
        {kpis.map((kpi) => (
          <article
            className={`card metric-card kpi-card-${kpi.tone ?? 'default'}`}
            key={kpi.label}
          >
            <div className="metric-top">
              <span className="metric-label">{kpi.label}</span>
              <span className="metric-icon">
                <Icon name={kpi.icon} size={18} />
              </span>
            </div>
            <strong className="metric-value">{String(kpi.value)}</strong>
            <span className="metric-note">{kpi.note}</span>
          </article>
        ))}
      </section>
    </main>
  );
}
