import { Construction } from "lucide-react";
import { EmptyState } from "@/components/ui/misc";

/** Honest marker for screens scheduled in a later build phase (no fake buttons). */
export function PlannedFeature({ phase, title, description }: { phase: number; title: string; description: string }) {
  return <EmptyState icon={<Construction />} title={`${title} — arrives in Phase ${phase}`} description={description} />;
}
