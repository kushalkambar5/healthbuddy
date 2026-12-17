import { NextResponse, type NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { getPortalPathForRole } from '@/lib/auth/roles';

const ROLE_RULES: { prefix: string; roles: string[] }[] = [
  { prefix: '/asha', roles: ['ASHA'] },
  { prefix: '/aam', roles: ['ANM', 'MPW', 'CHO'] },
  { prefix: '/lab', roles: ['LAB_TECH'] },
  { prefix: '/mo', roles: ['MO'] },
  { prefix: '/patient', roles: ['PATIENT'] },
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
  });

  const rule = ROLE_RULES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  if (rule) {
    if (!token) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('callbackUrl', pathname);
      return NextResponse.redirect(loginUrl);
    }

    const role = String(token.role ?? '');
    if (!rule.roles.includes(role)) {
      return NextResponse.redirect(new URL(getPortalPathForRole(role), request.url));
    }
    return NextResponse.next();
  }

  if ((pathname === '/login' || pathname === '/') && token?.role) {
    return NextResponse.redirect(new URL(getPortalPathForRole(String(token.role)), request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/login',
    '/asha/:path*',
    '/aam/:path*',
    '/lab/:path*',
    '/mo/:path*',
    '/patient/:path*',
  ],
};
