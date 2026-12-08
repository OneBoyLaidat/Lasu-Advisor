import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import type { StaffRole } from '@/lib/scope';

/**
 * Keeps Supabase Auth user_metadata.role aligned with public.profiles.role
 * without discarding existing metadata keys.
 */
export async function syncAuthRoleMetadata(
  service: SupabaseClient<Database>,
  userId: string,
  role: StaffRole
): Promise<void> {
  try {
    const { data: userRes } = await service.auth.admin.getUserById(userId);
    const existingMeta =
      userRes?.user?.user_metadata && typeof userRes.user.user_metadata === 'object'
        ? userRes.user.user_metadata
        : {};
    await service.auth.admin.updateUserById(userId, {
      user_metadata: {
        ...existingMeta,
        account_type: 'staff',
        role,
      },
    });
  } catch {
    // Non-blocking: profiles.role remains the authoritative runtime RBAC source
  }
}

/**
 * Ends active cohort adviser_assignments, clears student_profiles.assigned_advisor_id,
 * archives active student_advisor chats, and notifies affected students when a lecturer
 * leaves the lecturer role or transfers to another department.
 */
export async function cleanupAdvisorCohortAndChats(
  service: SupabaseClient<Database>,
  params: {
    lecturerId: string;
    lecturerName: string;
    reason: string;
  }
): Promise<void> {
  const { lecturerId, lecturerName, reason } = params;
  const now = new Date().toISOString();

  await service
    .from('adviser_assignments')
    .update({ ends_at: now })
    .eq('lecturer_id', lecturerId)
    .is('ends_at', null);

  const { data: affectedStudents } = await service
    .from('student_profiles')
    .select('user_id')
    .eq('assigned_advisor_id', lecturerId);

  const studentIds = (affectedStudents ?? []).map((s) => s.user_id);

  await service
    .from('student_profiles')
    .update({ assigned_advisor_id: null })
    .eq('assigned_advisor_id', lecturerId);

  try {
    await service
      .from('chats')
      .update({
        status: 'archived',
        archived_at: now,
        archived_reason: reason,
        updated_at: now,
      })
      .eq('advisor_id', lecturerId)
      .eq('chat_kind', 'student_advisor')
      .eq('status', 'active');
  } catch {
    // Do not fail role transition if chats schema cache is temporarily reloading
  }

  if (studentIds.length > 0) {
    await service.from('notifications').insert(
      studentIds.map((sid) => ({
        user_id: sid,
        kind: 'advisor_reassigned' as const,
        title: 'Level advisor assignment updated',
        body: `${lecturerName} has moved to a new academic role. Your previous advising chat is archived in read-only mode pending your HOD's next cohort assignment.`,
        href: '/dashboard/messages',
        metadata: {
          previous_advisor_id: lecturerId,
          reason,
        },
      }))
    );
  }
}
