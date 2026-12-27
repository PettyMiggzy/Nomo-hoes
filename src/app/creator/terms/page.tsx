import Link from "next/link";

export default function CreatorTermsPage() {
  return <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-12 text-amber-50">
    <Link href="/creator/apply" className="text-sm text-amber-200">← Application</Link>
    <h1 className="mt-6 text-3xl font-black">Creator terms</h1>
    <p className="mt-2 text-xs text-neutral-400">Version 2026-12-27</p>
    <div className="mt-6 space-y-5 text-sm leading-6 text-neutral-300">
      <p>Creators must be at least 18, submit identity and age evidence, and receive owner approval before selling. Verification documents are available only to the owner and removed after the review decision.</p>
      <p>You must own or license everything you upload and have documented consent from every real adult depicted. Content involving minors, nonconsensual images, stolen work, impersonation, or unlawful material is prohibited. Each listing is reviewed before publication and can be removed after a report.</p>
      <p>Listings are priced in site credits, displayed in USD. You receive 80% of each creator sale; HOEZ retains 20%. HOEZ receives 100% of its official content sales. Purchased site credits cannot be cashed out. Creator earnings can be requested once per week at a minimum of $10, held on request, and processed in USDG on Fridays after owner approval.</p>
      <p>You may edit or unpublish listings. Editing content details sends the listing for review again. Owners may suspend an account, reject content, and investigate reports. A removed listing will not be available for download.</p>
      <p>Keep copies of your originals and rights records. The site provides access to purchased files through authenticated accounts but cannot prevent an authorized buyer from making their own copy.</p>
    </div>
  </main>;
}
