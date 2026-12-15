/**
 * Whether this browser can draw the 3D schematic. Checked before the renderer is downloaded, so a
 * browser without WebGL gets the 2D plan's offer at once. `make` is injectable for tests.
 */
export function webglAvailable(make: () => { getContext: (kind: string) => unknown } = () => document.createElement('canvas')): boolean {
  try {
    const canvas = make();
    const context = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as { getExtension?: (name: string) => { loseContext?: () => void } | null } | null;
    if (!context) return false;
    // Give the probe's context back at once: browsers allow only a few at a time.
    context.getExtension?.('WEBGL_lose_context')?.loseContext?.();
    return true;
  } catch {
    return false;
  }
}
