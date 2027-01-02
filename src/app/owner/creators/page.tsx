import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import CreatorReviewQueue from "./CreatorReviewQueue";

export default async function CreatorReviewPage() {
  if (!(await getSession())?.owner) redirect("/owner");
  return <CreatorReviewQueue />;
}
