"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, LogOut, Plus, ShieldAlert } from "lucide-react";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { useLogout } from "@/lib/auth/use-logout";
import { useCan } from "@/lib/auth/use-can";
import { getIncidents } from "@/api/incidents/incidents";

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const logout = useLogout();
  const { can } = useCan();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => { const timeout = window.setTimeout(() => setDebouncedSearch(search.trim()), 250); return () => window.clearTimeout(timeout); }, [search]);
  const incidents = useQuery({ queryKey: ["incident-command-search", debouncedSearch], queryFn: () => getIncidents({ search: debouncedSearch || undefined, limit: 6 }), enabled: open && (search.trim() === "" || debouncedSearch.length >= 2) });
  const navigate = (href: string) => { onOpenChange(false); router.push(href); };
  return <CommandDialog open={open} onOpenChange={onOpenChange} title="Search workspace" description="Find an incident or navigate to a page.">
    <Command shouldFilter={false}>
      <CommandInput placeholder="Find incidents or pages…" value={search} onValueChange={setSearch} />
      <CommandList>
        <CommandEmpty>No matching incidents or pages.</CommandEmpty>
        {incidents.isLoading && <p role="status" className="p-4 text-sm text-muted-foreground">Finding incidents…</p>}
        {incidents.isError && <p role="alert" className="p-4 text-sm text-muted-foreground">Incident search is unavailable. Open the incident list to try again.</p>}
        {Boolean(incidents.data?.data.length) && <CommandGroup heading="Incidents">{incidents.data?.data.map((incident) => <CommandItem key={incident.id} value={incident.id} onSelect={() => navigate(`/incidents/${incident.id}`)}><ShieldAlert /><span className="truncate">{incident.title}</span></CommandItem>)}</CommandGroup>}
        <CommandGroup heading="Navigation">
          {[["Overview", "/dashboard"], ["Incidents", "/incidents"], ["Notifications", "/notifications"], ["Team", "/settings/team"], ["Getting started", "/guide"]].filter(([label]) => label.toLowerCase().includes(search.toLowerCase())).map(([label, href]) => <CommandItem key={href} value={href} onSelect={() => navigate(href)}><ArrowRight />{label}</CommandItem>)}
          {can(["ADMIN", "RESPONDER"]) && <CommandItem onSelect={() => navigate("/incidents?create=1")}><Plus />Create incident</CommandItem>}
        </CommandGroup>
        {!search && <CommandGroup heading="Account"><CommandItem onSelect={() => { onOpenChange(false); void logout(); }}><LogOut />Log out</CommandItem></CommandGroup>}
      </CommandList>
    </Command>
  </CommandDialog>;
}
