import { NextResponse, type NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { getPortalPathForRole } from '@/lib/auth/roles';

const PORTAL_ROLES: Record<string, string[]> = {
  '/asha': ['ASHA'],
  '/aam': ['ANM', 'MPW', 'CHO'],
  '/lab': ['LAB_TECH'],
  '/mo': ['MO'],
  '/patient': ['PATIENT'],
};

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
  });

  const portal = Object.keys(PORTAL_ROLES).find(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (portal) {
    if (!token) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('callbackUrl', pathname);
      return NextResponse.redirect(loginUrl);
    }

    const role = String(token.role ?? '');
    if (!PORTAL_ROLES[portal].includes(role)) {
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
