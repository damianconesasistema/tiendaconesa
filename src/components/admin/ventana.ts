// Las preguntas y los avisos del panel, con el diseño del sistema en vez del
// cuadro del navegador (Damián, 29/12/2026). Se esperan siempre con await:
//   if (!(await preguntar("Borrar", "¿Borrar la marca?", "Borrar"))) return;
//   const n = await pedirTexto("Número", "…", { etiqueta: "Número" }); // null = se arrepintió

export type CampoVentana = { etiqueta: string; valor?: string; max?: number; ok?: string };

const BOTON = "h-10 rounded-full px-5 text-xs font-bold uppercase tracking-wider";

function abrir(titulo: string, texto: string, si: string, no: string | null, campo?: CampoVentana) {
  return new Promise<string | null>((responder) => {
    const desde = Date.now();
    const antes = document.activeElement as HTMLElement | null;
    const nuevo = <K extends keyof HTMLElementTagNameMap>(tag: K, clase: string, dice = "") => {
      const e = document.createElement(tag);
      e.className = clase;
      if (dice) e.textContent = dice;
      return e;
    };
    const d = nuevo("dialog", "m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-6 text-left text-foreground shadow-xl backdrop:bg-black/40");
    d.setAttribute("aria-label", titulo);
    const form = nuevo("form", "");
    form.append(
      nuevo("h2", "font-display text-lg font-black uppercase", titulo),
      nuevo("p", "mt-3 whitespace-pre-line break-words text-sm leading-relaxed", texto),
    );
    let input: HTMLInputElement | null = null;
    if (campo) {
      const label = nuevo("label", "mt-4 block text-xs font-bold uppercase tracking-wider text-[var(--muted)]", campo.etiqueta);
      input = nuevo("input", "mt-1 block h-11 w-full rounded-lg border border-[var(--border)] px-3 text-sm font-normal normal-case tracking-normal text-foreground outline-none focus:border-[var(--brand-red)]");
      input.type = "text";
      input.autocomplete = "off";
      input.maxLength = campo.max ?? 200;
      input.value = campo.valor ?? "";
      label.append(input);
      form.append(label);
    }
    const pie = nuevo("div", "mt-6 flex flex-wrap justify-end gap-2");
    const cancelar = no ? nuevo("button", `${BOTON} border border-[var(--border)] hover:border-[var(--brand-black)]`, no) : null;
    if (cancelar) {
      cancelar.type = "button";
      pie.append(cancelar);
    }
    const aceptar = nuevo("button", `${BOTON} bg-[var(--brand-red)] text-white hover:bg-[var(--brand-red-hover)]`, si);
    aceptar.type = "submit";
    pie.append(aceptar);
    form.append(pie);
    d.append(form);

    const fin = (r: string | null) => {
      if (!d.isConnected) return;
      d.close();
      d.remove();
      if (antes?.isConnected) antes.focus({ preventScroll: true });
      responder(r);
    };
    // El segundo clic de un doble clic en el botón que la abrió no la contesta.
    const recien = () => Date.now() - desde < 350;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!recien()) fin(input ? input.value.trim() : "si");
    });
    cancelar?.addEventListener("click", () => !recien() && fin(null));
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      fin(null);
    });
    d.addEventListener("close", () => fin(null));
    document.body.append(d);
    d.showModal();
    (input ?? aceptar).focus();
    input?.select();
  });
}

/** Sí o no. */
export async function preguntar(titulo: string, texto: string, si: string, no = "Cancelar") {
  return (await abrir(titulo, texto, si, no)) !== null;
}

/** Un dato: lo escrito, o null si se arrepintió. */
export function pedirTexto(titulo: string, texto: string, campo: CampoVentana) {
  return abrir(titulo, texto, campo.ok ?? "Aceptar", "Cancelar", campo);
}

/** Algo que hay que leer sí o sí. */
export function avisar(titulo: string, texto: string) {
  return abrir(titulo, texto, "Entendido", null);
}
