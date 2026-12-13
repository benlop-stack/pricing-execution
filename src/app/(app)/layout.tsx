import { Sidebar } from "@/components/sidebar";
import { WorkspaceProvider } from "@/components/workspace/provider";

/** Everything behind sign-in: the workspace context and the sidebar. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider>
      <Sidebar />
      <main className="flex-1 min-w-0">{children}</main>
    </WorkspaceProvider>
  );
}
