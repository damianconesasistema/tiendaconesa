// De que deposito sale lo que se vende en cada razon social (V.0.12.45).
//
// Damian, 3/12/2026: "los que tienen de sucursales CONESA SRL y SANITARIOS
// CNC, solo ven deposito Buenos Aires y venden deposito Buenos Aires", "el
// stock siempre esas sucursales que muestre el de deposito Buenos Aires".
// TRASLASIERRA vende lo suyo y tambien lo de Buenos Aires (se lo llevan en
// el proximo viaje); al reves no pasa nunca.
//
// La pagina ya no deja elegir otro deposito en CONESA SRL ni en SANITARIOS
// CNC; esto lo asegura en el servidor, aunque llegue otra cosa (una pestaña
// vieja, un comprobante de antes).
//
// Sin imports a proposito: lo cargan las pruebas con node solo.

/** Las razones sociales que venden solo del deposito de Buenos Aires. */
const SOLO_BUENOS_AIRES = ["srl", "cnc"];

/** El deposito del comprobante y si la mercaderia viaja ("traida"). */
export function depositoDeVenta(sucursal: string, deposito: string, traida: boolean): { deposito: string; traida: boolean } {
  if (SOLO_BUENOS_AIRES.includes(sucursal)) return { deposito: "BA", traida: false };
  return { deposito, traida };
}
