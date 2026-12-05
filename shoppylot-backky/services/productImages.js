function mergeProductImages(existingImages, requestedImages) {
  const existing = [...new Set(Array.isArray(existingImages) ? existingImages : [])];
  const requested = Array.isArray(requestedImages) ? requestedImages : [];
  const uniqueRequested = [...new Set(requested)];

  if (uniqueRequested.length !== 1 || existing.length <= 1) return uniqueRequested;

  const primaryImage = uniqueRequested[0];
  return [
    primaryImage,
    ...existing.filter((image) => image !== primaryImage),
  ];
}

module.exports = { mergeProductImages };
