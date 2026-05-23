export type LangfuseObservationMetadata = Record<
  string,
  string | number | boolean | undefined
>;

export function buildLangfuseObservationMetadata(
  metadata: LangfuseObservationMetadata,
): string | undefined {
  const compacted = Object.fromEntries(
    Object.entries(metadata).filter(([, value]) => value !== undefined),
  );
  return Object.keys(compacted).length > 0 ? JSON.stringify(compacted) : undefined;
}
