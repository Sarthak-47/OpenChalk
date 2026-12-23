import { PictureCards } from "./PictureCards";

export const metadata = { title: "Picture cards" };

export default async function PicturePage({ params }: { params: Promise<{ id: string }> }) {
  return <PictureCards setId={(await params).id} />;
}
