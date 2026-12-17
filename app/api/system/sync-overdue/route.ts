import {NextResponse} from 'next/server';
import {requireStaff} from '@/lib/auth/guard';
import {syncOverdueAndDropouts} from '@/lib/syncOverdue';

export async function POST(request: Request){
  const auth = await requireStaff();
  if(!auth.ok) return auth.response;

  let referenceDate: Date | undefined;
  try {
    const body = await request.json().catch(() => ({}));
    if(body?.demoReferenceDate && process.env.ENABLE_DEMO_LOGIN === 'true'){
      const parsed = new Date(body.demoReferenceDate);
      if(!Number.isNaN(parsed.getTime())){
        referenceDate = parsed;
      }
    }
  } catch {
    // empty body is fine
  }

  const summary = await syncOverdueAndDropouts({referenceDate});
  return NextResponse.json({ok: true,summary});
}
