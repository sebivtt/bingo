/** Lässt beim Hochladen den Bildschirm an (Issue #74); noch ohne Wirkung. */
export function screenDuringUpload() {
  const nothing: (ok?: boolean) => void = () => undefined;
  return { moved: nothing, arrived: nothing, ended: nothing };
}
