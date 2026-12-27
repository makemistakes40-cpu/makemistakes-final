"use client";

import { useParams } from "next/navigation";
import ProductFile from "@/components/roles/ProductFile";
import { useRoles } from "@/components/roles/useRoles";
import LogoLoader from "@/components/ui/LogoLoader";

/** The signed-in student's product file on its own, for printing. */
export default function ProductFilePage() {
  const { id } = useParams<{ id: string }>();
  const { view, failed } = useRoles(decodeURIComponent(id));
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 sm:px-8 print:p-0">
      {failed && <p role="alert">{failed}</p>}
      {!view && !failed && <LogoLoader label="Opening your product file…" />}
      {view && (
        <>
          <button
            type="button"
            onClick={() => window.print()}
            className="mb-10 rounded-lg bg-teal-800 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-900 print:hidden cursor-pointer"
          >
            Print or save as PDF
          </button>
          <ProductFile facts={view.facts} roles={view.roles} />
        </>
      )}
    </main>
  );
}
