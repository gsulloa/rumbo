const intFormat = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 });

/** "45 min", "1 h 25 min", "2 h". */
export function formatMinutes(min: number): string {
  const total = Math.max(0, Math.round(min));
  if (total < 60) return `${intFormat.format(total)} min`;
  const h = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0
    ? `${intFormat.format(h)} h`
    : `${intFormat.format(h)} h ${intFormat.format(rest)} min`;
}

/** "1 lugar" / "N lugares". */
export function formatPlaces(n: number): string {
  return n === 1 ? "1 lugar" : `${intFormat.format(n)} lugares`;
}

/** "1 ruta" / "N rutas". */
export function formatRoutes(n: number): string {
  return n === 1 ? "1 ruta" : `${intFormat.format(n)} rutas`;
}

/** "1 viaje" / "N viajes". */
export function formatTrips(n: number): string {
  return n === 1 ? "1 viaje" : `${intFormat.format(n)} viajes`;
}
