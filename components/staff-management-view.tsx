'use client';

import type {
  AdminStatsSummary,
  DepartmentClassOption,
  DepartmentOption,
  FacultyOption,
  StaffMemberRecord,
} from '@/lib/types';
import { AdminConsole } from './admin-console';
import { Icon } from './icons';

export function StaffManagementView({
  currentUserId,
  initialStats,
  initialStaff,
  faculties,
  departments,
  classes,
}: {
  currentUserId?: string;
  initialStats: AdminStatsSummary;
  initialStaff: StaffMemberRecord[];
  faculties: FacultyOption[];
  departments: DepartmentOption[];
  classes: DepartmentClassOption[];
}) {
  return (
    <main className="page">
      <header className="dash-header">
        <div className="dash-title-group">
          <span className="eyebrow">
            <Icon name="shield" size={13} />
            <span>ADMINISTRATOR STAFF CONSOLE</span>
          </span>
          <h1 className="dash-title">Staff &amp; user management</h1>
          <p className="dash-subtitle">
            Provision Deans, HODs, Lecturers, and Level Advisors, configure
            faculties, departments, and 100L–400L cohorts, and filter staff
            placements live on Supabase.
          </p>
        </div>
      </header>

      <AdminConsole
        mode="staff_page"
        currentUserId={currentUserId}
        initialStats={initialStats}
        initialStaff={initialStaff}
        initialFaculties={faculties}
        initialDepartments={departments}
        initialClasses={classes}
      />
    </main>
  );
}
