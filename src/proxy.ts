import { NextResponse, type NextRequest } from "next/server";
import { readSession, SESSION_COOKIE } from "./lib/session";

const PUBLIC = [/^\/$/, /^\/login$/, /^\/signup$/, /^\/about$/, /^\/privacy$/, /^\/support$/, /^\/terms$/, /^\/api\/auth\//, /^\/api\/cron\//, /^\/api\/health$/, /^\/api\/push\/ios$/, /^\/pwa\//, /^\/sw\.js$/, /^\/manifest\.webmanifest$/];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const headers = new Headers(request.headers);
  headers.set("x-ticq-path", pathname);
  const isPublic = PUBLIC.some((pattern) => pattern.test(pathname));
  if (!isPublic) {
    const userId = await readSession(request.cookies.get(SESSION_COOKIE)?.value);
    if (!userId) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
  }
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|webp|ico)$).*)"],
};
