import { SubmitForm } from "./SubmitForm";

export const metadata = { title: "Share a testimonial · Proof Desk" };

export default function SubmitPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold">Share a testimonial</h1>
        <p className="mt-1 text-muted-foreground">
          Tell us what worked. With your permission we may use it on our website or in a
          sales deck — we&apos;ll email you either way.
        </p>
      </div>
      <SubmitForm />
    </div>
  );
}
