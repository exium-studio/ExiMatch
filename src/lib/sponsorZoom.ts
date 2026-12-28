export const SPONSOR_LOGO_ZOOM_STEPS = [
  1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3,
] as const;

export function normalizeSponsorLogoZoom(zoom?: number | null): number {
  if (typeof zoom !== 'number' || !Number.isFinite(zoom)) return 1;
  const clamped = Math.max(1, Math.min(3, zoom));
  let closest: number = SPONSOR_LOGO_ZOOM_STEPS[0];
  let bestDiff = Math.abs(clamped - closest);
  for (const step of SPONSOR_LOGO_ZOOM_STEPS) {
    const diff = Math.abs(clamped - step);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = step;
    }
  }
  return closest;
}

const ZOOM_CLASS_MAP: Record<number, string> = {
  1: 'scale-100',
  1.25: 'scale-125',
  1.5: 'scale-150',
  1.75: 'scale-[1.75]',
  2: 'scale-200',
  2.25: 'scale-[2.25]',
  2.5: 'scale-[2.5]',
  2.75: 'scale-[2.75]',
  3: 'scale-[3]',
};

export function getSponsorLogoZoomClass(zoom?: number | null): string {
  const normalized = normalizeSponsorLogoZoom(zoom);
  return ZOOM_CLASS_MAP[normalized] ?? 'scale-100';
}
