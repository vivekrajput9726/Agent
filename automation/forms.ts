import type { Frame, Page } from "playwright";

/** A form control as the agent understands it. */
export interface FormField {
  /** Stable CSS selector to reach the control again. */
  selector: string;
  kind: "text" | "email" | "tel" | "url" | "number" | "textarea" | "select" | "radio" | "checkbox" | "file" | "combobox" | "date" | "hidden" | "other";
  name: string | null;
  label: string;
  required: boolean;
  options: string[];
  value: string | null;
  visible: boolean;
}

/**
 * Reads every visible control inside the application form (or the whole page if no <form>).
 * Runs in the browser; returns plain data. Radio/checkbox groups are merged into one field.
 */
export async function readFormFields(target: Page | Frame, scope = "form"): Promise<FormField[]> {
  return target.evaluate((scopeSel) => {
    const root: ParentNode = (() => {
      const forms = Array.from(document.querySelectorAll<HTMLFormElement>(scopeSel)).filter((f) => f.querySelector("input,select,textarea"));
      // Prefer the form with a file input (the application form), else the largest form.
      return forms.find((f) => f.querySelector('input[type="file"]')) ?? forms.sort((a, b) => b.elements.length - a.elements.length)[0] ?? document;
    })();

    const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
    const isVisible = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const st = getComputedStyle(el as HTMLElement);
      return st.visibility !== "hidden" && st.display !== "none" && (r.width > 0 || r.height > 0 || (el as HTMLInputElement).type === "file");
    };
    let auto = 0;
    const selectorFor = (el: Element): string => {
      if (el.id && document.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1) return `#${CSS.escape(el.id)}`;
      const name = el.getAttribute("name");
      const tag = el.tagName.toLowerCase();
      if (name && document.querySelectorAll(`${tag}[name="${CSS.escape(name)}"]`).length === 1) return `${tag}[name="${CSS.escape(name)}"]`;
      const mark = `ja-${auto++}`;
      el.setAttribute("data-ja-field", mark);
      return `[data-ja-field="${mark}"]`;
    };
    const labelFor = (el: Element): string => {
      const parts: string[] = [];
      const id = el.id;
      if (id) document.querySelectorAll(`label[for="${CSS.escape(id)}"]`).forEach((l) => parts.push(clean(l.textContent)));
      const by = el.getAttribute("aria-labelledby");
      if (by) by.split(/\s+/).forEach((i) => parts.push(clean(document.getElementById(i)?.textContent)));
      if (el.getAttribute("aria-label")) parts.push(clean(el.getAttribute("aria-label")));
      const wrap = el.closest("label");
      if (wrap) parts.push(clean(wrap.textContent));
      if (!parts.filter(Boolean).length) {
        // Common ATS pattern: <div class="field"><label>Question</label><input></div>
        const container = el.closest(".field, .application-question, .form-group, [class*='question'], [class*='Field'], li, fieldset, div");
        const lbl = container?.querySelector("label, legend, .label, [class*='label']");
        if (lbl) parts.push(clean(lbl.textContent));
      }
      if (!parts.filter(Boolean).length && (el as HTMLInputElement).placeholder) parts.push(clean((el as HTMLInputElement).placeholder));
      return [...new Set(parts.filter(Boolean))].join(" | ").slice(0, 400);
    };
    const isRequired = (el: Element, label: string) =>
      (el as HTMLInputElement).required || el.getAttribute("aria-required") === "true" || /\*\s*$|\*\s*\||\(required\)/i.test(label);

    const fields: Array<Record<string, unknown>> = [];
    const groups = new Map<string, Record<string, unknown>>();
    root.querySelectorAll("input, select, textarea").forEach((node) => {
      const el = node as HTMLInputElement;
      const type = (el.getAttribute("type") ?? (el.tagName === "SELECT" ? "select" : el.tagName === "TEXTAREA" ? "textarea" : "text")).toLowerCase();
      if (["submit", "button", "reset", "image", "search"].includes(type)) return;
      if (type === "hidden") return;
      const visible = isVisible(el);
      if (!visible && type !== "file") return;

      if (type === "radio" || type === "checkbox") {
        const fieldset = el.closest("fieldset, [role='radiogroup'], [role='group']");
        const groupKey = el.name || (fieldset ? selectorFor(fieldset) : selectorFor(el));
        const optLabel = clean(el.closest("label")?.textContent) || clean(document.querySelector(`label[for="${CSS.escape(el.id || "_")}"]`)?.textContent) || el.value;
        const existing = groups.get(`${type}:${groupKey}`);
        if (existing) {
          (existing.options as string[]).push(optLabel);
          if (el.checked) existing.value = optLabel;
          if (el.required) existing.required = true;
          return;
        }
        const legend = clean(fieldset?.querySelector("legend, label, .label")?.textContent);
        const label = type === "checkbox" && !el.name?.endsWith("[]") && !legend ? optLabel : legend || labelFor(el) || optLabel;
        const f = {
          selector: el.name ? `input[name="${CSS.escape(el.name)}"]` : selectorFor(el), kind: type, name: el.name || null, label,
          required: isRequired(el, label), options: [optLabel], value: el.checked ? optLabel : null, visible,
        };
        groups.set(`${type}:${groupKey}`, f);
        fields.push(f);
        return;
      }

      const label = labelFor(el);
      const role = el.getAttribute("role");
      let kind: string = role === "combobox" ? "combobox" : type;
      if (el.tagName === "SELECT") kind = "select";
      if (el.tagName === "TEXTAREA") kind = "textarea";
      if (!["text", "email", "tel", "url", "number", "textarea", "select", "file", "combobox", "date"].includes(kind)) kind = "other";
      fields.push({
        selector: selectorFor(el), kind, name: el.getAttribute("name"), label, required: isRequired(el, label),
        options: el.tagName === "SELECT" ? Array.from((el as unknown as HTMLSelectElement).options).map((o) => clean(o.textContent)).filter(Boolean) : [],
        value: kind === "file" ? ((el.files?.length ?? 0) > 0 ? el.files![0].name : null) : (el.value || null), visible,
      });
    });
    return fields;
  }, scope) as unknown as Promise<FormField[]>;
}

/** Visible validation errors after filling. */
export async function readValidationErrors(target: Page | Frame): Promise<string[]> {
  return target.evaluate(() =>
    Array.from(document.querySelectorAll('[aria-invalid="true"], .error:not(:empty), .field-error, [class*="error-message"], [role="alert"]'))
      .filter((e) => (e as HTMLElement).offsetParent !== null)
      .map((e) => (e.getAttribute("aria-invalid") === "true" ? `invalid: ${(e as HTMLInputElement).name || e.id}` : (e.textContent ?? "").trim()))
      .filter(Boolean)
      .slice(0, 20),
  );
}

/** Fill one field. Returns false if the control could not be set to the value. */
export async function fillField(target: Page | Frame, f: FormField, value: string, filePath?: string): Promise<boolean> {
  const loc = target.locator(f.selector).first();
  switch (f.kind) {
    case "file":
      if (!filePath) return false;
      await loc.setInputFiles(filePath);
      return true;
    case "select": {
      const opt = f.options.find((o) => o.toLowerCase() === value.toLowerCase()) ?? f.options.find((o) => o.toLowerCase().startsWith(value.toLowerCase()));
      if (!opt) return false;
      await loc.selectOption({ label: opt });
      return true;
    }
    case "radio": {
      const idx = f.options.findIndex((o) => o.toLowerCase() === value.toLowerCase());
      if (idx < 0) return false;
      await target.locator(f.selector).nth(idx).check();
      return true;
    }
    case "checkbox":
      // Only multi-option checkbox groups for factual choices reach here; consent boxes are filtered out earlier.
      {
        const idx = f.options.findIndex((o) => o.toLowerCase() === value.toLowerCase());
        if (idx < 0) return false;
        await target.locator(f.selector).nth(idx).check();
        return true;
      }
    case "combobox": {
      await loc.fill(value);
      const option = target.getByRole("option", { name: value, exact: true }).first();
      if (await option.isVisible({ timeout: 2000 }).catch(() => false)) { await option.click(); return true; }
      await loc.fill("");
      return false;
    }
    default:
      await loc.fill(value);
      return (await loc.inputValue()) === value;
  }
}
