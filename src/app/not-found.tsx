import type { Metadata } from "next";
import Link from "next/link";
import MessagePage, { PRIMARY_ACTION, SECONDARY_ACTION } from "@/components/ui/MessagePage";

export const metadata: Metadata = { title: "Page not found | MakeMistakes" };

export default function NotFound() {
  return (
    <MessagePage
      title="This page isn't here"
      actions={
        <>
          <Link href="/" className={PRIMARY_ACTION}>
            Go to the home page
          </Link>
          <Link href="/dashboard" className={SECONDARY_ACTION}>
            Open my projects
          </Link>
        </>
      }
    >
      <p>The link may be old, or the address may have a typing mistake.</p>
    </MessagePage>
  );
}
