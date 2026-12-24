"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId, useRef, useState, type HTMLInputTypeAttribute } from "react";
import { useForm, type DefaultValues, type FieldValues, type Path, type Resolver } from "react-hook-form";
import type { ZodType } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiFailure, messageOf } from "@/lib/api";
import { forgetDraft, isOnlyPanel, returned, setSubmitting } from "@/lib/keep";

type Field<T> = {
  name: Path<T & FieldValues>;
  label: string;
  type?: HTMLInputTypeAttribute;
  autoComplete?: string;
  hint?: string;
  numeric?: boolean;
  /** Shows a list to choose from. */
  options?: { value: string; label: string }[];
  multiline?: boolean;
  value?: string;
  /** Not kept in the browser while Google confirms who the person is. Passwords and codes never are. */
  secret?: boolean;
};
export type SimpleFormProps<T extends FieldValues> = {
  schema: ZodType<T, T>;
  fields: Field<T>[];
  /** Values the person doesn't fill in, for a schema that needs them. */
  hidden?: Partial<T>;
  submitLabel: string;
  onSubmit: (values: T) => Promise<unknown>;
};

const BOX = "w-full rounded-md border bg-card px-3 text-base aria-invalid:border-destructive";

/** Checks input with the same schema as the API, and shows the API's errors next to the right field. */
export function SimpleForm<T extends FieldValues>({
  schema,
  fields,
  hidden,
  submitLabel,
  onSubmit,
}: SimpleFormProps<T>) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const formKey = `${submitLabel}: ${fields.map((f) => f.name).join(", ")}`;
  const [kept] = useState(() => {
    const draft = returned()?.draft;
    return draft?.form === formKey ? draft.values : null;
  });
  const { register, handleSubmit, setError, formState } = useForm<T>({
    resolver: zodResolver(schema) as Resolver<T>,
    defaultValues: { ...hidden, ...Object.fromEntries(fields.map((f) => [f.name, kept?.[f.name] ?? f.value ?? f.options?.[0]?.value ?? ""])) } as DefaultValues<T>,
  });
  const { errors, isSubmitting } = formState;

  useEffect(() => {
    if (!kept) return;
    for (let box = form.current?.closest("details"); box; box = box.parentElement?.closest("details")) box.open = true;
    form.current?.scrollIntoView({ block: "center" });
  }, [kept]);

  const submit = handleSubmit(async (values) => {
    forgetDraft();
    // With two forms of the same kind on the page, the text could come back in the wrong one.
    const alone = document.querySelectorAll(`form[data-form="${CSS.escape(formKey)}"]`).length === 1;
    const safe = fields.filter((f) => !f.secret && f.type !== "password" && f.autoComplete !== "one-time-code");
    const panel = form.current?.closest("dialog")?.getAttribute("aria-label") ?? null;
    setSubmitting(alone && isOnlyPanel(panel) ? { form: formKey, panel, values: Object.fromEntries(safe.map((f) => [f.name, values[f.name] as unknown])) } : null);
    try {
      await onSubmit(values);
    } catch (error) {
      const known = error instanceof ApiFailure ? fields.filter((f) => error.fields[f.name]) : [];
      for (const field of known) setError(field.name, { message: (error as ApiFailure).fields[field.name]?.[0] ?? "" }, { shouldFocus: field === known[0] });
      if (known.length === 0) setError("root", { message: messageOf(error) });
    } finally {
      setSubmitting(null);
    }
  });

  return (
    <form ref={form} data-form={formKey} noValidate className="max-w-md space-y-4" onSubmit={(event) => void submit(event)}>
      {errors.root?.message && (
        <Alert variant="destructive">
          <AlertDescription>{errors.root.message}</AlertDescription>
        </Alert>
      )}
      {fields.map((field) => {
        const error = errors[field.name]?.message as string | undefined;
        const inputId = `${id}-${field.name}`;
        const shared = {
          id: inputId,
          "aria-invalid": Boolean(error),
          "aria-describedby": error || field.hint ? `${inputId}-note` : undefined,
          ...register(field.name),
        };
        return (
          <div key={field.name} className="space-y-1.5">
            <label htmlFor={inputId} className="text-sm font-medium">
              {field.label}
            </label>
            {field.options ? (
              <select {...shared} className={`${BOX} h-10`}>
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : field.multiline ? (
              <textarea {...shared} rows={3} className={`${BOX} py-2`} />
            ) : (
              <Input
                {...shared}
                type={field.type ?? "text"}
                autoComplete={field.autoComplete}
                inputMode={field.numeric ? "numeric" : undefined}
              />
            )}
            {(error ?? field.hint) && (
              <p id={`${inputId}-note`} className={error ? "text-destructive text-sm" : "text-muted-foreground text-sm"}>
                {error ?? field.hint}
              </p>
            )}
          </div>
        );
      })}
      <Button type="submit" className="min-w-32" disabled={isSubmitting}>
        {isSubmitting ? "Please wait…" : submitLabel}
      </Button>
    </form>
  );
}
