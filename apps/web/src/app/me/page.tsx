import { MyProfile } from "@/components/my-profile";

// Rendered client-side from the connected wallet; see app/layout.tsx.
export const instant = false;

export default function MePage() {
  return <MyProfile />;
}
