/** Hard configured maximum, independent of temporary stock, claims, blocking or inactivity. */
export interface FaceCapacity {
  max_quantity: number;
  unit_capacity: number | null;
  max_weight_g: string | null;
  unit_weight_g: number | null;
}

export function configuredFaceMaximum(face: FaceCapacity): number {
  let maximum = Math.min(face.max_quantity, face.unit_capacity ?? face.max_quantity);
  if (face.max_weight_g !== null && face.unit_weight_g !== null && face.unit_weight_g > 0) {
    const byWeight = BigInt(face.max_weight_g) / BigInt(face.unit_weight_g);
    if (byWeight < BigInt(maximum)) maximum = Number(byWeight);
  }
  // Unknown weight does not prove an order impossible. Placement/planning still fails closed
  // until weight is known; zero-gram SKUs do not consume a weight limit.
  return maximum;
}
