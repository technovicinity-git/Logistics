"use client"

/* React Hook Form + Zod bindings for the ERP's form controls.
 *
 *   const form = useZodForm(schema, defaults)
 *   <ZForm form={form} onSubmit={(values) => …}>
 *     <ZInput name="name" label="Name" />
 *     <ZSubmit>Save</ZSubmit>
 *   </ZForm>
 *
 * Every control shows its own error under it, sets aria-invalid and links the
 * message with aria-describedby. Validation runs on blur, then on every change. */
import { useId, type ComponentProps, type ReactNode } from "react"
import { Controller, FormProvider, useForm, useFormContext, type DefaultValues, type FieldValues, type UseFormReturn } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import type { z } from "zod"
import { cn } from "@/lib/utils"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { Button } from "@/components/ui/button"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"

type AnySchema = z.ZodType<FieldValues, FieldValues>

export function useZodForm<S extends AnySchema>(schema: S, defaultValues: DefaultValues<z.input<S>>, mode: "onTouched" | "onChange" = "onTouched") {
  return useForm<z.input<S>, unknown, z.output<S>>({ resolver: zodResolver(schema), defaultValues, mode })
}

/** <form noValidate> wired to handleSubmit; children can use the Z* controls. */
export function ZForm<TIn extends FieldValues, TOut extends FieldValues>({
  form, onSubmit, children, className, id,
}: {
  form: UseFormReturn<TIn, unknown, TOut>
  onSubmit: (values: TOut) => unknown
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <FormProvider {...form}>
      <form id={id} noValidate className={className} onSubmit={form.handleSubmit(async (v) => void (await onSubmit(v)))}>
        {children}
      </form>
    </FormProvider>
  )
}

/** Error message for a field (dotted paths work for arrays and objects). */
export function useFieldError(name: string) {
  const { getFieldState, formState } = useFormContext()
  const err = getFieldState(name, formState).error
  if (!err) return undefined
  if (err.message) return err.message
  // Arrays/objects: surface the first nested message.
  const nested = Object.values(err as Record<string, unknown>).find((e): e is { message: string } => !!e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string")
  return nested?.message
}

export function FieldError({ name, id, className }: { name: string; id?: string; className?: string }) {
  const msg = useFieldError(name)
  if (!msg) return null
  return (
    <p id={id} role="alert" className={cn("text-xs text-destructive", className)}>
      {String(msg)}
    </p>
  )
}

interface FieldShell {
  name: string
  label?: ReactNode
  hint?: ReactNode
  className?: string
}

type A11y = { id: string; "aria-invalid": boolean; "aria-describedby"?: string }

/** Label + control + hint + error. The render prop receives the a11y attributes. */
export function ZField({ name, label, hint, className, children }: FieldShell & { children: (a: A11y) => ReactNode }) {
  const id = useId()
  const msg = useFieldError(name)
  const errId = `${id}-err`
  const hintId = `${id}-hint`
  const describedBy = [msg ? errId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      {label && <Label htmlFor={id} className="text-xs">{label}</Label>}
      {children({ id, "aria-invalid": !!msg, "aria-describedby": describedBy })}
      {hint && !msg && <p id={hintId} className="text-xs text-muted-foreground">{hint}</p>}
      {msg && <p id={errId} role="alert" className="text-xs text-destructive">{String(msg)}</p>}
    </div>
  )
}

type InputProps = Omit<ComponentProps<"input">, "name" | "id">
type Transform = (v: string) => string

/** Text-like input. type="number" registers with valueAsNumber. `transform` rewrites what is typed (e.g. digits only). */
export function ZInput({ name, label, hint, className, inputClassName, transform, ...rest }: FieldShell & InputProps & { inputClassName?: string; transform?: Transform }) {
  const { register } = useFormContext()
  const reg = register(name, { valueAsNumber: rest.type === "number" })
  return (
    <ZField name={name} label={label} hint={hint} className={className}>
      {(a) => (
        <Input
          {...rest}
          {...a}
          {...reg}
          className={inputClassName}
          onChange={(e) => {
            if (transform) e.target.value = transform(e.target.value)
            return reg.onChange(e)
          }}
        />
      )}
    </ZField>
  )
}

export function ZTextarea({ name, label, hint, className, inputClassName, ...rest }: FieldShell & Omit<ComponentProps<"textarea">, "name" | "id"> & { inputClassName?: string }) {
  const { register } = useFormContext()
  return (
    <ZField name={name} label={label} hint={hint} className={className}>
      {(a) => <Textarea {...rest} {...a} {...register(name)} className={inputClassName} />}
    </ZField>
  )
}

export type Option = { value: string; label: string }

/** Native select. Pass `options`, or <option> children. `placeholder` adds an empty first option. */
export function ZSelect({
  name, label, hint, className, options, placeholder, children, onValueChange, size, disabled,
}: FieldShell & { options?: Option[]; placeholder?: string; children?: ReactNode; onValueChange?: (v: string) => void; size?: "sm" | "default"; disabled?: boolean }) {
  const { register } = useFormContext()
  const reg = register(name)
  return (
    <ZField name={name} label={label} hint={hint} className={className}>
      {(a) => (
        <NativeSelect
          {...a}
          {...reg}
          size={size}
          disabled={disabled}
          className="w-full"
          onChange={(e) => {
            void reg.onChange(e)
            onValueChange?.(e.target.value)
          }}
        >
          {placeholder !== undefined && <NativeSelectOption value="">{placeholder}</NativeSelectOption>}
          {options?.map((o) => <NativeSelectOption key={o.value} value={o.value}>{o.label}</NativeSelectOption>)}
          {children}
        </NativeSelect>
      )}
    </ZField>
  )
}

/** On/off switch with its label beside it. */
export function ZSwitch({ name, label, className }: { name: string; label: ReactNode; className?: string }) {
  const { control } = useFormContext()
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <div className={cn("grid gap-1", className)}>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={!!field.value} onCheckedChange={(v) => field.onChange(v)} onBlur={field.onBlur} aria-invalid={!!fieldState.error} /> {label}
          </label>
          {fieldState.error && <p role="alert" className="text-xs text-destructive">{fieldState.error.message}</p>}
        </div>
      )}
    />
  )
}

/** Checkbox with its label beside it. */
export function ZCheckbox({ name, label, className }: { name: string; label: ReactNode; className?: string }) {
  const { control } = useFormContext()
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <div className={cn("grid gap-1", className)}>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={!!field.value} onCheckedChange={(v) => field.onChange(!!v)} onBlur={field.onBlur} aria-invalid={!!fieldState.error} className="mt-0.5" /> <span>{label}</span>
          </label>
          {fieldState.error && <p role="alert" className="text-xs text-destructive">{fieldState.error.message}</p>}
        </div>
      )}
    />
  )
}

/** Submit button: disabled while the form is submitting. */
export function ZSubmit({ children, ...rest }: Omit<ComponentProps<typeof Button>, "type">) {
  const { formState } = useFormContext()
  return (
    <Button type="submit" {...rest} disabled={rest.disabled || formState.isSubmitting}>
      {children}
    </Button>
  )
}

/** A list of checkboxes bound to a string[] field. */
export function ZCheckGroup({ name, label, options, className }: { name: string; label?: ReactNode; options: { value: string; label: ReactNode }[]; className?: string }) {
  const { control } = useFormContext()
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const value: string[] = field.value ?? []
        return (
          <fieldset className={cn("grid gap-2", className)} aria-invalid={!!fieldState.error}>
            {label && <legend className="mb-1 text-xs font-medium">{label}</legend>}
            {options.map((o) => (
              <label key={o.value} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={value.includes(o.value)}
                  onCheckedChange={(v) => field.onChange(v ? [...value, o.value] : value.filter((x) => x !== o.value))}
                  onBlur={field.onBlur}
                />
                {o.label}
              </label>
            ))}
            {fieldState.error && <p role="alert" className="text-xs text-destructive">{fieldState.error.message}</p>}
          </fieldset>
        )
      }}
    />
  )
}
