/** A picture kept in the library. */
export function StoredImage({ id, alt }: { id: string; alt: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/api/images/${id}`} alt={alt} />;
}
