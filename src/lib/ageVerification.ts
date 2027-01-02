import { cookies } from "next/headers";
import { AGE_COOKIE, validAgeAttestation } from "@/lib/ageToken";

export async function ageAttested(): Promise<boolean> {
  return validAgeAttestation((await cookies()).get(AGE_COOKIE)?.value);
}
