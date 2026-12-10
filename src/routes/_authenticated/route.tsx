import { createFileRoute, redirect } from "@tanstack/react-router";
import { getSessionUser } from "@/functions/auth.functions";
import { AppShell } from "@/components/dashboard/AppShell";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const user = await getSessionUser();
    if (!user) throw redirect({ to: "/login", search: { redirect: location.href } });
    return { user };
  },
  component: AppShell,
});
