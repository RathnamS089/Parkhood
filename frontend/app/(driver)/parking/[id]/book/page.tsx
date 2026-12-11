import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { BookDetailsScreen } from "@/components/driver/screens/book-details";

export const metadata = { title: "Booking details" };

export default async function BookDetailsPage({ params }: PageProps<"/parking/[id]/book">) {
  const { id } = await params;
  return <Suspense><AuthGuard><BookDetailsScreen id={id} /></AuthGuard></Suspense>;
}
