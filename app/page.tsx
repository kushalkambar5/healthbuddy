import Link from "next/link";

export default function Home(){
  return (
    <div>
      <nav className="bg-black text-white flex items-center gap-4 h-14 px-6 justify-between">
        <span className="font-bold">HealthBuddy</span>
        <div className="flex gap-4 text-sm">
          <Link href="/login">Login</Link>
          <Link href="/signup">Signup</Link>
        </div>
      </nav>
      <main className="max-w-xl mx-auto mt-16 p-6 bg-white border rounded">
        <h1 className="text-2xl font-bold">HealthBuddy</h1>
        <p className="text-sm text-slate-600 mt-2">
          Belagavi BP &amp; Diabetes screening and followup portal
        </p>
        <div className="flex flex-wrap gap-3 mt-6 text-sm">
          <Link href="/login" className="bg-blue-600 text-white px-4 py-2 rounded">
            Staff Login
          </Link>
          <Link href="/login?tab=patient" className="border px-4 py-2 rounded">
            Patient Login
          </Link>
        </div>
      </main>
    </div>
  );
}
