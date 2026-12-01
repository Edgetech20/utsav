// Shared by lab API, lab page, doctor console and prescription. No imports: client-safe.

/** true when a numeric result falls outside "70-140" / "70–140" / "<200" / ">12". Text results / ranges never flag. */
export function isAbnormal(result: string | null | undefined, range: string | null | undefined): boolean {
  if (!result || !range) return false;
  const v = parseFloat(result);
  if (isNaN(v)) return false;
  const r = range.replace(/\s/g, "");
  let m = /^(-?[\d.]+)[-–](-?[\d.]+)$/.exec(r);
  if (m) return v < parseFloat(m[1]) || v > parseFloat(m[2]);
  m = /^(<=?|>=?)([\d.]+)$/.exec(r);
  if (m) {
    const n = parseFloat(m[2]);
    return m[1] === "<" ? v >= n : m[1] === "<=" ? v > n : m[1] === ">" ? v <= n : v < n;
  }
  return false;
}

export type LabTest  = { id: number; name: string; unit: string | null; normalRange: string | null; isActive: boolean; order: number };
export type LabOrder = {
  id: number; patientId: number; testId: number; status: "pending" | "done";
  result: string | null; orderedBy: string | null; orderedAt: string; doneBy: string | null; doneAt: string | null;
  test: LabTest;
};
