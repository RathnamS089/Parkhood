import { Suspense } from "react";
import { LotDetailsScreen } from "@/components/driver/screens/lot-details";

export const metadata = { title: "Public parking lot" };

export default async function LotPage({ params }: PageProps<"/lots/[slug]">) {
  const { slug } = await params;
  return <Suspense><LotDetailsScreen slug={slug} /></Suspense>;
}
