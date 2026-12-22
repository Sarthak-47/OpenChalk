import { PictureCards } from "./PictureCards";

export default async function PicturePage({ params }: { params: Promise<{ id: string }> }) {
  return <PictureCards setId={(await params).id} />;
}
