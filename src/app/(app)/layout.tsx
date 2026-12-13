import { DemoBanner } from "@/components/demo-banner";
import { Sidebar } from "@/components/sidebar";
import { WorkspaceProvider } from "@/components/workspace/provider";

/** The app pages: the workspace context and the sidebar (signed in, or the public demo). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider>
      <Sidebar />
      <main className="flex-1 min-w-0">
        <DemoBanner />
        {children}
      </main>
    </WorkspaceProvider>
  );
}
