"use client";

import { useState } from "react";
import { Star, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { submissionInputSchema } from "@/server/validation/submission";
import { TYPE_LABELS, type SubmissionType } from "@/lib/types";
import { formatCount } from "@/lib/format";

const MAX_BODY = 5000;

/**
 * Public submission form.
 *
 * Validation runs against the exact same Zod schema the API uses, so the two can never
 * drift. The client check is only a convenience — the server re-validates everything and
 * remains the authority, and its field errors are rendered here if it disagrees.
 */
export function SubmitForm() {
  const [values, setValues] = useState({
    customerName: "", customerEmail: "", company: "", jobTitle: "",
    rating: 0, body: "", type: "written" as SubmissionType, sourceUrl: "",
    website: "", // honeypot
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [formError, setFormError] = useState<string | null>(null);

  const needsLink = values.type !== "written";

  function set<K extends keyof typeof values>(key: K, value: (typeof values)[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key as string]) return prev;
      const next = { ...prev };
      delete next[key as string];
      return next;
    });
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);

    const parsed = submissionInputSchema.safeParse(values);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      setErrors(fieldErrors);
      return;
    }

    setState("saving");
    try {
      const response = await fetch("/api/submissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(values),
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        // The server may reject something the client accepted; surface it per-field.
        if (payload.fieldErrors) setErrors(payload.fieldErrors);
        setFormError(payload.error ?? "Could not send your testimonial.");
        setState("idle");
        return;
      }
      setState("done");
    } catch {
      setFormError("Network problem — please try again.");
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <div className="rounded-lg border bg-card p-8 text-center">
        <CheckCircle2 className="mx-auto mb-3 size-10 text-emerald-600" />
        <h2 className="text-lg font-semibold">Thank you</h2>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
          Your testimonial has been received. Someone will review it shortly, and we&apos;ll
          email you when there is an update.
        </p>
        <Button
          variant="outline" className="mt-5"
          onClick={() => {
            setValues({ customerName:"", customerEmail:"", company:"", jobTitle:"", rating:0,
              body:"", type:"written", sourceUrl:"", website:"" });
            setState("idle");
          }}
        >
          Send another
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5 rounded-lg border bg-card p-6">
      {formError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {formError}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name" required error={errors.customerName} htmlFor="customerName">
          <Input id="customerName" value={values.customerName} maxLength={120}
            onChange={(e) => set("customerName", e.target.value)}
            aria-invalid={Boolean(errors.customerName)} />
        </Field>

        <Field label="Email" required error={errors.customerEmail} htmlFor="customerEmail">
          <Input id="customerEmail" type="email" value={values.customerEmail} maxLength={254}
            onChange={(e) => set("customerEmail", e.target.value)}
            aria-invalid={Boolean(errors.customerEmail)} />
        </Field>

        <Field label="Company" error={errors.company} htmlFor="company">
          <Input id="company" value={values.company} maxLength={160}
            onChange={(e) => set("company", e.target.value)} />
        </Field>

        <Field label="Job title" error={errors.jobTitle} htmlFor="jobTitle">
          <Input id="jobTitle" value={values.jobTitle} maxLength={120}
            onChange={(e) => set("jobTitle", e.target.value)} />
        </Field>
      </div>

      <Field label="Rating" required error={errors.rating} htmlFor="rating">
        <div className="flex items-center gap-1" id="rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" onClick={() => set("rating", n)}
              aria-label={`${n} star${n > 1 ? "s" : ""}`} aria-pressed={values.rating === n}
              className="rounded p-0.5 transition hover:scale-110">
              <Star className={cn("size-6", n <= values.rating
                ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30")} />
            </button>
          ))}
        </div>
      </Field>

      <Field label="What kind of testimonial is this?" required error={errors.type} htmlFor="type">
        <Select value={values.type} onValueChange={(v) => set("type", v as SubmissionType)}>
          <SelectTrigger id="type">
            {/* Without a render function this shows the raw value ("written"). */}
            <SelectValue>{(value: string) => TYPE_LABELS[value as SubmissionType] ?? value}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Object.entries(TYPE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      {needsLink && (
        <Field label="Link" required error={errors.sourceUrl} htmlFor="sourceUrl"
          hint="Link to the video, post or review.">
          <Input id="sourceUrl" inputMode="url" placeholder="https://…" value={values.sourceUrl}
            maxLength={2048} onChange={(e) => set("sourceUrl", e.target.value)}
            aria-invalid={Boolean(errors.sourceUrl)} />
        </Field>
      )}

      <Field label="Your testimonial" required error={errors.body} htmlFor="body">
        <Textarea id="body" rows={6} value={values.body} maxLength={MAX_BODY}
          onChange={(e) => set("body", e.target.value)}
          aria-invalid={Boolean(errors.body)}
          placeholder="What did we help you do?" />
        <p className="mt-1 text-right text-xs text-muted-foreground tabular-nums">
          {formatCount(values.body.length)} / {formatCount(MAX_BODY)}
        </p>
      </Field>

      {/* Honeypot: hidden from people, irresistible to bots. */}
      <div aria-hidden className="absolute left-[-9999px] size-px overflow-hidden">
        <label htmlFor="website">Leave this empty</label>
        <input id="website" tabIndex={-1} autoComplete="off" value={values.website}
          onChange={(e) => set("website", e.target.value)} />
      </div>

      <Button type="submit" disabled={state === "saving"} className="w-full gap-2 sm:w-auto">
        {state === "saving" && <Loader2 className="size-4 animate-spin" />}
        {state === "saving" ? "Sending…" : "Send testimonial"}
      </Button>
    </form>
  );
}

function Field({
  label, htmlFor, required, error, hint, children,
}: {
  label: string; htmlFor: string; required?: boolean; error?: string;
  hint?: string; children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>
        {label}
        {required && <span className="text-destructive"> *</span>}
      </Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p role="alert" className="text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
