"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useId, type HTMLInputTypeAttribute } from "react";
import { useForm, type DefaultValues, type FieldValues, type Path, type Resolver } from "react-hook-form";
import type { ZodType } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiFailure, messageOf } from "@/lib/api";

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
};
export type SimpleFormProps<T extends FieldValues> = {
  schema: ZodType<T, T>;
  fields: Field<T>[];
  submitLabel: string;
  onSubmit: (values: T) => Promise<unknown>;
};

const BOX = "w-full rounded-md border bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive";

/** Checks input with the same schema as the API, and shows the API's errors next to the right field. */
export function SimpleForm<T extends FieldValues>({
  schema,
  fields,
  submitLabel,
  onSubmit,
}: SimpleFormProps<T>) {
  const id = useId();
  const { register, handleSubmit, setError, formState } = useForm<T>({
    resolver: zodResolver(schema) as Resolver<T>,
    defaultValues: Object.fromEntries(fields.map((f) => [f.name, f.value ?? f.options?.[0]?.value ?? ""])) as DefaultValues<T>,
  });
  const { errors, isSubmitting } = formState;

  const submit = handleSubmit(async (values) => {
    try {
      await onSubmit(values);
    } catch (error) {
      const known = error instanceof ApiFailure ? fields.filter((f) => error.fields[f.name]) : [];
      for (const field of known) setError(field.name, { message: (error as ApiFailure).fields[field.name]?.[0] ?? "" });
      if (known.length === 0) setError("root", { message: messageOf(error) });
    }
  });

  return (
    <form noValidate className="space-y-4" onSubmit={(event) => void submit(event)}>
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
      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? "Please wait…" : submitLabel}
      </Button>
    </form>
  );
}
