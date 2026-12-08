import { jwtVerify, SignJWT } from "jose";

export const SESSION_COOKIE = "ticq_session";

export function authSecret(): Uint8Array {
  const value = process.env.AUTH_SECRET || (process.env.NODE_ENV === "production" ? "" : "ticq-dev-secret-change-me");
  if (!value) throw new Error("AUTH_SECRET is required in production");
  return new TextEncoder().encode(value);
}

export async function signSession(userId: string): Promise<string> {
  return new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(authSecret());
}

export async function readSession(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, authSecret());
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  };
}
