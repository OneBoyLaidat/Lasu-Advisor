import { NextResponse } from 'next/server';
import {
  getAdvisingMeetings,
  getAuthenticatedPortalContext,
} from '@/lib/portal/server';
import {
  type CreateAppointmentBody,
  handleCreateAppointment,
  handleUpdateAppointment,
  type UpdateAppointmentBody,
} from '@/lib/portal/appointments';

export const dynamic = 'force-dynamic';

export async function GET() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  const meetings = await getAdvisingMeetings(ctx);
  return NextResponse.json({ meetings });
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  let body: CreateAppointmentBody;
  try {
    body = (await request.json()) as CreateAppointmentBody;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  return handleCreateAppointment(ctx, body);
}

export async function PATCH(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  let body: UpdateAppointmentBody;
  try {
    body = (await request.json()) as UpdateAppointmentBody;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  return handleUpdateAppointment(ctx, body);
}
