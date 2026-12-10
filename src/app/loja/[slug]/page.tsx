import { renderPublicStorefront } from "@/features/delivery/render-public-store";

export default async function PublicStorePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return renderPublicStorefront(slug);
}
