import Link from "next/link";
import BrandLogo from "@/components/ui/BrandLogo";
import { ROLE_COUNT, STAGES, rolesInStage } from "@/lib/roles/guide";

/** Beside the sign-in pages: the seven stages of a product and who works in each. */
export default function BrandingPanel() {
  return (
    <div className="flex h-full flex-col gap-10 border-r border-zinc-200 bg-[#FAF9F5] p-10 text-zinc-900 lg:p-12">
      <Link href="/" className="inline-flex items-center no-underline">
        <BrandLogo size="md" wordmarkVariant="split" titleClassName="text-xl" />
      </Link>
      <div className="my-auto max-w-md">
        <h2 className="font-serif text-3xl leading-tight xl:text-4xl">See how a product really gets made</h2>
        <p className="mt-4 text-zinc-700">
          Take one product from problem to launch, and do a piece of the work of all {ROLE_COUNT} roles.
        </p>
        <dl className="mt-8 divide-y divide-zinc-200 border-y border-zinc-200 text-sm">
          {STAGES.map((stage) => (
            <div key={stage.id} className="grid grid-cols-[7rem_1fr] gap-3 py-2.5">
              <dt className="font-semibold">{stage.name}</dt>
              <dd className="text-zinc-600">{rolesInStage(stage.id).map((role) => role.name).join(", ")}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
