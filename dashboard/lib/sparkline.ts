/**
 * An SVG path for a sparkline: x spread evenly, y scaled between the lowest
 * and highest value (a flat line sits in the middle). A null value (an empty
 * bucket, where a rate or an average has no meaning) breaks the line.
 * `pad` keeps the stroke inside the box.
 */
export function sparklinePath(values: (number | null)[], width: number, height: number, pad = 2): string {
  const known = values.filter((v): v is number => v !== null);
  if (known.length === 0) return "";
  const min = Math.min(...known);
  const max = Math.max(...known);
  const step = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
  const y = (v: number) => (max === min ? height / 2 : pad + (1 - (v - min) / (max - min)) * (height - pad * 2));

  let path = "";
  let drawing = false;
  values.forEach((v, i) => {
    if (v === null) {
      drawing = false;
      return;
    }
    const x = values.length > 1 ? pad + i * step : width / 2;
    path += `${drawing ? "L" : "M"}${round(x)} ${round(y(v))}`;
    drawing = true;
  });
  return path;
}

const round = (n: number) => Math.round(n * 10) / 10;
