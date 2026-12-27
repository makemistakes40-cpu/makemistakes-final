import { redirect } from "next/navigation";

/** The problem list moved to Home. Old links still work. */
export default function ProductsPage() {
  redirect("/dashboard");
}
