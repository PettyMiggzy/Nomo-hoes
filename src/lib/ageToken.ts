import jwt from "jsonwebtoken";

export const AGE_COOKIE = "hoez_age_attested";
const AGE_DAYS = 30;

function secret(): string {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not configured");
  return process.env.JWT_SECRET;
}

export function signAgeAttestation(): string {
  return jwt.sign({ adult: true, purpose: "age" }, secret(), { expiresIn: `${AGE_DAYS}d` });
}

export function validAgeAttestation(token: string | undefined): boolean {
  if (!token) return false;
  try {
    const claims = jwt.verify(token, secret()) as { adult?: boolean; purpose?: string };
    return claims.adult === true && claims.purpose === "age";
  } catch { return false; }
}

export const ageCookieOptions = {
  httpOnly: true, secure: true, sameSite: "lax" as const,
  maxAge: AGE_DAYS * 24 * 60 * 60, path: "/",
};
