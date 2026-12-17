import Link from 'next/link';

export default function Dashboard() {
  return (
    <div className="p-6 text-sm">
      Go to{' '}
      <Link href="/login" className="underline text-blue-600">
        Login
      </Link>
    </div>
  );
}
