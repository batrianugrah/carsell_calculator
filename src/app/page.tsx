import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-6 text-center">
      <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600">
          Sistem Harga Dinamis Showroom
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
          AutoPrice Pro
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          Core math engine <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">decimal.js</code>,
          Forward Deal Predictor, inventori harga 4 lapis, dan simulator Cash / Konvensional / Syariah.
        </p>
        <div className="mt-6 flex flex-col gap-2.5">
          <Link
            href="/login"
            className="inline-flex w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700"
          >
            Masuk
          </Link>
          <Link
            href="/predictor"
            className="inline-flex w-full items-center justify-center rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            Buka Forward Deal Predictor
          </Link>
          <Link
            href="/vehicles"
            className="inline-flex w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
          >
            Buka Inventori Unit
          </Link>
        </div>
      </div>
    </main>
  );
}
