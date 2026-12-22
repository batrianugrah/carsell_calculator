import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error('[Auth] Gagal keluar:', error.message);
  }
  // 303 agar browser mengikuti redirect dengan GET.
  return NextResponse.redirect(new URL('/login', request.url), 303);
}
