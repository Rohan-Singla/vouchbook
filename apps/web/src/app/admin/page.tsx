import { AdminDashboard } from "@/components/admin-dashboard";

export const metadata = { title: "Admin · Vouchbook", robots: { index: false } };

export default function AdminPage() {
  return (
    <div className="py-10">
      <AdminDashboard />
    </div>
  );
}
