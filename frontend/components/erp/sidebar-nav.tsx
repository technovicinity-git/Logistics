"use client"

/* Sidebar navigation: sections → module groups as dropdowns (collapsible) → pages.
 * Expanded: each group opens/closes; the group holding the current page opens itself.
 * Collapsed to icons: each group icon opens a dropdown menu of its pages.
 * The search box filters pages by name across every group. */
import Link from "next/link"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { ChevronRightIcon, SearchIcon, XIcon } from "lucide-react"
import { pageFor } from "@/lib/page-perms"
import { cn } from "@/lib/utils"
import type { NavGroup, NavItem } from "./nav"
import { NAV } from "./nav"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  SidebarGroup, SidebarGroupLabel, SidebarInput, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem,
  SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem, useSidebar,
} from "@/components/ui/sidebar"

const ALL_HREFS = NAV.flatMap((g) => g.items.map((i) => i.href))
const ACTIVE = "data-active:bg-sidebar-primary data-active:font-medium data-active:text-sidebar-primary-foreground data-active:[&>svg]:text-sidebar-primary-foreground"

export function SidebarNav({ groups, pathname }: { groups: NavGroup[]; pathname: string }) {
  const { state, isMobile } = useSidebar()
  const iconMode = state === "collapsed" && !isMobile
  const [q, setQ] = useState("")
  /** Groups the user opened or closed by hand; otherwise the group holding the current page is open. */
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const active = pageFor(pathname, ALL_HREFS)
  const needle = q.trim().toLowerCase()
  const shown = needle
    ? groups.map((g) => ({ ...g, items: g.items.filter((i) => `${i.title} ${g.label}`.toLowerCase().includes(needle)) })).filter((g) => g.items.length)
    : groups

  // A section heading shows above the first group of each section.
  const headingAt = new Set(shown.map((g, i) => (g.section && g.section !== shown[i - 1]?.section ? g.label : null)).filter(Boolean))
  return (
    <>
      {!iconMode && (
        <div className="relative px-2 pt-2">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 mt-1 size-3.5 -translate-y-1/2 text-sidebar-foreground/50" aria-hidden />
          <SidebarInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a page…" aria-label="Find a page" className="border-sidebar-border bg-sidebar-accent/40 pl-7 text-sidebar-foreground placeholder:text-sidebar-foreground/50" />
          {q && (
            <button type="button" onClick={() => setQ("")} className="absolute top-1/2 right-3.5 mt-1 -translate-y-1/2 text-sidebar-foreground/60 hover:text-sidebar-foreground" aria-label="Clear search">
              <XIcon className="size-3.5" />
            </button>
          )}
        </div>
      )}
      {needle && !shown.length && <p className="px-4 py-3 text-xs text-sidebar-foreground/60">No page matches “{q}”.</p>}
      {shown.map((g) => {
        const heading = !needle && headingAt.has(g.label) ? g.section : null
        const holdsActive = g.items.some((i) => i.href === active)
        const open = needle ? true : (toggled[g.label] ?? holdsActive)
        return (
          <SidebarGroup key={g.label} className="py-0.5">
            {heading && <SidebarGroupLabel className="mt-2 text-[10px] font-semibold tracking-wider text-sidebar-foreground/45 uppercase">{heading}</SidebarGroupLabel>}
            <SidebarMenu>
              {g.flat ? (
                g.items.map((i) => <FlatItem key={i.href} item={i} active={i.href === active} />)
              ) : iconMode ? (
                <GroupMenu group={g} active={active} holdsActive={holdsActive} />
              ) : (
                <Collapsible open={open} onOpenChange={(o) => setToggled((t) => ({ ...t, [g.label]: o }))} render={<SidebarMenuItem />}>
                  <CollapsibleTrigger
                    render={
                      <SidebarMenuButton className={cn("font-medium", holdsActive && "text-sidebar-foreground")} tooltip={g.label}>
                        <g.icon aria-hidden />
                        <span>{g.label}</span>
                        <ChevronRightIcon className={cn("ml-auto size-4 transition-transform duration-200", open && "rotate-90")} aria-hidden />
                      </SidebarMenuButton>
                    }
                  />
                  {!open && <SidebarMenuBadge className="right-7 text-sidebar-foreground/50">{g.items.length}</SidebarMenuBadge>}
                  <CollapsibleContent>
                    <SidebarMenuSub className="mt-0.5 mb-1">
                      {g.items.map((i) => (
                        <SidebarMenuSubItem key={i.href}>
                          <SidebarMenuSubButton isActive={i.href === active} render={<Link href={i.href} onClick={() => setQ("")} />} className={ACTIVE}>
                            <i.icon aria-hidden />
                            <span>{i.title}</span>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      ))}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </SidebarMenu>
          </SidebarGroup>
        )
      })}
    </>
  )
}

function FlatItem({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={active} tooltip={item.title} render={<Link href={item.href} />} className={ACTIVE}>
        <item.icon aria-hidden />
        <span>{item.title}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** Collapsed sidebar: the group icon opens a dropdown menu with its pages. */
function GroupMenu({ group, active, holdsActive }: { group: NavGroup; active: string | null; holdsActive: boolean }) {
  const router = useRouter()
  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger render={<SidebarMenuButton isActive={holdsActive} className={ACTIVE} aria-label={group.label} />}>
          <group.icon aria-hidden />
          <span>{group.label}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" sideOffset={8} className="w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
            {group.items.map((i) => (
              <DropdownMenuItem key={i.href} onClick={() => router.push(i.href)} className={cn(i.href === active && "bg-accent font-medium")}>
                <i.icon aria-hidden />
                {i.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  )
}
