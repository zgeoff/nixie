export function collectPublications<
  Feature extends { readonly publications: readonly { readonly slot: symbol }[] },
>(
  features: readonly Feature[],
  slots: readonly { readonly key: symbol }[],
): readonly Feature['publications'][number][] {
  const selected = new Set(slots.map((slot) => slot.key));

  return features.flatMap((feature) =>
    feature.publications.filter((publication) => selected.has(publication.slot)),
  );
}
