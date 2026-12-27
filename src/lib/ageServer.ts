import { cookies } from "next/headers";

export async function adultAttested(): Promise<boolean> {
  return (await cookies()).get("hoez_age_18")?.value === "yes";
}
