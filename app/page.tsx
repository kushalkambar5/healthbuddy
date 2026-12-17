import Link from "next/link";

export default function Home() {
  return (
    <div>
      <nav className="bg-black text-white flex items-center gap-4 h-20 justify-center">
        <Link href="/signup">Signup</Link>
        <Link href="/login">Login</Link>
      </nav>
    </div>
  );
}
