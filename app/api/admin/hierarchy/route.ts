import { NextResponse } from 'next/server';
import {
  getAdminStaffManagementData,
  getAuthenticatedPortalContext,
} from '@/lib/portal/server';

export const dynamic = 'force-dynamic';

async function requireAdmin() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return { error: NextResponse.json({ error: 'Unauthenticated' }, { status: 401 }) };
  }
  if (ctx.incomplete) {
    return { error: NextResponse.json({ error: 'Profile incomplete' }, { status: 409 }) };
  }
  if (ctx.profile.role !== 'admin') {
    return {
      error: NextResponse.json(
        { error: 'Administrator access required.' },
        { status: 403 }
      ),
    };
  }
  return { ctx, writer: ctx.service ?? ctx.supabase };
}

export async function GET() {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  const data = await getAdminStaffManagementData(guard.ctx);
  return NextResponse.json({
    faculties: data.faculties,
    departments: data.departments,
    classes: data.classes,
    stats: data.stats,
  });
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  let body: {
    entity?: 'faculty' | 'department' | 'class';
    name?: string;
    code?: string;
    facultyId?: string;
    departmentId?: string;
    level?: number | string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const entity = body.entity;
  if (entity === 'faculty') {
    const name = (body.name || '').trim();
    if (name.length < 3) {
      return NextResponse.json(
        { error: 'Faculty name must be at least 3 characters.' },
        { status: 400 }
      );
    }
    const { data: existingFac } = await guard.writer
      .from('faculties')
      .select('id')
      .ilike('name', name)
      .maybeSingle();
    if (!existingFac) {
      const { error } = await guard.writer.from('faculties').insert({ name });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
    }
  } else if (entity === 'department') {
    const name = (body.name || '').trim();
    const code = (body.code || '').trim().toUpperCase();
    const facultyId = (body.facultyId || '').trim();

    if (name.length < 2) {
      return NextResponse.json(
        { error: 'Department name must be at least 2 characters.' },
        { status: 400 }
      );
    }
    if (!/^[A-Z0-9]{2,8}$/.test(code)) {
      return NextResponse.json(
        { error: 'Department code must be 2–8 alphanumeric characters (e.g. CSC).' },
        { status: 400 }
      );
    }
    if (!facultyId) {
      return NextResponse.json(
        { error: 'Select the parent faculty for this department.' },
        { status: 400 }
      );
    }

    const { data: existingDept } = await guard.writer
      .from('departments')
      .select('id')
      .eq('code', code)
      .maybeSingle();

    let deptId = existingDept?.id ?? null;
    if (!deptId) {
      const { data: createdDept, error } = await guard.writer
        .from('departments')
        .insert({ name, code, faculty_id: facultyId })
        .select('id')
        .single();

      if (error || !createdDept) {
        return NextResponse.json(
          { error: error?.message || 'Could not create department.' },
          { status: 400 }
        );
      }
      deptId = createdDept.id;
    }

    // Seed 100L–400L cohorts in case DB trigger isn't present
    await guard.writer.from('department_classes').upsert(
      [100, 200, 300, 400].map((level) => ({
        department_id: deptId as string,
        level,
        is_active: true,
      })),
      { onConflict: 'department_id,level' }
    );
  } else if (entity === 'class') {
    const departmentId = (body.departmentId || '').trim();
    const level = Number.parseInt(String(body.level ?? '').replace(/\D+/g, ''), 10);
    if (!departmentId) {
      return NextResponse.json(
        { error: 'Select a department for this class cohort.' },
        { status: 400 }
      );
    }
    if (![100, 200, 300, 400].includes(level)) {
      return NextResponse.json(
        { error: 'Class level must be 100, 200, 300, or 400 Level.' },
        { status: 400 }
      );
    }

    const { error } = await guard.writer.from('department_classes').upsert(
      { department_id: departmentId, level, is_active: true },
      { onConflict: 'department_id,level' }
    );
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
  } else {
    return NextResponse.json(
      { error: 'Specify hierarchy entity: faculty, department, or class.' },
      { status: 400 }
    );
  }

  const updated = await getAdminStaffManagementData(guard.ctx);
  return NextResponse.json({ ok: true, ...updated }, { status: 201 });
}

export async function PATCH(request: Request) {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  let body: {
    entity?: 'faculty' | 'department' | 'class';
    id?: string;
    name?: string;
    code?: string;
    facultyId?: string;
    isActive?: boolean;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const id = (body.id || '').trim();
  if (!id) {
    return NextResponse.json({ error: 'Target ID is required.' }, { status: 400 });
  }

  if (body.entity === 'faculty') {
    const name = (body.name || '').trim();
    if (name.length < 3) {
      return NextResponse.json(
        { error: 'Faculty name must be at least 3 characters.' },
        { status: 400 }
      );
    }
    const { error } = await guard.writer
      .from('faculties')
      .update({ name })
      .eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  } else if (body.entity === 'department') {
    const updates: { name?: string; code?: string; faculty_id?: string } = {};
    if (body.name && body.name.trim().length >= 2) updates.name = body.name.trim();
    if (body.code && /^[A-Z0-9]{2,8}$/i.test(body.code.trim())) {
      updates.code = body.code.trim().toUpperCase();
    }
    if (body.facultyId && body.facultyId.trim()) {
      updates.faculty_id = body.facultyId.trim();
    }
    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { error: 'No valid department fields provided to update.' },
        { status: 400 }
      );
    }
    const { error } = await guard.writer
      .from('departments')
      .update(updates)
      .eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  } else if (body.entity === 'class') {
    const { error } = await guard.writer
      .from('department_classes')
      .update({ is_active: Boolean(body.isActive) })
      .eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  } else {
    return NextResponse.json(
      { error: 'Specify hierarchy entity: faculty, department, or class.' },
      { status: 400 }
    );
  }

  const updated = await getAdminStaffManagementData(guard.ctx);
  return NextResponse.json({ ok: true, ...updated });
}
