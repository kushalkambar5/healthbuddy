'use client';

import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {signOut,useSession} from 'next-auth/react';

const NAV_BY_ROLE: Record<string,{href: string; label: string}[]> = {
  ASHA: [
    {href: '/asha',label: 'Home'},
    {href: '/asha/register',label: 'Register'},
    {href: '/asha/households',label: 'Households'},
    {href: '/asha/tasks',label: 'Tasks'},
  ],
  ANM: [
    {href: '/aam',label: 'Home'},
    {href: '/aam/queue-1',label: 'Queue 1'},
    {href: '/aam/stage2-glucose',label: 'Stage-2'},
    {href: '/aam/followups',label: 'Followups'},
  ],
  MPW: [
    {href: '/aam',label: 'Home'},
    {href: '/aam/queue-1',label: 'Queue 1'},
    {href: '/aam/stage2-glucose',label: 'Stage-2'},
    {href: '/aam/followups',label: 'Followups'},
  ],
  CHO: [
    {href: '/aam',label: 'Home'},
    {href: '/aam/queue-1',label: 'Queue 1'},
    {href: '/aam/stage2-glucose',label: 'Stage-2'},
    {href: '/aam/followups',label: 'Followups'},
  ],
  LAB_TECH: [{href: '/lab',label: 'Lab Desk'}],
  MO: [
    {href: '/mo',label: 'Queue 2'},
    {href: '/mo/escalations',label: 'Escalations'},
    {href: '/mo/defaulters',label: 'Defaulters'},
  ],
  PATIENT: [{href: '/patient',label: 'My Card'}],
};

export function Navbar(){
  const pathname = usePathname();
  const {data} = useSession();
  const user = data?.user;
  const links = user ? (NAV_BY_ROLE[user.role] ?? []) : [];

  return (
    <header className="bg-white border-b px-4 py-3 no-print">
      <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <span className="font-bold text-base">HealthBuddy</span>
          <nav className="flex flex-wrap gap-2 text-sm">
            {links.map((l) => {
              const active = pathname === l.href;
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  className={`px-2.5 py-1 rounded ${active ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-3 text-sm">
          {user && (
            <span className="text-slate-600">
              {user.name} ({user.role})
            </span>
          )}
          <button
            type="button"
            onClick={async () => {
              await signOut({redirect: false});
              window.location.href = '/';
            }}
            className="border px-2.5 py-1 rounded text-slate-700 hover:bg-slate-100"
          >
            Logout
          </button>
        </div>
      </div>
    </header>
  );
}
