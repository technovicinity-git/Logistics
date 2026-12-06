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
import { createContext, use, useId, type ComponentProps, type ReactNode } from "react"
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
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/components/ui/combobox"

type AnySchema = z.ZodType<FieldValues, FieldValues>

export function useZodForm<S extends AnySchema>(schema: S, defaultValues: DefaultValues<z.input<S>>, mode: "onTouched" | "onChange" = "onTouched") {
  const form = useForm<z.input<S>, unknown, z.output<S>>({ resolver: zodResolver(schema), defaultValues, mode })
  // Kept on the form so each field can tell whether it is required (red * on the label).
  return Object.assign(form, { zodSchema: schema as z.ZodType })
}

/* ---------------- required-field detection ---------------- */

type Def = { type: string; shape?: Record<string, z.ZodType>; element?: z.ZodType; innerType?: z.ZodType; in?: z.ZodType }
const defOf = (s: z.ZodType) => (s as unknown as { _zod: { def: Def } })._zod.def

/** The schema for a dotted field path ("containers.0.seal_no"), unwrapping optional/default/pipe. */
function fieldSchema(root: z.ZodType | undefined, path: string): z.ZodType | undefined {
  let cur = root
  for (const part of path.split(".")) {
    while (cur) {
      const d = defOf(cur)
      if (d.type === "optional" || d.type === "nullable" || d.type === "default" || d.type === "prefault" || d.type === "readonly") cur = d.innerType
      else if (d.type === "pipe") cur = d.in
      else break
    }
    if (!cur) return undefined
    const d = defOf(cur)
    if (d.type === "object") cur = d.shape?.[part]
    else if (d.type === "array" && /^\d+$/.test(part)) cur = d.element
    else return undefined
  }
  return cur
}

/** Required = an empty answer ("", empty number, nothing ticked) is rejected by the field's own rule.
 * Fields that are required only in some cases (checked by the whole form) show no star. */
export function isRequired(root: z.ZodType | undefined, path: string) {
  const s = fieldSchema(root, path)
  if (!s) return false
  return ["", Number.NaN, [], false].every((v) => !s.safeParse(v).success)
}

/** react-hook-form's FormProvider only passes its own methods, so the schema travels separately. */
const SchemaCtx = createContext<z.ZodType | undefined>(undefined)

function useRequired(name: string) {
  return isRequired(use(SchemaCtx), name)
}

/** Red asterisk after a label (announced as "required" to screen readers). */
export function RequiredMark() {
  return (
    <span className="ml-0.5 text-destructive" aria-hidden>
      *
    </span>
  )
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
      <SchemaCtx value={(form as { zodSchema?: z.ZodType }).zodSchema}>
        <form id={id} noValidate className={className} onSubmit={form.handleSubmit(async (v) => void (await onSubmit(v)))}>
          {children}
        </form>
      </SchemaCtx>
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

type A11y = { id: string; "aria-invalid": boolean; "aria-describedby"?: string; "aria-required"?: boolean }

/** Label + control + hint + error. The render prop receives the a11y attributes. */
export function ZField({ name, label, hint, className, children }: FieldShell & { children: (a: A11y) => ReactNode }) {
  const id = useId()
  const msg = useFieldError(name)
  const required = useRequired(name)
  const errId = `${id}-err`
  const hintId = `${id}-hint`
  const describedBy = [msg ? errId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      {label && (
        <Label htmlFor={id} className="gap-0 text-xs">
          {label}
          {required && <RequiredMark />}
        </Label>
      )}
      {children({ id, "aria-invalid": !!msg, "aria-describedby": describedBy, ...(required ? { "aria-required": true } : {}) })}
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
  const required = useRequired(name)
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <div className={cn("grid gap-1", className)}>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={!!field.value} onCheckedChange={(v) => field.onChange(!!v)} onBlur={field.onBlur} aria-invalid={!!fieldState.error} className="mt-0.5" /> <span>{label}{required && <RequiredMark />}</span>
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
  const required = useRequired(name)
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const value: string[] = field.value ?? []
        return (
          <fieldset className={cn("grid gap-2", className)} aria-invalid={!!fieldState.error}>
            {label && <legend className="mb-1 text-xs font-medium">{label}{required && <RequiredMark />}</legend>}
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

/** Searchable select (shadcn Combobox): type to filter the options. Value is the option's `value`. */
export function ZCombobox({
  name, label, hint, className, options, placeholder = "Search…", emptyText = "No match", onValueChange,
}: FieldShell & { options: Option[]; placeholder?: string; emptyText?: string; onValueChange?: (v: string) => void }) {
  const { control } = useFormContext()
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => {
        const selected = options.find((o) => o.value === field.value) ?? null
        return (
          <ZField name={name} label={label} hint={hint} className={className}>
            {(a) => (
              <Combobox
                items={options}
                value={selected}
                itemToStringLabel={(o: Option) => o.label}
                isItemEqualToValue={(x: Option, y: Option) => x.value === y.value}
                onValueChange={(o: Option | null) => {
                  // Clearing the search text reports "no selection": keep the current choice
                  // (otherwise an option whose value is "" would be picked and refill the box).
                  if (!o) return
                  field.onChange(o.value)
                  onValueChange?.(o.value)
                }}
              >
                <ComboboxInput id={a.id} aria-invalid={a["aria-invalid"]} aria-describedby={a["aria-describedby"]} placeholder={placeholder} onBlur={field.onBlur} className="w-full" />
                <ComboboxContent>
                  <ComboboxEmpty>{emptyText}</ComboboxEmpty>
                  <ComboboxList>
                    {(o: Option) => (
                      <ComboboxItem key={o.value || "__empty"} value={o}>
                        {o.label}
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
            )}
          </ZField>
        )
      }}
    />
  )
}
